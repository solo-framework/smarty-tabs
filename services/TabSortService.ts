/**
 * Handles sorting of tab groups.
 * Browser is SSOT — reads current state, computes desired order, applies moves.
 *
 * Minimizes visual flash by comparing current order against desired order
 * and only moving groups that are actually out of place. Ungrouped tabs are
 * never passed to tabs.move: sorting arranges groups, it does not sweep the
 * rest of the strip (#107).
 */

import { stripIndexPrefix } from "../utils/TitlePrefix"
import { windowQueue } from "../utils/WindowQueue"
import { withTabEditRetry } from "../utils/withTabEditRetry"
import { tabGroupState } from "./Settings"

export { stripIndexPrefix } from "../utils/TitlePrefix"

/**
 * Extended tabGroups API with move() — Chrome-only, not in webextension-polyfill types
 */
interface TabGroupsWithMove {
	move(groupId: number, moveProperties: { index: number }): Promise<void>
	query(
		queryInfo: Record<string, unknown>
	): Promise<Array<{ id: number; title?: string; windowId: number }>>
}

class TabSortService {
	/**
	 * Sorts tab groups alphabetically by title (A-Z or Z-A) in the current
	 * window. When indexing is enabled, applies numbered prefixes to titles.
	 *
	 * Groups are placed at an explicit index — pinned tabs first, then the
	 * sorted groups packed after them — instead of appending with index -1,
	 * which left the final order to chance. Ungrouped tabs keep their own
	 * order and are never moved by tabs.move (#107).
	 *
	 * Chrome-only: browser.tabGroups.move() is not available in Firefox.
	 */
	async sortGroups(windowId?: number): Promise<void> {
		const tabGroups = browser.tabGroups as unknown as TabGroupsWithMove | undefined

		if (!tabGroups?.move) {
			console.log("[TabSortService] tabGroups.move unavailable (Firefox?), skipping sort")
			return
		}

		const resolvedWindowId = await this.resolveWindowId(windowId)
		if (resolvedWindowId === null) return

		await windowQueue.run(resolvedWindowId, () => this.sortGroupsInQueue(resolvedWindowId))
	}

