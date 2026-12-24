import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_STATE } from "../types/storage"
import { mockBrowser } from "./setup"

/**
 * Tests for the "a tab close is layout-neutral" decision (ADR 0001).
 *
 * These tests drive the real background listeners with mocked services and a
 * mocked browser so they fail until the close path stops sorting, stops
 * sweeping the minimum-tabs threshold, and stops treating a close-induced
 * activation as a first view.
 */

const h = vi.hoisted(() => ({
	getGroupColor: vi.fn(),
	updateGroupColor: vi.fn().mockResolvedValue(undefined),
	initI18n: vi.fn().mockResolvedValue(undefined),
	seedProtectedGroupsOnFirstRun: vi.fn().mockResolvedValue([]),
	handleCommand: vi.fn(),
	contextMenuInitialize: vi.fn().mockResolvedValue(undefined),
	rulesGetCustomRules: vi.fn().mockReturnValue({})
}))

vi.mock("../utils/storage", async () => ({
	...(await import("./helpers/storage")).settingsStorageItems(),
	getGroupColor: h.getGroupColor,
	updateGroupColor: h.updateGroupColor,
	groupColorMapping: {
		getValue: vi.fn().mockResolvedValue({}),
		setValue: vi.fn().mockResolvedValue(undefined)
	},
	groupTitleById: {
		getValue: vi.fn().mockResolvedValue({}),
		setValue: vi.fn().mockResolvedValue(undefined)
	},
	cachedAiSuggestions: {
		getValue: vi.fn().mockResolvedValue(null),
		setValue: vi.fn().mockResolvedValue(undefined)
	}
}))

vi.mock("../services/ai", () => ({
	aiService: {
		initialize: vi.fn().mockResolvedValue(undefined),
		updateFromStorage: vi.fn(),
		isEnabled: vi.fn().mockReturnValue(false),
		getSettings: vi.fn().mockReturnValue({}),
		getModelStatus: vi.fn().mockReturnValue({}),
		getAvailableModels: vi.fn().mockReturnValue([])
	},
	webLlmProvider: {}
}))

vi.mock("../services/ContextMenuService", () => ({
	contextMenuService: {
		attachClickListener: vi.fn(),
		initialize: h.contextMenuInitialize,
		refreshRuleSubMenuItems: vi.fn().mockResolvedValue(undefined)
	}
}))

vi.mock("../services/RulesService", () => ({
	rulesService: {
		initialize: vi.fn().mockResolvedValue(undefined),
		adopt: vi.fn(),
		hasTitleRules: vi.fn().mockReturnValue(false),
		findMatchingRule: vi.fn().mockResolvedValue(null),
		findCatchAllRule: vi.fn().mockResolvedValue(null),
		findBlacklistMatch: vi.fn().mockResolvedValue(null),
		getCustomRules: h.rulesGetCustomRules,
		isCatchAllRule: vi.fn().mockReturnValue(false)
	}
}))

vi.mock("../services/FirstRunService", () => ({
	seedProtectedGroupsOnFirstRun: h.seedProtectedGroupsOnFirstRun
}))

vi.mock("../services/CommandService", () => ({
	handleCommand: h.handleCommand
}))

vi.mock("../utils/i18n", () => ({
	initI18n: h.initI18n,
	t: (key: string) => key
}))

vi.mock("../utils/AiResponseParser", () => ({
	parseAiRuleResponse: vi.fn(),
	parseAiSuggestionResponse: vi.fn(),
	parseConflictResolutionResponse: vi.fn()
}))

vi.mock("../utils/PromptTemplates", () => ({
	conflictResolutionPrompt: vi.fn(),
	ruleGenerationPrompt: vi.fn(),
	tabGroupSuggestionPrompt: vi.fn()
}))

vi.mock("../utils/RuleConflictDetector", () => ({
	detectConflicts: vi.fn().mockReturnValue([])
}))

vi.mock("../utils/withTabEditRetry", () => ({
	withTabEditRetry: <T>(fn: () => Promise<T>) => fn()
}))

import { tabCloseFocusService } from "../services/TabCloseFocusService"
import { tabGroupService } from "../services/TabGroupService"
import { tabSortService } from "../services/TabSortService"
import { adoptState } from "./helpers/state"

type Listener = (...args: unknown[]) => Promise<void> | void

let onRemoved: Listener
let onActivated: Listener
let onGroupRemoved: Listener

