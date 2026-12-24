import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { mockBrowser } from "./setup"

/**
 * CR-06 / CR-07 — background startup lifecycle.
 *
 * The real entry point is loaded with mocked services and storage so the
 * shared state-load promise and the once-per-browser-session startup work can
 * be observed through the registered listeners.
 */

const SETTINGS_KEYS = [
	"autoGroupingEnabled",
	"groupNewTabs",
	"systemGroupEnabled",
	"groupByMode",
	"minimumTabsForGroup",
	"autoCollapseEnabled",
	"autoCollapseDelayMs",
	"openTabNextToCurrent",
	"deferGroupingUntilSeen",
	"sortGroupsAlphabetically",
	"sortGroupsDirection",
	"indexGroupTitles",
	"hideContextMenu",
	"userLocale"
] as const

const h = vi.hoisted(() => {
	const settingsItems = Object.fromEntries(
		[
			"autoGroupingEnabled",
			"groupNewTabs",
			"systemGroupEnabled",
			"groupByMode",
			"minimumTabsForGroup",
			"autoCollapseEnabled",
			"autoCollapseDelayMs",
			"openTabNextToCurrent",
			"deferGroupingUntilSeen",
			"sortGroupsAlphabetically",
			"sortGroupsDirection",
			"indexGroupTitles",
			"hideContextMenu",
			"userLocale"
		].map(key => [
			key,
			{
				getValue: vi.fn(),
				setValue: vi.fn(),
				watch: vi.fn()
			}
		])
	)

	return {
		settingsItems,
		rulesInitialize: vi.fn(),
		rulesGetCustomRules: vi.fn(),
		seedProtectedGroupsOnFirstRun: vi.fn(),
		initI18n: vi.fn(),
		handleCommand: vi.fn(),
		contextMenuInitialize: vi.fn(),
		contextMenuAttachClickListener: vi.fn(),
		rulesItem: { getValue: vi.fn(), setValue: vi.fn(), watch: vi.fn() },
		groupColorMapping: { getValue: vi.fn(), setValue: vi.fn(), watch: vi.fn() },
		groupTitleById: { getValue: vi.fn(), setValue: vi.fn(), watch: vi.fn() },
		protectedGroupsByWindow: { getValue: vi.fn(), setValue: vi.fn(), watch: vi.fn() },
		protectedGroupSnapshots: { getValue: vi.fn(), setValue: vi.fn(), watch: vi.fn() },
		legacyProtectedGroupTitles: { getValue: vi.fn(), setValue: vi.fn(), watch: vi.fn() },
		cachedAiSuggestions: { getValue: vi.fn(), setValue: vi.fn(), watch: vi.fn() },
		getGroupColor: vi.fn(),
		updateGroupColor: vi.fn(),
		protectedGroupService: {
			registerRemovalReaction: vi.fn(),
			initialize: vi.fn(),
			replaceAll: vi.fn(),
			getTitles: vi.fn(),
			protect: vi.fn(),
			unprotect: vi.fn(),
			attachSnapshotsToWindow: vi.fn()
		},
		tabGroupService: {
			groupAllTabs: vi.fn(),
			groupAllTabsManually: vi.fn(),
			ungroupAllTabs: vi.fn(),
			restoreSavedColors: vi.fn(),
			generateNewColors: vi.fn(),
			collapseAllGroups: vi.fn(),
			expandAllGroups: vi.fn(),
			toggleAllGroupsCollapse: vi.fn(),
			getGroupsCollapseState: vi.fn(),
			planGroupConsolidation: vi.fn(),
			consolidateGroups: vi.fn(),
			moveTabToItsGroupWindow: vi.fn(),
			createProtectedGroup: vi.fn(),
			handleTabUpdate: vi.fn(),
			rememberGroupColor: vi.fn(),
			markAsNewTab: vi.fn(),
			isNewTabUrl: vi.fn(),
			collapseOtherGroups: vi.fn()
		},
		aiService: {
			initialize: vi.fn(),
			updateFromStorage: vi.fn(),
			isEnabled: vi.fn(),
			getSettings: vi.fn(),
			getModelStatus: vi.fn(),
			getAvailableModels: vi.fn()
		}
	}
})

