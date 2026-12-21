import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { mockBrowser } from "./setup"

// vi.mock is hoisted above module scope, so the spy has to be too
const { persist } = vi.hoisted(() => ({ persist: vi.fn() }))

import { seedProtectedGroupsOnFirstRun } from "../services/FirstRunService"

/**
 * The seeding decides whether a run is the extension's first, which is the
 * only moment it can tell a user's own groups from its own. Each group is
 * seeded into the list of the window that holds it (UI-10).
 */
describe("seedProtectedGroupsOnFirstRun", () => {
	beforeEach(() => {
		vi.clearAllMocks()
		persist.mockResolvedValue(undefined)
		mockBrowser.storage.local.get.mockResolvedValue({})
		mockBrowser.tabGroups.query.mockResolvedValue([])
	})

	afterEach(() => {
		vi.clearAllMocks()
	})

	it("UI-10-T5 — should protect groups that exist on a first run, per window", async () => {
		mockBrowser.tabGroups.query.mockResolvedValue([
			{ id: 1, title: "Shopping", windowId: 1 },
			{ id: 2, title: "Reading", windowId: 2 }
		])

		const result = await seedProtectedGroupsOnFirstRun(persist)

		expect(result).toEqual({ "1": ["Shopping"], "2": ["Reading"] })
		expect(persist).toHaveBeenCalledWith({ "1": ["Shopping"], "2": ["Reading"] })
	})

	it("should do nothing when storage already has keys", async () => {
		mockBrowser.storage.local.get.mockResolvedValue({ autoGroupingEnabled: true })
		mockBrowser.tabGroups.query.mockResolvedValue([{ id: 1, title: "Shopping", windowId: 1 }])

		const result = await seedProtectedGroupsOnFirstRun(persist)

		expect(result).toEqual({})
		expect(persist).not.toHaveBeenCalled()
	})

	it("should protect nothing on a first run with no groups", async () => {
		const result = await seedProtectedGroupsOnFirstRun(persist)

		expect(result).toEqual({})
	})

	it("should mark the first run as done even when there was nothing to protect", async () => {
		// MV3 shuts down idle service workers, and storage stays empty until the
		// user changes a setting. Without this marker the next restart looks like a
		// fresh install and protects groups the extension created itself.
		await seedProtectedGroupsOnFirstRun(persist)

		expect(persist).toHaveBeenCalledWith({})
	})

	it("should not seed again once the first run has been marked", async () => {
		await seedProtectedGroupsOnFirstRun(persist)

		// Second start: the marker written above means storage is no longer empty
		mockBrowser.storage.local.get.mockResolvedValue({ protectedGroupsByWindow: {} })
		mockBrowser.tabGroups.query.mockResolvedValue([{ id: 1, title: "Example", windowId: 1 }])
		persist.mockClear()

		const result = await seedProtectedGroupsOnFirstRun(persist)

		expect(result).toEqual({})
		expect(persist).not.toHaveBeenCalled()
	})

	it("should skip untitled groups", async () => {
		mockBrowser.tabGroups.query.mockResolvedValue([
			{ id: 1, title: "Shopping", windowId: 1 },
			{ id: 2, title: "", windowId: 1 },
			{ id: 3, title: undefined, windowId: 1 }
		])

		await seedProtectedGroupsOnFirstRun(persist)

		expect(persist).toHaveBeenCalledWith({ "1": ["Shopping"] })
	})

	it("should keep the same title in two windows as two window entries", async () => {
		mockBrowser.tabGroups.query.mockResolvedValue([
			{ id: 1, title: "Shopping", windowId: 1 },
			{ id: 2, title: "Shopping", windowId: 2 }
		])

		await seedProtectedGroupsOnFirstRun(persist)

		expect(persist).toHaveBeenCalledWith({ "1": ["Shopping"], "2": ["Shopping"] })
	})

	it("UI-05-T6 — seeds one entry per name in each window, whatever the case", async () => {
		mockBrowser.tabGroups.query.mockResolvedValue([
			{ id: 1, title: "Work", windowId: 1 },
			{ id: 2, title: "work", windowId: 2 },
			{ id: 3, title: "1. WORK", windowId: 1 },
			{ id: 4, title: "Docs", windowId: 1 }
		])

		await seedProtectedGroupsOnFirstRun(persist)

		expect(persist).toHaveBeenCalledWith({
			"1": ["Work", "Docs"],
			"2": ["work"]
		})
	})

	it("should not block startup when the storage read fails", async () => {
		mockBrowser.storage.local.get.mockRejectedValue(new Error("storage unavailable"))

		await expect(seedProtectedGroupsOnFirstRun(persist)).resolves.toEqual({})
	})

	it("should do nothing when the browser has no tab groups API", async () => {
		const original = mockBrowser.tabGroups
		// @ts-expect-error — simulating a browser without tabGroups
		mockBrowser.tabGroups = undefined

		try {
			await expect(seedProtectedGroupsOnFirstRun(persist)).resolves.toEqual({})
			expect(persist).not.toHaveBeenCalled()
		} finally {
			mockBrowser.tabGroups = original
		}
	})
})
