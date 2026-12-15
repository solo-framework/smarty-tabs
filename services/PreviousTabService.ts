/**
 * Remembers the tab the user came from, per window (ST-06).
 *
 * The browser exposes no "last active tab" API, so the service listens to
 * tabs.onActivated and keeps one pair per window: the tab active now and the
 * tab active before it. The pair lives in session storage, which survives a
 * service-worker restart but is cleared when the browser restarts — after a
 * restart there is no meaningful previous tab.
 */

import type { Browser } from "wxt/browser"

/** Session-storage key for the per-window pair. */
export const PREVIOUS_TAB_BY_WINDOW_KEY = "previousTabByWindow"

interface WindowHistory {
	currentTabId: number
	previousTabId: number | null
}

type PreviousTabByWindow = Record<number, WindowHistory>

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

function isWindowHistory(value: unknown): value is WindowHistory {
	if (!value || typeof value !== "object") return false
	const history = value as Record<string, unknown>
	return (
		typeof history.currentTabId === "number" &&
		(history.previousTabId === null || typeof history.previousTabId === "number")
	)
}

function isPreviousTabByWindow(value: unknown): value is PreviousTabByWindow {
	if (!value || typeof value !== "object") return false
	return Object.values(value as Record<string, unknown>).every(isWindowHistory)
}

export class PreviousTabService {
	private byWindow: PreviousTabByWindow = {}
	private loaded = false
	private loading: Promise<void> | null = null

	/** Loads the session snapshot and seeds windows seen for the first time. */
	async initialize(): Promise<void> {
		await this.ensureLoaded()
		await this.reconcileActiveTabs()
	}

	/** Records the tab that just became active in its window. */
	async recordActivation(tabId: number, windowId: number): Promise<void> {
		await this.ensureLoaded()

		const history = this.byWindow[windowId]
		// A repeated event for the same tab must not overwrite the tab it came
		// from, or the toggle would lose its other end.
		if (history?.currentTabId === tabId) return

		this.byWindow[windowId] = {
			currentTabId: tabId,
			previousTabId: history?.currentTabId ?? null
		}
		await this.persist()
	}

	/**
	 * Activates the previous tab of the current window. Returns its id, or null
	 * when there is nothing to switch to.
	 */
	async switchToPreviousTab(): Promise<number | null> {
		await this.ensureLoaded()

		const [active] = await browser.tabs.query({ active: true, currentWindow: true })
		if (active?.id === undefined || active.windowId === undefined) return null

		const previousId = this.byWindow[active.windowId]?.previousTabId
		if (previousId === null || previousId === undefined || previousId === active.id) return null

		let target: Browser.tabs.Tab
		try {
			target = await browser.tabs.get(previousId)
		} catch {
			// Closed, or replaced by the browser. There is no previous tab any more.
			await this.forgetPrevious(active.windowId)
			return null
		}

		if (target.windowId !== active.windowId) {
			// Moved to another window: the current window no longer has it.
			await this.forgetPrevious(active.windowId)
			return null
		}

		try {
			await browser.tabs.update(previousId, { active: true })
		} catch (error) {
			console.error(`[PreviousTabService] Could not activate tab ${previousId}:`, error)
			return null
		}

		// tabs.onActivated normally records this, but doing it here as well keeps
		// the toggle correct even when the event arrives after the command returns.
		await this.recordActivation(previousId, active.windowId)
		await this.expandGroupIfCollapsed(target)
		return previousId
	}

	/**
	 * The active tab may have changed while the service worker was asleep. Treat
	 * the difference as a switch, and give a new window a starting point so its
	 * first switch already works.
	 */
	private async reconcileActiveTabs(): Promise<void> {
		try {
			const activeTabs = await browser.tabs.query({ active: true })
			let changed = false

			for (const tab of activeTabs) {
				if (tab.id === undefined || tab.windowId === undefined) continue

				const history = this.byWindow[tab.windowId]
				if (!history) {
					this.byWindow[tab.windowId] = { currentTabId: tab.id, previousTabId: null }
					changed = true
				} else if (history.currentTabId !== tab.id) {
					this.byWindow[tab.windowId] = {
						currentTabId: tab.id,
						previousTabId: history.currentTabId
					}
					changed = true
				}
			}

			if (changed) await this.persist()
		} catch (error) {
			console.error("[PreviousTabService] Could not reconcile active tabs:", error)
		}
	}

	private async forgetPrevious(windowId: number): Promise<void> {
		const history = this.byWindow[windowId]
		if (!history || history.previousTabId === null) return

		this.byWindow[windowId] = { ...history, previousTabId: null }
		await this.persist()
	}

	private async expandGroupIfCollapsed(tab: Browser.tabs.Tab): Promise<void> {
		if (!browser.tabGroups) return

		const groupId = tab.groupId
		if (groupId === undefined || groupId < 0) return

		try {
			// Chrome and Firefox normally expand a collapsed group when one of its
			// tabs is activated. This is the safety net for when they do not.
			const group = await browser.tabGroups.get(groupId)
			if ((group as { collapsed?: boolean } | undefined)?.collapsed) {
				await browser.tabGroups.update(groupId, { collapsed: false })
			}
		} catch (error) {
			console.error(`[PreviousTabService] Could not expand group ${groupId}:`, error)
		}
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

			const stored = await area.get(PREVIOUS_TAB_BY_WINDOW_KEY)
			const snapshot = stored[PREVIOUS_TAB_BY_WINDOW_KEY]
			if (isPreviousTabByWindow(snapshot)) {
				this.byWindow = snapshot
			}
		} catch (error) {
			console.error("[PreviousTabService] Could not read the tab history:", error)
		} finally {
			this.loaded = true
		}
	}

	private async persist(): Promise<void> {
		try {
			await getSessionArea()?.set({ [PREVIOUS_TAB_BY_WINDOW_KEY]: this.byWindow })
		} catch (error) {
			console.error("[PreviousTabService] Could not save the tab history:", error)
		}
	}
}

export const previousTabService = new PreviousTabService()
