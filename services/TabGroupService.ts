/**
 * Simplified Tab Group Service - Browser as SSOT
 * Uses browser state as the single source of truth, no complex state management
 */

import type { Browser } from "wxt/browser"
import type { CustomRule, TabGroupColor } from "../types"
import type { CreateProtectedGroupResult } from "../types/messages"
import { getRandomTabGroupColor } from "../utils/Constants"
import { extractDomain, getDomainDisplayName } from "../utils/DomainUtils"
import {
	groupTitleMatchesName,
	normalizeProtectedGroupName,
	validateProtectedGroupName
} from "../utils/ProtectedGroupName"
import { getGroupColor, groupColorMapping, updateGroupColor } from "../utils/storage"
import { stripIndexPrefix } from "../utils/TitlePrefix"
import { runInWindowQueues, windowQueue } from "../utils/WindowQueue"
import { withTabEditRetry } from "../utils/withTabEditRetry"
import { protectedGroupService } from "./ProtectedGroupService"
import { type MatchedRule, rulesService } from "./RulesService"
import { tabGroupState } from "./Settings"
import { tabSortService } from "./TabSortService"

/**
 * One group's tabs moving to the window that already holds most of that group
 */
export interface ConsolidationMove {
	title: string
	fromWindowId: number
	toWindowId: number
	tabIds: number[]
}

/**
 * Collapse state result
 */
interface CollapseState {
	isCollapsed: boolean
}

/** Put a moved-out tab back at most this many times per window (#109) */
const MAX_REFILES = 3
const REFILE_WINDOW_MS = 60_000

class TabGroupServiceSimplified {
	private recentlyCreatedTabIds = new Set<number>()
	private processingTabs = new Set<number>()
	// ponytail: entries for closed tabs linger until the service worker restarts; tiny
	private refileTimes = new Map<number, number[]>()
	/** Windows currently running a multi-tab grouping pass. */
	private bulkOperationWindows = new Set<number>()

	markAsNewTab(tabId: number): void {
		this.recentlyCreatedTabIds.add(tabId)
	}

	private consumeNewTabFlag(tabId: number): boolean {
		return this.recentlyCreatedTabIds.delete(tabId)
	}

	/**
	 * Whether this tab was opened in the background and the user hasn't switched
	 * to it yet, with the "wait until I view it" setting on.
	 *
	 * Filing a tab the moment it appears is what makes it seem to vanish: you
	 * middle-click a search result, look away, and it has been moved to a group
	 * elsewhere in the strip before you ever saw it. Waiting until the tab is
	 * activated leaves it next to the tab it came from, where you expect it, and
	 * changes nothing for tabs that open in the foreground — those are active
	 * immediately, so they group exactly as before.
	 *
	 * Only applies to tabs opened from another tab (openerTabId) that this
	 * service saw created, so restored sessions and address-bar tabs are
	 * untouched.
	 */
	private shouldWaitForFirstView(tab: Browser.tabs.Tab): boolean {
		if (!tabGroupState.deferGroupingUntilSeen) return false
		if (tab.active) return false
		if (!tab.openerTabId) return false
		return tab.id !== undefined && this.recentlyCreatedTabIds.has(tab.id)
	}

	/**
	 * Checks if a URL is a new tab URL
	 */
	isNewTabUrl(url: string): boolean {
		if (!url || typeof url !== "string") {
			return false
		}

		const newTabUrls = [
			"chrome://newtab/",
			"chrome-extension://",
			"moz-extension://",
			"about:newtab",
			"about:home",
			"edge://newtab/",
			"about:blank"
		]

		return newTabUrls.some(newTabUrl => url.startsWith(newTabUrl))
	}

	/**
	 * Whether this tab is a blank page that already belongs to a group.
	 *
	 * Such a tab was placed there on purpose, and the System group — which
	 * collects empty tabs — must not take it back. Once the tab navigates
	 * somewhere it stops being empty and is filed as usual.
	 */
	private isEmptyTabInGroup(tab: Browser.tabs.Tab): boolean {
		const groupId = tab.groupId
		if (typeof groupId !== "number" || groupId < 0) return false
		return !tab.url || this.isNewTabUrl(tab.url)
	}

	/**
	 * Runs `work` after every strip-changing job already queued for the window.
	 * Failures do not block the jobs behind them: the next one starts anyway.
	 */
	private runInWindowQueue<T>(windowId: number, work: () => Promise<T>): Promise<T> {
		return windowQueue.run(windowId, work)
	}

	private async getCurrentWindowId(): Promise<number> {
		const current = await browser.windows.getCurrent()
		return current?.id ?? 0
	}

	/**
	 * Handles a tab update - moves tab to correct group based on its current URL
	 */
	async handleTabUpdate(tabId: number, forceGrouping = false): Promise<boolean> {
		if (!forceGrouping && !tabGroupState.autoGroupingEnabled) {
			return false
		}

		// Prevent concurrent processing of the same tab (e.g. onMoved firing
		// while we are still setting the group title after tabs.group())
		if (this.processingTabs.has(tabId)) {
			console.log(`[TabGroupService] Tab ${tabId} already being processed, skipping`)
			return false
		}

		this.processingTabs.add(tabId)
		try {
			// The window only picks the queue. The tab is read again inside it, so a
			// navigation that arrives while waiting is not filed by stale data.
			const tab = await browser.tabs.get(tabId)
			return await this.runInWindowQueue(tab.windowId, () =>
				this.handleTabUpdateWork(tabId, forceGrouping, tab.windowId)
			)
		} catch (error) {
			console.error(`[TabGroupService] Error processing tab ${tabId}:`, error)
			return false
		} finally {
			this.processingTabs.delete(tabId)
		}
	}

	/** The filing pass plus its sort, already inside the window queue. */
	private async handleTabUpdateWork(
		tabId: number,
		forceGrouping: boolean,
		windowId: number
	): Promise<boolean> {
		try {
			const result = await this._doHandleTabUpdate(tabId, forceGrouping)
			if (result && !this.bulkOperationWindows.has(windowId)) {
				await tabSortService.applySortingInQueue(windowId)
			}
			return result
		} catch (error) {
			console.error(`[TabGroupService] Error processing tab ${tabId}:`, error)
			return false
		}
	}

	/** Handles one tab of a bulk pass while the same queue is already held. */
	private async handleTabUpdateInQueue(
		tabId: number,
		forceGrouping: boolean,
		windowId: number
	): Promise<boolean> {
		if (!forceGrouping && !tabGroupState.autoGroupingEnabled) return false
		if (this.processingTabs.has(tabId)) {
			console.log(`[TabGroupService] Tab ${tabId} already being processed, skipping`)
			return false
		}
		this.processingTabs.add(tabId)
		try {
			return await this.handleTabUpdateWork(tabId, forceGrouping, windowId)
		} finally {
			this.processingTabs.delete(tabId)
		}
	}