beforeAll(async () => {
	vi.stubGlobal("defineBackground", (callback: () => void) => {
		callback()
	})

	await import("../entrypoints/background")

	// Wait for the service-worker start-up path to finish loading state.
	await vi.waitFor(() => expect(h.initI18n).toHaveBeenCalled())
	await new Promise(resolve => setTimeout(resolve, 10))

	onRemoved = mockBrowser.tabs.onRemoved.addListener.mock.calls[0][0] as Listener
	onActivated = mockBrowser.tabs.onActivated.addListener.mock.calls[0][0] as Listener
	onGroupRemoved = mockBrowser.tabGroups.onRemoved.addListener.mock.calls[0][0] as Listener
})

function resetState(overrides: Partial<typeof DEFAULT_STATE> = {}): void {
	adoptState({ ...DEFAULT_STATE, ...overrides })
}

afterEach(() => {
	vi.restoreAllMocks()
})

beforeEach(() => {
	vi.clearAllMocks()
	h.getGroupColor.mockResolvedValue(null)
	h.rulesGetCustomRules.mockReturnValue({})
	mockBrowser.tabs.query.mockResolvedValue([])
	mockBrowser.tabs.get.mockResolvedValue({})
	mockBrowser.tabs.group.mockResolvedValue(1)
	mockBrowser.tabs.ungroup.mockResolvedValue(undefined)
	mockBrowser.tabs.move.mockResolvedValue({})
	mockBrowser.tabGroups.query.mockResolvedValue([])
	mockBrowser.tabGroups.update.mockResolvedValue({})
	mockBrowser.tabGroups.get.mockResolvedValue({})
	mockBrowser.tabGroups.move.mockResolvedValue(undefined)
	mockBrowser.windows.getCurrent.mockResolvedValue({ id: 1 })
	resetState()
})

describe("ATG-01 — closing a tab is layout-neutral", () => {
	it("ATG-01-T1 — tabs.onRemoved does not sort the strip", async () => {
		resetState({ autoGroupingEnabled: false, sortGroupsAlphabetically: true })
		const sortSpy = vi.spyOn(tabSortService, "applySorting").mockResolvedValue(undefined)

		await onRemoved(10)

		expect(sortSpy).not.toHaveBeenCalled()
		sortSpy.mockRestore()
	})

	it("ATG-01-T2 — tabGroups.onRemoved does not sort the strip", async () => {
		resetState({ autoGroupingEnabled: false, sortGroupsAlphabetically: true })
		const sortSpy = vi.spyOn(tabSortService, "applySorting").mockResolvedValue(undefined)

		await onGroupRemoved({ id: 1 })

		expect(sortSpy).not.toHaveBeenCalled()
		sortSpy.mockRestore()
	})

	it("ATG-01-T3 — closing a tab does not move tabs or groups", async () => {
		resetState({ autoGroupingEnabled: false, sortGroupsAlphabetically: true })
		mockBrowser.tabGroups.query.mockResolvedValue([{ id: 1, title: "A", windowId: 1 }])
		mockBrowser.tabs.query.mockResolvedValue([
			{
				id: 1,
				index: 0,
				windowId: 1,
				groupId: -1,
				pinned: false,
				url: "https://one.test/"
			},
			{
				id: 2,
				index: 1,
				windowId: 1,
				groupId: 1,
				pinned: false,
				url: "https://a.test/"
			}
		])

		await onRemoved(99)

		expect(mockBrowser.tabs.move).not.toHaveBeenCalled()
		expect(mockBrowser.tabGroups.move).not.toHaveBeenCalled()
	})

	it("ATG-01-T4 — sortGroups never moves an ungrouped tab", async () => {
		resetState({ autoGroupingEnabled: false, sortGroupsAlphabetically: true })
		mockBrowser.tabGroups.query.mockResolvedValue([{ id: 1, title: "A", windowId: 1 }])
		mockBrowser.tabs.query.mockResolvedValue([
			{
				id: 1,
				index: 0,
				windowId: 1,
				groupId: -1,
				pinned: false,
				url: "https://one.test/"
			},
			{
				id: 2,
				index: 1,
				windowId: 1,
				groupId: 1,
				pinned: false,
				url: "https://a.test/"
			}
		])

		await tabSortService.sortGroups()

		expect(mockBrowser.tabs.move).not.toHaveBeenCalled()
	})

	it("ATG-01-T5 — sortGroups moves a group to an explicit index", async () => {
		resetState({ autoGroupingEnabled: false, sortGroupsAlphabetically: true })
		mockBrowser.tabGroups.query.mockResolvedValue([
			{ id: 1, title: "B", windowId: 1 },
			{ id: 2, title: "A", windowId: 1 }
		])
		mockBrowser.tabs.query.mockResolvedValue([
			{ id: 100, index: 0, windowId: 1, groupId: -1, pinned: true, url: "https://pin.test/" },
			{ id: 11, index: 1, windowId: 1, groupId: 1, pinned: false, url: "https://b.test/1" },
			{ id: 12, index: 2, windowId: 1, groupId: 1, pinned: false, url: "https://b.test/2" },
			{ id: 21, index: 3, windowId: 1, groupId: 2, pinned: false, url: "https://a.test/1" },
			{ id: 22, index: 4, windowId: 1, groupId: 2, pinned: false, url: "https://a.test/2" }
		])

		await tabSortService.sortGroups()

		expect(mockBrowser.tabGroups.move).toHaveBeenCalledWith(2, { index: 1 })
		expect(mockBrowser.tabGroups.move).not.toHaveBeenCalledWith(expect.anything(), {
			index: -1
		})
		expect(mockBrowser.tabs.move).not.toHaveBeenCalled()
	})

	it("ATG-01-T6 — explicit sorting orders groups and leaves ungrouped tabs alone", async () => {
		resetState({ autoGroupingEnabled: false, sortGroupsAlphabetically: true })
		mockBrowser.tabGroups.query.mockResolvedValue([
			{ id: 1, title: "B", windowId: 1 },
			{ id: 2, title: "A", windowId: 1 }
		])
		mockBrowser.tabs.query.mockResolvedValue([
			{ id: 10, index: 0, windowId: 1, groupId: -1, pinned: false, url: "https://one.test/" },
			{ id: 11, index: 1, windowId: 1, groupId: 1, pinned: false, url: "https://b.test/" },
			{ id: 21, index: 2, windowId: 1, groupId: 2, pinned: false, url: "https://a.test/" },
			{ id: 12, index: 3, windowId: 1, groupId: -1, pinned: false, url: "https://two.test/" }
		])

		await tabSortService.sortGroups()

		expect(mockBrowser.tabGroups.move).toHaveBeenCalledWith(2, { index: 0 })
		expect(mockBrowser.tabs.move).not.toHaveBeenCalled()
	})

	it("ATG-01-T7 — closing a tab leaves group membership and relative order untouched", async () => {
		resetState({ autoGroupingEnabled: false, sortGroupsAlphabetically: true })
		mockBrowser.tabGroups.query.mockResolvedValue([{ id: 1, title: "A", windowId: 1 }])
		mockBrowser.tabs.query.mockResolvedValue([
			{
				id: 1,
				index: 0,
				windowId: 1,
				groupId: -1,
				pinned: false,
				url: "https://one.test/"
			},
			{
				id: 2,
				index: 1,
				windowId: 1,
				groupId: 1,
				pinned: false,
				url: "https://a.test/"
			}
		])

		await onRemoved(99)

		expect(mockBrowser.tabs.move).not.toHaveBeenCalled()
		expect(mockBrowser.tabs.group).not.toHaveBeenCalled()
		expect(mockBrowser.tabs.ungroup).not.toHaveBeenCalled()
	})
})

