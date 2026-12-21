/**
 * Protected groups, per window (UI-10).
 *
 * A protection is a name in one window's list. This module owns those lists:
 * reading and writing storage, migrating the old global list, matching saved
 * lists to windows after a browser restart, and dropping an entry when the last
 * live group carrying its name disappears from its window. The settings module
 * does not know about protected groups any more.
 *
 * Window ids are only meaningful within one browser session. The stored map is
 * therefore reconciled against the live windows and groups on every start:
 * entries of a restored window are kept for the groups that actually came
 * back, and saved lists from a previous session are moved to the matching
 * restored window; anything without a live group is dropped.
 */

import type { Browser } from "wxt/browser"
import type { ProtectedGroupSnapshots, ProtectedGroupsByWindow } from "../types"
import {
	isReservedProtectedGroupName,
	normalizeProtectedGroupName,
	protectedNameKey
} from "../utils/ProtectedGroupName"
import {
	legacyProtectedGroupTitles,
	protectedGroupSnapshots,
	protectedGroupsByWindow
} from "../utils/storage"

type RemovalReaction = (windowId: number) => Promise<void>

type TabGroupsApi = typeof browser.tabGroups | undefined

function asWindowId(value: string | number): number | null {
	const id = typeof value === "number" ? value : Number(value)
	return Number.isInteger(id) ? id : null
}

function sanitizeTitles(titles: unknown): string[] {
	if (!Array.isArray(titles)) return []
	const result: string[] = []
	const seen = new Set<string>()
	for (const raw of titles) {
		if (typeof raw !== "string") continue
		const name = normalizeProtectedGroupName(raw)
		const key = protectedNameKey(name)
		if (!name || !key || seen.has(key)) continue
		seen.add(key)
		result.push(name)
	}
	return result
}

function parseStored(record: unknown): Map<number, string[]> {
	const lists = new Map<number, string[]>()
	if (!record || typeof record !== "object" || Array.isArray(record)) return lists

	for (const [key, value] of Object.entries(record as Record<string, unknown>)) {
		const windowId = asWindowId(key)
		if (windowId === null) continue
		const titles = sanitizeTitles(value)
		if (titles.length > 0) lists.set(windowId, titles)
	}
	return lists
}

function parseSnapshots(record: unknown): ProtectedGroupSnapshots {
	if (!Array.isArray(record)) return []
	const snapshots: ProtectedGroupSnapshots = []
	for (const value of record) {
		const titles = sanitizeTitles(value)
		if (titles.length > 0) snapshots.push(titles)
	}
	return snapshots
}

function toStored(lists: Map<number, string[]>): ProtectedGroupsByWindow {
	const record: ProtectedGroupsByWindow = {}
	for (const [windowId, titles] of lists) {
		if (titles.length > 0) record[String(windowId)] = [...titles]
	}
	return record
}

class ProtectedGroupService {
	/** window id → protected names, in the order the user added them */
	private lists = new Map<number, string[]>()
	/** Closed-window snapshots from earlier browser sessions, until claimed */
	private snapshots: ProtectedGroupSnapshots = []
	private loaded = false
	private queue: Promise<void> = Promise.resolve()
	private removalReaction: RemovalReaction | null = null

	private enqueue<T>(task: () => Promise<T>): Promise<T> {
		const result = this.queue.then(task, task)
		this.queue = result.then(
			() => undefined,
			() => undefined
		)
		return result
	}

	/** Wired by the background; the popup and sidebar never run reactions. */
	registerRemovalReaction(runner: RemovalReaction | null): void {
		this.removalReaction = runner
	}