	private async _doHandleTabUpdate(tabId: number, forceGrouping: boolean): Promise<boolean> {
		try {
			console.log(`[TabGroupService] Processing tab ${tabId}`)

			const tab = await browser.tabs.get(tabId)
			console.log(`[TabGroupService] Tab URL: ${tab.url}`)

			// Check if this is a system URL and user has disabled grouping system tabs.
			// systemGroupEnabled wins over forceGrouping: when the System group is off
			// it must never appear, not even from an explicit "Group Tabs" click.
			if (
				!tabGroupState.systemGroupEnabled ||
				(!forceGrouping && !tabGroupState.groupNewTabs)
			) {
				const domain = extractDomain(tab.url || "", false)
				if (domain === "system") {
					console.log(
						`[TabGroupService] Tab ${tabId} has a system URL and grouping system tabs is disabled`
					)
					return false
				}
			}

			// Skip pinned tabs
			if (tab.pinned) {
				console.log(`[TabGroupService] Tab ${tabId} is pinned, skipping`)
				return false
			}

			// Never move a tab out of a group the user marked protected. This runs
			// before every grouping path — rules, domain, catch-all and the
			// below-threshold ungroup — so protection holds everywhere.
			if (await this.isInProtectedGroup(tab)) {
				console.log(
					`[TabGroupService] Tab ${tabId} is in a protected group, leaving it alone`
				)
				return false
			}

			// An empty tab that already sits in a group was put there on purpose —
			// by the user, by a rule, or by the "new tab in the active group"
			// command. The System group collects empty tabs that have no home;
			// taking this one away would undo that choice.
			if (this.isEmptyTabInGroup(tab)) {
				console.log(
					`[TabGroupService] Tab ${tabId} is an empty tab inside a group, leaving it where it was put`
				)
				return false
			}

			// Leave a background tab where it was opened until the user looks at it.
			// forceGrouping bypasses this, so "Group Tabs" still files everything.
			if (!forceGrouping && this.shouldWaitForFirstView(tab)) {
				console.log(
					`[TabGroupService] Tab ${tabId} not viewed yet, leaving it next to its opener`
				)
				return false
			}

			// Check blacklist rules — if matched, ungroup the tab and skip all grouping
			const blacklistMatch = await rulesService.findBlacklistMatch(tab.url || "", tab.title)
			if (blacklistMatch) {
				console.log(
					`[TabGroupService] Tab ${tabId} matches blacklist rule "${blacklistMatch.name}", skipping grouping`
				)
				if (tab.groupId && tab.groupId !== -1) {
					await withTabEditRetry(() => browser.tabs.ungroup([tabId]))
				}
				return false
			}

			// Handle rules-only mode
			if (tabGroupState.groupByMode === "rules-only") {
				const customRule = await rulesService.findMatchingRule(tab.url || "", tab.title)

				// Handle system URLs
				const domain = extractDomain(tab.url || "", false)
				if (!customRule && domain === "system") {
					if (!tabGroupState.systemGroupEnabled) return false
					return await this.moveTabToTargetGroupNow(tabId, tab, "System", null, "grey")
				}

				// Nothing matched — fall back to a catch-all ("*") rule if the user has one
				const effectiveRule =
					customRule ?? (await rulesService.findCatchAllRule(tab.url || "", tab.title))

				if (!effectiveRule) {
					console.log(`[TabGroupService] Rules-only mode: No rule found for ${tab.url}`)
					return false
				}

				const groupName = effectiveRule.effectiveGroupName || effectiveRule.name
				return await this.moveTabToTargetGroupNow(tabId, tab, groupName, effectiveRule)
			}

			// Domain/subdomain mode
			const expectedTitle = await this.getExpectedGroupTitle(tab)
			if (!expectedTitle) {
				console.log(`[TabGroupService] No domain extracted, skipping`)
				return false
			}

			const customRule = await rulesService.findMatchingRule(tab.url || "", tab.title)

			console.log(`[TabGroupService] Expected group title: "${expectedTitle}"`)

			return await this.moveTabToTargetGroupNow(tabId, tab, expectedTitle, customRule)
		} catch (error) {
			console.error(`[TabGroupService] Error processing tab ${tabId}:`, error)
			return false
		}
	}

	/**
	 * Whether a group title is on the protected list of this window.
	 * Titles are compared with any sort-index prefix stripped, so protection
	 * survives the "number groups" setting being toggled, and without regard to
	 * case: a group the user names "work" is the group they protected as "Work".
	 */
	isProtectedTitle(windowId: number, title: string | undefined): boolean {
		return protectedGroupService.isProtectedTitle(windowId, title)
	}

	/**
	 * Whether a tab currently sits in a group the user marked protected in its
	 * own window. Cheap no-op when the window has nothing protected.
	 */
	private async isInProtectedGroup(tab: Browser.tabs.Tab): Promise<boolean> {
		if (typeof tab.windowId !== "number") return false
		if (!protectedGroupService.hasProtectedTitles(tab.windowId)) return false
		if (!tab.groupId || tab.groupId === -1) return false
		if (!browser.tabGroups) return false

		try {
			const group = await browser.tabGroups.get(tab.groupId)
			return this.isProtectedTitle(tab.windowId, group?.title)
		} catch {
			// Group vanished between reads — nothing to protect
			return false
		}
	}

	/**
	 * Whether a group is one this extension would have built itself.
	 *
	 * Other extensions create and manage their own tab groups, and they often
	 * name them per session, so no title list can protect them (#96). The
	 * cheapest reliable signal is the title: if it is not a title Auto Tab
	 * Groups produces, the group belongs to someone else and we leave it alone.
	 *
	 * A title counts as ours when it is "System", an enabled rule's name, a
	 * title we have created before, or the title a tab currently in the group
	 * would be filed under. Untitled groups are never ours — every group this
	 * extension creates gets a title.
	 */
	private async isOwnGroup(
		group: Pick<Browser.tabGroups.TabGroup, "title">,
		tabsInGroup: Browser.tabs.Tab[]
	): Promise<boolean> {
		const title = stripIndexPrefix(group.title || "")
		if (!title) return false
		if (title === "System") return true

		const rules = Object.values(rulesService.getCustomRules())
		if (rules.some(rule => rule.enabled && rule.name === title)) return true

		// Creating a group records its colour under its title, which makes the
		// colour mapping a ledger of every title this extension has produced —
		// it still recognises our group after its last tab navigates elsewhere.
		if (await getGroupColor(title)) return true

		for (const tab of tabsInGroup) {
			if ((await this.getExpectedGroupTitle(tab)) === title) return true
		}

		return false
	}

	/**
	 * isOwnGroup for a group we only have the id of. Errs on "not ours", so a
	 * group that disappears mid-read is left alone rather than dismantled.
	 */
	private async isOwnGroupId(groupId: number): Promise<boolean> {
		try {
			const group = await browser.tabGroups.get(groupId)
			const tabs = await browser.tabs.query({ groupId })
			return await this.isOwnGroup(group, tabs)
		} catch {
			return false
		}
	}

	/**
	 * Ids of every protected group in the given window
	 */
	private async getProtectedGroupIds(windowId: number): Promise<Set<number>> {
		if (!protectedGroupService.hasProtectedTitles(windowId)) return new Set()
		if (!browser.tabGroups) return new Set()

		const groups = await browser.tabGroups.query({ windowId })
		return new Set(groups.filter(g => this.isProtectedTitle(windowId, g.title)).map(g => g.id))
	}

