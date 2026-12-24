import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_STATE } from "../types/storage"
import { withTabEditRetry } from "../utils/withTabEditRetry"
import { adoptState } from "./helpers/state"
import { mockBrowser } from "./setup"

/**
 * CR-10 — tests drive the real background tabs.onActivated listener and the
 * real retry helper instead of re-implementing their logic in the test file.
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
		setValue: vi.fn().mockResolvedValue(undefined),
		watch: vi.fn(() => () => {})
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

import { tabGroupService } from "../services/TabGroupService"

type Listener = (...args: unknown[]) => Promise<void> | void

let onActivated: Listener

beforeAll(async () => {
	vi.stubGlobal("defineBackground", (callback: () => void) => {
		callback()
	})

	await import("../entrypoints/background")

	await vi.waitFor(() => expect(h.initI18n).toHaveBeenCalled())
	await new Promise(resolve => setTimeout(resolve, 10))

	onActivated = mockBrowser.tabs.onActivated.addListener.mock.calls[0][0] as Listener
})

function resetState(overrides: Partial<typeof DEFAULT_STATE> = {}): void {
	adoptState({
		...DEFAULT_STATE,
		autoGroupingEnabled: false,
		...overrides
	})
}

afterEach(() => {
	vi.useRealTimers()
	vi.restoreAllMocks()
})

beforeEach(() => {
	vi.clearAllMocks()
	h.getGroupColor.mockResolvedValue(null)
	h.rulesGetCustomRules.mockReturnValue({})
	mockBrowser.tabs.query.mockResolvedValue([])
	mockBrowser.tabs.get.mockResolvedValue({})
	mockBrowser.tabGroups.query.mockResolvedValue([])
	mockBrowser.tabGroups.update.mockResolvedValue({})
	mockBrowser.storage.session.get.mockResolvedValue({})
	mockBrowser.storage.session.set.mockResolvedValue(undefined)
	resetState({
		autoCollapseEnabled: true,
		autoCollapseDelayMs: 0
	})
})

describe("CR-10 — auto-collapse wiring", () => {
	it("CR-10-T1 — delay 0 collapses immediately without a timer", async () => {
		vi.useFakeTimers()
		resetState({ autoCollapseEnabled: true, autoCollapseDelayMs: 0 })
		const collapse = vi
			.spyOn(tabGroupService, "collapseOtherGroups")
			.mockResolvedValue(undefined)

		await onActivated({ tabId: 5, windowId: 1 })

		expect(collapse).toHaveBeenCalledTimes(1)
		expect(collapse).toHaveBeenCalledWith(5)
	})

	it("CR-10-T2 — delayed collapse waits and a new activation cancels the pending timer", async () => {
		vi.useFakeTimers()
		resetState({ autoCollapseEnabled: true, autoCollapseDelayMs: 500 })
		const collapse = vi
			.spyOn(tabGroupService, "collapseOtherGroups")
			.mockResolvedValue(undefined)

		await onActivated({ tabId: 1, windowId: 1 })
		await vi.advanceTimersByTimeAsync(499)
		expect(collapse).not.toHaveBeenCalled()
		await vi.advanceTimersByTimeAsync(1)
		expect(collapse).toHaveBeenCalledTimes(1)
		expect(collapse).toHaveBeenCalledWith(1)

		collapse.mockClear()
		await onActivated({ tabId: 2, windowId: 1 })
		await vi.advanceTimersByTimeAsync(200)
		await onActivated({ tabId: 3, windowId: 1 })
		await vi.advanceTimersByTimeAsync(300)
		expect(collapse).not.toHaveBeenCalled()
		await vi.advanceTimersByTimeAsync(200)
		expect(collapse).toHaveBeenCalledTimes(1)
		expect(collapse).toHaveBeenCalledWith(3)
	})

	it("CR-10-T3 — disabled auto-collapse does not collapse on activation", async () => {
		vi.useFakeTimers()
		resetState({ autoCollapseEnabled: false, autoCollapseDelayMs: 0 })
		const collapse = vi
			.spyOn(tabGroupService, "collapseOtherGroups")
			.mockResolvedValue(undefined)

		await onActivated({ tabId: 5, windowId: 1 })
		await vi.advanceTimersByTimeAsync(1000)

		expect(collapse).not.toHaveBeenCalled()
	})

	it("CR-10-T4 — retries still run through the real withTabEditRetry helper", async () => {
		const operation = vi
			.fn()
			.mockRejectedValueOnce(new Error("Tabs cannot be edited right now"))
			.mockResolvedValue("done")

		await expect(withTabEditRetry(operation, 2, 1)).resolves.toBe("done")
		expect(operation).toHaveBeenCalledTimes(2)
	})
})
