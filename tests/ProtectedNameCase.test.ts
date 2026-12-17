/**
 * UI-05 — case is not part of a protected group's name.
 *
 * The name is the group's identity. Two groups called "Work" and "work" look the
 * same in the strip and only the extension can tell them apart, so every
 * comparison goes through `protectedNameKey`: normalised, then case-folded.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_STATE } from "../types/storage"
import { adoptState } from "./helpers/state"
import { mockBrowser } from "./setup"

vi.mock("../utils/storage", async () => ({
	...(await import("./helpers/storage")).settingsStorageItems(),
	getGroupColor: vi.fn().mockResolvedValue(null),
	updateGroupColor: vi.fn().mockResolvedValue(undefined),
	groupColorMapping: {
		getValue: vi.fn().mockResolvedValue({})
	}
}))

import { protectedGroupService } from "../services/ProtectedGroupService"
import { settings } from "../services/Settings"
import { tabGroupService } from "../services/TabGroupService"
import { groupTitleMatchesName, protectedNameKey } from "../utils/ProtectedGroupName"

describe("UI-05 — protected group names ignore case", () => {
	const PROTECTED_GROUP_ID = 42

	beforeEach(() => {
		vi.clearAllMocks()
		adoptState({ ...DEFAULT_STATE, minimumTabsForGroup: 1 })
		protectedGroupService.adopt({})
		settings.adopt({ autoGroupingEnabled: true })
		mockBrowser.tabGroups.query.mockResolvedValue([])
	})

	afterEach(() => {
		vi.clearAllMocks()
	})

	function protect(...titles: string[]): void {
		adoptState({ ...DEFAULT_STATE, minimumTabsForGroup: 1 })
		protectedGroupService.adopt({ "1": titles })
		settings.adopt({ autoGroupingEnabled: true })
	}

	it("UI-05-T1 — one key for case, spaces and the sort-index prefix", () => {
		expect(protectedNameKey("Work")).toBe(protectedNameKey("  work "))
		expect(protectedNameKey("Work")).toBe(protectedNameKey("1. WORK"))
		expect(groupTitleMatchesName("work", "Work")).toBe(true)
		expect(groupTitleMatchesName("1. WORK", "work")).toBe(true)
		expect(groupTitleMatchesName("Workshop", "Work")).toBe(false)
	})

	it("UI-05-T2 — a title that differs only in case is still protected", () => {
		protect("Work")

		expect(tabGroupService.isProtectedTitle(1, "work")).toBe(true)
		expect(tabGroupService.isProtectedTitle(1, "3. WORK")).toBe(true)
		expect(tabGroupService.isProtectedTitle(1, "Workshop")).toBe(false)
		expect(tabGroupService.isProtectedTitle(2, "work")).toBe(false)
	})

	it("UI-05-T2 — auto-grouping leaves a tab in such a group alone", async () => {
		protect("Work")
		mockBrowser.tabGroups.get.mockResolvedValue({ id: PROTECTED_GROUP_ID, title: "work" })
		mockBrowser.tabs.get.mockResolvedValue({
			id: 1,
			url: "https://example.com",
			pinned: false,
			windowId: 1,
			groupId: PROTECTED_GROUP_ID
		})
		mockBrowser.tabs.query.mockResolvedValue([
			{
				id: 1,
				url: "https://example.com",
				pinned: false,
				windowId: 1,
				groupId: PROTECTED_GROUP_ID
			}
		])

		const result = await tabGroupService.handleTabUpdate(1)

		expect(result).toBe(false)
		expect(mockBrowser.tabs.group).not.toHaveBeenCalled()
		expect(mockBrowser.tabs.ungroup).not.toHaveBeenCalled()
	})

	it("UI-05-T3 — protecting another case does not add a second entry", async () => {
		protect("Work")

		await protectedGroupService.protect(1, "WORK")

		expect(protectedGroupService.getTitles(1)).toEqual(["Work"])
	})

	it("UI-05-T3 — unprotecting removes every case variant", async () => {
		protect("Work", "Docs", "work")

		await protectedGroupService.unprotect(1, " 1. WORK ")

		expect(protectedGroupService.getTitles(1)).toEqual(["Docs"])
	})

	it("UI-05-T4 — a group with the same name in another case is refused", async () => {
		adoptState({ ...DEFAULT_STATE, minimumTabsForGroup: 1 })
		protectedGroupService.adopt({ "1": ["PROJECT"] })
		settings.adopt({ autoGroupingEnabled: false })
		mockBrowser.tabGroups.query.mockResolvedValue([{ id: 5, title: "project", windowId: 1 }])

		const result = await tabGroupService.createProtectedGroup("Project", 1)

		expect(result).toEqual({ success: false, error: "duplicate" })
		expect(mockBrowser.tabs.create).not.toHaveBeenCalled()
	})

	it("UI-05-T5 — a protection recorded in another case survives a failed attempt", async () => {
		adoptState({ ...DEFAULT_STATE, minimumTabsForGroup: 1 })
		protectedGroupService.adopt({ "1": ["work"] })
		settings.adopt({ autoGroupingEnabled: false })
		mockBrowser.tabs.create.mockResolvedValue({ id: 77, windowId: 1 })
		mockBrowser.tabs.group.mockRejectedValue(new Error("grouping failed"))

		const result = await tabGroupService.createProtectedGroup("Work", 1)

		expect(result).toEqual({ success: false, error: "failed" })
		expect(protectedGroupService.getTitles(1)).toEqual(["work"])
	})
})