	/**
	 * Creates a group the user asked to protect from auto-grouping from the start.
	 *
	 * The title goes into the protected list before the tab exists: a new group of
	 * one tab is below the default threshold and the next sweep would dissolve it.
	 * Adding a title starts no refiling — the reaction only fires on removal — so
	 * nothing else moves. The tab work runs in the window's grouping queue, so a
	 * tab event cannot see the group between `tabs.group` and its title.
	 */
	async createProtectedGroup(
		rawTitle: string,
		windowId: number
	): Promise<CreateProtectedGroupResult> {
		const title = normalizeProtectedGroupName(rawTitle)
		const invalid = validateProtectedGroupName(rawTitle)
		if (invalid) return { success: false, error: invalid }

		if (!browser.tabGroups || !browser.tabs.group) {
			return { success: false, error: "unsupported" }
		}

		if (await this.hasGroupNamed(title, windowId)) {
			return { success: false, error: "duplicate" }
		}

		// A title that was already protected stays on a failure: the user did not
		// ask for this attempt to remove it. "Work" counts as protected when the
		// list holds "work", so the rollback must not remove that entry either.
		const wasProtected = protectedGroupService.isProtectedTitle(windowId, title)
		await protectedGroupService.protect(windowId, title)

		let tabId: number | null = null
		let created: { groupId: number; tabId: number }
		try {
			created = await this.runInWindowQueue(windowId, async () => {
				// Re-checked inside the queue: a group can appear while the dialog is
				// open, and the check outside is only the fast path.
				if (await this.hasGroupNamed(title, windowId)) {
					throw new Error("duplicate-group")
				}

				const tab = await browser.tabs.create({ windowId, active: false })
				const newTabId = tab.id
				if (newTabId === undefined) throw new Error("new-tab-without-id")
				tabId = newTabId

				const groupId = await withTabEditRetry(() =>
					browser.tabs.group({ tabIds: [newTabId] })
				)
				const color = getRandomTabGroupColor()
				await withTabEditRetry(() =>
					browser.tabGroups.update(groupId, {
						title,
						color: color as Browser.tabGroups.Color
					})
				)
				await updateGroupColor(title, color)

				return { groupId, tabId: newTabId }
			})
		} catch (error) {
			const duplicate = error instanceof Error && error.message === "duplicate-group"
			console.error(`[TabGroupService] Could not create protected group "${title}":`, error)

			if (tabId !== null) {
				try {
					await browser.tabs.remove(tabId)
				} catch (removeError) {
					console.error("[TabGroupService] Could not close the new tab:", removeError)
				}
			}

			if (!wasProtected) {
				try {
					await protectedGroupService.unprotect(windowId, title)
				} catch (rollbackError) {
					console.error(
						"[TabGroupService] Could not roll back the protected title:",
						rollbackError
					)
				}
			}

			return { success: false, error: duplicate ? "duplicate" : "failed" }
		}

		// The group exists at this point. Bringing it into view and numbering it
		// are conveniences: a failure here must not undo what the user asked for.
		try {
			await browser.tabs.update(created.tabId, { active: true })
		} catch (error) {
			console.error("[TabGroupService] Could not activate the new tab:", error)
		}

		try {
			await tabSortService.applySorting(windowId)
		} catch (error) {
			console.error(`[TabGroupService] Could not sort after creating "${title}":`, error)
		}

		console.log(`[TabGroupService] Created protected group "${title}"`)
		return {
			success: true,
			title,
			groupId: created.groupId,
			tabId: created.tabId
		}
	}

	/** Whether a group with this name exists in the window. */
	private async hasGroupNamed(title: string, windowId: number): Promise<boolean> {
		if (!browser.tabGroups) return false

		const groups = await browser.tabGroups.query({ windowId })
		return groups.some(group => groupTitleMatchesName(group.title, title))
	}

	/**
	 * Opens a new tab inside the group the active tab is in.
	 *
	 * A shortcut answers "where am I now", so the target is read from the browser
	 * on every press: remembering the last group would answer a different question
	 * than the one the tab strip shows. With no group there is nothing to join, and
	 * the fallback is the plain new tab the browser's own shortcut gives.
	 *
	 * The tab is created inside the window's grouping queue and with the active tab
	 * as its opener. The queue keeps it steady against a sweep that is already
	 * running, and the opener makes `tabs.onCreated` defer instead of bouncing the
	 * blank page through the System group (`entrypoints/background.ts:764`).
	 *
	 * @returns whether the tab was placed in a group
	 */
	async openNewTabInActiveGroup(): Promise<boolean> {
		const [active] = await browser.tabs.query({ active: true, currentWindow: true })
		const windowId = active?.windowId
		const groupId = active?.groupId

		// A pinned tab is never part of a group, so it cannot name a target either.
		if (
			active?.id === undefined ||
			active.pinned ||
			windowId === undefined ||
			groupId === undefined ||
			groupId < 0
		) {
			try {
				await browser.tabs.create(windowId === undefined ? {} : { windowId })
			} catch (error) {
				console.error("[TabGroupService] Could not open a new tab:", error)
			}
			return false
		}

		const targetWindowId = windowId
		const targetGroupId = groupId
		const openerTabId = active.id

		let tabId: number
		try {
			tabId = await this.runInWindowQueue(targetWindowId, async () => {
				const tab = await browser.tabs.create({
					windowId: targetWindowId,
					openerTabId,
					active: false
				})
				const newTabId = tab.id
				if (newTabId === undefined) throw new Error("new-tab-without-id")

				await withTabEditRetry(() =>
					browser.tabs.group({ tabIds: [newTabId], groupId: targetGroupId })
				)
				await this.expandCollapsedGroup(targetGroupId)
				return newTabId
			})
		} catch (error) {
			// The tab is what the user asked for, so a refused grouping leaves it
			// open and ungrouped instead of taking it away.
			console.error("[TabGroupService] Could not put the new tab in its group:", error)
			return false
		}

		// Bringing the tab into view, positioning it and numbering groups are
		// conveniences: a failure here must not undo the placement.
		try {
			await browser.tabs.update(tabId, { active: true })
		} catch (error) {
			console.error("[TabGroupService] Could not activate the new tab:", error)
		}

		if (tabGroupState.openTabNextToCurrent) {
			await this.repositionTabNextToOpener(tabId, { openerTabId }, targetGroupId)
		}

		try {
			await tabSortService.applySorting(targetWindowId)
		} catch (error) {
			console.error("[TabGroupService] Could not sort after opening the new tab:", error)
		}

		console.log(`[TabGroupService] Opened a new tab in group ${targetGroupId}`)
		return true
	}

	/** Expands a collapsed group, so an active tab inside it is not hidden. */
	private async expandCollapsedGroup(groupId: number): Promise<void> {
		if (!browser.tabGroups) return

		try {
			// Both browsers normally expand a collapsed group when one of its tabs
			// is activated. This is the safety net for when they do not.
			const group = await browser.tabGroups.get(groupId)
			if ((group as { collapsed?: boolean } | undefined)?.collapsed) {
				await this.updateTabGroupWithRetry(groupId, { collapsed: false })
			}
		} catch (error) {
			console.error(`[TabGroupService] Could not expand group ${groupId}:`, error)
		}
	}

	/**
	 * One group's worth of tabs that would move to another window.
	 */
	private buildConsolidationMove(
		group: Browser.tabGroups.TabGroup,
		target: { windowId: number; groupId: number },
		tabs: Browser.tabs.Tab[]
	): ConsolidationMove | null {
		const tabIds = tabs
			.filter(tab => tab.groupId === group.id && !tab.pinned && tab.id !== undefined)
			.map(tab => tab.id as number)

		if (tabIds.length === 0) return null

		return {
			title: stripIndexPrefix(group.title || ""),
			fromWindowId: group.windowId,
			toWindowId: target.windowId,
			tabIds
		}
	}

	/**
	 * Works out which groups are split across windows, and where each one would
	 * end up if they were merged.
	 *
	 * A group's home is the window already holding most of its tabs, decided up
	 * front so it can't shift while tabs are moving. Deliberately keyed on the
	 * group title rather than on rules: this merges groups that already exist,
	 * so the question is which window owns a title, not where a URL belongs.
	 */
	async planGroupConsolidation(): Promise<ConsolidationMove[]> {
		try {
			if (!browser.tabGroups) return []

			const groups = await browser.tabGroups.query({})
			const tabs = await browser.tabs.query({})

			const sizeOf = new Map<number, number>()
			for (const tab of tabs) {
				if (tab.groupId && tab.groupId !== -1) {
					sizeOf.set(tab.groupId, (sizeOf.get(tab.groupId) ?? 0) + 1)
				}
			}

			const home = new Map<string, { windowId: number; groupId: number; size: number }>()
			for (const group of groups) {
				const title = stripIndexPrefix(group.title || "")
				if (!title) continue

				// "Never auto-group this" should also mean "don't haul it between
				// windows in a bulk sweep". System is the extension's own bucket for
				// browser pages, not a topic anyone arranges windows around.
				if (title === "System" || this.isProtectedTitle(group.windowId, title)) continue

				const size = sizeOf.get(group.id) ?? 0
				const best = home.get(title)
				if (!best || size > best.size || (size === best.size && group.id < best.groupId)) {
					home.set(title, { windowId: group.windowId, groupId: group.id, size })
				}
			}

			const moves: ConsolidationMove[] = []
			for (const group of groups) {
				const title = stripIndexPrefix(group.title || "")
				if (!title || title === "System" || this.isProtectedTitle(group.windowId, title)) {
					continue
				}
				const target = home.get(title)
				if (!target || target.windowId === group.windowId) continue

				const move = this.buildConsolidationMove(group, target, tabs)
				if (move) moves.push(move)
			}

			return moves
		} catch (error) {
			console.error(`[TabGroupService] Error planning group consolidation:`, error)
			return []
		}
	}