	/**
	 * The sorting body for callers that already hold the window's queue.
	 */
	async sortGroupsInQueue(windowId: number): Promise<void> {
		const tabGroups = browser.tabGroups as unknown as TabGroupsWithMove | undefined

		if (!tabGroups?.move) {
			console.log("[TabSortService] tabGroups.move unavailable (Firefox?), skipping sort")
			return
		}

		try {
			const queriedGroups = await tabGroups.query({ windowId })

			if (queriedGroups.length === 0) {
				return
			}

			// browser.tabGroups.query() does not return groups in visual tab-strip
			// order (it's stable by creation/ID). To compare against the current
			// layout, derive visual order from the first tab of each group in
			// tab-index order. Falls back to queried order if no tabs resolve
			// groups (e.g., in tests).
			const allTabs = await browser.tabs.query({ windowId })
			const tabsByIndex = [...allTabs].sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
			const groupById = new Map(queriedGroups.map(g => [g.id, g]))
			const visualGroupIds: number[] = []
			const seenGroupIds = new Set<number>()
			for (const tab of tabsByIndex) {
				const gid = tab.groupId
				if (gid && gid !== -1 && !seenGroupIds.has(gid) && groupById.has(gid)) {
					seenGroupIds.add(gid)
					visualGroupIds.push(gid)
				}
			}
			const groups =
				visualGroupIds.length > 0
					? visualGroupIds
							.map(id => groupById.get(id))
							.filter((g): g is NonNullable<typeof g> => g !== undefined)
					: queriedGroups

			// Width of a group in the strip is how many tabs it occupies; the move
			// targets below are built from those widths. Pinned tabs stay in front
			// and are never part of a group's block.
			const pinnedCount = allTabs.filter(tab => tab.pinned).length
			const groupSizes = new Map<number, number>()
			for (const tab of allTabs) {
				const gid = tab.groupId
				if (gid && gid !== -1) {
					groupSizes.set(gid, (groupSizes.get(gid) ?? 0) + 1)
				}
			}
			const sizeOf = (groupId: number): number => groupSizes.get(groupId) ?? 1

			// Current strip as units: one unit per group block or ungrouped tab,
			// pinned tabs excluded. Used to tell "already in place" from "needs a
			// move" without re-querying the tabs after every move.
			type StripUnit = { kind: "group" | "tab"; id: number; width: number }
			const units: StripUnit[] = []
			const seenUnits = new Set<number>()
			for (const tab of tabsByIndex) {
				if (tab.pinned) continue
				const gid = tab.groupId
				if (gid && gid !== -1) {
					if (seenUnits.has(gid) || !groupById.has(gid)) continue
					seenUnits.add(gid)
					units.push({ kind: "group", id: gid, width: sizeOf(gid) })
				} else {
					units.push({ kind: "tab", id: tab.id ?? -1, width: 1 })
				}
			}
			// Groups the tab query did not resolve (e.g. a stale or mocked query)
			// still get a unit, appended in queried order, so sorting stays
			// deterministic instead of silently doing nothing.
			for (const group of groups) {
				if (seenUnits.has(group.id)) continue
				seenUnits.add(group.id)
				units.push({ kind: "group", id: group.id, width: sizeOf(group.id) })
			}

			// Compute desired alphabetical order by stripped title, respecting
			// the configured direction ("asc" = A-Z, "desc" = Z-A)
			const directionFactor = tabGroupState.sortGroupsDirection === "desc" ? -1 : 1
			const sorted = [...groups].sort(
				(a, b) =>
					directionFactor *
					stripIndexPrefix(a.title ?? "").localeCompare(
						stripIndexPrefix(b.title ?? ""),
						undefined,
						{
							sensitivity: "base"
						}
					)
			)

			console.log(
				`[TabSortService] sortGroups: direction=${tabGroupState.sortGroupsDirection}`,
				"current=",
				groups.map(g => g.title),
				"desired=",
				sorted.map(g => g.title)
			)

			// Update index prefixes if enabled (title-only, no moves yet)
			if (tabGroupState.indexGroupTitles) {
				for (let i = 0; i < sorted.length; i++) {
					const group = sorted[i]
					const strippedTitle = stripIndexPrefix(group.title || "")
					const indexedTitle = `${i + 1}. ${strippedTitle}`

					if (group.title !== indexedTitle) {
						await withTabEditRetry(() =>
							browser.tabGroups.update(group.id, { title: indexedTitle })
						)
					}
				}
			}

			// Place each group, in desired order, right after pinned tabs and the
			// groups already placed. A group only moves when something still sits
			// in front of it; once placed, the remaining layout is what the browser
			// already had.
			if (sorted.length > 1) {
				const placed = new Set<number>()
				let targetIndex = pinnedCount

				for (const group of sorted) {
					let widthInFront = 0
					let found = false

					for (const unit of units) {
						if (unit.kind === "group" && placed.has(unit.id)) continue
						if (unit.kind === "group" && unit.id === group.id) {
							found = true
							break
						}
						widthInFront += unit.width
					}

					if (found && widthInFront > 0) {
						await withTabEditRetry(() =>
							tabGroups.move(group.id, { index: targetIndex })
						)
						await new Promise(resolve => setTimeout(resolve, 10))
					}

					placed.add(group.id)
					targetIndex += sizeOf(group.id)
				}
			}
		} catch (error) {
			console.error("[TabSortService] Error sorting groups:", error)
		}
	}

	/**
	 * Removes all index prefixes from group titles in the current window, or in
	 * the given window, in order to keep the indexing feature's undo local.
	 * Called when the indexing feature is disabled.
	 */
	async stripAllIndexPrefixes(windowId?: number): Promise<void> {
		const resolvedWindowId = await this.resolveWindowId(windowId)
		if (resolvedWindowId === null) return

		await windowQueue.run(resolvedWindowId, () =>
			this.stripAllIndexPrefixesInQueue(resolvedWindowId)
		)
	}

	async stripAllIndexPrefixesInQueue(windowId: number): Promise<void> {
		try {
			if (!browser.tabGroups) return

			const groups = await browser.tabGroups.query({ windowId })

			for (const group of groups) {
				const strippedTitle = stripIndexPrefix(group.title || "")
				if (group.title !== strippedTitle) {
					await withTabEditRetry(() =>
						browser.tabGroups.update(group.id, { title: strippedTitle })
					)
				}
			}
		} catch (error) {
			console.error("[TabSortService] Error stripping index prefixes:", error)
		}
	}

	/**
	 * Applies sorting if the setting is enabled.
	 * Called after grouping operations complete.
	 */
	async applySorting(windowId?: number): Promise<void> {
		if (tabGroupState.sortGroupsAlphabetically) {
			await this.sortGroups(windowId)
		}
	}

	/**
	 * Applies sorting inside a queue already held for the window.
	 */
	async applySortingInQueue(windowId: number): Promise<void> {
		if (tabGroupState.sortGroupsAlphabetically) {
			await this.sortGroupsInQueue(windowId)
		}
	}

	private async resolveWindowId(windowId?: number): Promise<number | null> {
		if (windowId !== undefined) return windowId
		const currentWindow = await browser.windows.getCurrent()
		return currentWindow.id ?? null
	}
}

export const tabSortService = new TabSortService()
