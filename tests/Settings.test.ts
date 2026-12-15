import { beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => {
	const items = new Map<
		string,
		{
			getValue: ReturnType<typeof vi.fn>
			setValue: ReturnType<typeof vi.fn>
			watch: ReturnType<typeof vi.fn>
		}
	>()

	const makeItem = (key: string) => {
		const item = {
			getValue: vi.fn().mockResolvedValue(undefined),
			setValue: vi.fn().mockResolvedValue(undefined),
			watch: vi.fn(() => () => {})
		}
		items.set(key, item)
		return item
	}

	const customRulesItem = {
		getValue: vi.fn().mockResolvedValue({}),
		setValue: vi.fn().mockResolvedValue(undefined),
		watch: vi.fn(() => () => {})
	}

	return { items, makeItem, customRulesItem }
})

vi.mock("../utils/storage", () => {
	const module: Record<string, unknown> = {
		customRules: h.customRulesItem,
		groupColorMapping: { getValue: vi.fn().mockResolvedValue({}) }
	}

	for (const key of [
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
		"userLocale",
		"protectedGroupTitles"
	]) {
		module[key] = h.makeItem(key)
	}

	return module
})

import { rulesService } from "../services/RulesService"
import { settings, tabGroupState } from "../services/Settings"
import type { CustomRule } from "../types"
import { DEFAULT_STATE } from "../types/storage"
import { SETTINGS_KEYS, SETTINGS_SCHEMA, settingsDefaults } from "../utils/settingsSchema"

function writtenKeys(): string[] {
	return SETTINGS_KEYS.filter(key => h.items.get(key)?.setValue.mock.calls.length)
}