	/**
	 * Merges every group that is split across windows into a single window each.
	 *
	 * Recomputes the plan rather than replaying one the UI captured earlier:
	 * group ids go stale as soon as anything moves, and "consolidate everything
	 * as it is now" is the honest reading of the button.
	 *
	 * There is no undo — nothing records where a tab came from — which is why
	 * the UI shows the plan and asks before calling this.
	 */
	async consolidateGroups(): Promise<{ movedTabs: number; movedGroups: number }> {
		const moves = await this.planGroupConsolidation()
		if (moves.length === 0) return { movedTabs: 0, movedGroups: 0 }

		const windowIds = moves.flatMap(move => [move.fromWindowId, move.toWindowId])
		try {
			return await runInWindowQueues(windowIds, async () => {
				for (const windowId of windowIds) this.bulkOperationWindows.add(windowId)
				try {
					let movedTabs = 0
					let movedGroups = 0

					for (const move of moves) {
						try {
							const target = (
								await browser.tabGroups.query({ windowId: move.toWindowId })
							).find(group => stripIndexPrefix(group.title || "") === move.title)
							if (!target) continue

							const tabIds = move.tabIds as [number, ...number[]]
							await withTabEditRetry(() =>
								browser.tabs.move(tabIds, {
									windowId: move.toWindowId,
									index: -1
								})
							)
							await withTabEditRetry(() =>
								browser.tabs.group({ tabIds, groupId: target.id })
							)

							movedTabs += move.tabIds.length
							movedGroups += 1
						} catch (error) {
							// One group failing shouldn't strand the rest half-done
							console.error(
								`[TabGroupService] Could not consolidate "${move.title}":`,
								error
							)
						}
					}

					console.log(
						`[TabGroupService] Consolidated ${movedGroups} group(s), ${movedTabs} tab(s)`
					)
					return { movedTabs, movedGroups }
				} finally {
					for (const windowId of windowIds) this.bulkOperationWindows.delete(windowId)
				}
			})
		} finally {
			await tabSortService.applySorting()
		}
	}

	/**
	 * The group title this tab would be filed under, or null if it wouldn't be.
	 *
	 * Shared with the "move to its group's window" command so a manual move and
	 * automatic grouping can never disagree about where a tab belongs.
	 */
	async getExpectedGroupTitle(tab: Browser.tabs.Tab): Promise<string | null> {
		const url = tab.url || ""
		const title = tab.title

		if (tabGroupState.groupByMode === "rules-only") {
			const customRule = await rulesService.findMatchingRule(url, title)

			if (!customRule && extractDomain(url, false) === "system") {
				return tabGroupState.systemGroupEnabled ? "System" : null
			}

			const effectiveRule = customRule ?? (await rulesService.findCatchAllRule(url, title))
			if (!effectiveRule) return null

			return effectiveRule.effectiveGroupName || effectiveRule.name
		}

		const domain = extractDomain(url, tabGroupState.groupByMode === "subdomain")
		if (!domain) return null

		const customRule = await rulesService.findMatchingRule(url, title)
		return customRule
			? customRule.effectiveGroupName || customRule.name
			: getDomainDisplayName(domain)
	}

	/**
	 * Sends a tab to the window where its group already lives.
	 *
	 * Requested in #68: when you keep windows roughly by topic, a tab opened in
	 * the wrong one is easier to deal with by sending it home than by hunting for
	 * it later. Nothing automatic — the user asks for this per tab.
	 *
	 * When several windows hold a group of that name, the largest wins, which is
	 * almost always the "main" one for that topic.
	 */
	async moveTabToItsGroupWindow(
		tabId: number
	): Promise<{ moved: boolean; reason?: "pinned" | "no-title" | "no-group" }> {
		try {
			if (!browser.tabGroups) return { moved: false, reason: "no-group" }

			const tab = await browser.tabs.get(tabId)
			if (tab.pinned) return { moved: false, reason: "pinned" }

			if (typeof tab.windowId === "number") {
				return await this.runInWindowQueue(tab.windowId, () =>
					this.moveTabToItsGroupWindowInQueue(tabId)
				)
			}
			return await this.moveTabToItsGroupWindowInQueue(tabId)
		} catch (error) {
			console.error(
				`[TabGroupService] Error moving tab ${tabId} to its group's window:`,
				error
			)
			return { moved: false, reason: "no-group" }
		}
	}

	private async moveTabToItsGroupWindowInQueue(
		tabId: number
	): Promise<{ moved: boolean; reason?: "pinned" | "no-title" | "no-group" }> {
		try {
			const tab = await browser.tabs.get(tabId)
			if (tab.pinned) return { moved: false, reason: "pinned" }

			const title = await this.getExpectedGroupTitle(tab)
			if (!title) return { moved: false, reason: "no-title" }

			const groups = await browser.tabGroups!.query({})
			const candidates = groups.filter(
				group =>
					group.windowId !== tab.windowId && stripIndexPrefix(group.title || "") === title
			)
			if (candidates.length === 0) return { moved: false, reason: "no-group" }

			const withCounts = await Promise.all(
				candidates.map(async group => ({
					group,
					count: (await browser.tabs.query({ groupId: group.id })).length
				}))
			)
			withCounts.sort((a, b) => b.count - a.count || a.group.id - b.group.id)
			const target = withCounts[0].group

			await withTabEditRetry(() =>
				browser.tabs.move(tabId, { windowId: target.windowId, index: -1 })
			)
			await withTabEditRetry(() =>
				browser.tabs.group({ tabIds: [tabId], groupId: target.id })
			)

			console.log(
				`[TabGroupService] Moved tab ${tabId} to "${title}" in window ${target.windowId}`
			)
			return { moved: true }
		} catch (error) {
			console.error(
				`[TabGroupService] Error moving tab ${tabId} to its group's window:`,
				error
			)
			return { moved: false, reason: "no-group" }
		}
	}

	/**
	 * Gets the effective minimum tabs required for a group
	 */
	getEffectiveMinimumTabs(customRule: MatchedRule | CustomRule | null): number {
		if (customRule && customRule.minimumTabs !== null && customRule.minimumTabs !== undefined) {
			return customRule.minimumTabs
		}

		// A catch-all group collects what nothing else wanted, so the global minimum
		// does not apply: needing N leftovers before bucketing them is the opposite
		// of what a leftovers group is for. An explicit per-rule minimum still wins.
		if (customRule && rulesService.isCatchAllRule(customRule)) {
			return 1
		}

		return tabGroupState.minimumTabsForGroup || 1
	}