	/**
	 * Loads the per-window lists, performs the one-time migration from the old
	 * global key, and reconciles saved lists with the live windows and groups.
	 *
	 * On a fresh browser session, every saved list from the previous session is
	 * treated as a snapshot: slices matching live windows are assigned to them
	 * and the rest stays in the snapshot pool for a window restored later (for
	 * example by a session manager), independently of old window ids. On a
	 * service-worker wake within the same session, closed-window snapshots are
	 * kept in place.
	 */
	initialize(options: { freshBrowserSession?: boolean } = {}): Promise<void> {
		return this.enqueue(async () => {
			const stored = await this.readStored()
			const storedSnapshots = await this.readSnapshots()
			const fresh = options.freshBrowserSession ?? true

			if (fresh) {
				// Old window ids may now name different windows. Keep every saved
				// list as a snapshot and rebuild only what matches live groups.
				this.snapshots = [
					...storedSnapshots,
					...[...stored.values()].map(titles => [...titles])
				]
				this.lists = new Map()
				await this.reconcileWithLiveWindows()
			} else {
				this.lists = stored
				this.snapshots = storedSnapshots
				await this.reconcileLiveWindowsOnly()
			}

			const legacy = await this.readLegacy()
			if (legacy.length > 0) {
				await this.migrateLegacy(legacy)
				await this.clearLegacy()
			}

			await this.persist()
			this.loaded = true
		})
	}

	/** True once the service has loaded or was seeded by tests. */
	isReady(): boolean {
		return this.loaded
	}

	/**
	 * Seeds the cache without touching storage or running reactions, like
	 * `settings.adopt`. Used by tests and by the first-run seeding.
	 */
	adopt(
		record: ProtectedGroupsByWindow | Record<number, string[]>,
		snapshots: ProtectedGroupSnapshots = []
	): void {
		this.lists = parseStored(record)
		this.snapshots = parseSnapshots(snapshots)
		this.loaded = true
	}

	/** Replaces the stored lists wholesale (first-run seeding). */
	async replaceAll(record: ProtectedGroupsByWindow): Promise<void> {
		await this.enqueue(async () => {
			this.lists = parseStored(record)
			this.loaded = true
			await this.persist()
		})
	}

	/** Titles currently protected in one window. */
	getTitles(windowId: number): string[] {
		return [...(this.lists.get(windowId) ?? [])]
	}

	/** Key of every protected name in one window. */
	private keysOf(windowId: number): Set<string> {
		return new Set((this.lists.get(windowId) ?? []).map(entry => protectedNameKey(entry)))
	}

	/** Fast path used before any browser query on tab events. */
	hasProtectedTitles(windowId: number): boolean {
		return (this.lists.get(windowId)?.length ?? 0) > 0
	}

	/** Whether a title is protected in this window, ignoring case/prefix. */
	isProtectedTitle(windowId: number, title: string | undefined): boolean {
		if (!title) return false
		const key = protectedNameKey(title)
		if (!key) return false
		return this.keysOf(windowId).has(key)
	}

	/** The stored spelling of a protected name in this window, if any. */
	findEntry(windowId: number, title: string): string | undefined {
		const key = protectedNameKey(title)
		if (!key) return undefined
		return this.lists.get(windowId)?.find(entry => protectedNameKey(entry) === key)
	}

	/** Adds a name to this window's list without triggering a tab refile. */
	async protect(windowId: number, title: string): Promise<string[]> {
		await this.enqueue(async () => {
			const normalized = normalizeProtectedGroupName(title)
			const key = protectedNameKey(normalized)
			if (!normalized || !key) return

			const current = this.lists.get(windowId) ?? []
			if (current.some(entry => protectedNameKey(entry) === key)) return

			this.lists.set(windowId, [...current, normalized])
			await this.persist()
		})
		return this.getTitles(windowId)
	}

