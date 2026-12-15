import { afterEach, describe, expect, it, vi } from "vitest"
import { openShortcutSettings, shortcutSettingsAddress } from "../ui/shortcutSettings"

/**
 * The "Set up" row in Advanced must actually open the place where keys are
 * assigned (card ST-03). Firefox has a dedicated API; Chrome only has an
 * internal page, which it allows an extension to open in a new tab.
 */

type CommandsWithShortcutSettings = typeof browser.commands & {
	openShortcutSettings?: () => Promise<void>
}

const commandsWithShortcutSettings = browser.commands as CommandsWithShortcutSettings

describe("shortcut settings", () => {
	afterEach(() => {
		vi.restoreAllMocks()
		delete commandsWithShortcutSettings.openShortcutSettings
	})

	it("ST-03-T1 — Firefox calls its own openShortcutSettings, not a generic page", async () => {
		const open = vi.fn().mockResolvedValue(undefined)
		commandsWithShortcutSettings.openShortcutSettings = open
		const createTab = vi.spyOn(browser.tabs, "create")

		await openShortcutSettings("firefox")

		expect(open).toHaveBeenCalledTimes(1)
		// Opening the add-ons list would leave the user on a page with no key
		// inputs, which is the bug this stands against.
		expect(createTab).not.toHaveBeenCalled()
	})

	it("ST-03-T2 — Chrome opens chrome://extensions/shortcuts in a tab", async () => {
		const createTab = vi.spyOn(browser.tabs, "create")

		await openShortcutSettings("chrome")

		expect(createTab).toHaveBeenCalledWith({ url: "chrome://extensions/shortcuts" })
	})

	it("ST-03-T3 — Firefox without the API rejects, so the UI can show the address", async () => {
		delete commandsWithShortcutSettings.openShortcutSettings
		const createTab = vi.spyOn(browser.tabs, "create")

		await expect(openShortcutSettings("firefox")).rejects.toThrow(/shortcut settings/)
		expect(createTab).not.toHaveBeenCalled()
	})

	it("ST-03-T4 — the address for a manual visit is known for both browsers", () => {
		expect(shortcutSettingsAddress("firefox")).toBe("about:addons")
		expect(shortcutSettingsAddress("chrome")).toBe("chrome://extensions/shortcuts")
	})
})
