import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { mockBrowser } from "./setup"

/**
 * ST-10-T8: editing a rule still rebuilds the strip.
 *
 * Rebuilding after a rule edit is the rule command's own work, not a reaction
 * of a setting. These tests drive the real message handler so that moving the
 * setting reactions out of `entrypoints/background.ts` cannot quietly drop it.
 */

const h = vi.hoisted(() => ({
	initI18n: vi.fn().mockResolvedValue(undefined),
	addRule: vi.fn().mockResolvedValue("rule-9"),
	updateRule: vi.fn().mockResolvedValue(undefined),
	deleteRule: vi.fn().mockResolvedValue(undefined),
	seedProtectedGroupsOnFirstRun: vi.fn().mockResolvedValue([])
}))

vi.mock("../utils/storage", async () => ({
	...(await import("./helpers/storage")).settingsStorageItems(),
	getGroupColor: vi.fn().mockResolvedValue(null),
	updateGroupColor: vi.fn().mockResolvedValue(undefined),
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
		initialize: vi.fn().mockResolvedValue(undefined),
		refreshRuleSubMenuItems: vi.fn().mockResolvedValue(undefined),
		applyVisibility: vi.fn().mockResolvedValue(undefined),
		rebuildMenus: vi.fn().mockResolvedValue(undefined)
	}
}))

vi.mock("../services/RulesService", () => ({
	rulesService: {
		initialize: vi.fn().mockResolvedValue(undefined),
		adopt: vi.fn(),
		hasTitleRules: vi.fn().mockReturnValue(false),
		getCustomRules: vi.fn().mockReturnValue({}),
		addRule: h.addRule,
		updateRule: h.updateRule,
		deleteRule: h.deleteRule
	}
}))

vi.mock("../services/FirstRunService", () => ({
	seedProtectedGroupsOnFirstRun: h.seedProtectedGroupsOnFirstRun
}))

vi.mock("../services/CommandService", () => ({
	handleCommand: vi.fn()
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

import { tabGroupService } from "../services/TabGroupService"

type MessageListener = (
	message: Record<string, unknown>,
	sender: unknown,
	sendResponse: (response: Record<string, unknown>) => void
) => boolean

let onMessage: MessageListener

beforeAll(async () => {
	vi.stubGlobal("defineBackground", (callback: () => void) => {
		callback()
	})

	await import("../entrypoints/background")

	await vi.waitFor(() => expect(h.initI18n).toHaveBeenCalled())
	await new Promise(resolve => setTimeout(resolve, 10))

	onMessage = mockBrowser.runtime.onMessage.addListener.mock.calls[0][0] as MessageListener
})

beforeEach(() => {
	vi.clearAllMocks()
})

function send(
	action: string,
	extra: Record<string, unknown> = {}
): Promise<Record<string, unknown>> {
	return new Promise(resolve => {
		onMessage({ action, ...extra }, {}, resolve)
	})
}

describe("ST-10-T8 — editing a rule still rebuilds the strip", () => {
	it("refiles after a rule is added", async () => {
		const ungroup = vi.spyOn(tabGroupService, "ungroupAllTabs").mockResolvedValue(true)
		const refile = vi.spyOn(tabGroupService, "groupAllTabs").mockResolvedValue(true)

		await send("addCustomRule", { ruleData: { name: "Docs", domains: ["docs.google.com"] } })

		expect(h.addRule).toHaveBeenCalledTimes(1)
		expect(refile).toHaveBeenCalledTimes(1)
		expect(ungroup).not.toHaveBeenCalled()
	})

	it("ungroups before refiling when a blacklist rule is added", async () => {
		const ungroup = vi.spyOn(tabGroupService, "ungroupAllTabs").mockResolvedValue(true)
		const refile = vi.spyOn(tabGroupService, "groupAllTabs").mockResolvedValue(true)

		await send("addCustomRule", {
			ruleData: { name: "No news", domains: ["news.example"], isBlacklist: true }
		})

		expect(ungroup).toHaveBeenCalledTimes(1)
		expect(refile).toHaveBeenCalledTimes(1)
		expect(ungroup.mock.invocationCallOrder[0]).toBeLessThan(refile.mock.invocationCallOrder[0])
	})

	it("refiles after a rule is updated", async () => {
		const ungroup = vi.spyOn(tabGroupService, "ungroupAllTabs").mockResolvedValue(true)
		const refile = vi.spyOn(tabGroupService, "groupAllTabs").mockResolvedValue(true)

		await send("updateCustomRule", { ruleId: "rule-1", ruleData: { name: "Docs" } })

		expect(h.updateRule).toHaveBeenCalledTimes(1)
		expect(ungroup).toHaveBeenCalledTimes(1)
		expect(refile).toHaveBeenCalledTimes(1)
	})

	it("refiles after a rule is deleted", async () => {
		const ungroup = vi.spyOn(tabGroupService, "ungroupAllTabs").mockResolvedValue(true)
		const refile = vi.spyOn(tabGroupService, "groupAllTabs").mockResolvedValue(true)

		await send("deleteCustomRule", { ruleId: "rule-1" })

		expect(h.deleteRule).toHaveBeenCalledTimes(1)
		expect(ungroup).toHaveBeenCalledTimes(1)
		expect(refile).toHaveBeenCalledTimes(1)
	})
})