	/**
	 * Removes every spelling of a name from this window's list.
	 *
	 * `refile` is true only for the explicit cross in the settings screen;
	 * automatic removals and rollbacks leave the strip alone.
	 */
	async unprotect(
		windowId: number,
		title: string,
		options: { refile?: boolean } = {}
	): Promise<string[]> {
		let changed = false
		await this.enqueue(async () => {
			const key = protectedNameKey(title)
			if (!key) return

			const current = this.lists.get(windowId) ?? []
			const remaining = current.filter(entry => protectedNameKey(entry) !== key)
			if (remaining.length === current.length) return

			if (remaining.length > 0) {
				this.lists.set(windowId, remaining)
			} else {
				this.lists.delete(windowId)
			}
			await this.persist()
			changed = true
		})

		if (changed && options.refile && this.removalReaction) {
			await this.removalReaction(windowId)
		}
		return this.getTitles(windowId)
	}

	/**
	 * Moves a protected name to a new one after the browser renamed the group
	 * in the same window. Keeps the entry's position and never triggers a refile.
	 */
	async renameProtected(windowId: number, from: string, to: string): Promise<boolean> {
		return this.enqueue(async () => {
			const fromKey = protectedNameKey(from)
			if (!fromKey) return false

			const current = this.lists.get(windowId) ?? []
			const first = current.findIndex(entry => protectedNameKey(entry) === fromKey)
			if (first === -1) return false

			const name = normalizeProtectedGroupName(to)
			const usable = Boolean(name) && !isReservedProtectedGroupName(name)
			const titles = current.filter(entry => protectedNameKey(entry) !== fromKey)
			const insertAt = Math.min(first, titles.length)
			if (
				usable &&
				!titles.some(entry => protectedNameKey(entry) === protectedNameKey(name))
			) {
				titles.splice(insertAt, 0, name)
			}

			const changed =
				titles.length !== current.length ||
				titles.some((entry, index) => entry !== current[index])
			if (!changed) return false

			if (titles.length > 0) {
				this.lists.set(windowId, titles)
			} else {
				this.lists.delete(windowId)
			}
			await this.persist()
			return true
		})
	}

	/**
	 * Removes the entry for a group that has disappeared from its window, unless
	 * another live group in that window still carries the same name. With
	 * `preserveIfWindowGone`, a group that vanished together with its closing
	 * window keeps the window's saved snapshot (UI-10 Q1).
	 */
	async removeIfNoLiveGroup(
		windowId: number,
		title: string,
		excludeGroupId?: number,
		options: { preserveIfWindowGone?: boolean } = {}
	): Promise<boolean> {
		const key = protectedNameKey(title)
		if (!key) return false
		if (!this.keysOf(windowId).has(key)) return false
		if (options.preserveIfWindowGone && !(await this.isWindowLive(windowId))) {
			return false
		}

		if (!(await this.isCarriedByAnotherGroup(windowId, key, excludeGroupId))) {
			return await this.unprotectIfStillThere(windowId, key)
		}
		return false
	}

	private async isWindowLive(windowId: number): Promise<boolean> {
		const windowsApi = (browser as unknown as { windows?: typeof browser.windows }).windows
		if (!windowsApi?.getAll) return true
		try {
			const windows = await windowsApi.getAll()
			return windows.some(window => window.id === windowId)
		} catch (error) {
			console.warn("[ProtectedGroupService] Could not list windows:", error)
			return true
		}
	}

	private async isCarriedByAnotherGroup(
		windowId: number,
		key: string,
		excludeGroupId?: number
	): Promise<boolean> {
		const api = (browser as unknown as { tabGroups?: TabGroupsApi }).tabGroups
		if (!api) return true
		try {
			const groups = await api.query({ windowId })
			return groups.some(
				group => group.id !== excludeGroupId && protectedNameKey(group.title || "") === key
			)
		} catch (error) {
			// Keeping a spare entry is recoverable; losing protection is not.
			console.warn("[ProtectedGroupService] Could not check the other groups:", error)
			return true
		}
	}

