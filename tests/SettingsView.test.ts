/**
 * UI-01 — the single settings template.
 *
 * The popup and the sidebar are rendered from one function, so a control can no
 * longer exist in one surface and be missing from the other. These tests pin
 * the other half of the contract: whatever `ui/settingsUi.ts` looks up by id or
 * by class must be present in the template, and every `data-i18n` key must
 * exist in the English catalog.
 */

import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { renderSettingsScreen } from "../ui/settingsView"

const read = (path: string): string => readFileSync(join(process.cwd(), path), "utf8")

/** Markup the browser actually renders; an HTML comment ships but never lands in the DOM. */
const stripComments = (markup: string): string => markup.replace(/<!--[\s\S]*?-->/g, "")

const controller = read("ui/settingsUi.ts")
const popup = renderSettingsScreen({ frame: "popup" })
const sidebar = renderSettingsScreen({ frame: "sidebar" })
const rendered = stripComments(popup)

const enCatalog = JSON.parse(read("public/_locales/en/messages.json")) as Record<
	string,
	{ message: string }
>

/**
 * The AI section is commented out in the template until its interface is
 * reworked. Its elements are expected to be absent from the rendered screen, and
 * the list is exhaustive: a new id disappearing silently still fails the test.
 */
const HIDDEN_AI_IDS = new Set([
	"aiBadge",
	"aiEnabledToggle",
	"aiModelSelect",
	"aiProgressBar",
	"aiProgressFill",
	"aiSettings",
	"aiStatusBadge",
	"aiSuggestButton",
	"aiSuggestSection",
	"aiSuggestStatus",
	"aiSuggestionsContainer",
	"aiLoadButton",
	"aiWebGpuWarning"
])

const HIDDEN_AI_CLASSES = new Set(["ai-toggle", "ai-content"])

describe("UI-01 — settings view", () => {
	it("UI-01-T1 — both frames render the same screen", () => {
		const normalise = (markup: string): string =>
			markup.replace(/surface--(popup|sidebar)/, "surface")

		expect(normalise(sidebar)).toBe(normalise(popup))
	})

	it("UI-01-T2 — every element the controller looks up by id exists", () => {
		const ids = [...controller.matchAll(/getElementById\(\s*"([^"]+)"/g)].map(match => match[1])

		expect(ids.length).toBeGreaterThan(50)

		for (const id of ids) {
			if (HIDDEN_AI_IDS.has(id)) {
				expect(rendered, `#${id} belongs to the commented-out AI section`).not.toContain(
					`id="${id}"`
				)
				continue
			}
			expect(rendered, `missing #${id}`).toContain(`id="${id}"`)
		}
	})

	it("UI-01-T3 — every class the controller looks up exists", () => {
		const classes = [
			...controller.matchAll(/querySelector(?:<[^>]*>)?\(\s*"[^"]*\.([\w-]+)"/g)
		].map(match => match[1])

		expect(classes).toContain("rules-toggle")

		for (const className of classes) {
			const pattern = new RegExp(`class="[^"]*\\b${className}\\b`)

			if (HIDDEN_AI_CLASSES.has(className)) {
				expect(
					rendered,
					`.${className} belongs to the commented-out AI section`
				).not.toMatch(pattern)
				continue
			}
			expect(rendered, `missing .${className}`).toMatch(pattern)
		}
	})

	it("UI-01-T4 — every translation key in the markup exists in the English catalog", () => {
		const keys = new Set<string>()

		for (const match of rendered.matchAll(/data-i18n(?:-[\w-]+)?="([^"]+)"/g)) {
			keys.add(match[1])
		}

		expect(keys.size).toBeGreaterThan(40)
		for (const key of keys) {
			expect(enCatalog[key], `missing key ${key}`).toBeDefined()
		}
	})

	it("UI-01-T5 — the tab order starts with the primary action", () => {
		expect(rendered.indexOf('id="group"')).toBeLessThan(rendered.indexOf('id="ungroup"'))
		expect(rendered.indexOf('id="ungroup"')).toBeLessThan(
			rendered.indexOf('id="autoGroupToggle"')
		)
	})

	it("UI-01-T6 — only Advanced is collapsed by default", () => {
		expect(rendered).toContain('class="section-toggle rules-toggle expanded"')
		expect(rendered).toContain('class="section-toggle blacklist-toggle expanded"')
		expect(rendered).toContain('class="section-toggle advanced-toggle"')
	})

	it("UI-01-T7 — the language picker offers only the shipped locales", () => {
		const options = [...rendered.matchAll(/<option value="([^"]+)"/g)].map(match => match[1])

		expect(options).toEqual(["auto", "en", "de", "es", "ru"])
	})

	it("UI-01-T8 — the support link points at the issue tracker", () => {
		expect(rendered).toContain('href="https://github.com/solo-framework/smarty-tabs/issues"')
		expect(rendered).not.toContain('href="https://"')
	})

	it("UI-01-T10 — the AI section is commented out, not deleted", () => {
		const comments = [...popup.matchAll(/<!--([\s\S]*?)-->/g)].map(match => match[1]).join("")

		expect(rendered).not.toContain("ai-toggle")
		expect(comments).toContain('class="section-toggle ai-toggle"')
		expect(comments).toContain('id="aiSuggestionsContainer"')
	})
})
