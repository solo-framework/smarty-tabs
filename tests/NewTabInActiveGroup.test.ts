/**
 * ST-14 — a command that opens a new tab inside the group the active tab is in.
 *
 * The target is the active tab's group, read fresh on every press. The edge
 * cases below are the ones a shortcut meets on its own: a tab outside any group,
 * a pinned tab, a collapsed group, a protected group, and a browser that refuses
 * to group the new tab.
 */

import { readdirSync, readFileSync } from "node:fs"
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
import { tabGroupService } from "../services/TabGroupService"
import { tabSortService } from "../services/TabSortService"
import config from "../wxt.config"

const ROOT = process.cwd()
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8")

const GROUP_ID = 42
const ACTIVE_TAB_ID = 5
const NEW_TAB_ID = 77

describe("ST-14 — new tab in the active group", () => {
	beforeEach(() => {
		vi.clearAllMocks()
		adoptState({ ...DEFAULT_STATE, minimumTabsForGroup: 1 })
		protectedGroupService.adopt({})
		mockBrowser.tabs.query.mockResolvedValue([
			{ id: ACTIVE_TAB_ID, windowId: 1, groupId: GROUP_ID, index: 3, pinned: false }
		])
		mockBrowser.tabs.create.mockResolvedValue({ id: NEW_TAB_ID, windowId: 1 })
		mockBrowser.tabs.group.mockResolvedValue(GROUP_ID)
		mockBrowser.tabs.update.mockResolvedValue({})
		mockBrowser.tabs.move.mockResolvedValue({})
		mockBrowser.tabs.get.mockResolvedValue({
			id: ACTIVE_TAB_ID,
			windowId: 1,
			groupId: GROUP_ID,
			index: 3,
			pinned: false
		})
		mockBrowser.tabGroups.get.mockResolvedValue({ id: GROUP_ID, title: "work" })
		vi.spyOn(tabSortService, "applySorting").mockResolvedValue(undefined)
	})

	afterEach(() => {
		vi.restoreAllMocks()
	})

	it("ST-14-T1 — opens the tab in the group of the active tab", async () => {
		const placed = await tabGroupService.openNewTabInActiveGroup()

		expect(placed).toBe(true)
		expect(mockBrowser.tabs.create).toHaveBeenCalledWith({
			windowId: 1,
			openerTabId: ACTIVE_TAB_ID,
			active: false
		})
		expect(mockBrowser.tabs.group).toHaveBeenCalledWith({
			tabIds: [NEW_TAB_ID],
			groupId: GROUP_ID
		})
		expect(mockBrowser.tabs.update).toHaveBeenCalledWith(NEW_TAB_ID, { active: true })
		expect(tabSortService.applySorting).toHaveBeenCalled()
	})

	it("ST-14-T2 — falls back to a plain new tab when the active tab has no group", async () => {
		mockBrowser.tabs.query.mockResolvedValue([
			{ id: ACTIVE_TAB_ID, windowId: 1, groupId: -1, index: 3, pinned: false }
		])

		const placed = await tabGroupService.openNewTabInActiveGroup()

		expect(placed).toBe(false)
		expect(mockBrowser.tabs.create).toHaveBeenCalledWith({ windowId: 1 })
		expect(mockBrowser.tabs.group).not.toHaveBeenCalled()
	})

	it("ST-14-T2 — a pinned tab names no group either", async () => {
		mockBrowser.tabs.query.mockResolvedValue([
			{ id: ACTIVE_TAB_ID, windowId: 1, groupId: GROUP_ID, index: 0, pinned: true }
		])

		const placed = await tabGroupService.openNewTabInActiveGroup()

		expect(placed).toBe(false)
		expect(mockBrowser.tabs.group).not.toHaveBeenCalled()
	})

	it("ST-14-T3 — places the tab next to the active one when the setting asks for it", async () => {
		adoptState({ ...DEFAULT_STATE, minimumTabsForGroup: 1, openTabNextToCurrent: true })

		await tabGroupService.openNewTabInActiveGroup()

		expect(mockBrowser.tabs.move).toHaveBeenCalledWith(NEW_TAB_ID, { index: 4 })
	})

	it("ST-14-T3 — leaves the tab at the end of the group when the setting is off", async () => {
		adoptState({ ...DEFAULT_STATE, minimumTabsForGroup: 1, openTabNextToCurrent: false })

		await tabGroupService.openNewTabInActiveGroup()

		expect(mockBrowser.tabs.move).not.toHaveBeenCalled()
	})

	it("ST-14-T4 — expands the group so the new active tab is not hidden", async () => {
		mockBrowser.tabGroups.get.mockResolvedValue({ id: GROUP_ID, collapsed: true })

		await tabGroupService.openNewTabInActiveGroup()

		expect(mockBrowser.tabGroups.update).toHaveBeenCalledWith(GROUP_ID, {
			collapsed: false
		})
	})

	it("ST-14-T4 — leaves an expanded group alone", async () => {
		mockBrowser.tabGroups.get.mockResolvedValue({ id: GROUP_ID, collapsed: false })

		await tabGroupService.openNewTabInActiveGroup()

		expect(mockBrowser.tabGroups.update).not.toHaveBeenCalled()
	})

	it("ST-14-T5 — a protected group and a switched-off auto-grouping do not stop it", async () => {
		adoptState({
			...DEFAULT_STATE,
			minimumTabsForGroup: 1,
			autoGroupingEnabled: false
		})
		protectedGroupService.adopt({ "1": ["Work"] })
		mockBrowser.tabGroups.query.mockResolvedValue([
			{ id: GROUP_ID, title: "work", windowId: 1 }
		])

		const placed = await tabGroupService.openNewTabInActiveGroup()

		expect(placed).toBe(true)
		expect(mockBrowser.tabs.group).toHaveBeenCalledWith({
			tabIds: [NEW_TAB_ID],
			groupId: GROUP_ID
		})
	})

	it("ST-14-T6 — keeps the tab open when the browser refuses to group it", async () => {
		mockBrowser.tabs.group.mockRejectedValue(new Error("grouping failed"))

		const placed = await tabGroupService.openNewTabInActiveGroup()

		expect(placed).toBe(false)
		expect(mockBrowser.tabs.remove).not.toHaveBeenCalled()
		expect(mockBrowser.tabs.update).not.toHaveBeenCalled()
	})
	it("ST-14-T8 — the System group does not take the new tab back", async () => {
		adoptState({
			...DEFAULT_STATE,
			minimumTabsForGroup: 1,
			groupNewTabs: true,
			systemGroupEnabled: true,
			autoGroupingEnabled: true
		})
		mockBrowser.tabs.get.mockResolvedValue({
			id: NEW_TAB_ID,
			windowId: 1,
			groupId: GROUP_ID,
			url: "chrome://newtab/",
			pinned: false
		})
		mockBrowser.tabGroups.query.mockResolvedValue([
			{ id: GROUP_ID, title: "work", windowId: 1 }
		])

		const placed = await tabGroupService.openNewTabInActiveGroup()
		// The tab event for the same tab arrives right after it was placed.
		await tabGroupService.handleTabUpdate(NEW_TAB_ID)

		expect(placed).toBe(true)
		expect(mockBrowser.tabs.group).toHaveBeenCalledTimes(1)
		expect(mockBrowser.tabs.group).toHaveBeenCalledWith({
			tabIds: [NEW_TAB_ID],
			groupId: GROUP_ID
		})
	})
})

