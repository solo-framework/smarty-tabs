/**
 * UI-03 — the in-extension help page and its two entry points.
 *
 * Every shipped language has its own complete page. The bodies carry no
 * `data-i18n` keys yet: the owner edits the wording, and the translation step
 * moves the paragraphs into public/_locales. UI-03-T4 pins the temporary
 * Russian-only body and is removed together with it.
 */

import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { helpPageFile } from "../ui/helpPage"
import { renderSettingsScreen } from "../ui/settingsView"

const read = (path: string): string => readFileSync(join(process.cwd(), path), "utf8")

/** Markup the browser actually renders; an HTML comment ships but never lands in the DOM. */
const stripComments = (markup: string): string => markup.replace(/<!--[\s\S]*?-->/g, "")

const HELP_PAGE = "entrypoints/help.unlisted/index.html"
const TRANSLATED_PAGES = [
	{ path: "entrypoints/help-en.unlisted/index.html", lang: "en" },
	{ path: "entrypoints/help-de.unlisted/index.html", lang: "de" },
	{ path: "entrypoints/help-es.unlisted/index.html", lang: "es" }
] as const
const LOCALES = ["en", "de", "es", "ru"] as const
const INTERFACE_KEYS = ["footerHowToUse", "helpGroupingHint"]

const page = read(HELP_PAGE)
const rendered = stripComments(renderSettingsScreen({ frame: "popup" }))
const controller = read("ui/settingsUi.ts")

describe("UI-03 — help page", () => {
	it("UI-03-T1 — the page is built, Russian and anchored at the grouping modes", () => {
		expect(existsSync(join(process.cwd(), HELP_PAGE))).toBe(true)

		expect(page).toContain('<html lang="ru">')
		expect(page).toMatch(/<h3 id="group-by">/)
		expect(page).toMatch(/<h1>[^<]*Smarty Tabs/)
		expect(page).toContain("Группировка")
		expect(page).toContain("Группировать по")
		expect(page).toContain("Только правила")
		expect(page).toContain("Домены")
		expect(page).toContain("Поддомены")
	})

	it("UI-03-T2 — the settings surface links to the page without leaving it", () => {
		expect(rendered).toContain('href="help.html"')
		expect(rendered).toContain('id="openHelpLink"')
		expect(rendered).toContain('id="openHelpButton"')
		expect(rendered).toMatch(/target="_blank"/)
		// An internal page must not masquerade as an external site.
		expect(rendered).not.toContain('href="https://help')
	})

	it("UI-03-T3 — both interface strings exist in every shipped catalog", () => {
		for (const locale of LOCALES) {
			const catalog = JSON.parse(read(`public/_locales/${locale}/messages.json`)) as Record<
				string,
				{ message: string }
			>

			for (const key of INTERFACE_KEYS) {
				expect(catalog[key]?.message, `${locale}: ${key}`).toBeTruthy()
			}
		}
	})

	it("UI-03-T4 — the page body is still Russian-only, without translation keys", () => {
		expect(stripComments(page)).not.toContain("data-i18n")
	})

	it("UI-03-T5 — the controller opens the help page in a new tab", () => {
		expect(controller).toMatch(/browser\.runtime\.getURL\(`\/\$\{file\}`\)/)
		expect(controller).toContain('openHelpPage("group-by")')
		expect(controller).toContain("browser.tabs.create")
		expect(controller).toContain("helpPageFile(resolveEffectiveLocale(")
	})

	it("UI-03-T6 — every other shipped language has its own complete page", () => {
		for (const { path, lang } of TRANSLATED_PAGES) {
			expect(existsSync(join(process.cwd(), path)), path).toBe(true)

			const markup = stripComments(read(path))
			expect(markup).toContain(`<html lang="${lang}">`)
			expect(markup).toMatch(/<h1>[^<]+<\/h1>/)
			// Both anchors the settings surface links to are present in every language.
			expect(markup).toContain('id="group-by"')
			expect(markup).toContain('id="blacklist"')
			expect(markup.match(/<section class="help-section">/g)).toHaveLength(2)
			// The Russian article must not leak into a page that claims another language.
			expect(markup).not.toContain("Группировка")
		}
	})

	it("UI-03-T7 — the help file follows the language picked in the extension", () => {
		expect(helpPageFile("ru")).toBe("help.html")
		expect(helpPageFile("en")).toBe("help-en.html")
		expect(helpPageFile("de")).toBe("help-de.html")
		expect(helpPageFile("es")).toBe("help-es.html")
		// A language without its own page falls back to the manifest default locale.
		expect(helpPageFile("fr")).toBe("help-en.html")
	})

	it("UI-03-T8 — the page explains protected groups and how to add or remove one", () => {
		const ruCatalog = JSON.parse(read("public/_locales/ru/messages.json")) as Record<
			string,
			{ message: string }
		>

		expect(page).toContain("<h3>Защищённые группы</h3>")
		// The guide quotes the real setting and menu labels, not its own wording.
		expect(page).toContain(ruCatalog.settingProtectedGroups.message)
		expect(page).toContain(ruCatalog.contextMenuProtectGroup.message)
		expect(page).toContain(ruCatalog.settingProtectedGroupsCreate.message)
		expect(page).toContain("Нажмите крестик")
		// One term everywhere: the interface calls them protected, not excluded.
		expect(page.toLowerCase()).not.toMatch(/исключ[её]нн/)
	})

	it("UI-03-T9 — every help page says the entry outlives the group", () => {
		const expected: Record<string, string> = {
			ru: "В списке хранятся названия, а не сами группы",
			en: "The list stores names, not groups",
			de: "Die Liste speichert Namen, keine Gruppen",
			es: "La lista guarda nombres, no grupos"
		}

		for (const [locale, phrase] of Object.entries(expected)) {
			const path =
				locale === "ru" ? HELP_PAGE : `entrypoints/help-${locale}.unlisted/index.html`
			expect(read(path), locale).toContain(phrase)
		}
	})
})