	/**
	 * Counts tabs that would belong to the same group
	 */
	async countTabsForGroup(
		expectedTitle: string,
		windowId: number,
		customRule: MatchedRule | CustomRule | null
	): Promise<number> {
		try {
			const tabs = await browser.tabs.query({ windowId })
			let count = 0

			for (const tab of tabs) {
				if (tab.pinned) continue

				// Skip blacklisted tabs from count
				const blacklisted = await rulesService.findBlacklistMatch(tab.url || "", tab.title)
				if (blacklisted) continue

				if (customRule) {
					const expectedGroupName =
						"effectiveGroupName" in customRule
							? customRule.effectiveGroupName
							: customRule.name

					// A catch-all rule only owns tabs that no normal rule claimed.
					// ponytail: in domain mode this over-counts tabs that domain grouping
					// will happily group itself. Harmless — over-counting only makes the
					// leftovers group easier to form, and its minimum is usually 1.
					const isCatchAll = rulesService.isCatchAllRule(customRule)
					if (
						isCatchAll &&
						(await rulesService.findMatchingRule(tab.url || "", tab.title))
					) {
						continue
					}

					const matchingRule = isCatchAll
						? await rulesService.findCatchAllRule(tab.url || "", tab.title)
						: await rulesService.findMatchingRule(tab.url || "", tab.title)
					const matchGroupName = matchingRule
						? matchingRule.effectiveGroupName || matchingRule.name
						: null
					if (matchingRule && matchGroupName === expectedGroupName) {
						count++
					}
				} else {
					// Handle empty/undefined URLs and system URLs as System tabs
					if (expectedTitle === "System") {
						const tabDomain = extractDomain(tab.url || "", false)
						if (!tab.url || tab.url === "" || tabDomain === "system") {
							count++
							continue
						}
					}

					const includeSubDomain = tabGroupState.groupByMode === "subdomain"
					const domain = extractDomain(tab.url || "", includeSubDomain)
					const displayName = getDomainDisplayName(domain || "")
					if (displayName === expectedTitle) {
						count++
					}
				}
			}

			return count
		} catch (error) {
			console.error(`[TabGroupService] Error counting tabs:`, error)
			return 0
		}
	}

	/**
	 * Moves a tab to the target group
	 */
	async moveTabToTargetGroup(
		tabId: number,
		tab: Browser.tabs.Tab,
		expectedTitle: string,
		customRule: MatchedRule | CustomRule | null = null,
		defaultColor: TabGroupColor | null = null,
		allowCatchAllFallback = true
	): Promise<boolean> {
		// Check for tabGroups API availability
		if (!browser.tabGroups) {
			console.warn("[TabGroupService] tabGroups API not available")
			return false
		}

		// Every grouping path ends here, so this queue is what keeps two tabs of a
		// restored session from creating the same group twice (ATG-05).
		return this.runInWindowQueue(tab.windowId, () =>
			this.moveTabToTargetGroupNow(
				tabId,
				tab,
				expectedTitle,
				customRule,
				defaultColor,
				allowCatchAllFallback
			)
		)
	}

	/**
	 * The filing decision itself, already inside its window's queue. Recursion
	 * for the catch-all fallback stays here so it cannot deadlock on the queue.
	 */
	private async moveTabToTargetGroupNow(
		tabId: number,
		tab: Browser.tabs.Tab,
		expectedTitle: string,
		customRule: MatchedRule | CustomRule | null = null,
		defaultColor: TabGroupColor | null = null,
		allowCatchAllFallback = true
	): Promise<boolean> {
		const existingGroup = await this.findGroupByTitle(expectedTitle, tab.windowId!)

		if (existingGroup) {
			if (tab.groupId === existingGroup.id) {
				console.log(`[TabGroupService] Tab ${tabId} already in correct group`)
				if (this.consumeNewTabFlag(tabId) && tabGroupState.openTabNextToCurrent) {
					await this.repositionTabNextToOpener(tabId, tab, existingGroup.id)
				}
				// Return false — no group change occurred, so no re-sorting needed
				return false
			}

			console.log(
				`[TabGroupService] Moving tab ${tabId} to existing group ${existingGroup.id}`
			)
			await withTabEditRetry(() =>
				browser.tabs.group({
					tabIds: [tabId],
					groupId: existingGroup.id
				})
			)

			this.consumeNewTabFlag(tabId)
			if (tabGroupState.openTabNextToCurrent) {
				await this.repositionTabNextToOpener(tabId, tab, existingGroup.id)
			}

			// Update color if from custom rule
			if (customRule?.color && existingGroup.color !== customRule.color) {
				try {
					await withTabEditRetry(() =>
						browser.tabGroups.update(existingGroup.id, {
							color: customRule.color
						})
					)
				} catch (error) {
					console.warn(`[TabGroupService] Failed to update group color:`, error)
				}
			}

			return true
		}

		// Check minimum threshold before creating new group
		const tabCount = await this.countTabsForGroup(expectedTitle, tab.windowId!, customRule)
		const minimumTabs = this.getEffectiveMinimumTabs(customRule)

		console.log(
			`[TabGroupService] Tab count for "${expectedTitle}": ${tabCount}, minimum: ${minimumTabs}`
		)

		if (tabCount < minimumTabs) {
			console.log(`[TabGroupService] Not enough tabs to create group "${expectedTitle}"`)

			// A tab that can't form its own group is exactly what a catch-all rule is for
			if (allowCatchAllFallback) {
				const catchAll = await rulesService.findCatchAllRule(tab.url || "", tab.title)
				const catchAllTitle = catchAll ? catchAll.effectiveGroupName || catchAll.name : null

				if (catchAllTitle && catchAllTitle !== expectedTitle) {
					console.log(
						`[TabGroupService] Falling back to catch-all group "${catchAllTitle}"`
					)
					return await this.moveTabToTargetGroupNow(
						tabId,
						tab,
						catchAllTitle,
						catchAll,
						null,
						false
					)
				}
			}

			// Only pull the tab out of a group we built. A group another extension
			// owns must survive its tabs navigating around (#96).
			if (tab.groupId && tab.groupId !== -1 && (await this.isOwnGroupId(tab.groupId))) {
				await withTabEditRetry(() => browser.tabs.ungroup([tabId]))
			}

			return false
		}

		// Create new group
		console.log(`[TabGroupService] Creating new group "${expectedTitle}"`)

		const groupId = await withTabEditRetry(() => browser.tabs.group({ tabIds: [tabId] }))

		try {
			const updateOptions: Browser.tabGroups.UpdateProperties = {
				title: expectedTitle
			}

			if (customRule?.color) {
				updateOptions.color = customRule.color as Browser.tabGroups.Color
			} else {
				const savedColor = await getGroupColor(expectedTitle)
				if (savedColor) {
					updateOptions.color = savedColor as Browser.tabGroups.Color
				} else {
					updateOptions.color = (defaultColor ||
						getRandomTabGroupColor()) as Browser.tabGroups.Color
				}
			}

			await withTabEditRetry(() => browser.tabGroups.update(groupId, updateOptions))

			if (updateOptions.color) {
				await updateGroupColor(expectedTitle, updateOptions.color)
			}

			console.log(`[TabGroupService] Created group ${groupId} with title "${expectedTitle}"`)
		} catch (error) {
			console.error(`[TabGroupService] Failed to update group ${groupId} title:`, error)
		}

		// Group matching ungrouped tabs
		await this.groupMatchingUngroupedTabs(expectedTitle, tab.windowId!, customRule)

		return true
	}

	/**
	 * Groups any ungrouped tabs that match the given group criteria
	 */
	async groupMatchingUngroupedTabs(
		expectedTitle: string,
		windowId: number,
		customRule: MatchedRule | CustomRule | null
	): Promise<void> {
		try {
			const existingGroup = await this.findGroupByTitle(expectedTitle, windowId)
			if (!existingGroup) return

			const allTabs = await browser.tabs.query({ windowId })
			const tabsToGroup: number[] = []

			for (const otherTab of allTabs) {
				if (otherTab.pinned || (otherTab.groupId && otherTab.groupId !== -1)) {
					continue
				}

				// Skip blacklisted tabs
				const blacklisted = await rulesService.findBlacklistMatch(
					otherTab.url || "",
					otherTab.title
				)
				if (blacklisted) continue

				let shouldGroup = false
				if (customRule) {
					const isCatchAll = rulesService.isCatchAllRule(customRule)
					if (
						isCatchAll &&
						(await rulesService.findMatchingRule(otherTab.url || "", otherTab.title))
					) {
						continue
					}
					const matchingRule = isCatchAll
						? await rulesService.findCatchAllRule(otherTab.url || "", otherTab.title)
						: await rulesService.findMatchingRule(otherTab.url || "", otherTab.title)
					const matchGroupName = matchingRule
						? matchingRule.effectiveGroupName || matchingRule.name
						: null
					shouldGroup = !!matchingRule && matchGroupName === expectedTitle
				} else {
					const includeSubDomain = tabGroupState.groupByMode === "subdomain"
					const domain = extractDomain(otherTab.url || "", includeSubDomain)
					const displayName = getDomainDisplayName(domain || "")
					shouldGroup = displayName === expectedTitle
				}

				if (shouldGroup && otherTab.id) {
					tabsToGroup.push(otherTab.id)
				}
			}

			if (tabsToGroup.length > 0) {
				await withTabEditRetry(() =>
					browser.tabs.group({
						tabIds: tabsToGroup as [number, ...number[]],
						groupId: existingGroup.id
					})
				)
				console.log(
					`[TabGroupService] Added ${tabsToGroup.length} tabs to group "${expectedTitle}"`
				)
			}
		} catch (error) {
			console.error(`[TabGroupService] Error grouping matching tabs:`, error)
		}
	}