	private async unprotectIfStillThere(windowId: number, key: string): Promise<boolean> {
		return this.enqueue(async () => {
			const current = this.lists.get(windowId) ?? []
			const remaining = current.filter(entry => protectedNameKey(entry) !== key)
			if (remaining.length === current.length) return false
			if (remaining.length > 0) {
				this.lists.set(windowId, remaining)
			} else {
				this.lists.delete(windowId)
			}
			await this.persist()
			return true
		})
	}

	/**
	 * A group moved to another window: protection belongs to the old window and
	 * does not follow the group. Nothing is added to the target window.
	 */
	async handleGroupMoved(
		oldWindowId: number,
		newWindowId: number,
		title: string,
		groupId?: number
	): Promise<boolean> {
		if (oldWindowId === newWindowId) return false
		return this.removeIfNoLiveGroup(oldWindowId, title, groupId)
	}

	/**
	 * A new or restored window appeared with live groups: give it the saved list
	 * of a closed window whose protected names match those groups, then drop the
	 * consumed names from the snapshot (UI-10 Q1/Q2/Q17).
	 *
	 * Same-session snapshots live in `lists` under their old window id; snapshots
	 * from earlier browser sessions live in the persistent snapshot pool. A
	 * snapshot is consumed name by name: names not yet present in this window
	 * stay available for another restored window or a group whose title arrives
	 * later.
	 */
	attachSnapshotsToWindow(windowId: number): Promise<boolean> {
		return this.enqueue(async () => {
			const api = (browser as unknown as { tabGroups?: TabGroupsApi }).tabGroups
			if (!api) return false

			let groups: Browser.tabGroups.TabGroup[]
			try {
				groups = await api.query({ windowId })
			} catch (error) {
				console.warn("[ProtectedGroupService] Could not read the new window groups:", error)
				return false
			}
			const keys = new Set(
				groups
					.map(group => protectedNameKey(group.title || ""))
					.filter((key): key is string => Boolean(key))
			)
			if (keys.size === 0) return false

			const liveWindows = await this.listLiveWindowIds(new Map([[windowId, keys]]))
			liveWindows.add(windowId)

			let changed = false

			const sessionSnapshots = [...this.lists.entries()].filter(
				([id]) => !liveWindows.has(id)
			)
			for (const [snapshotWindowId, titles] of sessionSnapshots) {
				const { matched, remaining } = this.takeMatchingTitles(windowId, titles, keys)
				if (matched.length === 0) continue
				for (const title of matched) {
					if (this.addInMemory(windowId, title)) changed = true
				}
				if (remaining.length > 0) {
					this.lists.set(snapshotWindowId, remaining)
				} else {
					this.lists.delete(snapshotWindowId)
				}
				changed = true
			}

			const remainingSnapshots: ProtectedGroupSnapshots = []
			for (const titles of this.snapshots) {
				const { matched, remaining } = this.takeMatchingTitles(windowId, titles, keys)
				if (matched.length === 0) {
					remainingSnapshots.push(titles)
					continue
				}
				for (const title of matched) {
					if (this.addInMemory(windowId, title)) changed = true
				}
				if (remaining.length > 0) remainingSnapshots.push(remaining)
				changed = true
			}
			this.snapshots = remainingSnapshots

			if (changed) await this.persist()
			return changed
		})
	}

	/**
	 * Splits a snapshot's titles into those this window can claim now and those
	 * that must stay in the snapshot. A name already protected in the window, or
	 * not present among its live groups, is never claimed.
	 */
	private takeMatchingTitles(
		windowId: number,
		titles: readonly string[],
		keys: Set<string>
	): { matched: string[]; remaining: string[] } {
		const current = this.keysOf(windowId)
		const matched: string[] = []
		const remaining: string[] = []
		for (const title of titles) {
			const key = protectedNameKey(title)
			if (key && keys.has(key) && !current.has(key)) {
				matched.push(title)
				current.add(key)
			} else {
				remaining.push(title)
			}
		}
		return { matched, remaining }
	}

