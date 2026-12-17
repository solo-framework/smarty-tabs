/**
 * ST-15 — creating a protected group from a keyboard shortcut.
 *
 * The service tests pin the handshake between the background command and the
 * popup: the focused window is captured first, then the popup either loads the
 * pending dialog (closed popup) or receives a message (already open popup).
 * Manifest, catalog and wiring checks pin the command declaration and the
 * popup-only behaviour.
 */

import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
	clearProtectedGroupDialogRequest,
	consumeProtectedGroupDialogRequest,
	openProtectedGroupDialogFromShortcut,
	rememberProtectedGroupDialogRequest
} from "../services/ProtectedGroupShortcutService"
import config from "../wxt.config"
import { mockBrowser } from "./setup"

const ROOT = process.cwd()
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8")

const LOCALES = ["en", "de", "es", "ru"] as const

function buildManifest(browser: "chrome" | "firefox") {
	const build = config.manifest as unknown as (env: {
		browser: string
		manifestVersion: number
		mode: string
		command: string
	}) => {
		commands?: Record<string, { description?: string; suggested_key?: unknown }>
		browser_specific_settings?: { gecko?: { strict_min_version?: string } }
	}
	return build({ browser, manifestVersion: 3, mode: "production", command: "build" })
}

describe("ST-15 — pending dialog request", () => {
	let sessionValues: Record<string, unknown>

	beforeEach(() => {
		vi.clearAllMocks()
		sessionValues = {}
		mockBrowser.storage.session.get.mockImplementation(async (key?: string) => {
			if (typeof key === "string") return { [key]: sessionValues[key] }
			return { ...sessionValues }
		})
		mockBrowser.storage.session.set.mockImplementation(
			async (items: Record<string, unknown>) => {
				Object.assign(sessionValues, items)
			}
		)
		mockBrowser.storage.session.remove.mockImplementation(async (key: string) => {
			delete sessionValues[key]
		})
	})

	afterEach(() => {
		vi.restoreAllMocks()
	})

	it("ST-15-T5 — remembers and consumes the target window once", async () => {
		await rememberProtectedGroupDialogRequest(9)

		await expect(consumeProtectedGroupDialogRequest()).resolves.toBe(9)
		await expect(consumeProtectedGroupDialogRequest()).resolves.toBeNull()
		expect(sessionValues).toEqual({})
	})

	it("ST-15-T3 — clearing removes a pending request", async () => {
		await rememberProtectedGroupDialogRequest(4)
		await clearProtectedGroupDialogRequest()

		await expect(consumeProtectedGroupDialogRequest()).resolves.toBeNull()
	})
})