describe("ATG-02 — closing a tab does not enforce the minimum-tabs threshold", () => {
	it("ATG-02-T1 — a 2-tab group survives a close with one tab left", async () => {
		resetState({ autoGroupingEnabled: true, minimumTabsForGroup: 2 })
		h.getGroupColor.mockResolvedValue("blue")
		mockBrowser.tabGroups.query.mockResolvedValue([{ id: 1, title: "Habr", windowId: 1 }])
		mockBrowser.tabs.query.mockResolvedValue([
			{ id: 10, index: 0, windowId: 1, groupId: 1, pinned: false, url: "https://habr.com/" }
		])
		const sweepSpy = vi.spyOn(tabGroupService, "checkAllGroupsThreshold")

		await onRemoved(11)

		expect(mockBrowser.tabs.ungroup).not.toHaveBeenCalled()
		expect(sweepSpy).not.toHaveBeenCalled()
		sweepSpy.mockRestore()
	})

	it("ATG-02-T2 — an empty group is removed", async () => {
		resetState({ autoGroupingEnabled: true, minimumTabsForGroup: 2 })
		h.getGroupColor.mockResolvedValue("blue")
		mockBrowser.tabGroups.query.mockResolvedValue([{ id: 1, title: "Habr", windowId: 1 }])
		mockBrowser.tabs.query.mockResolvedValue([])

		const removed = await tabGroupService.checkGroupThreshold(1)

		expect(removed).toBe(true)
		expect(mockBrowser.tabs.ungroup).not.toHaveBeenCalled()
	})

	it("ATG-02-T3 — a second matching tab still creates a group", async () => {
		resetState({ autoGroupingEnabled: true, minimumTabsForGroup: 2 })
		mockBrowser.tabGroups.query.mockResolvedValue([])
		mockBrowser.tabs.query.mockResolvedValue([
			{
				id: 10,
				index: 0,
				windowId: 1,
				groupId: -1,
				pinned: false,
				url: "https://habr.com/one"
			},
			{
				id: 11,
				index: 1,
				windowId: 1,
				groupId: -1,
				pinned: false,
				url: "https://habr.com/two"
			}
		])
		const tab = {
			id: 11,
			windowId: 1,
			groupId: -1,
			pinned: false,
			url: "https://habr.com/two"
		} as Browser.tabs.Tab

		await tabGroupService.moveTabToTargetGroup(11, tab, "Habr")

		expect(mockBrowser.tabs.group).toHaveBeenCalled()
	})

	it("ATG-02-T4 — changing the minimum still sweeps groups (explicit action)", async () => {
		resetState({ autoGroupingEnabled: true, minimumTabsForGroup: 2 })
		h.getGroupColor.mockResolvedValue("blue")
		mockBrowser.tabGroups.query.mockResolvedValue([{ id: 1, title: "Habr", windowId: 1 }])
		mockBrowser.tabs.query.mockResolvedValue([
			{ id: 10, index: 0, windowId: 1, groupId: 1, pinned: false, url: "https://habr.com/" }
		])

		await tabGroupService.checkAllGroupsThreshold()

		expect(mockBrowser.tabs.ungroup).toHaveBeenCalledWith([10])
	})

	it("ATG-02-T5 — closing a tab does not sweep the threshold or ungroup", async () => {
		resetState({ autoGroupingEnabled: true, minimumTabsForGroup: 2 })
		const sweepSpy = vi.spyOn(tabGroupService, "checkAllGroupsThreshold")

		await onRemoved(11)

		expect(sweepSpy).not.toHaveBeenCalled()
		expect(mockBrowser.tabs.ungroup).not.toHaveBeenCalled()
		sweepSpy.mockRestore()
	})
})