	/** Reads saved lists; exposed to make the migration/reconcile steps testable. */
	private async readStored(): Promise<Map<number, string[]>> {
		try {
			return parseStored(await protectedGroupsByWindow.getValue())
		} catch (error) {
			console.warn("[ProtectedGroupService] Could not read protected groups:", error)
			return new Map()
		}
	}

	private async readSnapshots(): Promise<ProtectedGroupSnapshots> {
		try {
			return parseSnapshots(await protectedGroupSnapshots.getValue())
		} catch (error) {
			console.warn("[ProtectedGroupService] Could not read protected group snapshots:", error)
			return []
		}
	}

	private async readLegacy(): Promise<string[]> {
		try {
			const value = await legacyProtectedGroupTitles.getValue()
			return Array.isArray(value) ? value.filter(item => typeof item === "string") : []
		} catch (error) {
			console.warn("[ProtectedGroupService] Could not read the old protected list:", error)
			return []
		}
	}

	private async clearLegacy(): Promise<void> {
		try {
			await legacyProtectedGroupTitles.setValue([])
		} catch (error) {
			console.warn("[ProtectedGroupService] Could not clear the old protected list:", error)
		}
	}

	/**
	 * Old global entries go to every window that currently has a matching group;
	 * entries without a live group have no owner and are dropped.
	 */
	private async migrateLegacy(legacy: readonly string[]): Promise<void> {
		const api = (browser as unknown as { tabGroups?: TabGroupsApi }).tabGroups
		if (!api) return

		let groups: Browser.tabGroups.TabGroup[]
		try {
			groups = await api.query({})
		} catch (error) {
			console.warn("[ProtectedGroupService] Could not migrate protected groups:", error)
			return
		}

		const seenLegacy = new Set<string>()
		for (const raw of legacy) {
			const name = normalizeProtectedGroupName(raw)
			const key = protectedNameKey(name)
			if (!name || !key || seenLegacy.has(key)) continue
			seenLegacy.add(key)

			for (const group of groups) {
				if (typeof group.windowId !== "number") continue
				if (protectedNameKey(group.title || "") !== key) continue
				this.addInMemory(group.windowId, name)
			}
		}
	}

	private addInMemory(windowId: number, name: string): boolean {
		const key = protectedNameKey(name)
		const current = this.lists.get(windowId) ?? []
		if (current.some(entry => protectedNameKey(entry) === key)) return false
		this.lists.set(windowId, [...current, name])
		return true
	}

	/**
	 * Aligns the stored map with the windows that exist now. Entries in a live
	 * window stay only if a live group still carries the name; saved lists get
	 * matched to restored windows by their live group names (best overlap
	 * first). Unmatched snapshot titles stay in the persistent snapshot pool so
	 * a session restored later still gets its protection back.
	 */
	private async reconcileWithLiveWindows(): Promise<void> {
		const api = (browser as unknown as { tabGroups?: TabGroupsApi }).tabGroups
		if (!api) return

		let groups: Browser.tabGroups.TabGroup[]
		try {
			groups = await api.query({})
		} catch (error) {
			console.warn("[ProtectedGroupService] Could not reconcile protected groups:", error)
			return
		}

		const liveKeys = new Map<number, Set<string>>()
		for (const group of groups) {
			if (typeof group.windowId !== "number") continue
			const key = protectedNameKey(group.title || "")
			const keys = liveKeys.get(group.windowId) ?? new Set<string>()
			if (key) keys.add(key)
			liveKeys.set(group.windowId, keys)
		}

		const liveWindows = await this.listLiveWindowIds(liveKeys)
		const result = new Map<number, string[]>()
		const used = new Set<number>()
		const leftovers: ProtectedGroupSnapshots = []

		// Old ids no longer mean a window; match every saved list to the restored
		// window whose live groups overlap it most. Lists with more entries go
		// first so a richer window is not claimed by a poorer snapshot.
		const snapshots = this.snapshots
			.filter(titles => titles.length > 0)
			.sort((a, b) => b.length - a.length)
		for (const titles of snapshots) {
			let bestWindow: number | null = null
			let bestMatched: string[] = []
			for (const windowId of liveWindows) {
				if (used.has(windowId)) continue
				const matched = this.filterTitles(titles, liveKeys.get(windowId))
				if (matched.length > bestMatched.length) {
					bestMatched = matched
					bestWindow = windowId
				}
			}
			if (bestWindow === null || bestMatched.length === 0) {
				leftovers.push([...titles])
				continue
			}
			result.set(bestWindow, bestMatched)
			used.add(bestWindow)
			const matchedKeys = new Set(bestMatched.map(title => protectedNameKey(title)))
			const remaining = titles.filter(title => !matchedKeys.has(protectedNameKey(title)))
			if (remaining.length > 0) leftovers.push(remaining)
		}

		this.lists = result
		this.snapshots = leftovers
	}

