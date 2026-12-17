/**
 * UI-04 — creating a group that is protected from the start.
 *
 * Two layers: the pure name rules, and the service method that writes the
 * title, creates the tab and rolls both back if the browser refuses.
 */

import { readFileSync } from "node:fs"
import { join } from "node:path"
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
import { tabSortService } from "../services/TabSortService"
import { renderSettingsScreen } from "../ui/settingsView"
import {
	groupTitleMatchesName,
	normalizeProtectedGroupName,
	validateProtectedGroupName
} from "../utils/ProtectedGroupName"
import { updateGroupColor } from "../utils/storage"

const ROOT = process.cwd()
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8")
const updateGroupColorMock = vi.mocked(updateGroupColor)

describe("UI-04 — protected group name", () => {
	it("UI-04-T1 — trims and strips the sort-index prefix", () => {
		expect(normalizeProtectedGroupName("  1. Work  ")).toBe("Work")
		expect(normalizeProtectedGroupName("Work")).toBe("Work")
	})

	it("UI-04-T1 — rejects an empty name, whitespace and a bare prefix", () => {
		expect(validateProtectedGroupName("")).toBe("empty")
		expect(validateProtectedGroupName("   ")).toBe("empty")
		expect(validateProtectedGroupName("1. ")).toBe("empty")
	})

	it("UI-04-T1 — rejects a name longer than 50 characters", () => {
		expect(validateProtectedGroupName("a".repeat(51))).toBe("too-long")
		expect(validateProtectedGroupName("a".repeat(50))).toBeNull()
	})

	it("UI-04-T2 — reserves the System title in any case", () => {
		expect(validateProtectedGroupName("System")).toBe("reserved")
		expect(validateProtectedGroupName("system")).toBe("reserved")
		expect(validateProtectedGroupName("1. SYSTEM")).toBe("reserved")
		expect(validateProtectedGroupName("System pages")).toBeNull()
	})

	it("UI-04-T3 — compares titles after the same normalisation", () => {
		expect(groupTitleMatchesName("1. Work", "Work")).toBe(true)
		expect(groupTitleMatchesName("Workshop", "Work")).toBe(false)
		expect(groupTitleMatchesName(undefined, "Work")).toBe(false)
	})
})

