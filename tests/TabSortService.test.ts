import { beforeEach, describe, expect, it, vi } from "vitest"
import { mockBrowser } from "./setup"

vi.mock("../utils/storage", async () => ({
	...(await import("./helpers/storage")).settingsStorageItems(),
	getGroupColor: vi.fn(),
	updateGroupColor: vi.fn(),
	groupColorMapping: { getValue: vi.fn().mockResolvedValue({}) }
}))

import { settings } from "../services/Settings"
import { stripIndexPrefix, tabSortService } from "../services/TabSortService"
import { DEFAULT_STATE } from "../types/storage"
import { adoptState } from "./helpers/state"

describe("TabSortService", () => {
	beforeEach(() => {
		adoptState(DEFAULT_STATE)
		vi.clearAllMocks()
		mockBrowser.windows.getCurrent.mockResolvedValue({ id: 1 })
	})

	describe("stripIndexPrefix", () => {
		it("should strip a single-digit prefix", () => {
			expect(stripIndexPrefix("1. GitHub")).toBe("GitHub")
		})

		it("should strip a multi-digit prefix", () => {
			expect(stripIndexPrefix("10. Long Name")).toBe("Long Name")
		})

		it("should return unchanged title when no prefix exists", () => {
			expect(stripIndexPrefix("GitHub")).toBe("GitHub")
		})

		it("should return empty string unchanged", () => {
			expect(stripIndexPrefix("")).toBe("")
		})

		it("should not strip partial patterns like '1.GitHub' (no space)", () => {
			expect(stripIndexPrefix("1.GitHub")).toBe("1.GitHub")
		})

		it("should not strip non-numeric prefixes", () => {
			expect(stripIndexPrefix("a. Something")).toBe("a. Something")
		})
	})

	describe("sortGroups", () => {
		it("should sort groups alphabetically by title", async () => {
			mockBrowser.tabGroups.query.mockResolvedValue([
				{ id: 1, title: "GitHub", windowId: 1 },
				{ id: 2, title: "Amazon", windowId: 1 },
				{ id: 3, title: "Docs", windowId: 1 }
			])
			mockBrowser.tabs.query.mockResolvedValue([])

			await tabSortService.sortGroups()

			// Should move in alphabetical order: Amazon, Docs, GitHub. Amazon and
			// Docs get explicit indices; GitHub is already at its final position.
			expect(mockBrowser.tabGroups.move).toHaveBeenCalledTimes(2)
			expect(mockBrowser.tabGroups.move).toHaveBeenNthCalledWith(1, 2, { index: 0 })
			expect(mockBrowser.tabGroups.move).toHaveBeenNthCalledWith(2, 3, { index: 1 })
		})

		it("should be case-insensitive when sorting", async () => {
			mockBrowser.tabGroups.query.mockResolvedValue([
				{ id: 1, title: "zebra", windowId: 1 },
				{ id: 2, title: "Apple", windowId: 1 }
			])
			mockBrowser.tabs.query.mockResolvedValue([])

			await tabSortService.sortGroups()

			// Apple before zebra (case-insensitive): only Apple has to move.
			expect(mockBrowser.tabGroups.move).toHaveBeenCalledTimes(1)
			expect(mockBrowser.tabGroups.move).toHaveBeenNthCalledWith(1, 2, { index: 0 })
		})

		it("should sort by stripped title when groups already have index prefixes", async () => {
			mockBrowser.tabGroups.query.mockResolvedValue([
				{ id: 1, title: "2. GitHub", windowId: 1 },
				{ id: 2, title: "1. Amazon", windowId: 1 }
			])
			mockBrowser.tabs.query.mockResolvedValue([])

			await tabSortService.sortGroups()

			// Should sort by stripped title: Amazon before GitHub
			expect(mockBrowser.tabGroups.move).toHaveBeenCalledTimes(1)
			expect(mockBrowser.tabGroups.move).toHaveBeenNthCalledWith(1, 2, { index: 0 })
		})

		it("should not move when there is only one group", async () => {
			mockBrowser.tabGroups.query.mockResolvedValue([{ id: 1, title: "Solo", windowId: 1 }])

			await tabSortService.sortGroups()

			expect(mockBrowser.tabGroups.move).not.toHaveBeenCalled()
		})

		it("should not sort when there are no groups", async () => {
			mockBrowser.tabGroups.query.mockResolvedValue([])

			await tabSortService.sortGroups()

			expect(mockBrowser.tabGroups.move).not.toHaveBeenCalled()
		})

		it("should not move ungrouped tabs when sorting groups", async () => {
			mockBrowser.tabGroups.query.mockResolvedValue([
				{ id: 1, title: "A Group", windowId: 1 },
				{ id: 2, title: "B Group", windowId: 1 }
			])
			mockBrowser.tabs.query.mockResolvedValue([
				{ id: 10, groupId: 1, pinned: false },
				{ id: 11, groupId: -1, pinned: false },
				{ id: 12, groupId: 2, pinned: false },
				{ id: 13, groupId: -1, pinned: false },
				{ id: 14, groupId: -1, pinned: true } // pinned — stays put
			])

			await tabSortService.sortGroups()

			// Ungrouped tabs belong to the strip the browser shows; sorting only
			// arranges groups and never passes these tabs to tabs.move (#107).
			expect(mockBrowser.tabs.move).not.toHaveBeenCalled()
		})

		it("should not move ungrouped tabs that are pinned", async () => {
			mockBrowser.tabGroups.query.mockResolvedValue([
				{ id: 1, title: "Group", windowId: 1 },
				{ id: 2, title: "Another", windowId: 1 }
			])
			mockBrowser.tabs.query.mockResolvedValue([
				{ id: 10, groupId: -1, pinned: true },
				{ id: 11, groupId: -1, pinned: true }
			])

			await tabSortService.sortGroups()

			expect(mockBrowser.tabs.move).not.toHaveBeenCalled()
		})

		it("should handle groups with undefined titles", async () => {
			mockBrowser.tabGroups.query.mockResolvedValue([
				{ id: 2, title: "Alpha", windowId: 1 },
				{ id: 1, title: undefined, windowId: 1 }
			])
			mockBrowser.tabs.query.mockResolvedValue([])

			await tabSortService.sortGroups()

			// Empty string sorts before "Alpha", so order should be [1, 2].
			// Only group 1 has to move to the front.
			expect(mockBrowser.tabGroups.move).toHaveBeenCalledTimes(1)
			expect(mockBrowser.tabGroups.move).toHaveBeenNthCalledWith(1, 1, { index: 0 })
		})

		it("should skip moves when groups are already in correct order", async () => {
			mockBrowser.tabGroups.query.mockResolvedValue([
				{ id: 2, title: "Amazon", windowId: 1 },
				{ id: 3, title: "Docs", windowId: 1 },
				{ id: 1, title: "GitHub", windowId: 1 }
			])
			mockBrowser.tabs.query.mockResolvedValue([])

			await tabSortService.sortGroups()

			// Already in alphabetical order — no moves needed
			expect(mockBrowser.tabGroups.move).not.toHaveBeenCalled()
		})

		it("should only move groups that are out of place", async () => {
			// Current: Amazon(2), GitHub(1), Docs(3)
			// Desired: Amazon(2), Docs(3), GitHub(1)
			// Amazon is already first; only Docs needs to move into place.
			mockBrowser.tabGroups.query.mockResolvedValue([
				{ id: 2, title: "Amazon", windowId: 1 },
				{ id: 1, title: "GitHub", windowId: 1 },
				{ id: 3, title: "Docs", windowId: 1 }
			])
			mockBrowser.tabs.query.mockResolvedValue([])

			await tabSortService.sortGroups()

			expect(mockBrowser.tabGroups.move).toHaveBeenCalledTimes(1)
			expect(mockBrowser.tabGroups.move).toHaveBeenNthCalledWith(1, 3, { index: 1 })
		})

		it("should handle errors gracefully without throwing", async () => {
			mockBrowser.tabGroups.query.mockRejectedValue(new Error("API error"))

			await expect(tabSortService.sortGroups()).resolves.toBeUndefined()
		})
	})

	describe("sortGroups with Z-A direction", () => {
		it("should sort groups in reverse alphabetical order when direction is desc", async () => {
			settings.adopt({ sortGroupsDirection: "desc" })
			mockBrowser.tabGroups.query.mockResolvedValue([
				{ id: 1, title: "Amazon", windowId: 1 },
				{ id: 2, title: "GitHub", windowId: 1 },
				{ id: 3, title: "Docs", windowId: 1 }
			])
			mockBrowser.tabs.query.mockResolvedValue([])

			await tabSortService.sortGroups()

			// Z-A order: GitHub(2), Docs(3), Amazon(1). Amazon stays last; the
			// first two move into place behind the pinned tabs (none here).
			expect(mockBrowser.tabGroups.move).toHaveBeenCalledTimes(2)
			expect(mockBrowser.tabGroups.move).toHaveBeenNthCalledWith(1, 2, { index: 0 })
			expect(mockBrowser.tabGroups.move).toHaveBeenNthCalledWith(2, 3, { index: 1 })
		})

		it("should apply index prefixes in Z-A order when indexing is enabled", async () => {
			settings.adopt({ sortGroupsDirection: "desc" })
			settings.adopt({ indexGroupTitles: true })
			mockBrowser.tabGroups.query.mockResolvedValue([
				{ id: 1, title: "Amazon", windowId: 1 },
				{ id: 2, title: "GitHub", windowId: 1 }
			])
			mockBrowser.tabs.query.mockResolvedValue([])

			await tabSortService.sortGroups()

			// Z-A order means GitHub is 1, Amazon is 2
			expect(mockBrowser.tabGroups.update).toHaveBeenCalledWith(2, { title: "1. GitHub" })
			expect(mockBrowser.tabGroups.update).toHaveBeenCalledWith(1, { title: "2. Amazon" })
		})

		it("should skip moves when groups are already in Z-A order", async () => {
			settings.adopt({ sortGroupsDirection: "desc" })
			mockBrowser.tabGroups.query.mockResolvedValue([
				{ id: 1, title: "GitHub", windowId: 1 },
				{ id: 2, title: "Docs", windowId: 1 },
				{ id: 3, title: "Amazon", windowId: 1 }
			])
			mockBrowser.tabs.query.mockResolvedValue([])

			await tabSortService.sortGroups()

			expect(mockBrowser.tabGroups.move).not.toHaveBeenCalled()
		})

		it("should fall back to A-Z order when direction is asc", async () => {
			settings.adopt({ sortGroupsDirection: "asc" })
			mockBrowser.tabGroups.query.mockResolvedValue([
				{ id: 1, title: "GitHub", windowId: 1 },
				{ id: 2, title: "Amazon", windowId: 1 }
			])
			mockBrowser.tabs.query.mockResolvedValue([])

			await tabSortService.sortGroups()

			// A-Z: Amazon(2), GitHub(1). Only Amazon has to move.
			expect(mockBrowser.tabGroups.move).toHaveBeenCalledTimes(1)
			expect(mockBrowser.tabGroups.move).toHaveBeenNthCalledWith(1, 2, { index: 0 })
		})

		it("should flip A-Z to Z-A when tab-strip order differs from tabGroups.query order", async () => {
			// Regression: tabGroups.query() is stable by creation/ID, not visual
			// tab-strip order. Relying on it caused Z-A (and reverse flips) to no-op
			// after an initial sort had already been applied.
			settings.adopt({ sortGroupsDirection: "desc" })
			// Chrome returned groups in creation order: Youtube(1) then Google(2)
			mockBrowser.tabGroups.query.mockResolvedValue([
				{ id: 1, title: "Youtube", windowId: 1 },
				{ id: 2, title: "Google", windowId: 1 }
			])
			// But visually (after a prior A-Z sort) the strip is Google, Youtube
			mockBrowser.tabs.query.mockResolvedValue([
				{ id: 100, groupId: 2, pinned: false, index: 0 },
				{ id: 101, groupId: 1, pinned: false, index: 1 }
			])

			await tabSortService.sortGroups()

			// Visual order is [Google(2), Youtube(1)], desired Z-A is [Youtube(1), Google(2)] —
			// Youtube is out of place and moves to the front.
			expect(mockBrowser.tabGroups.move).toHaveBeenCalledTimes(1)
			expect(mockBrowser.tabGroups.move).toHaveBeenNthCalledWith(1, 1, { index: 0 })
		})
	})

	describe("sortGroups with indexing", () => {
		it("should apply index prefixes after sorting when indexGroupTitles is enabled", async () => {
			settings.adopt({ indexGroupTitles: true })
			mockBrowser.tabGroups.query.mockResolvedValue([
				{ id: 1, title: "GitHub", windowId: 1 },
				{ id: 2, title: "Amazon", windowId: 1 }
			])
			mockBrowser.tabs.query.mockResolvedValue([])

			await tabSortService.sortGroups()

			// Should update titles with index prefixes in alphabetical order
			expect(mockBrowser.tabGroups.update).toHaveBeenCalledWith(2, { title: "1. Amazon" })
			expect(mockBrowser.tabGroups.update).toHaveBeenCalledWith(1, { title: "2. GitHub" })
		})

		it("should not apply index prefixes when indexGroupTitles is disabled", async () => {
			settings.adopt({ indexGroupTitles: false })
			mockBrowser.tabGroups.query.mockResolvedValue([
				{ id: 1, title: "GitHub", windowId: 1 },
				{ id: 2, title: "Amazon", windowId: 1 }
			])
			mockBrowser.tabs.query.mockResolvedValue([])

			await tabSortService.sortGroups()

			expect(mockBrowser.tabGroups.update).not.toHaveBeenCalled()
		})

		it("should apply index prefix to single group when indexGroupTitles is enabled", async () => {
			settings.adopt({ indexGroupTitles: true })
			mockBrowser.tabGroups.query.mockResolvedValue([{ id: 1, title: "Solo", windowId: 1 }])

			await tabSortService.sortGroups()

			// Single group should still get prefix, but no move
			expect(mockBrowser.tabGroups.update).toHaveBeenCalledWith(1, { title: "1. Solo" })
			expect(mockBrowser.tabGroups.move).not.toHaveBeenCalled()
		})

		it("should correctly re-index when a new group is added among already-indexed groups", async () => {
			settings.adopt({ indexGroupTitles: true })
			// Simulate: existing groups are already indexed, a new "Extensions" group was just created
			mockBrowser.tabGroups.query.mockResolvedValue([
				{ id: 1, title: "1. AI", windowId: 1 },
				{ id: 2, title: "2. Comms", windowId: 1 },
				{ id: 3, title: "3. Github", windowId: 1 },
				{ id: 4, title: "4. System", windowId: 1 },
				{ id: 5, title: "Extensions", windowId: 1 }
			])
			mockBrowser.tabs.query.mockResolvedValue([])

			await tabSortService.sortGroups()

			// Sorted alphabetically: AI(1), Comms(2), Extensions(3), Github(4), System(5)
			// "1. AI" and "2. Comms" are already correct, so no update needed for those
			// Extensions gets "3.", Github shifts from "3." to "4.", System from "4." to "5."
			expect(mockBrowser.tabGroups.update).toHaveBeenCalledWith(5, { title: "3. Extensions" })
			expect(mockBrowser.tabGroups.update).toHaveBeenCalledWith(3, { title: "4. Github" })
			expect(mockBrowser.tabGroups.update).toHaveBeenCalledWith(4, { title: "5. System" })
			// AI and Comms already have correct prefixes — should NOT be updated
			expect(mockBrowser.tabGroups.update).not.toHaveBeenCalledWith(1, expect.anything())
			expect(mockBrowser.tabGroups.update).not.toHaveBeenCalledWith(2, expect.anything())
		})

		it("should strip old prefixes before re-indexing", async () => {
			settings.adopt({ indexGroupTitles: true })
			// Groups with stale/wrong indices
			mockBrowser.tabGroups.query.mockResolvedValue([
				{ id: 1, title: "3. AI", windowId: 1 },
				{ id: 2, title: "1. Comms", windowId: 1 }
			])
			mockBrowser.tabs.query.mockResolvedValue([])

			await tabSortService.sortGroups()

			// Should assign correct indices based on alphabetical order
			expect(mockBrowser.tabGroups.update).toHaveBeenCalledWith(1, { title: "1. AI" })
			expect(mockBrowser.tabGroups.update).toHaveBeenCalledWith(2, { title: "2. Comms" })
		})

		it("should skip title update when title already has correct prefix", async () => {
			settings.adopt({ indexGroupTitles: true })
			mockBrowser.tabGroups.query.mockResolvedValue([
				{ id: 1, title: "1. AI", windowId: 1 },
				{ id: 2, title: "2. Comms", windowId: 1 }
			])
			mockBrowser.tabs.query.mockResolvedValue([])

			await tabSortService.sortGroups()

			// Titles already correct — no update calls needed
			expect(mockBrowser.tabGroups.update).not.toHaveBeenCalled()
		})

		it("should correctly index groups with the same starting letter", async () => {
			settings.adopt({ indexGroupTitles: true })
			mockBrowser.tabGroups.query.mockResolvedValue([
				{ id: 1, title: "Assets", windowId: 1 },
				{ id: 2, title: "AI", windowId: 1 },
				{ id: 3, title: "Amazon", windowId: 1 }
			])
			mockBrowser.tabs.query.mockResolvedValue([])

			await tabSortService.sortGroups()

			// Alphabetical: AI, Amazon, Assets
			expect(mockBrowser.tabGroups.update).toHaveBeenCalledWith(2, { title: "1. AI" })
			expect(mockBrowser.tabGroups.update).toHaveBeenCalledWith(3, { title: "2. Amazon" })
			expect(mockBrowser.tabGroups.update).toHaveBeenCalledWith(1, { title: "3. Assets" })
		})

		it("should update titles before moving groups", async () => {
			settings.adopt({ indexGroupTitles: true })
			const callOrder: string[] = []
			mockBrowser.tabGroups.update.mockImplementation(() => {
				callOrder.push("update")
				return Promise.resolve({})
			})
			mockBrowser.tabGroups.move.mockImplementation(() => {
				callOrder.push("move")
				return Promise.resolve(undefined)
			})
			mockBrowser.tabGroups.query.mockResolvedValue([
				{ id: 1, title: "B", windowId: 1 },
				{ id: 2, title: "A", windowId: 1 }
			])
			mockBrowser.tabs.query.mockResolvedValue([])

			await tabSortService.sortGroups()

			// All updates should come before all moves
			const firstMove = callOrder.indexOf("move")
			const lastUpdate = callOrder.lastIndexOf("update")
			expect(lastUpdate).toBeLessThan(firstMove)
		})
	})

	describe("stripAllIndexPrefixes", () => {
		it("should remove prefixes from all groups", async () => {
			mockBrowser.tabGroups.query.mockResolvedValue([
				{ id: 1, title: "1. AI", windowId: 1 },
				{ id: 2, title: "2. Communications", windowId: 1 }
			])

			await tabSortService.stripAllIndexPrefixes()

			expect(mockBrowser.tabGroups.update).toHaveBeenCalledWith(1, { title: "AI" })
			expect(mockBrowser.tabGroups.update).toHaveBeenCalledWith(2, {
				title: "Communications"
			})
		})

		it("should skip groups that have no prefix", async () => {
			mockBrowser.tabGroups.query.mockResolvedValue([
				{ id: 1, title: "AI", windowId: 1 },
				{ id: 2, title: "3. Communications", windowId: 1 }
			])

			await tabSortService.stripAllIndexPrefixes()

			expect(mockBrowser.tabGroups.update).toHaveBeenCalledTimes(1)
			expect(mockBrowser.tabGroups.update).toHaveBeenCalledWith(2, {
				title: "Communications"
			})
		})

		it("should handle errors gracefully", async () => {
			mockBrowser.tabGroups.query.mockRejectedValue(new Error("API error"))

			await expect(tabSortService.stripAllIndexPrefixes()).resolves.toBeUndefined()
		})
	})

	describe("applySorting", () => {
		it("should call sortGroups when sortGroupsAlphabetically is enabled", async () => {
			settings.adopt({ sortGroupsAlphabetically: true })
			mockBrowser.tabGroups.query.mockResolvedValue([
				{ id: 1, title: "B", windowId: 1 },
				{ id: 2, title: "A", windowId: 1 }
			])
			mockBrowser.tabs.query.mockResolvedValue([])

			await tabSortService.applySorting()

			expect(mockBrowser.tabGroups.move).toHaveBeenCalled()
		})

		it("should not call sortGroups when sortGroupsAlphabetically is disabled", async () => {
			settings.adopt({ sortGroupsAlphabetically: false })

			await tabSortService.applySorting()

			expect(mockBrowser.tabGroups.move).not.toHaveBeenCalled()
		})
	})

	describe("CR-08 — explicit window selection", () => {
		it("CR-08-T1 — sortGroups(windowId) sorts that window, not the current one", async () => {
			mockBrowser.windows.getCurrent.mockResolvedValue({ id: 1 })
			mockBrowser.tabGroups.query.mockImplementation(
				async (query: { windowId?: number } = {}) =>
					query.windowId === 2
						? [
								{ id: 10, title: "Beta", windowId: 2 },
								{ id: 11, title: "Alpha", windowId: 2 }
							]
						: query.windowId === 1
							? [{ id: 20, title: "Beta", windowId: 1 }]
							: []
			)
			mockBrowser.tabs.query.mockResolvedValue([])

			await tabSortService.sortGroups(2)

			expect(mockBrowser.tabGroups.query).toHaveBeenCalledWith({ windowId: 2 })
			expect(mockBrowser.tabGroups.query).not.toHaveBeenCalledWith({ windowId: 1 })
			expect(mockBrowser.tabGroups.move).toHaveBeenCalledWith(11, { index: 0 })
			expect(mockBrowser.tabGroups.move).not.toHaveBeenCalledWith(20, expect.anything())
		})

		it("CR-08-T2 — applySorting() without a window keeps using the current window", async () => {
			settings.adopt({ sortGroupsAlphabetically: true })
			mockBrowser.windows.getCurrent.mockResolvedValue({ id: 1 })
			mockBrowser.tabGroups.query.mockResolvedValue([
				{ id: 20, title: "Beta", windowId: 1 },
				{ id: 21, title: "Alpha", windowId: 1 }
			])
			mockBrowser.tabs.query.mockResolvedValue([])

			await tabSortService.applySorting()

			expect(mockBrowser.windows.getCurrent).toHaveBeenCalled()
			expect(mockBrowser.tabGroups.query).toHaveBeenCalledWith({ windowId: 1 })
			expect(mockBrowser.tabGroups.move).toHaveBeenCalledWith(21, { index: 0 })
		})

		it("CR-08-T3 — stripAllIndexPrefixes(windowId) touches only that window", async () => {
			mockBrowser.tabGroups.query.mockImplementation(
				async (query: { windowId?: number } = {}) =>
					query.windowId === 2
						? [{ id: 10, title: "1. Work", windowId: 2 }]
						: [{ id: 20, title: "2. Home", windowId: 1 }]
			)

			await tabSortService.stripAllIndexPrefixes(2)

			expect(mockBrowser.tabGroups.query).toHaveBeenCalledWith({ windowId: 2 })
			expect(mockBrowser.tabGroups.update).toHaveBeenCalledWith(10, { title: "Work" })
			expect(mockBrowser.tabGroups.update).not.toHaveBeenCalledWith(20, expect.anything())
		})
	})

	describe("Firefox compatibility", () => {
		it("should not sort when browser.tabGroups.move is not available", async () => {
			const originalMove = mockBrowser.tabGroups.move
			delete (mockBrowser.tabGroups as Record<string, unknown>).move

			await tabSortService.sortGroups()

			expect(mockBrowser.tabGroups.query).not.toHaveBeenCalled()

			// Restore
			mockBrowser.tabGroups.move = originalMove
		})
	})
})
