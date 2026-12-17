import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_STATE } from "../types/storage"

const { autoGroupingItem } = vi.hoisted(() => ({
	autoGroupingItem: {
		getValue: vi.fn().mockResolvedValue(true),
		setValue: vi.fn().mockResolvedValue(undefined),
		watch: vi.fn(() => () => {})
	}
}))

vi.mock("../utils/storage", async () => ({
	...(await import("./helpers/storage")).settingsStorageItems(),
	autoGroupingEnabled: autoGroupingItem,
	getGroupColor: vi.fn().mockResolvedValue(null),
	updateGroupColor: vi.fn().mockResolvedValue(undefined),
	groupColorMapping: { getValue: vi.fn().mockResolvedValue({}) }
}))

const {
	groupAllTabs,
	groupAllTabsManually,
	ungroupAllTabs,
	toggleAllGroupsCollapse,
	openNewTabInActiveGroup
} = vi.hoisted(() => ({
	groupAllTabs: vi.fn(),
	groupAllTabsManually: vi.fn(),
	ungroupAllTabs: vi.fn(),
	toggleAllGroupsCollapse: vi.fn(),
	openNewTabInActiveGroup: vi.fn()
}))

const { switchToPreviousTab } = vi.hoisted(() => ({
	switchToPreviousTab: vi.fn()
}))

const { openProtectedGroupDialogFromShortcut } = vi.hoisted(() => ({
	openProtectedGroupDialogFromShortcut: vi.fn()
}))

vi.mock("../services/TabGroupService", () => ({
	tabGroupService: {
		groupAllTabs,
		groupAllTabsManually,
		ungroupAllTabs,
		toggleAllGroupsCollapse,
		openNewTabInActiveGroup
	}
}))

vi.mock("../services/PreviousTabService", () => ({
	previousTabService: {
		switchToPreviousTab
	}
}))

vi.mock("../services/ProtectedGroupShortcutService", () => ({
	openProtectedGroupDialogFromShortcut
}))

import { COMMANDS, handleCommand } from "../services/CommandService"
import { settings, tabGroupState } from "../services/Settings"
import { runSettingReactions } from "../services/SettingsReactions"

/**
 * Keyboard commands run the same service calls as the popup buttons, so a
 * shortcut and a click cannot drift apart.
 */
describe("CommandService", () => {
	beforeEach(() => {
		vi.clearAllMocks()
		groupAllTabs.mockResolvedValue(true)
		groupAllTabsManually.mockResolvedValue(true)
		ungroupAllTabs.mockResolvedValue(true)
		toggleAllGroupsCollapse.mockResolvedValue({ isCollapsed: true })
		switchToPreviousTab.mockResolvedValue(1)
		settings.adopt(DEFAULT_STATE)
		settings.registerReactions(runSettingReactions)
	})

	afterEach(() => {
		vi.clearAllMocks()
	})

	it("should group all tabs", async () => {
		expect(await handleCommand(COMMANDS.GROUP_ALL_TABS)).toBe(true)
		expect(groupAllTabsManually).toHaveBeenCalledTimes(1)
	})

	it("should ungroup all tabs", async () => {
		expect(await handleCommand(COMMANDS.UNGROUP_ALL_TABS)).toBe(true)
		expect(ungroupAllTabs).toHaveBeenCalledTimes(1)
	})

	it("should toggle collapse", async () => {
		expect(await handleCommand(COMMANDS.TOGGLE_COLLAPSE)).toBe(true)
		expect(toggleAllGroupsCollapse).toHaveBeenCalledTimes(1)
	})

	it("ST-06-T11 — should switch to the previous tab", async () => {
		expect(await handleCommand(COMMANDS.SWITCH_TO_PREVIOUS_TAB)).toBe(true)
		expect(switchToPreviousTab).toHaveBeenCalledTimes(1)
	})

	it("ST-14-T7 — should open a new tab in the active group", async () => {
		openNewTabInActiveGroup.mockResolvedValue(true)

		expect(await handleCommand(COMMANDS.NEW_TAB_IN_ACTIVE_GROUP)).toBe(true)
		expect(openNewTabInActiveGroup).toHaveBeenCalledTimes(1)
	})

	it("ST-14-T7 — the press counts even when the tab could not be grouped", async () => {
		openNewTabInActiveGroup.mockResolvedValue(false)

		expect(await handleCommand(COMMANDS.NEW_TAB_IN_ACTIVE_GROUP)).toBe(true)
	})

	it("ST-15-T2 — should open the protected group form dialog", async () => {
		expect(await handleCommand(COMMANDS.CREATE_PROTECTED_GROUP)).toBe(true)
		expect(openProtectedGroupDialogFromShortcut).toHaveBeenCalledTimes(1)
	})

	describe("toggle auto-grouping", () => {
		it("should turn it off and persist that", async () => {
			settings.adopt({ autoGroupingEnabled: true })

			await handleCommand(COMMANDS.TOGGLE_AUTO_GROUPING)

			expect(tabGroupState.autoGroupingEnabled).toBe(false)
			expect(autoGroupingItem.setValue).toHaveBeenCalledWith(false)
			expect(groupAllTabs).not.toHaveBeenCalled()
		})

		it("should turn it on and group straight away", async () => {
			settings.adopt({ autoGroupingEnabled: false })

			await handleCommand(COMMANDS.TOGGLE_AUTO_GROUPING)

			expect(tabGroupState.autoGroupingEnabled).toBe(true)
			expect(autoGroupingItem.setValue).toHaveBeenCalledWith(true)
			expect(groupAllTabs).toHaveBeenCalledTimes(1)
		})
	})

	it("should ignore commands it does not own", async () => {
		expect(await handleCommand("_execute_action")).toBe(false)
		expect(await handleCommand("something-else")).toBe(false)

		expect(groupAllTabsManually).not.toHaveBeenCalled()
		expect(ungroupAllTabs).not.toHaveBeenCalled()
		expect(toggleAllGroupsCollapse).not.toHaveBeenCalled()
		expect(switchToPreviousTab).not.toHaveBeenCalled()
		expect(autoGroupingItem.setValue).not.toHaveBeenCalled()
	})
})
