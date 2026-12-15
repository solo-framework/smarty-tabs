/**
 * The settings half of the message contract.
 *
 * Kept out of the background entry point so the contract can be tested without
 * starting a service worker. The background calls this for exactly two
 * actions: `getSettings` and `updateSettings`.
 */

import type { Message, SettingsResponse } from "../types/messages"
import { settings } from "./Settings"

/**
 * Answers a settings action. Callers must have checked `action` first; any
 * other message is a programming error, not something to answer.
 */
export async function handleSettingsMessage(message: Message): Promise<SettingsResponse> {
	switch (message.action) {
		case "getSettings":
			return { settings: settings.get() }

		case "updateSettings":
			try {
				return { settings: await settings.update(message.patch) }
			} catch (error) {
				return {
					success: false,
					error: error instanceof Error ? error.message : String(error)
				}
			}

		default:
			throw new Error(`Not a settings message: ${message.action}`)
	}
}
