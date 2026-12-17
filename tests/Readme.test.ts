import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8")

const en = read("README.md")
const ru = read("README.ru.md")
const enFlat = en.replace(/\s+/g, " ")
const ruFlat = ru.replace(/\s+/g, " ")

describe("DOC-01 — README rewrite", () => {
	it("DOC-01-T1 — README files have no screenshots or references to the images folder", () => {
		const imagesDir = "images" + "/"
		for (const text of [en, ru]) {
			expect(text).not.toContain(imagesDir)
			expect(text).not.toMatch(/\.(png|jpe?g|webp|gif)/i)
		}
	})

	it("DOC-01-T2 — the images directory is gone and nothing references it", () => {
		expect(existsSync(join(process.cwd(), "images"))).toBe(false)

		const imagesDir = "images" + "/"
		const skip = new Set([".git", "node_modules", ".output", "tasks"])
		const offenders: string[] = []
		const walk = (dir: string) => {
			for (const name of readdirSync(dir)) {
				if (skip.has(name)) continue
				const path = join(dir, name)
				if (statSync(path).isDirectory()) {
					walk(path)
					continue
				}
				if (!/\.(md|ts|json|html|css|ya?ml)$/.test(name)) continue
				if (readFileSync(path, "utf8").includes(imagesDir)) {
					offenders.push(relative(process.cwd(), path))
				}
			}
		}
		walk(process.cwd())
		expect(offenders).toEqual([])
	})

	it("DOC-01-T3 — both READMEs describe all grouping modes, threshold, and System", () => {
		for (const term of ["Rules only", "Domains", "Subdomains", "System"]) {
			expect(en).toContain(term)
		}
		for (const term of ["Только правила", "Домены", "Поддомены", "System"]) {
			expect(ru).toContain(term)
		}
		expect(en.toLowerCase()).toContain("threshold")
		expect(ru.toLowerCase()).toContain("порог")
	})

	it("DOC-01-T4 — both READMEs mention the current feature set", () => {
		for (const term of [
			"protected",
			"blacklist",
			"sort",
			"number",
			"collapse",
			"delay",
			"wait until a tab is viewed",
			"across windows",
			"window"
		]) {
			expect(enFlat.toLowerCase()).toContain(term)
		}
		for (const term of [
			"защищ",
			"чёрный список",
			"сортировк",
			"нумерац",
			"сворач",
			"задержк",
			"пока вкладка будет просмотрена",
			"между окнами",
			"окно"
		]) {
			expect(ruFlat.toLowerCase()).toContain(term)
		}
	})

	it("DOC-01-T5 — both READMEs list eight commands and say no keys are assigned", () => {
		for (const command of [
			"turn auto-grouping on or off",
			"group all tabs now",
			"ungroup all tabs",
			"collapse or expand all groups",
			"move tab to its group's window",
			"switch to previous tab",
			"new tab in the active group",
			"create protected group",
			"no keys are assigned by default"
		]) {
			expect(enFlat.toLowerCase()).toContain(command)
		}
		for (const command of [
			"включить или выключить автогруппировку",
			"сгруппировать все вкладки",
			"разгруппировать все вкладки",
			"свернуть или развернуть все группы",
			"перенести вкладку в окно её группы",
			"перейти на предыдущую вкладку",
			"новая вкладка в активной группе",
			"создать защищённую группу",
			"по умолчанию сочетания клавиш не назначены"
		]) {
			expect(ruFlat.toLowerCase()).toContain(command)
		}
	})

	it("DOC-01-T6 — neither README advertises AI features", () => {
		for (const text of [en, ru]) {
			expect(text).not.toMatch(/\bAI\b|WebLLM|WebGPU/i)
			expect(text).not.toMatch(/искусственн|нейросет|\bИИ\b/i)
		}
	})

	it("DOC-01-T7 — both READMEs use the current name, Firefox 149+ and Chrome 127+", () => {
		for (const text of [en, ru]) {
			expect(text).not.toContain("Auto Tab Groups")
			expect(text).toContain("149+")
			expect(text).toContain("127+")
			expect(text).not.toContain("142+")
			expect(text).not.toContain("139+")
		}
	})

	it("DOC-01-T8 — READMEs link to the docs instead of duplicating commands", () => {
		for (const text of [en, ru]) {
			for (const link of [
				"docs/INSTALL-FROM-FILE.md",
				"docs/CONTRIB.md",
				"docs/FEATURES.md",
				"docs/TESTING.md",
				"docs/ROADMAP.md"
			]) {
				expect(text).toContain(link)
			}
			expect(text).not.toContain("./scripts/")
			expect(text).not.toContain("docker-test.sh")
		}
		for (const path of [
			"docs/INSTALL-FROM-FILE.md",
			"docs/CONTRIB.md",
			"docs/FEATURES.md",
			"docs/TESTING.md",
			"docs/ROADMAP.md",
			"LICENSE"
		]) {
			expect(existsSync(join(process.cwd(), path)), path).toBe(true)
		}
	})

	it("DOC-01-T9 — the two READMEs link to each other", () => {
		expect(en).toContain("[Русский](README.ru.md)")
		expect(ru).toContain("[English](README.md)")
	})
})
