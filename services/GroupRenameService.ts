/**
 * Keeps a protected group protected when the user renames it, and stops
 * protecting a group that leaves its window or disappears (UI-06, UI-08,
 * UI-10).
 *
 * The protected list holds names per window, and a name is how every part of
 * the extension recognises a group. `tabGroups.onUpdated` carries the new title
 * but not the old one, so the previous title and window are remembered per
 * group id in session storage. Group ids live as long as the browser session
 * and so does `storage.session`: the ledger survives the service worker
 * stopping without outliving the ids it names.
 *
 * The browser updates a group's title on every keystroke while the user edits
 * it. A rename is therefore a burst of events; events are processed in arrival
 * order through one queue. A title that cannot carry protection (empty or
 * "System") never overwrites the previous title in the ledger while the group
 * exists: the protected entry keeps the last meaningful name until the user
 * types a usable one, however long the field stays empty.
 */

import type { Browser } from "wxt/browser"
import type { GroupTitleLedgerEntry } from "../types"
import {
	isReservedProtectedGroupName,
	normalizeProtectedGroupName,
	protectedNameKey
} from "../utils/ProtectedGroupName"
import { groupTitleById } from "../utils/storage"
import { protectedGroupService } from "./ProtectedGroupService"

type GroupSummary = Pick<Browser.tabGroups.TabGroup, "id" | "title" | "windowId">

export class GroupRenameService {
	/** Group id → the last meaningful title and window we saw on it. */
	private readonly titles = new Map<number, GroupTitleLedgerEntry>()
	private loaded = false
	/** Serializes events: rapid title updates must not race the ledger or list. */
	private queue: Promise<void> = Promise.resolve()

	private enqueue<T>(task: () => Promise<T>): Promise<T> {
		const result = this.queue.then(task, task)
		this.queue = result.then(
			() => undefined,
			() => undefined
		)
		return result
	}

	/**
	 * Records the current titles and follows every rename that happened while no
	 * listener was alive. A service worker that was asleep through a rename wakes
	 * to a browser where the group already has its new title; the session ledger
	 * still has the old one, and this comparison is the only chance to see it.
	 */
	seed(): Promise<void> {
		return this.enqueue(() => this.seedNow())
	}

	private async seedNow(): Promise<void> {
		if (!browser.tabGroups) return
		await this.load()

		let groups: Browser.tabGroups.TabGroup[]
		try {
			groups = await browser.tabGroups.query({})
		} catch (error) {
			console.warn("[GroupRenameService] Could not read the group list:", error)
			return
		}

		const alive = new Set<number>()
		for (const group of groups) {
			alive.add(group.id)
			const previous = this.titles.get(group.id)
			const title = group.title || ""

			if (previous?.windowId !== undefined && previous.windowId !== group.windowId) {
				await protectedGroupService.handleGroupMoved(
					previous.windowId,
					group.windowId,
					previous.title,
					group.id
				)
				const kept = this.shouldKeepPreviousTitle(previous.title, title)
					? previous.title
					: title
				this.titles.set(group.id, { title: kept, windowId: group.windowId })
				continue
			}

			if (this.shouldKeepPreviousTitle(previous?.title, title)) {
				if (previous && previous.windowId === undefined) {
					this.titles.set(group.id, { ...previous, windowId: group.windowId })
				}
				continue
			}

			this.titles.set(group.id, { title, windowId: group.windowId })
			if (previous?.title !== undefined && previous.title !== title) {
				await this.follow(previous.title, title, group.id, group.windowId)
			}
		}

		for (const id of [...this.titles.keys()]) {
			if (!alive.has(id)) this.titles.delete(id)
		}

		await this.persist()
	}

	/** Records a group's title without asking anything about the list. */
	remember(group: GroupSummary): Promise<void> {
		return this.enqueue(() => this.rememberNow(group))
	}

	private async rememberNow(group: GroupSummary): Promise<void> {
		await this.load()
		const title = group.title || ""
		const previous = this.titles.get(group.id)
		if (previous?.title === title && previous?.windowId === group.windowId) return
		this.titles.set(group.id, { title, windowId: group.windowId })
		await this.persist()
	}

	/**
	 * Follows a title change on one group, and updates this window's protected
	 * list when that group was protected under its old name.
	 *
	 * @returns whether the protected list changed
	 */
	handleUpdated(group: GroupSummary): Promise<boolean> {
		return this.enqueue(() => this.handleUpdatedNow(group))
	}

	private async handleUpdatedNow(group: GroupSummary): Promise<boolean> {
		await this.load()
		const title = group.title || ""
		const previous = this.titles.get(group.id)

		// A different window means the group moved, not a rename: the old window
		// loses the protection, the new one gets none (UI-10 Q10).
		if (previous?.windowId !== undefined && previous.windowId !== group.windowId) {
			return await this.handleMovedNow(group)
		}

		if (previous?.title === title && previous?.windowId === group.windowId) return false

		// While the user clears the field or passes through "System", keep the
		// previous title and the protected entry intact.
		if (this.shouldKeepPreviousTitle(previous?.title, title)) {
			if (previous && previous.windowId === undefined) {
				this.titles.set(group.id, { ...previous, windowId: group.windowId })
				await this.persist()
			}
			return false
		}

		this.titles.set(group.id, { title, windowId: group.windowId })
		await this.persist()

		// A group nobody has seen before has no old name to move.
		if (previous === undefined) return false
		return await this.follow(previous.title, title, group.id, group.windowId)
	}

	/**
	 * Follows a group moving between windows (Firefox reports `tabGroups.onMoved`
	 * with the same id and the new window). Protection stays with the old window
	 * and is removed there once no group with the same name remains.
	 *
	 * @returns whether the protected list changed
	 */
	handleMoved(group: GroupSummary): Promise<boolean> {
		return this.enqueue(() => this.handleMovedNow(group))
	}

