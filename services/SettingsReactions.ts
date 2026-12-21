/**
 * What follows a settings change.
 *
 * The schema names a reaction; this module is the only place that knows what
 * the name means — which condition has to hold and which service call rebuilds
 * the strip. Keeping the names in the schema and the behaviour here means the
 * settings module never learns about tab groups, and there is still one list to
 * read when asking "what happens after this setting changes".
 *
 * Only the background entry point imports this module, so the popup and the
 * sidebar can change a setting without touching tabs.
 */

import { initI18n } from "../utils/i18n"
import type { ReactionName } from "../utils/settingsSchema"
import { contextMenuService } from "./ContextMenuService"
import { type ReactionContext, tabGroupState } from "./Settings"
import { tabGroupService } from "./TabGroupService"
import { tabSortService } from "./TabSortService"

/**
 * Runs the deduplicated set of reactions of one `update`, in order. The caller
 * is the settings module, which waits for all of them before answering.
 */
export async function runSettingReactions(
	reactions: readonly ReactionName[],
	context: ReactionContext
): Promise<void> {
	for (const reaction of reactions) {
		await applyReaction(reaction, context)
	}
}

async function applyReaction(reaction: ReactionName, context: ReactionContext): Promise<void> {
	switch (reaction) {
		case "refile":
			if (tabGroupState.autoGroupingEnabled) {
				await tabGroupService.groupAllTabs()
			}
			return

		case "refile-or-ungroup-system":
			if (!tabGroupState.autoGroupingEnabled) {
				return
			}
			if (tabGroupState.groupNewTabs) {
				await tabGroupService.groupAllTabs()
			} else {
				await tabGroupService.ungroupSystemTabs()
			}
			return

		case "system-group-changed":
			if (tabGroupState.systemGroupEnabled) {
				if (tabGroupState.autoGroupingEnabled) {
					await tabGroupService.groupAllTabs()
				}
			} else {
				// The user asked for the group gone, so it disappears even with
				// auto-grouping off.
				await tabGroupService.ungroupSystemTabs()
			}
			return

		case "rebuild-from-scratch":
			if (!tabGroupState.autoGroupingEnabled) {
				return
			}
			await tabGroupService.ungroupAllTabs()
			await tabGroupService.groupAllTabs()
			return

		case "recheck-and-refile":
			if (!tabGroupState.autoGroupingEnabled) {
				return
			}
			// Groups first: raising the threshold must disband the ones that no
			// longer qualify, before the refile creates new ones.
			await tabGroupService.checkAllGroupsThreshold()
			await tabGroupService.groupAllTabs()
			return

		case "sort-on":
			if (tabGroupState.sortGroupsAlphabetically) {
				await tabSortService.sortGroups()
			}
			return

		case "sort-off":
			// Turning sorting off turns numbering off in the same update, then
			// strips the prefixes left on disk. Written as a patch rather than a
			// second `update`, which would recurse through the queue.
			await context.write({ indexGroupTitles: false })
			await tabSortService.stripAllIndexPrefixes()
			return

		case "resort":
			if (tabGroupState.sortGroupsAlphabetically) {
				await tabSortService.sortGroups()
			}
			return

		case "index-on":
			await tabSortService.sortGroups()
			return

		case "index-off":
			await tabSortService.stripAllIndexPrefixes()
			return

		case "menus-visibility":
			await contextMenuService.applyVisibility()
			return

		case "reinit-i18n":
			await initI18n(tabGroupState.userLocale)
			await contextMenuService.rebuildMenus()
			return
	}
}

/**
 * Explicitly taking a protected group off the list hands it back to
 * auto-grouping in that window only. Automatic removal on group disappearance
 * and renames never call this (UI-10 Q6).
 */
export async function runProtectedGroupRemovalReaction(windowId: number): Promise<void> {
	if (!tabGroupState.autoGroupingEnabled) return
	await tabGroupService.groupAllTabsForWindow(windowId)
}