describe("Settings", () => {
	beforeEach(() => {
		vi.clearAllMocks()
		settings.adopt(settingsDefaults())
		rulesService.adopt({})
	})

	describe("ST-08 — the settings snapshot leaves other modules' keys alone", () => {
		it("ST-08-T1 — does not stamp an empty colour mapping", () => {
			expect(settings.get()).not.toHaveProperty("groupColorMapping")
		})

		it("ST-08-T2 — does not stamp AI defaults", () => {
			const data = settings.get()
			expect(data).not.toHaveProperty("aiEnabled")
			expect(data).not.toHaveProperty("aiProvider")
			expect(data).not.toHaveProperty("aiModelId")
		})

		it("ST-08-T3 — still carries every setting it owns", () => {
			const data = settings.get()
			for (const key of SETTINGS_KEYS) {
				expect(data).toHaveProperty(key)
			}
		})
	})

	describe("update", () => {
		it("ST-09-T1 — writes exactly the one key that changed", async () => {
			await settings.update({ minimumTabsForGroup: 3 })

			expect(writtenKeys()).toEqual(["minimumTabsForGroup"])
			expect(h.items.get("minimumTabsForGroup")?.setValue).toHaveBeenCalledWith(3)
			expect(tabGroupState.minimumTabsForGroup).toBe(3)
		})

		it("ST-09-T2 — rejects an invalid value without touching storage or the cache", async () => {
			const before = settings.get()

			await expect(settings.update({ minimumTabsForGroup: 11 })).rejects.toThrow(
				/minimumTabsForGroup/
			)

			expect(writtenKeys()).toEqual([])
			expect(settings.get()).toEqual(before)
		})

		it("does not rewrite a key whose value did not change", async () => {
			await settings.update({ minimumTabsForGroup: DEFAULT_STATE.minimumTabsForGroup })

			expect(writtenKeys()).toEqual([])
		})

		it("validates the whole patch before writing any key", async () => {
			await expect(
				settings.update({ autoGroupingEnabled: false, autoCollapseDelayMs: 9000 })
			).rejects.toThrow(/autoCollapseDelayMs/)

			expect(writtenKeys()).toEqual([])
			expect(tabGroupState.autoGroupingEnabled).toBe(true)
		})

		it("writes an unchanged value only when forced, as first-run seeding needs", async () => {
			await settings.update({ protectedGroupTitles: [] }, { force: true })

			expect(writtenKeys()).toEqual(["protectedGroupTitles"])
			expect(h.items.get("protectedGroupTitles")?.setValue).toHaveBeenCalledWith([])
		})
	})

	describe("adopt", () => {
		it("ST-09-T3 — changes the cache without writing storage or running reactions", () => {
			settings.adopt({ autoGroupingEnabled: false, minimumTabsForGroup: 7 })

			expect(tabGroupState.autoGroupingEnabled).toBe(false)
			expect(tabGroupState.minimumTabsForGroup).toBe(7)
			expect(writtenKeys()).toEqual([])
		})

		it("keeps the projection identity, so existing imports see the change", () => {
			const projection = tabGroupState
			settings.adopt({ groupByMode: "subdomain" })

			expect(projection.groupByMode).toBe("subdomain")
			expect(tabGroupState).toBe(projection)
		})
	})

	describe("schema defaults", () => {
		it("ST-05-T1 — keeps the default group-size threshold at 2", () => {
			// The value is deliberate: a lone tab only joins a group once there are
			// two of them. Tests that need a single-tab group pin the threshold
			// themselves, so changing this default must not happen silently.
			expect(DEFAULT_STATE.minimumTabsForGroup).toBe(2)
			expect(tabGroupState.minimumTabsForGroup).toBe(2)
		})

		it("ST-09-T4 — every setting has a default and DEFAULT_STATE follows the schema", () => {
			for (const key of SETTINGS_KEYS) {
				expect(Object.hasOwn(SETTINGS_SCHEMA[key], "default")).toBe(true)
			}

			expect(DEFAULT_STATE).toEqual({
				...settingsDefaults(),
				customRules: {},
				groupColorMapping: {},
				aiEnabled: false,
				aiProvider: "webllm",
				aiModelId: "Qwen2.5-3B-Instruct-q4f16_1-MLC"
			})
		})
	})

	describe("protected titles", () => {
		it("ST-09-T5 — normalises a title, ignores duplicates and removes exactly one", async () => {
			await settings.protect("  3. GitHub ")

			expect(tabGroupState.protectedGroupTitles).toEqual(["GitHub"])

			await settings.protect("GitHub")
			expect(tabGroupState.protectedGroupTitles).toEqual(["GitHub"])

			await settings.protect("Docs")
			expect(tabGroupState.protectedGroupTitles).toEqual(["GitHub", "Docs"])

			await settings.unprotect("GitHub")
			expect(tabGroupState.protectedGroupTitles).toEqual(["Docs"])
		})

		it("ignores an empty title", async () => {
			await settings.protect("   ")

			expect(tabGroupState.protectedGroupTitles).toEqual([])
			expect(writtenKeys()).toEqual([])
		})
	})

	describe("read-only projection", () => {
		it("ST-09-T6 — assignment does not compile", () => {
			const assignDirectly = () => {
				// @ts-expect-error — writes go through settings.update only
				tabGroupState.minimumTabsForGroup = 3
			}

			expect(assignDirectly).toBeTypeOf("function")
		})
	})

	describe("dead key", () => {
		it("ST-09-T7 — ruleMatchingMode is gone from the snapshot and the schema", () => {
			expect(settings.get()).not.toHaveProperty("ruleMatchingMode")
			expect(SETTINGS_SCHEMA).not.toHaveProperty("ruleMatchingMode")
			expect(DEFAULT_STATE).not.toHaveProperty("ruleMatchingMode")
		})
	})

	describe("rule ownership", () => {
		const rule: CustomRule = {
			id: "rule-1",
			name: "Docs",
			domains: ["docs.google.com"],
			color: "blue",
			enabled: true,
			priority: 1,
			createdAt: "2026-01-01T00:00:00.000Z"
		}

		it("ST-09-T9 — RulesService owns the rule map and writes only customRules", async () => {
			rulesService.adopt({ "rule-1": rule })

			expect(rulesService.getCustomRules()).toEqual({ "rule-1": rule })

			const ruleId = await rulesService.addRule({
				name: "News",
				domains: ["news.example"]
			})

			expect(rulesService.getCustomRules()[ruleId]?.name).toBe("News")
			expect(settings.get()).not.toHaveProperty("customRules")
			expect(h.customRulesItem.setValue).toHaveBeenCalledTimes(1)
			expect(Object.keys(h.customRulesItem.setValue.mock.calls[0][0])).toEqual([
				"rule-1",
				ruleId
			])
			expect(writtenKeys()).toEqual([])
		})
	})
})
