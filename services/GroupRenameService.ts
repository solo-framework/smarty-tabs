/**
 * Keeps a protected group protected when the user renames it (UI-06, UI-08).
 *
 * The protected list holds names, and a name is how every part of the extension
 * recognises a group: `isProtectedTitle` compares it, the `stripIndexPrefix`
 * sites compare it, `FirstRunService` seeds it. A browser rename therefore used
 * to end the protection, because the list kept the old name.
 *
 * `tabGroups.onUpdated` carries the new title but not the old one, so the
 * previous title is remembered per group id in session storage. Group ids live
 * as long as the browser session and so does `storage.session`: the ledger
 * survives the service worker stopping — the common case, since it idles out
 * after about half a minute — without outliving the ids it names.
 *
 * The browser updates a group's title on every keystroke while the user edits
 * it. That means a rename is a burst of events: intermediate names, a cleared
 * field, sometimes a temporary "System". Events are processed in arrival order
 * through one queue. A title that cannot carry protection (empty or "System")
 * never overwrites the previous title in the ledger while the group exists:
 * the protected entry keeps the last meaningful name until the user types a
 * usable one, however long the field stays empty. Otherwise clearing a field
 * would drop the entry and the group could never regain protection.
 */

import {
	isReservedProtectedGroupName,
	normalizeProtectedGroupName,
	protectedNameKey
} from "../utils/ProtectedGroupName"
import { groupTitleById } from "../utils/storage"
import { settings, tabGroupState } from "./Settings"

type GroupSummary = Pick<Browser.tabGroups.TabGroup, "id" | "title">

export class GroupRenameService {
	/** Group id → the last meaningful title we saw on it. Mirrors the session item. */
	private readonly titles = new Map<number, string>()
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
			if (this.shouldKeepPreviousTitle(previous, title)) continue

			this.titles.set(group.id, title)
			if (previous !== undefined && previous !== title) {
				await this.follow(previous, title, group.id)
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
		if (this.titles.get(group.id) === title) return
		this.titles.set(group.id, title)
		await this.persist()
	}

	/**
	 * Follows a title change on one group, and updates the protected list when
	 * that group was protected under its old name.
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
		if (previous === title) return false

		// While the user clears the field or passes through "System", keep the
		// previous title and the protected entry intact. There is no timeout: a
		// paused edit must not lose protection either.
		if (this.shouldKeepPreviousTitle(previous, title)) return false

		this.titles.set(group.id, title)
		await this.persist()

		// A group nobody has seen before has no old name to move.
		if (previous === undefined) return false
		return await this.follow(previous, title, group.id)
	}

	/**
	 * Drops a group id from the ledger. Ids are reused after a browser restart,
	 * so a removed group must not keep answering for its successor.
	 */
	forget(groupId: number): Promise<void> {
		return this.enqueue(() => this.forgetNow(groupId))
	}

	private async forgetNow(groupId: number): Promise<void> {
		await this.load()
		if (!this.titles.delete(groupId)) return
		await this.persist()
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
		groupId: number
	): Promise<boolean> {
		const previousKey = protectedNameKey(previousTitle)
		if (!previousKey) return false

		const stored = tabGroupState.protectedGroupTitles.find(
			entry => protectedNameKey(entry) === previousKey
		)
		if (stored === undefined) return false

		const nextName = normalizeProtectedGroupName(nextTitle)
		const nextKey = protectedNameKey(nextName)

		// The extension's own numbering and a change of case both keep the key;
		// only the spelling of the entry can change.
		if (previousKey === nextKey) {
			if (nextName === stored) return false
			await settings.renameProtected(stored, nextName)
			return true
		}

		// Another group still answers to the old name. Taking the entry away would
		// quietly hand that group back to auto-grouping, so it stays and the
		// renamed group gets an entry of its own.
		if (await this.isCarriedByAnotherGroup(previousKey, groupId)) {
			if (!nextName || isReservedProtectedGroupName(nextName)) return false
			const alreadyListed = tabGroupState.protectedGroupTitles.some(
				entry => protectedNameKey(entry) === nextKey
			)
			if (alreadyListed) return false
			await settings.protect(nextName)
			return true
		}

		await settings.renameProtected(stored, nextTitle)
		return true
	}

	private async isCarriedByAnotherGroup(key: string, groupId: number): Promise<boolean> {
		if (!browser.tabGroups) return true
		try {
			const groups = await browser.tabGroups.query({})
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
			for (const [id, title] of Object.entries(stored || {})) {
				const groupId = Number(id)
				if (Number.isInteger(groupId) && typeof title === "string") {
					this.titles.set(groupId, title)
				}
			}
		} catch (error) {
			// Firefox MV2 has no storage.session. The ledger then lives as long as
			// this background page, which is also the whole browser session there.
			console.warn("[GroupRenameService] Session ledger unavailable:", error)
		}
	}

	private async persist(): Promise<void> {
		const stored: Record<string, string> = {}
		for (const [id, title] of this.titles) stored[String(id)] = title
		try {
			await groupTitleById.setValue(stored)
		} catch (error) {
			console.warn("[GroupRenameService] Could not save the session ledger:", error)
		}
	}
}

export const groupRenameService = new GroupRenameService()