	/**
	 * Finds an existing group by title
	 */
	async findGroupByTitle(
		title: string,
		windowId: number
	): Promise<Browser.tabGroups.TabGroup | null> {
		try {
			if (!browser.tabGroups) return null

			const groups = await browser.tabGroups.query({ windowId })
			return (
				groups.find(group => {
					if (group.title === title) return true
					if (tabGroupState.indexGroupTitles) {
						return stripIndexPrefix(group.title || "") === title
					}
					return false
				}) || null
			)
		} catch (error) {
			console.error(`[TabGroupService] Error finding group:`, error)
			return null
		}
	}

	/**
	 * Groups all tabs in the current window
	 */
	async groupAllTabs(): Promise<boolean> {
		if (!tabGroupState.autoGroupingEnabled) {
			return false
		}
		const windowId = await this.getCurrentWindowId()
		return this.runInWindowQueue(windowId, () => this.groupAllTabsInQueue(windowId))
	}

	/** Groups all tabs of one explicit window (used by window-scoped reactions). */
	async groupAllTabsForWindow(windowId: number): Promise<boolean> {
		if (!tabGroupState.autoGroupingEnabled) {
			return false
		}
		return this.runInWindowQueue(windowId, () => this.groupAllTabsInQueue(windowId))
	}

	private async groupAllTabsInQueue(windowId: number): Promise<boolean> {
		this.bulkOperationWindows.add(windowId)
		try {
			console.log(`[TabGroupService] Starting bulk grouping`)

			const tabs = await browser.tabs.query({ windowId })

			for (const tab of tabs) {
				if (tab.id) {
					// Skip extension pages but process all other tabs including empty URLs
					if (tab.url?.startsWith("chrome-extension://")) {
						continue
					}

					// Handle tabs with empty/undefined URLs as potential new tabs
					if (!tab.url || tab.url === "") {
						if (tabGroupState.groupNewTabs && tabGroupState.systemGroupEnabled) {
							await this.moveTabToTargetGroupNow(tab.id, tab, "System", null, "grey")
						}
						continue
					}

					await this.handleTabUpdateInQueue(tab.id, false, windowId)
					await new Promise(resolve => setTimeout(resolve, 10))
				}
			}

			console.log(`[TabGroupService] Bulk grouping completed`)
			await tabSortService.applySortingInQueue(windowId)
			return true
		} catch (error) {
			console.error(`[TabGroupService] Error during bulk grouping:`, error)
			return false
		} finally {
			this.bulkOperationWindows.delete(windowId)
		}
	}

	/**
	 * Manually groups all tabs (ignores auto-group setting but respects groupNewTabs)
	 */
	async groupAllTabsManually(): Promise<boolean> {
		const windowId = await this.getCurrentWindowId()
		return this.runInWindowQueue(windowId, () => this.groupAllTabsManuallyInQueue(windowId))
	}

	private async groupAllTabsManuallyInQueue(windowId: number): Promise<boolean> {
		this.bulkOperationWindows.add(windowId)
		try {
			console.log(`[TabGroupService] Starting manual bulk grouping`)

			const tabs = await browser.tabs.query({ currentWindow: true })

			for (const tab of tabs) {
				if (tab.id) {
					// Skip extension pages but process all other tabs including empty URLs
					if (tab.url?.startsWith("chrome-extension://")) {
						continue
					}

					// Handle tabs with empty/undefined URLs as potential new tabs
					if (!tab.url || tab.url === "") {
						if (tabGroupState.groupNewTabs && tabGroupState.systemGroupEnabled) {
							await this.moveTabToTargetGroupNow(tab.id, tab, "System", null, "grey")
						}
						continue
					}

					// For system URLs, respect the groupNewTabs setting
					const domain = extractDomain(tab.url, false)
					if (
						domain === "system" &&
						!(tabGroupState.groupNewTabs && tabGroupState.systemGroupEnabled)
					) {
						console.log(
							`[TabGroupService] Skipping system tab ${tab.id} - groupNewTabs disabled`
						)
						continue
					}

					await this.handleTabUpdateInQueue(tab.id, true, windowId)
					await new Promise(resolve => setTimeout(resolve, 10))
				}
			}

			console.log(`[TabGroupService] Manual bulk grouping completed`)
			await tabSortService.applySortingInQueue(windowId)
			return true
		} catch (error) {
			console.error(`[TabGroupService] Error during manual bulk grouping:`, error)
			return false
		} finally {
			this.bulkOperationWindows.delete(windowId)
		}
	}

	/**
	 * Ungroups all tabs in the current window
	 */
	async ungroupAllTabs(): Promise<boolean> {
		const windowId = await this.getCurrentWindowId()
		return this.runInWindowQueue(windowId, () => this.ungroupAllTabsInQueue(windowId))
	}

	private async ungroupAllTabsInQueue(windowId: number): Promise<boolean> {
		try {
			console.log(`[TabGroupService] Ungrouping all tabs`)
			const tabs = await browser.tabs.query({ windowId })
			const allGrouped = tabs.filter(tab => tab.groupId && tab.groupId !== -1)

			// "Ungroup All" is still the extension acting, so protected groups survive
			// it. Users can dissolve one from the browser's own right-click menu.
			const protectedGroupIds = await this.getProtectedGroupIds(windowId)
			const groupedTabs = allGrouped.filter(
				tab => !protectedGroupIds.has(tab.groupId as number)
			)

			if (groupedTabs.length > 0) {
				const tabIds = groupedTabs.map(tab => tab.id!).filter(id => id !== undefined)
				if (tabIds.length > 0) {
					await withTabEditRetry(() =>
						browser.tabs.ungroup(tabIds as [number, ...number[]])
					)
				}
				console.log(`[TabGroupService] Ungrouped ${groupedTabs.length} tabs`)
			}

			return true
		} catch (error) {
			console.error(`[TabGroupService] Error ungrouping tabs:`, error)
			return false
		}
	}

	/**
	 * Check if group should be ungrouped based on threshold
	 */
	async checkGroupThreshold(groupId: number): Promise<boolean> {
		try {
			if (!browser.tabGroups) return false

			const groups = await browser.tabGroups.query({})
			const group = groups.find(g => g.id === groupId)
			if (!group) return false

			const windowId = (group as { windowId?: number }).windowId
			if (typeof windowId === "number") {
				return await this.runInWindowQueue(windowId, () =>
					this.checkGroupThresholdInQueue(groupId)
				)
			}
			return await this.checkGroupThresholdInQueue(groupId)
		} catch (error) {
			console.error(`[TabGroupService] Error checking threshold:`, error)
			return false
		}
	}

