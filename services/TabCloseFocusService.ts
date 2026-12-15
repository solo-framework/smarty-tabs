/**
 * Keeps focus inside a group when its rightmost tab is closed (ADR 0002).
 *
 * The browser picks the next active tab itself, and that choice can leave the
 * group or jump over it. When the tab just closed was the group's rightmost
 * one, the tab the user expects is the new rightmost tab of that same group —
 * the one immediately to its left. When the group held only that tab, there is
 * nothing left to focus and the browser removes the empty group on its own.
 *
 * tabs.onRemoved only hands over a tab id, so the service keeps a snapshot of
 * "group → its rightmost tab". The snapshot is persisted in session storage so
 * a restarted service worker can still make the call for the tab it lost.
 */

import type { Browser } from "wxt/browser"

/** Session-storage key for the tab-strip snapshot. */
export const RIGHTMOST_BY_GROUP_KEY = "tabCloseRightmostByGroup"

/** Layout events are coalesced for this long before one snapshot is written. */
const RECORD_DEBOUNCE_MS = 100

/** Group id → id of that group's rightmost tab */
type RightmostByGroup = Record<number, number>

interface SessionArea {
	get(key: string): Promise<Record<string, unknown>>
	set(items: Record<string, unknown>): Promise<void>
}

function getSessionArea(): SessionArea | null {
	try {
		const storage = browser.storage as unknown as { session?: SessionArea }
		return storage.session ?? null
	} catch {
		return null
	}
}

function isRightmostByGroup(value: unknown): value is RightmostByGroup {
	if (!value || typeof value !== "object") return false
	return Object.values(value as Record<string, unknown>).every(tabId => typeof tabId === "number")
}

export class TabCloseFocusService {
	private rightmostByGroup: RightmostByGroup = {}
	private loaded = false
	private loading: Promise<void> | null = null
	private recordTimer: ReturnType<typeof setTimeout> | null = null

	/** Loads the persisted snapshot. Does not record the strip. */
	async initialize(): Promise<void> {
		await this.ensureLoaded()
	}

	/**
	 * Coalesces the burst of events that follows a grouping or sorting pass into
	 * one snapshot refresh.
	 */
	scheduleRecord(): void {
		if (this.recordTimer !== null) return
		this.recordTimer = setTimeout(() => {
			this.recordTimer = null
			void this.recordCurrentStrip()
		}, RECORD_DEBOUNCE_MS)
	}

	/** Reads the current strip and remembers each group's rightmost tab. */
	async recordCurrentStrip(): Promise<void> {
		try {
			const tabs = await browser.tabs.query({})
			this.applyStrip(tabs)
			await this.persist()
		} catch (error) {
			console.error("[TabCloseFocusService] Could not record the tab strip:", error)
		}
	}

	/**
	 * Activates the group's new rightmost tab when the closed tab was the group's
	 * rightmost one. Returns the activated tab id, or null when the browser's own
	 * choice stands.
	 */
	async handleTabClosed(tabId: number): Promise<number | null> {
		await this.ensureLoaded()

		const groupId = this.groupWithRightmostTab(tabId)
		if (groupId === null) return null

		try {
			// Expanding a collapsed group just to show the neighbour would rearrange
			// the strip, which closing a tab must not do.
			const group = browser.tabGroups ? await browser.tabGroups.get(groupId) : undefined
			if ((group as { collapsed?: boolean } | undefined)?.collapsed) return null

			// Firefox dispatches tabs.onRemoved before the tab is gone, so the
			// query still lists the closing tab. It is not a candidate for focus.
			const remaining = (await browser.tabs.query({ groupId })).filter(
				tab => tab.id !== tabId
			)
			// The group emptied with its last tab; the browser will remove it.
			if (remaining.length === 0) return null

			const rightmost = remaining.reduce<Browser.tabs.Tab | null>((candidate, tab) => {
				if (tab.id === undefined) return candidate
				if (candidate === null) return tab
				return (tab.index ?? 0) > (candidate.index ?? 0) ? tab : candidate
			}, null)

			if (!rightmost?.id) return null

			console.log(
				`[TabCloseFocusService] Tab ${tabId} was the rightmost of group ${groupId}; focusing tab ${rightmost.id}`
			)
			await browser.tabs.update(rightmost.id, { active: true })
			return rightmost.id
		} catch (error) {
			console.error(
				`[TabCloseFocusService] Could not focus the group of tab ${tabId}:`,
				error
			)
			return null
		}
	}

	/** In-memory part, kept separate from I/O. */
	applyStrip(tabs: Browser.tabs.Tab[]): void {
		const rightmostByGroup: RightmostByGroup = {}
		const highestIndexByGroup: RightmostByGroup = {}

		for (const tab of tabs) {
			if (tab.id === undefined) continue
			const groupId = tab.groupId
			if (!groupId || groupId === -1) continue

			const index = tab.index ?? 0
			if (
				highestIndexByGroup[groupId] === undefined ||
				index > highestIndexByGroup[groupId]
			) {
				highestIndexByGroup[groupId] = index
				rightmostByGroup[groupId] = tab.id
			}
		}

		this.rightmostByGroup = rightmostByGroup
	}

	private groupWithRightmostTab(tabId: number): number | null {
		for (const [groupId, rightmostTabId] of Object.entries(this.rightmostByGroup)) {
			if (rightmostTabId === tabId) return Number(groupId)
		}
		return null
	}

	private async ensureLoaded(): Promise<void> {
		if (this.loaded) return
		if (!this.loading) this.loading = this.load()
		await this.loading
	}

	private async load(): Promise<void> {
		try {
			const area = getSessionArea()
			if (!area) return

			const stored = await area.get(RIGHTMOST_BY_GROUP_KEY)
			const snapshot = stored[RIGHTMOST_BY_GROUP_KEY]
			if (isRightmostByGroup(snapshot)) {
				this.rightmostByGroup = snapshot
			}
		} catch (error) {
			console.error("[TabCloseFocusService] Could not read the strip snapshot:", error)
		} finally {
			this.loaded = true
		}
	}

	private async persist(): Promise<void> {
		try {
			await getSessionArea()?.set({ [RIGHTMOST_BY_GROUP_KEY]: this.rightmostByGroup })
		} catch (error) {
			console.error("[TabCloseFocusService] Could not save the strip snapshot:", error)
		}
	}
}

export const tabCloseFocusService = new TabCloseFocusService()