vi.mock("../utils/storage", async () => ({
	...h.settingsItems,
	customRules: h.rulesItem,
	groupColorMapping: h.groupColorMapping,
	groupTitleById: h.groupTitleById,
	protectedGroupsByWindow: h.protectedGroupsByWindow,
	protectedGroupSnapshots: h.protectedGroupSnapshots,
	legacyProtectedGroupTitles: h.legacyProtectedGroupTitles,
	cachedAiSuggestions: h.cachedAiSuggestions,
	getGroupColor: h.getGroupColor,
	updateGroupColor: h.updateGroupColor
}))

vi.mock("../services/ProtectedGroupService", () => ({
	protectedGroupService: h.protectedGroupService
}))

vi.mock("../services/ai", () => ({ aiService: h.aiService, webLlmProvider: {} }))

vi.mock("../services/ContextMenuService", () => ({
	contextMenuService: {
		attachClickListener: h.contextMenuAttachClickListener,
		initialize: h.contextMenuInitialize,
		refreshRuleSubMenuItems: vi.fn(),
		applyVisibility: vi.fn(),
		rebuildMenus: vi.fn()
	}
}))

vi.mock("../services/RulesService", () => ({
	rulesService: {
		initialize: h.rulesInitialize,
		adopt: vi.fn(),
		hasTitleRules: vi.fn().mockReturnValue(false),
		findMatchingRule: vi.fn().mockResolvedValue(null),
		findCatchAllRule: vi.fn().mockResolvedValue(null),
		findBlacklistMatch: vi.fn().mockResolvedValue(null),
		getCustomRules: h.rulesGetCustomRules,
		isCatchAllRule: vi.fn().mockReturnValue(false),
		addRule: vi.fn(),
		updateRule: vi.fn(),
		deleteRule: vi.fn(),
		importRules: vi.fn(),
		exportRules: vi.fn()
	}
}))

vi.mock("../services/FirstRunService", () => ({
	seedProtectedGroupsOnFirstRun: h.seedProtectedGroupsOnFirstRun
}))

vi.mock("../services/CommandService", () => ({
	handleCommand: h.handleCommand
}))