	private async checkGroupThresholdInQueue(groupId: number): Promise<boolean> {
		try {
			if (!browser.tabGroups) return false

			const groups = await browser.tabGroups.query({})
			const group = groups.find(g => g.id === groupId)
			if (!group) return false

			let customRule: CustomRule | null = null
			const title = stripIndexPrefix(group.title || "")
			const customRules = rulesService.getCustomRules()
			for (const rule of Object.values(customRules)) {
				if (rule.enabled && rule.name === title) {
					customRule = rule
					break
				}
			}

			const minimumTabs = this.getEffectiveMinimumTabs(customRule)
			if (minimumTabs <= 1) return false

			if (this.isProtectedTitle(group.windowId, group.title)) {
				console.log(
					`[TabGroupService] Group "${group.title}" is protected, leaving it alone`
				)
				return false
			}

			const tabs = await browser.tabs.query({ groupId })

			// The sweep runs over every group in the window, including ones other
			// extensions or the user created — disbanding those is not ours to do.
			if (!(await this.isOwnGroup(group, tabs))) {
				console.log(
					`[TabGroupService] Group "${group.title}" was not created by us, skipping`
				)
				return false
			}

			const tabCount = tabs.filter(tab => !tab.pinned).length

			if (tabCount < minimumTabs) {
				console.log(`[TabGroupService] Group "${group.title}" below threshold, ungrouping`)
				const tabIds = tabs.map(tab => tab.id!).filter(id => id !== undefined)
				if (tabIds.length > 0) {
					await withTabEditRetry(() =>
						browser.tabs.ungroup(tabIds as [number, ...number[]])
					)
				}
				return true
			}

			return false
		} catch (error) {
			console.error(`[TabGroupService] Error checking threshold:`, error)
			return false
		}
	}

	/**
	 * Check all groups against threshold and disband those below minimum
	 */
	async checkAllGroupsThreshold(): Promise<void> {
		try {
			if (!browser.tabGroups) return

			const groups = await browser.tabGroups.query({
				windowId: browser.windows.WINDOW_ID_CURRENT
			})
			console.log(`[TabGroupService] Checking ${groups.length} groups against threshold`)
			if (groups.length === 0) return

			const groupWindowId = (groups[0] as { windowId?: number }).windowId
			const windowId =
				typeof groupWindowId === "number" ? groupWindowId : await this.getCurrentWindowId()
			await this.runInWindowQueue(windowId, async () => {
				for (const group of groups) {
					await this.checkGroupThresholdInQueue(group.id)
				}
			})
		} catch (error) {
			console.error(`[TabGroupService] Error checking all groups threshold:`, error)
		}
	}

	/**
	 * Ungroups all tabs from every System group (used when the System group or
	 * groupNewTabs is disabled). Covers all windows — turning the System group off
	 * should not leave one behind in a window that happens not to be focused.
	 */
	async ungroupSystemTabs(): Promise<boolean> {
		try {
			if (!browser.tabGroups) return false

			const groups = await browser.tabGroups.query({})
			const systemGroups = groups.filter(
				group => stripIndexPrefix(group.title || "") === "System"
			)

			if (systemGroups.length === 0) {
				console.log(`[TabGroupService] No System group found`)
				return true
			}

			for (const systemGroup of systemGroups) {
				const tabs = await browser.tabs.query({ groupId: systemGroup.id })
				const tabIds = tabs.map(tab => tab.id!).filter(id => id !== undefined)
				if (tabIds.length > 0) {
					await withTabEditRetry(() =>
						browser.tabs.ungroup(tabIds as [number, ...number[]])
					)
					console.log(
						`[TabGroupService] Ungrouped ${tabIds.length} tabs from System group`
					)
				}
			}

			return true
		} catch (error) {
			console.error(`[TabGroupService] Error ungrouping System tabs:`, error)
			return false
		}
	}

	/**
	 * Moves a tab to the correct group
	 */
	async moveTabToGroup(tabId: number): Promise<boolean> {
		// Something else (another extension, a browser feature) can keep pulling
		// the same tab out. Putting it back every time makes it blink in and out
		// of the group forever (#109), so after a few tries we let it be, and pick
		// it up again once it has been left alone for a minute.
		const now = Date.now()
		const recent = (this.refileTimes.get(tabId) ?? []).filter(t => now - t < REFILE_WINDOW_MS)

		if (recent.length >= MAX_REFILES) {
			// Every pull-out while we hold off keeps the minute running
			this.refileTimes.set(tabId, [...recent, now])
			console.warn(
				`[TabGroupService] Tab ${tabId} keeps being moved out of its group, leaving it`
			)
			return false
		}

		const refiled = await this.handleTabUpdate(tabId)
		if (refiled) {
			this.refileTimes.set(tabId, [...recent, now])
		}
		return refiled
	}

	/**
	 * Generates new random colors for all groups
	 */
	async generateNewColors(): Promise<boolean> {
		try {
			if (!browser.tabGroups) return false

			console.log(`[TabGroupService] Generating new colors`)

			const groups = await browser.tabGroups.query({})
			const customRules = rulesService.getCustomRules()
			const customRuleNames = new Set<string>()

			for (const rule of Object.values(customRules)) {
				if (rule.color && rule.name) {
					customRuleNames.add(rule.name)
				}
			}

			const colorMappingValue = await groupColorMapping.getValue()
			const newColorMapping = { ...colorMappingValue }

			for (const group of groups) {
				const title = stripIndexPrefix(group.title || "")
				if (
					customRuleNames.has(title) ||
					(customRuleNames.size > 0 && (await this.isVariableRuleGroup(group, title)))
				) {
					continue
				}

				const randomColor = getRandomTabGroupColor()

				try {
					await browser.tabGroups.update(group.id, {
						color: randomColor as Browser.tabGroups.Color
					})
					newColorMapping[group.title || ""] = randomColor
				} catch (error) {
					console.warn(`[TabGroupService] Failed to update color:`, error)
				}
			}

			await groupColorMapping.setValue(newColorMapping)
			console.log(`[TabGroupService] Finished generating colors`)
			return true
		} catch (error) {
			console.error(`[TabGroupService] Error generating colors:`, error)
			return false
		}
	}

	/**
	 * Whether a group belongs to a rule whose group title is produced from a
	 * captured value (e.g. `foo` from `{sub}.reddit.com`) rather than the rule
	 * name. Such a group keeps the rule's colour just like a named rule group.
	 */
	private async isVariableRuleGroup(
		group: Browser.tabGroups.TabGroup,
		title: string
	): Promise<boolean> {
		if (!title) return false
		try {
			const tabs = await browser.tabs.query({ groupId: group.id })
			for (const tab of Array.isArray(tabs) ? tabs : []) {
				const matched = await rulesService.findMatchingRule(tab.url || "", tab.title)
				const effective = matched
					? matched.effectiveGroupName || matched.name
					: await rulesService
							.findCatchAllRule(tab.url || "", tab.title)
							.then(rule => (rule ? rule.effectiveGroupName || rule.name : null))
				if (effective === title) return true
			}
		} catch (error) {
			console.warn(`[TabGroupService] Failed to inspect group "${title}":`, error)
		}
		return false
	}

	/**
	 * Toggles collapse state of all groups
	 */
	async toggleAllGroupsCollapse(): Promise<CollapseState> {
		try {
			if (!browser.tabGroups) return { isCollapsed: false }

			const groups = await browser.tabGroups.query({})
			if (groups.length === 0) return { isCollapsed: false }

			const [activeTab] = await browser.tabs.query({
				active: true,
				currentWindow: true
			})
			const activeTabGroupId = activeTab?.groupId !== -1 ? activeTab?.groupId : null

			// The active group is never collapsed: in Chrome the browser would move
			// its active tab out of the group. The direction is therefore decided by
			// the groups the action actually touches — counting the active group
			// would keep `hasExpanded` true and pin the toggle to "collapse" (ST-04).
			const nonActiveGroups = groups.filter(group => group.id !== activeTabGroupId)
			if (nonActiveGroups.length === 0) return { isCollapsed: false }

			const hasExpanded = nonActiveGroups.some(group => !group.collapsed)
			const newState = hasExpanded
			const groupsToUpdate = newState ? nonActiveGroups : groups

			for (const group of groupsToUpdate) {
				try {
					await browser.tabGroups.update(group.id, { collapsed: newState })
				} catch (error) {
					console.warn(`[TabGroupService] Failed to toggle group:`, error)
				}
			}

			return { isCollapsed: newState }
		} catch (error) {
			console.error(`[TabGroupService] Error toggling collapse:`, error)
			return { isCollapsed: false }
		}
	}

