/**
 * UI-07 — a group left alone by auto-grouping is called a protected group
 * everywhere the user sees it, matching the `protectedGroupTitles` setting.
 */

import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { renderSettingsScreen } from "../ui/settingsView"

const read = (path: string): string => readFileSync(join(process.cwd(), path), "utf8")

const LOCALES = ["en", "de", "es", "ru"] as const
const DIALOG_KEYS = [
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

describe("UI-07 — protected group terminology", () => {
	it("UI-07-T1 — every catalog uses protected group keys and wording", () => {
		for (const locale of LOCALES) {
			const catalog = JSON.parse(read(`public/_locales/${locale}/messages.json`)) as Record<
				string,
				{ message: string }
			>

			expect(
				Object.keys(catalog).filter(key => key.startsWith("excludedGroup")),
				`${locale}: old dialog keys`
			).toEqual([])

			for (const key of DIALOG_KEYS) {
				expect(catalog[key]?.message, `${locale}: ${key}`).toBeTruthy()
			}

			const copy = [
				catalog.contextMenuProtectGroup.message,
				catalog.settingProtectedGroups.message,
				catalog.settingProtectedGroupsHelp.message,
				catalog.settingProtectedGroupsCreate.message,
				catalog.protectedGroupDialogTitle.message
			].join(" ")

			expect(copy, `${locale}: old term in interface copy`).not.toMatch(
				/exclud|исключ|ausschl|exclu/i
			)
		}
	})

	it("UI-07-T2 — the settings screen uses protected ids, classes and action", () => {
		const rendered = renderSettingsScreen({ frame: "popup" })
		const markup = read("ui/settingsView.ts")
		const controller = read("ui/settingsUi.ts")
		const styles = read("ui/styles/sections.css")
		const messages = read("types/messages.ts")
		const background = read("entrypoints/background.ts")

		expect(rendered).toContain('id="createProtectedGroupButton"')
		expect(rendered).toContain('id="protectedGroupDialog"')
		expect(rendered).toContain('data-i18n="protectedGroupDialogTitle"')
		expect(markup).not.toMatch(/excludedGroup|excluded-group/)
		expect(controller).not.toMatch(
			/excludedGroup|excluded-group|ExcludedGroup|createExcludedGroup/
		)
		expect(controller).toContain('action: "createProtectedGroup"')
		expect(styles).toContain(".protected-group-dialog")
		expect(styles).not.toContain(".excluded-group")
		expect(messages).toContain('"createProtectedGroup"')
		expect(messages).not.toContain("ExcludedGroup")
		expect(background).not.toContain("createExcludedGroup")
	})

	it("UI-07-T3 — help, glossary and docs call the group protected", () => {
		const help = read("entrypoints/help.unlisted/index.html")
		const glossary = read("glossary.md")
		const docs = ["docs/FEATURES.md", "docs/TESTING.md"].map(read)

		expect(help).toContain("<h3>Защищённые группы</h3>")
		expect(help.toLowerCase()).not.toMatch(/исключ[её]нн/)
		expect(glossary).toContain("**Защищённая группа (protected group)**")
		expect(glossary).not.toContain("**Исключённая группа")

		for (const text of docs) {
			expect(text).toContain("Protected Groups")
			expect(text).not.toMatch(/Excluded Groups|Exclude group from auto-grouping/)
		}
	})

	it("UI-07-T4 — internal helpers use protected names", () => {
		expect(existsSync(join(process.cwd(), "utils/ProtectedGroupName.ts"))).toBe(true)
		expect(existsSync(join(process.cwd(), "utils/ExcludedGroupName.ts"))).toBe(false)
		expect(existsSync(join(process.cwd(), "tests/CreateProtectedGroup.test.ts"))).toBe(true)
		expect(existsSync(join(process.cwd(), "tests/ProtectedNameCase.test.ts"))).toBe(true)
		expect(read("utils/ProtectedGroupName.ts")).toContain("protectedNameKey")
		expect(read("services/TabGroupService.ts")).not.toContain("excludedNameKey")
	})
})
