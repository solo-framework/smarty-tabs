/**
 * UI-01 — the four shipped catalogs must carry the same keys.
 *
 * A key present in one catalog and missing in another is invisible at build
 * time: `t()` silently falls back to the English text embedded in the markup,
 * so a forgotten translation looks like a styling choice rather than a bug.
 * The check runs both ways: a key left behind in one catalog after the English
 * one dropped it is dead weight nobody will clean up by hand.
 */

import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const LOCALES = ["en", "de", "es", "ru"] as const

const keysOf = (locale: string): string[] =>
	Object.keys(
		JSON.parse(
			readFileSync(join(process.cwd(), `public/_locales/${locale}/messages.json`), "utf8")
		)
	).sort()

const enKeys = keysOf("en")

describe("UI-01 — locale catalogs", () => {
	it("UI-01-T9 — English is the reference catalog", () => {
		expect(enKeys.length).toBeGreaterThan(200)
	})

	for (const locale of LOCALES.filter(item => item !== "en")) {
		it(`UI-01-T9 — ${locale} has exactly the English keys`, () => {
			const keys = keysOf(locale)

			expect(
				keys.filter(key => !enKeys.includes(key)),
				`${locale}: extra keys`
			).toEqual([])
			expect(
				enKeys.filter(key => !keys.includes(key)),
				`${locale}: missing keys`
			).toEqual([])
		})
	}

	it("UI-01-T9 — the removed RTL and non-Latin catalogs are gone", () => {
		for (const locale of ["he", "ar", "hi", "zh"]) {
			expect(() => keysOf(locale)).toThrow()
		}
	})
})
