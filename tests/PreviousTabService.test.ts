import { beforeEach, describe, expect, it, vi } from "vitest"
import { PREVIOUS_TAB_BY_WINDOW_KEY, PreviousTabService } from "../services/PreviousTabService"
import { mockBrowser } from "./setup"

type TestTab = {
	id: number
	windowId: number
	groupId?: number
	pinned?: boolean
	url?: string
}

function tab(id: number, windowId = 1, overrides: Partial<TestTab> = {}): TestTab {
	return { id, windowId, ...overrides }
}

/**
 * The command switches to the tab that was active in this window before the
 * current one. The service keeps one pair per window in session storage, so a
 * restarted service worker still knows where the user came from.
 */
describe("ST-06 — switch to the previous tab", () => {
	let service: PreviousTabService

	beforeEach(() => {
		vi.clearAllMocks()
		mockBrowser.tabs.query.mockResolvedValue([])
		mockBrowser.tabs.get.mockResolvedValue({})
		mockBrowser.tabs.update.mockResolvedValue({})
		mockBrowser.tabGroups.get.mockResolvedValue({})
		mockBrowser.tabGroups.update.mockResolvedValue({})
		mockBrowser.storage.session.get.mockResolvedValue({})
		mockBrowser.storage.session.set.mockResolvedValue(undefined)
		service = new PreviousTabService()
	})

	it("ST-06-T1 — returns to the tab that was active before the current one", async () => {
		await service.recordActivation(1, 1)
		await service.recordActivation(2, 1)

		mockBrowser.tabs.query.mockResolvedValue([tab(2, 1)])
		mockBrowser.tabs.get.mockResolvedValue(tab(1, 1))

		const switched = await service.switchToPreviousTab()

		expect(switched).toBe(1)
		expect(mockBrowser.tabs.update).toHaveBeenCalledWith(1, { active: true })
	})

	it("ST-06-T2 — a second press returns to the tab left first", async () => {
		await service.recordActivation(1, 1)
		await service.recordActivation(2, 1)
		// A repeated event for the same tab must not erase the other end of the
		// toggle.
		await service.recordActivation(2, 1)

		mockBrowser.tabs.query.mockResolvedValue([tab(2, 1)])
		mockBrowser.tabs.get.mockResolvedValue(tab(1, 1))
		expect(await service.switchToPreviousTab()).toBe(1)

		mockBrowser.tabs.query.mockResolvedValue([tab(1, 1)])
		mockBrowser.tabs.get.mockResolvedValue(tab(2, 1))
		expect(await service.switchToPreviousTab()).toBe(2)

		expect(mockBrowser.tabs.update).toHaveBeenLastCalledWith(2, { active: true })
	})

	it("ST-06-T3 — keeps one history per window", async () => {
		await service.recordActivation(1, 1)
		await service.recordActivation(2, 1)
		await service.recordActivation(10, 2)
		await service.recordActivation(11, 2)

		mockBrowser.tabs.query.mockResolvedValueOnce([tab(11, 2)])
		mockBrowser.tabs.get.mockResolvedValueOnce(tab(10, 2))
		expect(await service.switchToPreviousTab()).toBe(10)

		mockBrowser.tabs.query.mockResolvedValueOnce([tab(2, 1)])
		mockBrowser.tabs.get.mockResolvedValueOnce(tab(1, 1))
		expect(await service.switchToPreviousTab()).toBe(1)
	})

	it("ST-06-T4 — does nothing when there is no previous tab", async () => {
		await service.recordActivation(1, 1)

		mockBrowser.tabs.query.mockResolvedValue([tab(1, 1)])

		expect(await service.switchToPreviousTab()).toBeNull()
		expect(mockBrowser.tabs.update).not.toHaveBeenCalled()
	})

	it("ST-06-T5 — does nothing when the previous tab was closed", async () => {
		await service.recordActivation(1, 1)
		await service.recordActivation(2, 1)

		mockBrowser.tabs.query.mockResolvedValue([tab(2, 1)])
		mockBrowser.tabs.get.mockRejectedValue(new Error("No tab with id: 1"))

		expect(await service.switchToPreviousTab()).toBeNull()
		expect(mockBrowser.tabs.update).not.toHaveBeenCalled()
	})

	it("ST-06-T6 — does nothing when the previous tab moved to another window", async () => {
		await service.recordActivation(1, 1)
		await service.recordActivation(2, 1)

		mockBrowser.tabs.query.mockResolvedValue([tab(2, 1)])
		mockBrowser.tabs.get.mockResolvedValue(tab(1, 2))

		expect(await service.switchToPreviousTab()).toBeNull()
		expect(mockBrowser.tabs.update).not.toHaveBeenCalled()
	})

	it("ST-06-T7 — seeds the active tab so the first switch works", async () => {
		mockBrowser.tabs.query.mockResolvedValue([tab(1, 1)])
		await service.initialize()

		await service.recordActivation(2, 1)

		mockBrowser.tabs.query.mockResolvedValue([tab(2, 1)])
		mockBrowser.tabs.get.mockResolvedValue(tab(1, 1))

		expect(await service.switchToPreviousTab()).toBe(1)
	})

	it("ST-06-T8 — restores the history from session storage after a restart", async () => {
		mockBrowser.storage.session.get.mockResolvedValue({
			[PREVIOUS_TAB_BY_WINDOW_KEY]: {
				1: { currentTabId: 2, previousTabId: 1 }
			}
		})
		mockBrowser.tabs.query.mockResolvedValue([tab(2, 1)])
		mockBrowser.tabs.get.mockResolvedValue(tab(1, 1))

		expect(await service.switchToPreviousTab()).toBe(1)
		expect(mockBrowser.storage.session.get).toHaveBeenCalledWith(PREVIOUS_TAB_BY_WINDOW_KEY)
	})

	it("ST-06-T9 — expands the target group when the browser leaves it collapsed", async () => {
		await service.recordActivation(1, 1)
		await service.recordActivation(2, 1)

		mockBrowser.tabs.query.mockResolvedValue([tab(2, 1)])
		mockBrowser.tabs.get.mockResolvedValue(tab(1, 1, { groupId: 7 }))
		mockBrowser.tabGroups.get.mockResolvedValue({ id: 7, collapsed: true })

		expect(await service.switchToPreviousTab()).toBe(1)
		expect(mockBrowser.tabGroups.update).toHaveBeenCalledWith(7, { collapsed: false })
	})

	it("ST-06-T10 — treats every tab in the window as a valid previous tab", async () => {
		await service.recordActivation(1, 1)
		await service.recordActivation(2, 1)

		mockBrowser.tabs.query.mockResolvedValue([tab(2, 1)])
		mockBrowser.tabs.get.mockResolvedValue(
			tab(1, 1, { pinned: true, url: "chrome://settings/" })
		)

		expect(await service.switchToPreviousTab()).toBe(1)
		expect(mockBrowser.tabs.update).toHaveBeenCalledWith(1, { active: true })
	})
})