describe("ATG-03 — a close-induced activation is not a first view", () => {
	it("ATG-03-T1 — closing the active tab does not group the next tab", async () => {
		resetState({
			autoGroupingEnabled: true,
			deferGroupingUntilSeen: true,
			autoCollapseEnabled: false
		})
		mockBrowser.tabGroups.query.mockResolvedValue([])
		const groupSpy = vi.spyOn(tabGroupService, "handleTabUpdate").mockResolvedValue(true)

		await onRemoved(10)
		await onActivated({ tabId: 11, windowId: 1 })

		expect(groupSpy).not.toHaveBeenCalled()
		groupSpy.mockRestore()
	})

	it("ATG-03-T2 — an explicit switch after the close still groups the tab", async () => {
		resetState({
			autoGroupingEnabled: true,
			deferGroupingUntilSeen: true,
			autoCollapseEnabled: false
		})
		mockBrowser.tabGroups.query.mockResolvedValue([])
		const groupSpy = vi.spyOn(tabGroupService, "handleTabUpdate").mockResolvedValue(true)

		await onRemoved(10)
		await new Promise(resolve => setTimeout(resolve, 600))
		await onActivated({ tabId: 11, windowId: 1 })

		expect(groupSpy).toHaveBeenCalledWith(11)
		groupSpy.mockRestore()
	})

	it("ATG-03-T3 — closing a background tab does not group anything", async () => {
		resetState({
			autoGroupingEnabled: true,
			deferGroupingUntilSeen: true,
			autoCollapseEnabled: false
		})
		mockBrowser.tabGroups.query.mockResolvedValue([])
		const groupSpy = vi.spyOn(tabGroupService, "handleTabUpdate").mockResolvedValue(true)

		await onRemoved(10)

		expect(groupSpy).not.toHaveBeenCalled()
		groupSpy.mockRestore()
	})

	it("ATG-03-T4 — activation long after a close is treated as a first view", async () => {
		resetState({
			autoGroupingEnabled: true,
			deferGroupingUntilSeen: true,
			autoCollapseEnabled: false
		})
		mockBrowser.tabGroups.query.mockResolvedValue([])
		const groupSpy = vi.spyOn(tabGroupService, "handleTabUpdate").mockResolvedValue(true)

		await onRemoved(10)
		await new Promise(resolve => setTimeout(resolve, 600))
		await onActivated({ tabId: 12, windowId: 1 })

		expect(groupSpy).toHaveBeenCalledWith(12)
		groupSpy.mockRestore()
	})
})

describe("ATG-04 — focus stays in the group on an edge close", () => {
	it("ATG-04-T6 — tabs.onRemoved hands the closed tab to the focus rule", async () => {
		resetState({ autoGroupingEnabled: false })
		const spy = vi.spyOn(tabCloseFocusService, "handleTabClosed").mockResolvedValue(null)

		await onRemoved(10)

		expect(spy).toHaveBeenCalledWith(10)
		spy.mockRestore()
	})
})