vi.mock("../services/TabGroupService", () => ({
	tabGroupService: h.tabGroupService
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

let sessionStore: Record<string, unknown> = {}

function resetMocks(): void {
	vi.clearAllMocks()
	sessionStore = {}

	for (const key of SETTINGS_KEYS) {
		const item = h.settingsItems[key]
		item.getValue.mockResolvedValue(undefined)
		item.setValue.mockResolvedValue(undefined)
		item.watch.mockReturnValue(() => {})
	}
	for (const item of [
		h.rulesItem,
		h.groupColorMapping,
		h.groupTitleById,
		h.protectedGroupsByWindow,
		h.protectedGroupSnapshots,
		h.legacyProtectedGroupTitles,
		h.cachedAiSuggestions
	]) {
		item.getValue.mockResolvedValue({})
		item.setValue.mockResolvedValue(undefined)
		item.watch.mockReturnValue(() => {})
	}
	h.protectedGroupSnapshots.getValue.mockResolvedValue([])
	h.legacyProtectedGroupTitles.getValue.mockResolvedValue([])
	h.protectedGroupService.getTitles.mockReturnValue([])
	h.protectedGroupService.replaceAll.mockResolvedValue(undefined)
	h.protectedGroupService.initialize.mockResolvedValue(undefined)
	h.protectedGroupService.protect.mockResolvedValue([])
	h.protectedGroupService.unprotect.mockResolvedValue([])
	h.protectedGroupService.attachSnapshotsToWindow.mockResolvedValue(false)
	h.getGroupColor.mockResolvedValue(null)
	h.updateGroupColor.mockResolvedValue(undefined)
	h.rulesInitialize.mockResolvedValue(undefined)
	h.rulesGetCustomRules.mockReturnValue({})
	h.seedProtectedGroupsOnFirstRun.mockResolvedValue([])
	h.initI18n.mockResolvedValue(undefined)
	h.handleCommand.mockResolvedValue(true)
	h.contextMenuInitialize.mockResolvedValue(undefined)
	h.tabGroupService.groupAllTabs.mockResolvedValue(true)
	h.tabGroupService.restoreSavedColors.mockResolvedValue(true)
	h.tabGroupService.handleTabUpdate.mockResolvedValue(false)
	h.tabGroupService.isNewTabUrl.mockReturnValue(false)
	h.tabGroupService.collapseOtherGroups.mockResolvedValue(undefined)
	h.aiService.initialize.mockResolvedValue(undefined)
	h.aiService.isEnabled.mockReturnValue(false)
	h.aiService.getSettings.mockReturnValue({})
	h.aiService.getModelStatus.mockReturnValue({})
	h.aiService.getAvailableModels.mockReturnValue([])

	mockBrowser.tabs.query.mockResolvedValue([])
	mockBrowser.tabs.get.mockResolvedValue({})
	mockBrowser.tabGroups.query.mockResolvedValue([])
	mockBrowser.tabGroups.update.mockResolvedValue({})
	mockBrowser.storage.local.get.mockResolvedValue({})
	mockBrowser.storage.session.get.mockImplementation(async (key: string) => ({
		[key]: sessionStore[key]
	}))
	mockBrowser.storage.session.set.mockImplementation(async (items: Record<string, unknown>) => {
		sessionStore = { ...sessionStore, ...items }
	})
}

async function loadBackground(): Promise<void> {
	vi.stubGlobal("defineBackground", (callback: () => void) => {
		callback()
	})
	await import("../entrypoints/background")
}

beforeEach(() => {
	vi.resetModules()
	resetMocks()
})

afterEach(() => {
	vi.unstubAllGlobals()
})

describe("CR-06 — one shared state load", () => {
	it("CR-06-T1 — parallel startup calls initialize the state once", async () => {
		let releaseSettings!: () => void
		const settingsGate = new Promise<void>(resolve => {
			releaseSettings = resolve
		})
		h.settingsItems.autoGroupingEnabled.getValue.mockImplementation(async () => {
			await settingsGate
			return undefined
		})

		await loadBackground()
		const onCommand = mockBrowser.commands.onCommand.addListener.mock.calls[0][0] as (
			command: string
		) => Promise<void>

		const command = onCommand("group-all-tabs")
		await new Promise(resolve => setTimeout(resolve, 5))
		expect(h.settingsItems.autoGroupingEnabled.getValue).toHaveBeenCalledTimes(1)

		releaseSettings()
		await command
		await vi.waitFor(() => expect(h.initI18n).toHaveBeenCalled())

		expect(h.settingsItems.autoGroupingEnabled.getValue).toHaveBeenCalledTimes(1)
		expect(h.rulesInitialize).toHaveBeenCalledTimes(1)
		expect(h.seedProtectedGroupsOnFirstRun).toHaveBeenCalledTimes(1)
		expect(h.initI18n).toHaveBeenCalledTimes(1)
		expect(h.handleCommand).toHaveBeenCalledTimes(1)
	})

	it("CR-06-T2 — a failed load is retried by the next call", async () => {
		h.settingsItems.autoGroupingEnabled.getValue.mockRejectedValueOnce(
			new Error("storage down")
		)

		await loadBackground()
		await vi.waitFor(() =>
			expect(h.settingsItems.autoGroupingEnabled.getValue).toHaveBeenCalledTimes(1)
		)

		const onCommand = mockBrowser.commands.onCommand.addListener.mock.calls[0][0] as (
			command: string
		) => Promise<void>
		await onCommand("group-all-tabs")

		expect(h.rulesInitialize).toHaveBeenCalledTimes(1)
		expect(h.seedProtectedGroupsOnFirstRun).toHaveBeenCalledTimes(1)
		expect(h.initI18n).toHaveBeenCalledTimes(1)
		expect(h.handleCommand).toHaveBeenCalledTimes(1)
	})

	it("CR-06-T3 — later calls reuse the loaded state without touching storage", async () => {
		await loadBackground()
		await vi.waitFor(() => expect(h.initI18n).toHaveBeenCalled())
		await vi.waitFor(() => expect(h.tabGroupService.groupAllTabs).toHaveBeenCalled())

		const itemCalls = h.settingsItems.autoGroupingEnabled.getValue.mock.calls.length
		const onCommand = mockBrowser.commands.onCommand.addListener.mock.calls[0][0] as (
			command: string
		) => Promise<void>
		const onRemoved = mockBrowser.tabs.onRemoved.addListener.mock.calls[0][0] as (
			tabId: number
		) => Promise<void>

		await onCommand("group-all-tabs")
		await onRemoved(1)

		expect(h.settingsItems.autoGroupingEnabled.getValue).toHaveBeenCalledTimes(itemCalls)
		expect(h.rulesInitialize).toHaveBeenCalledTimes(1)
		expect(h.seedProtectedGroupsOnFirstRun).toHaveBeenCalledTimes(1)
		expect(h.initI18n).toHaveBeenCalledTimes(1)
	})
})

describe("CR-07 — startup work runs once per browser session", () => {
	it("CR-07-T1 — a second worker launch in the same session skips menus and grouping", async () => {
		await loadBackground()
		await vi.waitFor(() => expect(h.tabGroupService.groupAllTabs).toHaveBeenCalledTimes(1))
		await vi.waitFor(() => expect(h.contextMenuInitialize).toHaveBeenCalledTimes(1))
		await vi.waitFor(() => expect(sessionStore.browserSessionStarted).toBe(true))

		vi.resetModules()
		await loadBackground()
		await vi.waitFor(() => expect(h.initI18n).toHaveBeenCalledTimes(2))
		await new Promise(resolve => setTimeout(resolve, 10))

		expect(h.contextMenuInitialize).toHaveBeenCalledTimes(1)
		expect(h.tabGroupService.restoreSavedColors).toHaveBeenCalledTimes(1)
		expect(h.tabGroupService.groupAllTabs).toHaveBeenCalledTimes(1)
	})

	it("CR-07-T2 — a new browser session runs the startup work again", async () => {
		await loadBackground()
		await vi.waitFor(() => expect(h.tabGroupService.groupAllTabs).toHaveBeenCalledTimes(1))
		await vi.waitFor(() => expect(sessionStore.browserSessionStarted).toBe(true))

		sessionStore = {}
		vi.resetModules()
		await loadBackground()
		await vi.waitFor(() => expect(h.tabGroupService.groupAllTabs).toHaveBeenCalledTimes(2))

		expect(h.contextMenuInitialize).toHaveBeenCalledTimes(2)
		expect(h.tabGroupService.restoreSavedColors).toHaveBeenCalledTimes(2)
	})

	it("CR-07-T3 — an event after wake does not repeat startup work", async () => {
		await loadBackground()
		await vi.waitFor(() => expect(h.tabGroupService.groupAllTabs).toHaveBeenCalledTimes(1))
		await vi.waitFor(() => expect(sessionStore.browserSessionStarted).toBe(true))

		vi.resetModules()
		await loadBackground()
		const onUpdated = mockBrowser.tabs.onUpdated.addListener.mock.calls.at(-1)?.[0] as (
			tabId: number,
			changeInfo: { url?: string }
		) => Promise<void>
		await onUpdated(5, { url: "https://example.com/" })
		await new Promise(resolve => setTimeout(resolve, 10))

		expect(h.tabGroupService.handleTabUpdate).toHaveBeenCalledWith(5)
		expect(h.tabGroupService.groupAllTabs).toHaveBeenCalledTimes(1)
		expect(h.contextMenuInitialize).toHaveBeenCalledTimes(1)
	})

	it("CR-07-T5 — the context-menu listener is attached synchronously on every worker start", async () => {
		await loadBackground()
		expect(h.contextMenuAttachClickListener).toHaveBeenCalledTimes(1)
		expect(h.contextMenuAttachClickListener).toHaveBeenCalledWith(expect.any(Function))
		await vi.waitFor(() => expect(sessionStore.browserSessionStarted).toBe(true))

		vi.resetModules()
		await loadBackground()
		expect(h.contextMenuAttachClickListener).toHaveBeenCalledTimes(2)

		await vi.waitFor(() => expect(h.tabGroupService.groupAllTabs).toHaveBeenCalledTimes(1))
		expect(h.contextMenuInitialize).toHaveBeenCalledTimes(1)
	})

	it("CR-07-T4 — disabled auto-grouping skips the startup grouping pass", async () => {
		h.settingsItems.autoGroupingEnabled.getValue.mockResolvedValue(false)

		await loadBackground()
		await vi.waitFor(() => expect(h.contextMenuInitialize).toHaveBeenCalledTimes(1))
		await vi.waitFor(() =>
			expect(h.tabGroupService.restoreSavedColors).toHaveBeenCalledTimes(1)
		)
		await vi.waitFor(() => expect(sessionStore.browserSessionStarted).toBe(true))

		expect(h.tabGroupService.groupAllTabs).not.toHaveBeenCalled()
	})

	it("UI-10-T10 — protected group messages carry the window id", async () => {
		await loadBackground()
		await vi.waitFor(() => expect(h.protectedGroupService.initialize).toHaveBeenCalledTimes(1))

		const listener = mockBrowser.runtime.onMessage.addListener.mock.calls.at(-1)?.[0] as (
			message: Record<string, unknown>,
			sender: unknown,
			sendResponse: (response: unknown) => void
		) => void
		const respond = (message: Record<string, unknown>) =>
			new Promise<Record<string, unknown>>(resolve => {
				listener(message, {}, response =>
					resolve((response ?? {}) as Record<string, unknown>)
				)
			})

		h.protectedGroupService.getTitles.mockReturnValue(["Work"])
		await expect(respond({ action: "getProtectedGroups", windowId: 7 })).resolves.toEqual({
			titles: ["Work"]
		})
		expect(h.protectedGroupService.getTitles).toHaveBeenCalledWith(7)

		h.protectedGroupService.protect.mockResolvedValue(["Work", "Docs"])
		h.protectedGroupService.getTitles.mockReturnValue(["Work", "Docs"])
		await expect(
			respond({ action: "addProtectedGroup", windowId: 7, title: "Docs" })
		).resolves.toEqual({ titles: ["Work", "Docs"] })
		expect(h.protectedGroupService.protect).toHaveBeenCalledWith(7, "Docs")

		h.protectedGroupService.unprotect.mockResolvedValue(["Work"])
		h.protectedGroupService.getTitles.mockReturnValue(["Work"])
		await expect(
			respond({ action: "removeProtectedGroup", windowId: 7, title: "Docs" })
		).resolves.toEqual({ titles: ["Work"] })
		expect(h.protectedGroupService.unprotect).toHaveBeenCalledWith(7, "Docs", {
			refile: true
		})
	})

	it("UI-10-T13 — a group title arriving after creation triggers snapshot matching", async () => {
		await loadBackground()
		await vi.waitFor(() => expect(h.protectedGroupService.initialize).toHaveBeenCalledTimes(1))

		const onUpdated = mockBrowser.tabGroups.onUpdated.addListener.mock.calls[0][0] as (group: {
			id: number
			title?: string
			windowId: number
		}) => Promise<void>

		await onUpdated({ id: 7, title: "Work", windowId: 9 })

		expect(h.protectedGroupService.attachSnapshotsToWindow).toHaveBeenCalledWith(9)
	})
})
