import { beforeEach, describe, expect, it, vi } from "vitest"
import { RIGHTMOST_BY_GROUP_KEY, TabCloseFocusService } from "../services/TabCloseFocusService"
import { mockBrowser } from "./setup"

/**
 * Tests for the "focus stays in the group" rule (ADR 0002).
 *
 * Closing the rightmost tab of a group should activate the group's new
 * rightmost tab. Every other close stays with the browser. The service keeps a
 * snapshot of each group's rightmost tab, persisted in session storage so a
 * restarted service worker still knows what it closed.
 */

type TestTab = { id: number; index: number; groupId: number; windowId: number }

function tab(id: number, index: number, groupId: number, windowId = 1): TestTab {
	return { id, index, groupId, windowId }
}

function queryGroup(groupId: number, tabs: TestTab[]): void {
	mockBrowser.tabs.query.mockImplementation(async (query: { groupId?: number } | undefined) =>
		query?.groupId === groupId ? tabs : []
	)
}

describe("ATG-04 — focus stays in the group on an edge close", () => {
	let service: TabCloseFocusService

	beforeEach(() => {
		vi.clearAllMocks()
		mockBrowser.tabs.query.mockResolvedValue([])
		mockBrowser.tabs.update.mockResolvedValue({})
		mockBrowser.storage.session.get.mockResolvedValue({})
		mockBrowser.storage.session.set.mockResolvedValue(undefined)
		service = new TabCloseFocusService()
	})

	it("ATG-04-T1 — closing the rightmost tab activates the previous tab in the group", async () => {
		// Before the close the group is 11, 12, 13; 13 is the rightmost. Firefox
		// dispatches tabs.onRemoved before the tab disappears, so the query still
		// returns 13; it must not be chosen as the focus target.
		mockBrowser.tabs.query.mockImplementation(
			async (query: { groupId?: number } | undefined) => {
				if (query?.groupId === 5) {
					return [tab(11, 0, 5), tab(12, 1, 5), tab(13, 2, 5)]
				}
				return [tab(11, 0, 5), tab(12, 1, 5), tab(13, 2, 5)]
			}
		)

		await service.recordCurrentStrip()
		const result = await service.handleTabClosed(13)

		expect(result).toBe(12)
		expect(mockBrowser.tabs.update).toHaveBeenCalledTimes(1)
		expect(mockBrowser.tabs.update).toHaveBeenCalledWith(12, { active: true })
		expect(mockBrowser.tabs.update).not.toHaveBeenCalledWith(13, { active: true })
		// The snapshot survives a service-worker restart.
		expect(mockBrowser.storage.session.set).toHaveBeenCalled()
	})

	it("ATG-04-T2 — closing a middle tab leaves the choice to the browser", async () => {
		mockBrowser.tabs.query.mockImplementation(
			async (query: { groupId?: number } | undefined) => {
				if (query?.groupId === 5) {
					return [tab(12, 1, 5), tab(13, 2, 5)]
				}
				return [tab(11, 0, 5), tab(12, 1, 5), tab(13, 2, 5)]
			}
		)

		await service.recordCurrentStrip()
		const result = await service.handleTabClosed(11)

		expect(result).toBeNull()
		expect(mockBrowser.tabs.update).not.toHaveBeenCalled()
	})

	it("ATG-04-T3 — closing a group's only tab activates nothing", async () => {
		// Firefox still lists the closing tab at this point; it must not count as
		// a remaining tab.
		mockBrowser.tabs.query.mockImplementation(
			async (query: { groupId?: number } | undefined) =>
				query?.groupId === 5 ? [tab(11, 0, 5)] : [tab(11, 0, 5)]
		)

		await service.recordCurrentStrip()
		const result = await service.handleTabClosed(11)

		expect(result).toBeNull()
		expect(mockBrowser.tabs.update).not.toHaveBeenCalled()
	})

	it("ATG-04-T4 — closing an ungrouped tab activates nothing", async () => {
		queryGroup(5, [tab(12, 1, 5), tab(13, 2, 5)])
		mockBrowser.tabs.query.mockResolvedValue([
			tab(11, 0, 5),
			tab(12, 1, 5),
			tab(13, 2, 5),
			tab(99, 0, -1)
		])

		await service.recordCurrentStrip()
		const result = await service.handleTabClosed(99)

		expect(result).toBeNull()
		expect(mockBrowser.tabs.update).not.toHaveBeenCalled()
	})

	it("ATG-04-T5 — the snapshot is read from session storage after a restart", async () => {
		mockBrowser.storage.session.get.mockResolvedValue({
			[RIGHTMOST_BY_GROUP_KEY]: { 5: 13 }
		})
		mockBrowser.tabs.query.mockResolvedValue([tab(12, 1, 5)])

		const result = await service.handleTabClosed(13)

		expect(result).toBe(12)
		expect(mockBrowser.storage.session.get).toHaveBeenCalledWith(RIGHTMOST_BY_GROUP_KEY)
		expect(mockBrowser.tabs.update).toHaveBeenCalledWith(12, { active: true })
	})
})
