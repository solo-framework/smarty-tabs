/**
 * Keyboard command handling.
 *
 * The manifest declares these commands without a suggested_key, so the browser
 * binds nothing on install: they show up unassigned in the browser's own
 * shortcuts page and stay inert until the user assigns a key. Nothing here runs
 * unless someone deliberately opted in.
 */

import { previousTabService } from "./PreviousTabService"
import { openProtectedGroupDialogFromShortcut } from "./ProtectedGroupShortcutService"
import { settings, tabGroupState } from "./Settings"
import { tabGroupService } from "./TabGroupService"

/** Command ids, mirrored in wxt.config.ts */
export const COMMANDS = {
	TOGGLE_AUTO_GROUPING: "toggle-auto-grouping",
	GROUP_ALL_TABS: "group-all-tabs",
	UNGROUP_ALL_TABS: "ungroup-all-tabs",
	TOGGLE_COLLAPSE: "toggle-collapse",
	MOVE_TO_GROUP_WINDOW: "move-tab-to-group-window",
	SWITCH_TO_PREVIOUS_TAB: "switch-to-previous-tab",
	NEW_TAB_IN_ACTIVE_GROUP: "new-tab-in-active-group",
	CREATE_PROTECTED_GROUP: "create-protected-group"
} as const

export type CommandId = (typeof COMMANDS)[keyof typeof COMMANDS]

/**
 * Runs the action bound to a keyboard command.
 *
 * Deliberately routed through the same service calls as the popup buttons, so
 * a shortcut and a click can never drift apart.
 *
 * @returns whether the command was recognised
 */
export async function handleCommand(command: string): Promise<boolean> {
	console.log(`[CommandService] Received command: ${command}`)

	switch (command) {
		case COMMANDS.TOGGLE_AUTO_GROUPING:
			// The setting's own reaction refiles the strip when auto-grouping is
			// switched on; the command only turns the key.
			await settings.update({ autoGroupingEnabled: !tabGroupState.autoGroupingEnabled })
			return true

		case COMMANDS.GROUP_ALL_TABS:
			await tabGroupService.groupAllTabsManually()
			return true

		case COMMANDS.UNGROUP_ALL_TABS:
			await tabGroupService.ungroupAllTabs()
			return true

		case COMMANDS.TOGGLE_COLLAPSE:
			await tabGroupService.toggleAllGroupsCollapse()
			return true

		case COMMANDS.MOVE_TO_GROUP_WINDOW: {
			const [active] = await browser.tabs.query({ active: true, currentWindow: true })
			if (active?.id) {
				await tabGroupService.moveTabToItsGroupWindow(active.id)
			}
			return true
		}

		case COMMANDS.SWITCH_TO_PREVIOUS_TAB:
			await previousTabService.switchToPreviousTab()
			return true

		case COMMANDS.NEW_TAB_IN_ACTIVE_GROUP:
			// Placing the tab is the service's job. A refused grouping still leaves
			// the tab open, so the press counted even when it returns false.
			await tabGroupService.openNewTabInActiveGroup()
			return true

		case COMMANDS.CREATE_PROTECTED_GROUP:
			await openProtectedGroupDialogFromShortcut()
			return true

		default:
			// _execute_action and anything the browser adds later are handled by the
			// browser itself, not here
			console.log(`[CommandService] No handler for command: ${command}`)
			return false
	}
}