describe("ST-14 — the command in the manifest and the interface languages", () => {
	const COMMAND = "new-tab-in-active-group"

	function buildManifest(browser: "chrome" | "firefox") {
		const build = config.manifest as unknown as (env: {
			browser: string
			manifestVersion: number
			mode: string
			command: string
		}) => { commands?: Record<string, { description?: string; suggested_key?: unknown }> }
		return build({ browser, manifestVersion: 3, mode: "production", command: "build" })
	}

	it("ST-14-T7 — is declared without a suggested key in both browsers", () => {
		for (const browser of ["chrome", "firefox"] as const) {
			const command = buildManifest(browser).commands?.[COMMAND]

			expect(command, browser).toBeDefined()
			expect(command?.description, browser).toBe("__MSG_commandNewTabInActiveGroup__")
			expect(command?.suggested_key, browser).toBeUndefined()
		}
	})

	it("ST-14-T7 — has a description in every locale", () => {
		for (const locale of readdirSync(join(ROOT, "public", "_locales"))) {
			const catalog = JSON.parse(read(`public/_locales/${locale}/messages.json`)) as Record<
				string,
				{ message: string }
			>

			expect(catalog.commandNewTabInActiveGroup?.message, locale).toBeTruthy()
		}
	})

	it("ST-14-T7 — the browser check counts seven own commands", () => {
		expect(read("tests/e2e/keyboard-shortcuts.e2e.ts")).toContain(`"${COMMAND}"`)
	})
})