	private async handleMovedNow(group: GroupSummary): Promise<boolean> {
		await this.load()
		const title = group.title || ""
		const previous = this.titles.get(group.id)

		if (previous?.windowId === undefined || previous.windowId === group.windowId) {
			if (previous?.title === title && previous?.windowId === group.windowId) return false
			// Same-window reordering, or a group not seen before: just remember it.
			const kept = this.shouldKeepPreviousTitle(previous?.title, title)
				? (previous?.title ?? title)
				: title
			this.titles.set(group.id, { title: kept, windowId: group.windowId })
			await this.persist()
			return false
		}

		const oldWindowId = previous.windowId
		const effectiveTitle = this.shouldKeepPreviousTitle(previous.title, title)
			? previous.title
			: title || previous.title

		const changed = await protectedGroupService.handleGroupMoved(
			oldWindowId,
			group.windowId,
			effectiveTitle,
			group.id
		)
		this.titles.set(group.id, { title: effectiveTitle, windowId: group.windowId })
		await this.persist()
		return changed
	}

	/**
	 * A group disappeared (last tab closed, all tabs ungrouped, window closed).
	 * Remove its window's protected entry unless another live group there still
	 * carries the same name, then forget the ledger record. Ids are reused after
	 * a browser restart, so a removed group must not keep answering for its
	 * successor.
	 */
	handleRemoved(group: GroupSummary): Promise<boolean> {
		return this.enqueue(() => this.handleRemovedNow(group))
	}

	private async handleRemovedNow(group: GroupSummary): Promise<boolean> {
		await this.load()
		const previous = this.titles.get(group.id)
		const current = group.title || ""
		const windowId = group.windowId ?? previous?.windowId
		const title =
			previous && this.shouldKeepPreviousTitle(previous.title, current)
				? previous.title
				: current || previous?.title || ""

		let changed = false
		if (typeof windowId === "number" && title) {
			changed = await protectedGroupService.removeIfNoLiveGroup(windowId, title, group.id, {
				preserveIfWindowGone: true
			})
		}

		if (this.titles.delete(group.id)) {
			await this.persist()
		}
		return changed
	}

	/** Whether the current title cannot replace a meaningful previous one. */
	private shouldKeepPreviousTitle(previous: string | undefined, title: string): boolean {
		if (previous === undefined || !protectedNameKey(previous)) return false
		return this.isTerminalTitle(title)
	}

	/** Empty and "System" are the titles that cannot carry protection. */
	private isTerminalTitle(title: string): boolean {
		const name = normalizeProtectedGroupName(title)
		return !name || isReservedProtectedGroupName(name)
	}

	private async follow(
		previousTitle: string,
		nextTitle: string,
		groupId: number,
		windowId: number
	): Promise<boolean> {
		const previousKey = protectedNameKey(previousTitle)
		if (!previousKey) return false

		const stored = protectedGroupService.findEntry(windowId, previousTitle)
		if (stored === undefined) return false

		const nextName = normalizeProtectedGroupName(nextTitle)
		const nextKey = protectedNameKey(nextName)

		// The extension's own numbering and a change of case both keep the key;
		// only the spelling of the entry can change.
		if (previousKey === nextKey) {
			if (nextName === stored) return false
			return await protectedGroupService.renameProtected(windowId, stored, nextName)
		}

		// Another group in the same window still answers to the old name. Taking
		// the entry away would quietly hand that group back to auto-grouping, so
		// it stays and the renamed group gets an entry of its own.
		if (await this.isCarriedByAnotherGroup(windowId, previousKey, groupId)) {
			if (!nextName || isReservedProtectedGroupName(nextName)) return false
			if (protectedGroupService.findEntry(windowId, nextName) !== undefined) return false
			await protectedGroupService.protect(windowId, nextName)
			return true
		}

		return await protectedGroupService.renameProtected(windowId, stored, nextTitle)
	}

	private async isCarriedByAnotherGroup(
		windowId: number,
		key: string,
		groupId: number
	): Promise<boolean> {
		if (!browser.tabGroups) return true
		try {
			const groups = await browser.tabGroups.query({ windowId })
			return groups.some(
				group => group.id !== groupId && protectedNameKey(group.title || "") === key
			)
		} catch (error) {
			// Keeping a spare entry is recoverable; losing protection is not.
			console.warn("[GroupRenameService] Could not check the other groups:", error)
			return true
		}
	}

	private async load(): Promise<void> {
		if (this.loaded) return
		this.loaded = true
		try {
			const stored = await groupTitleById.getValue()
			for (const [id, entry] of Object.entries(stored || {})) {
				const groupId = Number(id)
				if (!Number.isInteger(groupId)) continue
				if (typeof entry === "string") {
					this.titles.set(groupId, { title: entry })
				} else if (entry && typeof entry.title === "string") {
					this.titles.set(groupId, {
						title: entry.title,
						...(typeof entry.windowId === "number" ? { windowId: entry.windowId } : {})
					})
				}
			}
		} catch (error) {
			// Firefox MV2 has no storage.session. The ledger then lives as long as
			// this background page, which is also the whole browser session there.
			console.warn("[GroupRenameService] Session ledger unavailable:", error)
		}
	}

	private async persist(): Promise<void> {
		const stored: Record<string, GroupTitleLedgerEntry> = {}
		for (const [id, entry] of this.titles) stored[String(id)] = entry
		try {
			await groupTitleById.setValue(stored)
		} catch (error) {
			console.warn("[GroupRenameService] Could not save the session ledger:", error)
		}
	}
}

export const groupRenameService = new GroupRenameService()