describe("ST-15 — command handling in the background", () => {
	let sessionValues: Record<string, unknown>

	beforeEach(() => {
		vi.clearAllMocks()
		sessionValues = {}
		mockBrowser.storage.session.get.mockImplementation(async (key?: string) => {
			if (typeof key === "string") return { [key]: sessionValues[key] }
			return { ...sessionValues }
		})
		mockBrowser.storage.session.set.mockImplementation(
			async (items: Record<string, unknown>) => {
				Object.assign(sessionValues, items)
			}
		)
		mockBrowser.storage.session.remove.mockImplementation(async (key: string) => {
			delete sessionValues[key]
		})
		mockBrowser.windows.getLastFocused.mockResolvedValue({ id: 7 })
		mockBrowser.windows.getCurrent.mockResolvedValue({ id: 1 })
		mockBrowser.action.openPopup.mockResolvedValue(undefined)
		mockBrowser.browserAction.openPopup.mockResolvedValue(undefined)
		mockBrowser.runtime.sendMessage.mockResolvedValue({ delivered: true })
	})

	afterEach(() => {
		vi.restoreAllMocks()
	})

	it("ST-15-T2 — captures the focused window and opens the popup with the pending target", async () => {
		await openProtectedGroupDialogFromShortcut()

		expect(mockBrowser.windows.getLastFocused).toHaveBeenCalledTimes(1)
		expect(mockBrowser.windows.getCurrent).not.toHaveBeenCalled()
		expect(mockBrowser.action.openPopup).toHaveBeenCalledWith({ windowId: 7 })
		expect(mockBrowser.runtime.sendMessage).not.toHaveBeenCalled()
		await expect(consumeProtectedGroupDialogRequest()).resolves.toBe(7)
	})

	it("ST-15-T3 — asks an already open popup to show the dialog when opening it is refused", async () => {
		mockBrowser.action.openPopup.mockRejectedValue(new Error("popup already open"))
		const errorLog = vi.spyOn(console, "error").mockImplementation(() => {})

		await openProtectedGroupDialogFromShortcut()

		expect(mockBrowser.runtime.sendMessage).toHaveBeenCalledWith({
			action: "showProtectedGroupDialog",
			windowId: 7
		})
		await expect(consumeProtectedGroupDialogRequest()).resolves.toBeNull()
		expect(errorLog).not.toHaveBeenCalled()
	})

	it("ST-15-T4 — logs and adds no second interface when neither popup route works", async () => {
		mockBrowser.action.openPopup.mockRejectedValue(new Error("unsupported browser"))
		mockBrowser.runtime.sendMessage.mockRejectedValue(
			new Error("Could not establish connection")
		)
		const errorLog = vi.spyOn(console, "error").mockImplementation(() => {})

		await openProtectedGroupDialogFromShortcut()

		expect(errorLog).toHaveBeenCalled()
		expect(mockBrowser.tabs.create).not.toHaveBeenCalled()
		await expect(consumeProtectedGroupDialogRequest()).resolves.toBeNull()
	})

	it("ST-15-T4 — stops without opening anything when there is no focused window", async () => {
		mockBrowser.windows.getLastFocused.mockResolvedValue({})
		const errorLog = vi.spyOn(console, "error").mockImplementation(() => {})

		await openProtectedGroupDialogFromShortcut()

		expect(mockBrowser.action.openPopup).not.toHaveBeenCalled()
		expect(mockBrowser.runtime.sendMessage).not.toHaveBeenCalled()
		expect(errorLog).toHaveBeenCalled()
	})

	it("ST-15-T4 — logs when the focused window cannot be read", async () => {
		mockBrowser.windows.getLastFocused.mockRejectedValue(new Error("no window"))
		const errorLog = vi.spyOn(console, "error").mockImplementation(() => {})

		await openProtectedGroupDialogFromShortcut()

		expect(mockBrowser.action.openPopup).not.toHaveBeenCalled()
		expect(errorLog).toHaveBeenCalled()
	})

	it("ST-15-T6 — uses browserAction for Firefox MV2 dev builds", async () => {
		const browserShape = mockBrowser as unknown as {
			action?: { openPopup: ReturnType<typeof vi.fn> }
		}
		const action = browserShape.action
		browserShape.action = undefined

		try {
			await openProtectedGroupDialogFromShortcut()
			expect(mockBrowser.browserAction.openPopup).toHaveBeenCalledWith({ windowId: 7 })
		} finally {
			browserShape.action = action
		}
	})
})

describe("ST-15 — command declaration, versions and popup wiring", () => {
	const COMMAND = "create-protected-group"

	it("ST-15-T1 — is declared without a suggested key in both browsers", () => {
		for (const browser of ["chrome", "firefox"] as const) {
			const command = buildManifest(browser).commands?.[COMMAND]

			expect(command, browser).toBeDefined()
			expect(command?.description, browser).toBe("__MSG_commandCreateProtectedGroup__")
			expect(command?.suggested_key, browser).toBeUndefined()
		}
	})

	it("ST-15-T1 — has a description in every locale", () => {
		for (const locale of LOCALES) {
			const catalog = JSON.parse(read(`public/_locales/${locale}/messages.json`)) as Record<
				string,
				{ message: string }
			>

			expect(catalog.commandCreateProtectedGroup?.message, locale).toBeTruthy()
		}
	})

	it("ST-15-T1 — requires Firefox 149 and documents Chrome 127+ and Firefox 149+", () => {
		expect(buildManifest("firefox").browser_specific_settings?.gecko?.strict_min_version).toBe(
			"149.0"
		)

		for (const path of [
			"README.md",
			"README.ru.md",
			"docs/INSTALL-FROM-FILE.md",
			"docs/FEATURES.md"
		]) {
			const text = read(path)
			expect(text, path).toContain("Chrome 127")
			expect(text, path).toContain("Firefox 149")
		}
	})

	it("ST-15-T5 — only the popup frame consumes the request and listens for the background", () => {
		const controller = read("ui/settingsUi.ts")
		const sidebar = read("entrypoints/sidebar/main.ts")

		expect(controller).toContain('document.body.classList.contains("frame-popup")')
		expect(controller).toContain("consumeProtectedGroupDialogRequest()")
		expect(controller).toContain("showProtectedGroupDialog")
		expect(controller).toContain("closeSurfaceAfter: true")
		expect(controller).toContain("closeSurfaceAfter: false")
		expect(sidebar).not.toContain("ProtectedGroupShortcut")
	})

	it("ST-15-T6 — a shortcut-opened dialog closes its surface only when it closes", () => {
		const controller = read("ui/settingsUi.ts")

		expect(controller).toContain('protectedGroupDialog.addEventListener("close"')
		expect(controller).toContain("if (closeSurface) window.close()")
		expect(controller).toContain("if (protectedGroupDialog.open) return")
	})
})
