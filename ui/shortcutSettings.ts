/**
 * The page where the browser lets the user assign keys to this extension's
 * commands.
 *
 * An extension cannot bind keys for the user: the commands exist, unassigned,
 * and only the browser's own settings screen can give them combinations.
 *
 * Firefox has an API for this (`commands.openShortcutSettings`, Firefox 130+)
 * and lands on the shortcut view of the add-ons manager. Chrome has no such
 * API, but it does allow `tabs.create` to reach `chrome://extensions/shortcuts`,
 * so that is the fallback there.
 */

/** The address the user can open by hand if the automatic route fails. */
export function shortcutSettingsAddress(browserName: string): string {
	return browserName === "firefox" ? "about:addons" : "chrome://extensions/shortcuts"
}

/**
 * Opens the browser's keyboard shortcut settings for this extension.
 *
 * Rejects when the browser refuses, so the caller can show the address instead
 * of leaving the click without any visible effect.
 */
export async function openShortcutSettings(browserName: string): Promise<void> {
	if (browserName === "firefox") {
		const commands = browser.commands as typeof browser.commands & {
			openShortcutSettings?: () => Promise<void>
		}

		if (!commands.openShortcutSettings) {
			throw new Error("This Firefox version cannot open the shortcut settings")
		}

		await commands.openShortcutSettings()
		return
	}

	await browser.tabs.create({ url: shortcutSettingsAddress(browserName) })
}