describe("UI-04 — createProtectedGroup", () => {
	beforeEach(() => {
		vi.clearAllMocks()
		adoptState({ ...DEFAULT_STATE, minimumTabsForGroup: 1 })
		protectedGroupService.adopt({})
		settings.adopt({ autoGroupingEnabled: false })
		mockBrowser.tabGroups.query.mockResolvedValue([])
		mockBrowser.tabs.create.mockResolvedValue({ id: 77, windowId: 1 })
		mockBrowser.tabs.group.mockResolvedValue(99)
		mockBrowser.tabs.update.mockResolvedValue({})
		mockBrowser.tabs.remove.mockResolvedValue(undefined)
		vi.spyOn(tabSortService, "applySorting").mockResolvedValue(undefined)
	})

	afterEach(() => {
		vi.restoreAllMocks()
		protectedGroupService.adopt({})
	})

	function group(id: number, title: string, windowId: number) {
		return { id, title, windowId }
	}

	it("UI-04-T3 — refuses a title that exists in the target window", async () => {
		mockBrowser.tabGroups.query.mockResolvedValue([group(1, "Work", 1)])

		const result = await tabGroupService.createProtectedGroup("Work", 1)

		expect(result).toEqual({ success: false, error: "duplicate" })
		expect(mockBrowser.tabs.create).not.toHaveBeenCalled()
	})

	it("UI-04-T3 — allows the same title in another window", async () => {
		mockBrowser.tabGroups.query.mockImplementation(async (query: { windowId?: number } = {}) =>
			query.windowId === 2 ? [group(2, "Work", 2)] : []
		)

		const result = await tabGroupService.createProtectedGroup("Work", 1)

		expect(result.success).toBe(true)
	})

	it("UI-04-T3 — a numbered title still counts as the same name", async () => {
		mockBrowser.tabGroups.query.mockResolvedValue([group(1, "1. Work", 1)])

		const result = await tabGroupService.createProtectedGroup("Work", 1)

		expect(result).toEqual({ success: false, error: "duplicate" })
	})

	it("UI-04-T4 — protects the title before the tab exists", async () => {
		let protectedBeforeCreate = false
		mockBrowser.tabs.create.mockImplementation(async () => {
			protectedBeforeCreate = protectedGroupService.getTitles(1).includes("Work")
			return { id: 77, windowId: 1 }
		})

		const result = await tabGroupService.createProtectedGroup("  1. Work  ", 1)

		expect(result).toMatchObject({
			success: true,
			title: "Work",
			groupId: 99,
			tabId: 77
		})
		expect(protectedBeforeCreate).toBe(true)
		expect(mockBrowser.tabs.create).toHaveBeenCalledWith({ windowId: 1, active: false })
		expect(mockBrowser.tabs.group).toHaveBeenCalledWith({ tabIds: [77] })

		const update = mockBrowser.tabGroups.update.mock.calls[0]
		expect(update[0]).toBe(99)
		expect(update[1].title).toBe("Work")
		expect(update[1].color).toEqual(expect.any(String))
		expect(updateGroupColorMock).toHaveBeenCalledWith("Work", update[1].color)
		expect(mockBrowser.tabs.update).toHaveBeenCalledWith(77, { active: true })
		expect(tabSortService.applySorting).toHaveBeenCalled()
	})

	it("UI-04-T5 — reuses a title that is already protected", async () => {
		protectedGroupService.adopt({ "1": ["Work"] })

		const result = await tabGroupService.createProtectedGroup("Work", 1)

		expect(result.success).toBe(true)
		expect(protectedGroupService.getTitles(1)).toEqual(["Work"])
	})

	it("UI-04-T6 — closes the tab and removes the added title on failure", async () => {
		mockBrowser.tabs.group.mockRejectedValue(new Error("grouping failed"))

		const result = await tabGroupService.createProtectedGroup("Work", 1)

		expect(result).toEqual({ success: false, error: "failed" })
		expect(mockBrowser.tabs.remove).toHaveBeenCalledWith(77)
		expect(protectedGroupService.getTitles(1)).not.toContain("Work")
	})

	it("UI-04-T6 — keeps a title that was protected before the attempt", async () => {
		protectedGroupService.adopt({ "1": ["Work"] })
		mockBrowser.tabs.group.mockRejectedValue(new Error("grouping failed"))

		const result = await tabGroupService.createProtectedGroup("Work", 1)

		expect(result).toEqual({ success: false, error: "failed" })
		expect(protectedGroupService.getTitles(1)).toEqual(["Work"])
	})
})

describe("UI-04 — settings view and documentation", () => {
	const rendered = renderSettingsScreen({ frame: "popup" })
	const CATALOGS = ["en", "de", "es", "ru"] as const
	const DIALOG_KEYS = [
		"settingProtectedGroupsCreate",
		"settingProtectedGroupsHelp",
		"protectedGroupDialogTitle",
		"protectedGroupNameLabel",
		"protectedGroupNamePlaceholder",
		"protectedGroupNote",
		"protectedGroupDuplicate",
		"protectedGroupReserved",
		"protectedGroupInvalidName",
		"protectedGroupCreate",
		"protectedGroupCancel",
		"protectedGroupFailed"
	] as const

	it("UI-04-T7 — the row and its button are always visible", () => {
		expect(rendered).toContain('class="setting-row" id="protectedGroupsContainer"')
		expect(rendered).toContain('id="createProtectedGroupButton"')
		expect(rendered).toContain('id="protectedGroupsHelp"')
		expect(rendered).not.toContain('class="help-text hidden" id="protectedGroupsHelp"')
	})

	it("UI-04-T7 — only the chips are hidden while the list is empty", () => {
		expect(rendered).toContain('class="chip-list hidden" id="protectedGroupsList"')
	})

	it("UI-04-T7 — every dialog string exists in all four catalogs", () => {
		for (const locale of CATALOGS) {
			const catalog = JSON.parse(read(`public/_locales/${locale}/messages.json`)) as Record<
				string,
				{ message: string }
			>

			for (const key of DIALOG_KEYS) {
				expect(catalog[key], `${locale}: ${key}`).toBeDefined()
				expect(catalog[key].message.length, `${locale}: ${key}`).toBeGreaterThan(0)
			}
		}
	})

	it("UI-04-T8 — the docs name the button as a second way to protect a group", () => {
		expect(read("docs/FEATURES.md")).toContain("Create protected group")
		expect(read("entrypoints/help.unlisted/index.html")).toContain("Создать защищённую группу")
	})
})
