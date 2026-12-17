import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { settings } from "../services/Settings"
import type { CustomRule } from "../types"
import { DEFAULT_STATE } from "../types/storage"
import { adoptState } from "./helpers/state"

const { customRulesItem } = vi.hoisted(() => ({
	customRulesItem: {
		getValue: vi.fn().mockResolvedValue({}),
		setValue: vi.fn().mockResolvedValue(undefined),
		watch: vi.fn(() => () => {})
	}
}))

vi.mock("../utils/storage", async () => ({
	...(await import("./helpers/storage")).settingsStorageItems(),
	customRules: customRulesItem,
	getGroupColor: vi.fn().mockResolvedValue(null),
	updateGroupColor: vi.fn().mockResolvedValue(undefined),
	groupColorMapping: {
		getValue: vi.fn().mockResolvedValue({})
	}
}))

import { rulesService } from "../services/RulesService"

/**
 * Tests for editing the per-rule priority and minimum tabs fields exposed by
 * the rule editor.
 */
describe("Rule editing - priority and minimum tabs", () => {
	beforeEach(() => {
		vi.clearAllMocks()
		adoptState(DEFAULT_STATE)
	})

	afterEach(() => {
		vi.clearAllMocks()
	})

	function seedRule(overrides: Partial<CustomRule> = {}): string {
		const rule: CustomRule = {
			id: "rule-1",
			name: "Docs",
			domains: ["docs.google.com"],
			color: "blue",
			enabled: true,
			priority: 1,
			createdAt: "2026-01-01T00:00:00.000Z",
			...overrides
		}
		adoptState({ ...DEFAULT_STATE, customRules: { "rule-1": rule } })
		return "rule-1"
	}

	const stored = (ruleId: string) => rulesService.getCustomRules()[ruleId]

	describe("addRule", () => {
		it("should persist a priority and a per-rule minimum", async () => {
			const ruleId = await rulesService.addRule({
				name: "Docs",
				domains: ["docs.google.com"],
				priority: 7,
				minimumTabs: 3
			})

			expect(stored(ruleId).priority).toBe(7)
			expect(stored(ruleId).minimumTabs).toBe(3)
		})

		it("should default priority to 1 when not supplied", async () => {
			const ruleId = await rulesService.addRule({
				name: "Docs",
				domains: ["docs.google.com"]
			})

			expect(stored(ruleId).priority).toBe(1)
		})

		it("should store null minimum tabs as no override", async () => {
			const ruleId = await rulesService.addRule({
				name: "Docs",
				domains: ["docs.google.com"],
				minimumTabs: null
			})

			expect(stored(ruleId).minimumTabs).toBeUndefined()
		})

		it("should reject an out-of-range minimum", async () => {
			await expect(
				rulesService.addRule({
					name: "Docs",
					domains: ["docs.google.com"],
					minimumTabs: 99
				})
			).rejects.toThrow(/Minimum tabs/)
		})
	})

	describe("updateRule", () => {
		it("should update the priority", async () => {
			const ruleId = seedRule({ priority: 1 })

			await rulesService.updateRule(ruleId, {
				name: "Docs",
				domains: ["docs.google.com"],
				priority: 5
			})

			expect(stored(ruleId).priority).toBe(5)
		})

		it("should set a per-rule minimum", async () => {
			const ruleId = seedRule()

			await rulesService.updateRule(ruleId, {
				name: "Docs",
				domains: ["docs.google.com"],
				minimumTabs: 4
			})

			expect(stored(ruleId).minimumTabs).toBe(4)
		})

		it("should clear the per-rule minimum when given null", async () => {
			const ruleId = seedRule({ minimumTabs: 4 })

			await rulesService.updateRule(ruleId, {
				name: "Docs",
				domains: ["docs.google.com"],
				minimumTabs: null
			})

			expect(stored(ruleId).minimumTabs).toBeUndefined()
		})

		it("should keep the existing minimum when the field is not supplied", async () => {
			const ruleId = seedRule({ minimumTabs: 4 })

			await rulesService.updateRule(ruleId, { name: "Docs", domains: ["docs.google.com"] })

			expect(stored(ruleId).minimumTabs).toBe(4)
		})
	})

	describe("CR-01 — import keeps the per-rule minimum tabs", () => {
		it("CR-01-T1 — imports a rule with minimumTabs into an empty set", async () => {
			const result = await rulesService.importRules(
				JSON.stringify({
					version: "1.0",
					rules: {
						"rule-1": {
							name: "Docs",
							domains: ["docs.google.com"],
							minimumTabs: 3
						}
					}
				})
			)

			expect(result.success).toBe(true)
			expect(stored("rule-1").minimumTabs).toBe(3)
		})

		it("CR-01-T2 — export then import preserves minimumTabs", async () => {
			await rulesService.addRule({
				name: "Docs",
				domains: ["docs.google.com"],
				minimumTabs: 4
			})
			const exported = await rulesService.exportRules()
			adoptState(DEFAULT_STATE)

			const result = await rulesService.importRules(exported, true)

			expect(result.success).toBe(true)
			const imported = Object.values(rulesService.getCustomRules())[0]
			expect(imported.name).toBe("Docs")
			expect(imported.minimumTabs).toBe(4)
		})

		it("CR-01-T3 — null and missing minimumTabs import as no override", async () => {
			const result = await rulesService.importRules(
				JSON.stringify({
					rules: {
						"rule-null": {
							name: "Docs",
							domains: ["docs.google.com"],
							minimumTabs: null
						},
						"rule-absent": {
							name: "Mail",
							domains: ["mail.google.com"]
						}
					}
				})
			)

			expect(result.success).toBe(true)
			expect(stored("rule-null").minimumTabs).toBeUndefined()
			expect(stored("rule-absent").minimumTabs).toBeUndefined()
		})

		it("CR-01-T4 — replace keeps the threshold and rejects invalid values", async () => {
			seedRule({ minimumTabs: 2 })

			const result = await rulesService.importRules(
				JSON.stringify({
					rules: {
						"rule-ok": {
							name: "Docs",
							domains: ["docs.google.com"],
							minimumTabs: 5
						},
						"rule-zero": {
							name: "Zero",
							domains: ["zero.example"],
							minimumTabs: 0
						},
						"rule-high": {
							name: "High",
							domains: ["high.example"],
							minimumTabs: 99
						},
						"rule-string": {
							name: "Text",
							domains: ["text.example"],
							minimumTabs: "many"
						}
					}
				}),
				true
			)

			expect(result.success).toBe(true)
			expect(result.imported).toBe(1)
			expect(result.skipped).toBe(3)
			expect(rulesService.getCustomRules()["rule-1"]).toBeUndefined()
			expect(stored("rule-ok").minimumTabs).toBe(5)
			expect(Object.keys(rulesService.getCustomRules())).toEqual(["rule-ok"])
		})
	})

	describe("CR-11 — validate priority on write", () => {
		it.each([0, -1, 1.5, "abc"])("CR-11-T1 — addRule rejects priority %s", async priority => {
			await expect(
				rulesService.addRule({
					name: "Docs",
					domains: ["docs.google.com"],
					priority: priority as unknown as number
				})
			).rejects.toThrow(/Priority must be a whole number of 1 or more/)
			expect(rulesService.getCustomRules()).toEqual({})
		})

		it("CR-11-T2 — updateRule rejects an invalid priority without changing the rule", async () => {
			const ruleId = seedRule({ priority: 3 })

			await expect(
				rulesService.updateRule(ruleId, {
					name: "Docs",
					domains: ["docs.google.com"],
					priority: -2
				})
			).rejects.toThrow(/Priority must be a whole number of 1 or more/)

			expect(stored(ruleId).priority).toBe(3)
			expect(customRulesItem.setValue).not.toHaveBeenCalled()
		})

		it("CR-11-T3 — import skips a rule with an invalid priority", async () => {
			const result = await rulesService.importRules(
				JSON.stringify({
					rules: {
						"rule-bad": {
							name: "Bad",
							domains: ["bad.example"],
							priority: 1.5
						},
						"rule-good": {
							name: "Good",
							domains: ["good.example"],
							priority: 5
						}
					}
				})
			)

			expect(result.success).toBe(true)
			expect(result.imported).toBe(1)
			expect(result.skipped).toBe(1)
			expect(result.validationErrors?.[0]).toContain("Priority")
			expect(Object.keys(rulesService.getCustomRules())).toEqual(["rule-good"])
			expect(stored("rule-good").priority).toBe(5)
		})

		it("CR-11-T4 — import defaults a missing priority to 1", async () => {
			const result = await rulesService.importRules(
				JSON.stringify({
					rules: {
						"rule-1": {
							name: "Docs",
							domains: ["docs.google.com"]
						}
					}
				})
			)

			expect(result.success).toBe(true)
			expect(stored("rule-1").priority).toBe(1)
		})
	})

	describe("effective minimum tabs", () => {
		it("should fall back to the global setting once the override is cleared", async () => {
			const { tabGroupService } = await import("../services/TabGroupService")
			const ruleId = seedRule({ minimumTabs: 4 })
			settings.adopt({ minimumTabsForGroup: 2 })

			expect(tabGroupService.getEffectiveMinimumTabs(stored(ruleId))).toBe(4)

			await rulesService.updateRule(ruleId, {
				name: "Docs",
				domains: ["docs.google.com"],
				minimumTabs: null
			})

			expect(tabGroupService.getEffectiveMinimumTabs(stored(ruleId))).toBe(2)
		})
	})
})

describe("Empty rule imports", () => {
	beforeEach(() => {
		adoptState(DEFAULT_STATE)
	})

	it("clears and persists rules when replacing with an empty export", async () => {
		await rulesService.addRule({ name: "Docs", domains: ["docs.google.com"] })
		const result = await rulesService.importRules('{"version":"1.0","rules":{}}', true)
		expect(result).toMatchObject({ success: true, imported: 0, replacedExisting: true })
		expect(await rulesService.getCustomRules()).toEqual({})
		expect(customRulesItem.setValue).toHaveBeenLastCalledWith({})
	})

	it.each([
		'{"rules":{}}',
		'{"rules":[]}',
		'{"rules":null}',
		'{"rules":{"bad":{}}}'
	])("preserves existing rules for an empty merge or invalid replacement: %s", async json => {
		const id = await rulesService.addRule({ name: "Docs", domains: ["docs.google.com"] })
		const result = await rulesService.importRules(json, json !== '{"rules":{}}')
		expect(result.success).toBe(false)
		expect((await rulesService.getCustomRules())[id]).toBeDefined()
	})
})
