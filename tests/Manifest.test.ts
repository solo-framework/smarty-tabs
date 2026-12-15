import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import config from "../wxt.config"

/**
 * Checks for the rename to Smarty Tabs (card ST-01).
 *
 * The name a browser shows comes from the locales, not from the manifest, and
 * the Firefox add-on identifier decides which settings survive an update. Both
 * are easy to miss during a rename, so they are pinned here.
 */

const ROOT = process.cwd()
const LOCALES_DIR = join(ROOT, "public", "_locales")
const ADDON_ID = "{ec50db30-eb0e-499d-8c93-012e6e0d938f}"

type Manifest = {
	name: string
	version: string
	author?: string
	browser_specific_settings?: { gecko?: { id?: string } }
	commands?: Record<string, { description?: string; suggested_key?: unknown }>
}

function buildManifest(browser: "chrome" | "firefox"): Manifest {
	const build = config.manifest as unknown as (env: {
		browser: string
		manifestVersion: number
		mode: string
		command: string
	}) => Manifest
	return build({ browser, manifestVersion: 3, mode: "production", command: "build" })
}

function readJson<T>(path: string): T {
	return JSON.parse(readFileSync(path, "utf8")) as T
}

// WXT fills the version into the manifest at build time from package.json, so
// the config alone has no version to check.
function builtManifest(browser: "chrome" | "firefox"): Manifest | null {
	try {
		return readJson<Manifest>(join(ROOT, ".output", `${browser}-mv3`, "manifest.json"))
	} catch {
		return null
	}
}

describe("ST-01 — the extension is Smarty Tabs", () => {
	it("ST-01-T1 — package and manifest carry the new name and version", () => {
		const pkg = readJson<{ name: string; version: string; author: string }>(
			join(ROOT, "package.json")
		)

		expect(pkg.name).toBe("smarty-tabs")
		expect(pkg.version).toBe("1.0.0")
		expect(pkg.author).toBe("afi")

		for (const browser of ["chrome", "firefox"] as const) {
			const manifest = buildManifest(browser)
			// The browser resolves __MSG_extensionName__ from the locale files.
			expect(manifest.name).toBe("__MSG_extensionName__")
			expect(manifest.author).toBe("afi")

			const built = builtManifest(browser)
			if (built) {
				expect(built.version, browser).toBe(pkg.version)
			}
		}
	})

	it("ST-01-T2 — the Firefox add-on identifier is the new one", () => {
		const id = buildManifest("firefox").browser_specific_settings?.gecko?.id
		expect(id).toBe(ADDON_ID)

		const built = builtManifest("firefox")
		if (built) {
			expect(built.browser_specific_settings?.gecko?.id).toBe(ADDON_ID)
		}
		// Chrome takes the identifier from the store key, not from the manifest.
		expect(buildManifest("chrome").browser_specific_settings).toBeUndefined()

		// Firefox accepts only a GUID in braces or an email-like string; anything
		// else is rejected at install time, so the shape is pinned here.
		const firefoxId =
			/^(\{[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\}|[a-z0-9-._]*@[a-z0-9-._]+)$/i
		expect(id).toMatch(firefoxId)
	})

	it("ST-01-T3 — every locale is valid JSON and shows the new name", () => {
		const locales = readdirSync(LOCALES_DIR)

		expect(locales.length).toBeGreaterThan(0)
		for (const locale of locales) {
			const messages = readJson<Record<string, { message: string }>>(
				join(LOCALES_DIR, locale, "messages.json")
			)
			expect(messages.extensionName.message, locale).toBe("Smarty Tabs")
			expect(messages.popupTitle.message, locale).toBe("Smarty Tabs")
		}
	})
})

describe("ST-06 — switch to the previous tab command", () => {
	const COMMAND = "switch-to-previous-tab"

	it("ST-06-T12 — is declared in both manifests without a suggested key", () => {
		for (const browser of ["chrome", "firefox"] as const) {
			const command = buildManifest(browser).commands?.[COMMAND]

			expect(command, browser).toBeDefined()
			expect(command?.description, browser).toBe("__MSG_commandSwitchToPreviousTab__")
			// The opt-in guarantee: no command takes a key on install.
			expect(command?.suggested_key, browser).toBeUndefined()
		}
	})

	it("ST-06-T13 — every locale has a description for it", () => {
		for (const locale of readdirSync(LOCALES_DIR)) {
			const messages = readJson<Record<string, { message: string }>>(
				join(LOCALES_DIR, locale, "messages.json")
			)
			expect(messages.commandSwitchToPreviousTab?.message, locale).toBeTruthy()
		}
	})
})
