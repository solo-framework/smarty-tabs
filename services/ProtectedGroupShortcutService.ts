/**
 * Opens the "Create protected group" dialog from the keyboard command.
 *
 * The command has no window of its own: the target is the window that was
 * focused when the shortcut was pressed. The popup lives in that window, so the
 * target is captured before opening it and handed to the popup either through a
 * short-lived session entry (popup was closed) or through a message (popup was
 * already open; browsers reject `action.openPopup` then).
 */

import type {
	ShowProtectedGroupDialogMessage,
	ShowProtectedGroupDialogResponse
} from "../types/messages"

const PENDING_DIALOG_KEY = "pendingProtectedGroupDialog"

interface SessionArea {
	get(key: string): Promise<Record<string, unknown>>
	set(items: Record<string, unknown>): Promise<void>
	remove(key: string): Promise<void>
}

interface ActionWithPopup {
	openPopup?: (options?: { windowId?: number }) => Promise<void>
}

function getSessionArea(): SessionArea | null {
	try {
		const storage = browser.storage as unknown as { session?: SessionArea }
		return storage.session ?? null
	} catch {
		return null
	}
}

/**
 * Remembers the target window until the popup reads it on load. The entry is
 * short-lived and cleared when the browser refuses to open the popup.
 */
export async function rememberProtectedGroupDialogRequest(windowId: number): Promise<void> {
	const area = getSessionArea()
	if (!area) throw new Error("browser.storage.session is not available")
	await area.set({ [PENDING_DIALOG_KEY]: { windowId } })
}

export async function clearProtectedGroupDialogRequest(): Promise<void> {
	const area = getSessionArea()
	if (!area) return
	try {
		await area.remove(PENDING_DIALOG_KEY)
	} catch (error) {
		console.error("[ProtectedGroupShortcut] Could not clear the pending dialog request:", error)
	}
}

/**
 * Reads and removes the pending target window. The popup calls this once on
 * load, so a request is never fulfilled twice.
 */
export async function consumeProtectedGroupDialogRequest(): Promise<number | null> {
	const area = getSessionArea()
	if (!area) return null
	try {
		const stored = await area.get(PENDING_DIALOG_KEY)
		const pending = stored?.[PENDING_DIALOG_KEY] as { windowId?: unknown } | undefined
		if (!pending) return null
		await area.remove(PENDING_DIALOG_KEY)
		return typeof pending.windowId === "number" ? pending.windowId : null
	} catch (error) {
		console.error("[ProtectedGroupShortcut] Could not read the pending dialog request:", error)
		return null
	}
}

function getActionApi(): ActionWithPopup | null {
	const api = browser as unknown as {
		action?: ActionWithPopup
		browserAction?: ActionWithPopup
	}
	// Manifest V3 exposes `action`; Firefox dev builds use MV2 `browserAction`.
	return api.action ?? api.browserAction ?? null
}

async function openActionPopup(windowId: number): Promise<void> {
	const action = getActionApi()
	if (!action?.openPopup) {
		throw new Error("This browser cannot open the extension popup from a command")
	}
	await action.openPopup({ windowId })
}

async function requestDialogInOpenPopup(windowId: number): Promise<boolean> {
	const message: ShowProtectedGroupDialogMessage = {
		action: "showProtectedGroupDialog",
		windowId
	}
	try {
		const response = (await browser.runtime.sendMessage(message)) as
			| ShowProtectedGroupDialogResponse
			| undefined
		return response?.delivered === true
	} catch {
		return false
	}
}

/**
 * Handles the keyboard command: opens the popup with the protected group form
 * in the focused window, or asks an already open popup to show the form.
 */
export async function openProtectedGroupDialogFromShortcut(): Promise<void> {
	let windowId: number | undefined
	try {
		const focused = await browser.windows.getLastFocused()
		windowId = focused?.id
	} catch (error) {
		console.error("[ProtectedGroupShortcut] Could not resolve the focused window:", error)
		return
	}

	if (typeof windowId !== "number") {
		console.error("[ProtectedGroupShortcut] No focused window to create the protected group in")
		return
	}

	try {
		await rememberProtectedGroupDialogRequest(windowId)
		await openActionPopup(windowId)
		return
	} catch (error) {
		await clearProtectedGroupDialogRequest()
		if (await requestDialogInOpenPopup(windowId)) return
		console.error(
			"[ProtectedGroupShortcut] Could not open the create protected group dialog:",
			error
		)
	}
}