	/** Same-session wake: keep closed-window snapshots, refresh live windows only. */
	private async reconcileLiveWindowsOnly(): Promise<void> {
		const api = (browser as unknown as { tabGroups?: TabGroupsApi }).tabGroups
		if (!api) return

		let groups: Browser.tabGroups.TabGroup[]
		try {
			groups = await api.query({})
		} catch (error) {
			console.warn(
				"[ProtectedGroupService] Could not reconcile live protected groups:",
				error
			)
			return
		}

		const liveKeys = new Map<number, Set<string>>()
		for (const group of groups) {
			if (typeof group.windowId !== "number") continue
			const key = protectedNameKey(group.title || "")
			const keys = liveKeys.get(group.windowId) ?? new Set<string>()
			if (key) keys.add(key)
			liveKeys.set(group.windowId, keys)
		}

		const liveWindows = await this.listLiveWindowIds(liveKeys)
		const result = new Map(this.lists)
		for (const [windowId, titles] of result) {
			if (!liveWindows.has(windowId)) continue
			const filtered = this.filterTitles(titles, liveKeys.get(windowId))
			if (filtered.length > 0) {
				result.set(windowId, filtered)
			} else {
				result.delete(windowId)
			}
		}
		this.lists = result
	}

	private filterTitles(titles: readonly string[], keys: Set<string> | undefined): string[] {
		if (!keys || keys.size === 0) return []
		const seen = new Set<string>()
		const result: string[] = []
		for (const title of titles) {
			const key = protectedNameKey(title)
			if (!key || !keys.has(key) || seen.has(key)) continue
			seen.add(key)
			result.push(title)
		}
		return result
	}

	private async listLiveWindowIds(
		liveKeys: ReadonlyMap<number, Set<string>>
	): Promise<Set<number>> {
		const ids = new Set<number>()
		const windowsApi = (browser as unknown as { windows?: typeof browser.windows }).windows
		if (windowsApi?.getAll) {
			try {
				const windows = await windowsApi.getAll()
				for (const window of windows) {
					if (typeof window.id === "number") ids.add(window.id)
				}
			} catch (error) {
				console.warn("[ProtectedGroupService] Could not list windows:", error)
			}
		}
		if (ids.size === 0) {
			for (const windowId of liveKeys.keys()) ids.add(windowId)
		}
		return ids
	}

	private async persist(): Promise<void> {
		try {
			await protectedGroupsByWindow.setValue(toStored(this.lists))
		} catch (error) {
			console.warn("[ProtectedGroupService] Could not save protected groups:", error)
		}
		try {
			await protectedGroupSnapshots.setValue(
				this.snapshots.map(titles => [...titles]).filter(titles => titles.length > 0)
			)
		} catch (error) {
			console.warn("[ProtectedGroupService] Could not save protected group snapshots:", error)
		}
	}
}

export const protectedGroupService = new ProtectedGroupService()
export { ProtectedGroupService }