	/**
	 * Gets current collapse state
	 */
	async getGroupsCollapseState(): Promise<CollapseState> {
		try {
			if (!browser.tabGroups) return { isCollapsed: false }

			const groups = await browser.tabGroups.query({})
			if (groups.length === 0) return { isCollapsed: false }

			const [activeTab] = await browser.tabs.query({
				active: true,
				currentWindow: true
			})
			const activeTabGroupId = activeTab?.groupId !== -1 ? activeTab?.groupId : null

			const nonActiveGroups = groups.filter(group => group.id !== activeTabGroupId)
			if (nonActiveGroups.length === 0) return { isCollapsed: false }

			const allCollapsed = nonActiveGroups.every(group => group.collapsed)
			return { isCollapsed: allCollapsed }
		} catch (error) {
			console.error(`[TabGroupService] Error getting collapse state:`, error)
			return { isCollapsed: false }
		}
	}

	/**
	 * Records a group's current colour under its title.
	 *
	 * The colour mapping is what a group is rebuilt from, so a colour the user
	 * picked by hand has to land there too — otherwise the next rebuild or
	 * startup restore silently reverts it to whatever we last chose (#102).
	 */
	async rememberGroupColor(group: Browser.tabGroups.TabGroup): Promise<boolean> {
		try {
			const title = stripIndexPrefix(group.title || "")
			if (!title) return false

			// The mapping doubles as our ownership ledger — writing a foreign group
			// into it would make us start managing someone else's group (#96).
			const tabsInGroup = await browser.tabs.query({ groupId: group.id })
			if (!(await this.isOwnGroup(group, tabsInGroup))) return false

			if ((await getGroupColor(title)) === group.color) return false

			await updateGroupColor(title, group.color as TabGroupColor)
			console.log(`[TabGroupService] Remembered color "${group.color}" for "${title}"`)
			return true
		} catch (error) {
			console.warn(`[TabGroupService] Failed to remember group color:`, error)
			return false
		}
	}

	/**
	 * Restores saved colors
	 */
	async restoreSavedColors(): Promise<boolean> {
		try {
			if (!browser.tabGroups) return false

			const groups = await browser.tabGroups.query({})
			const colorMappingValue = await groupColorMapping.getValue()
			let restoredCount = 0

			for (const group of groups) {
				const savedColor = colorMappingValue[stripIndexPrefix(group.title || "")]
				if (savedColor && savedColor !== group.color) {
					try {
						await browser.tabGroups.update(group.id, {
							color: savedColor as Browser.tabGroups.Color
						})
						restoredCount++
					} catch (error) {
						console.warn(`[TabGroupService] Failed to restore color:`, error)
					}
				}
			}

			console.log(`[TabGroupService] Restored colors for ${restoredCount} groups`)
			return true
		} catch (error) {
			console.error(`[TabGroupService] Error restoring colors:`, error)
			return false
		}
	}

	/**
	 * Collapses all groups in one window, or in every window when none is given.
	 */
	async collapseAllGroups(windowId?: number): Promise<boolean> {
		try {
			if (!browser.tabGroups) return false

			const groups = await browser.tabGroups.query(windowId === undefined ? {} : { windowId })
			const [activeTab] = await browser.tabs.query(
				windowId === undefined
					? { active: true, currentWindow: true }
					: { active: true, windowId }
			)
			const activeTabGroupId = activeTab?.groupId !== -1 ? activeTab?.groupId : null

			for (const group of groups) {
				if (group.id === activeTabGroupId) continue

				try {
					await browser.tabGroups.update(group.id, { collapsed: true })
				} catch (error) {
					console.warn(`[TabGroupService] Failed to collapse group:`, error)
				}
			}

			return true
		} catch (error) {
			console.error(`[TabGroupService] Error collapsing groups:`, error)
			return false
		}
	}

	/**
	 * Expands all groups
	 */
	async expandAllGroups(): Promise<boolean> {
		try {
			if (!browser.tabGroups) return false

			const groups = await browser.tabGroups.query({})

			for (const group of groups) {
				try {
					await browser.tabGroups.update(group.id, { collapsed: false })
				} catch (error) {
					console.warn(`[TabGroupService] Failed to expand group:`, error)
				}
			}

			return true
		} catch (error) {
			console.error(`[TabGroupService] Error expanding groups:`, error)
			return false
		}
	}

	/**
	 * Repositions a tab directly after its opener tab within the same group.
	 * Only acts when the tab has an openerTabId and the opener is in the same group.
	 * Fails silently since positioning is a best-effort enhancement.
	 */
	private async repositionTabNextToOpener(
		tabId: number,
		tab: { openerTabId?: number },
		groupId: number
	): Promise<void> {
		if (!tab.openerTabId) return

		try {
			const openerTab = await browser.tabs.get(tab.openerTabId)
			if (openerTab.groupId !== groupId) return
			if (typeof openerTab.index !== "number") return

			await withTabEditRetry(() => browser.tabs.move(tabId, { index: openerTab.index + 1 }))
		} catch {
			// Best-effort — opener may have been closed
		}
	}

	/**
	 * Helper to update a tab group with retry logic using exponential backoff.
	 * Chrome throws "Tabs cannot be edited right now" during tab transitions.
	 */
	private async updateTabGroupWithRetry(
		groupId: number,
		updateProperties: { collapsed?: boolean; title?: string; color?: TabGroupColor }
	): Promise<boolean> {
		try {
			await withTabEditRetry(() => browser.tabGroups.update(groupId, updateProperties))
			return true
		} catch {
			return false
		}
	}

	/**
	 * Collapse all groups except the one containing the active tab.
	 * Used by auto-collapse feature.
	 *
	 * Note: We query for the current active tab fresh instead of using the
	 * tab ID from the event, because browser.tabs.get() can return stale
	 * groupId data immediately after tab activation.
	 */
	async collapseOtherGroups(activeTabId: number): Promise<void> {
		try {
			if (!browser.tabGroups) return

			// Get the window from the original tab ID
			const targetTab = await browser.tabs.get(activeTabId)
			const windowId = targetTab.windowId

			// Query for the CURRENT active tab in this window to get fresh state
			// This is more reliable than using browser.tabs.get(tabId) which can
			// return stale groupId data immediately after tab activation
			const activeTabs = await browser.tabs.query({ active: true, windowId })
			const currentActiveTab = activeTabs[0]

			if (!currentActiveTab) {
				console.warn("[TabGroupService] No active tab found in window")
				return
			}

			const activeGroupId = currentActiveTab.groupId

			// Tab not in a group - collapse all groups of this window
			if (!activeGroupId || activeGroupId === -1) {
				await this.collapseAllGroups(windowId)
				return
			}

			const groups = await browser.tabGroups.query({ windowId })

			for (const group of groups) {
				if (group.id !== activeGroupId && !group.collapsed) {
					await this.updateTabGroupWithRetry(group.id, { collapsed: true })
				}
			}

			// Expand the active group if collapsed
			const activeGroup = groups.find(g => g.id === activeGroupId)
			if (activeGroup?.collapsed) {
				await this.updateTabGroupWithRetry(activeGroup.id, { collapsed: false })
			}
		} catch (error) {
			console.error(`[TabGroupService] Error in collapseOtherGroups:`, error)
		}
	}
}

export const tabGroupService = new TabGroupServiceSimplified()
