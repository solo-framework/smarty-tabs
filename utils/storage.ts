/**
 * Storage items using WXT's storage API.
 *
 * Each definition names a key and its fallback; the module that owns the key is
 * the only one that writes it. The settings keys are read and written through
 * `services/Settings`; the rule and AI items are written by their own services.
 */

import { storage } from "wxt/utils/storage"
import type {
	AiProvider,
	CachedAiSuggestions,
	CustomRulesMapping,
	GroupByMode,
	GroupColorMapping,
	GroupTitleLedgerEntry,
	ProtectedGroupSnapshots,
	ProtectedGroupsByWindow,
	SortDirection,
	TabGroupColor,
	UserLocale
} from "../types"
import { DEFAULT_STATE } from "../types/storage"

/**
 * Storage items with default values
 */
export const autoGroupingEnabled = storage.defineItem<boolean>("local:autoGroupingEnabled", {
	fallback: DEFAULT_STATE.autoGroupingEnabled
})

export const groupNewTabs = storage.defineItem<boolean>("local:groupNewTabs", {
	fallback: DEFAULT_STATE.groupNewTabs
})

export const systemGroupEnabled = storage.defineItem<boolean>("local:systemGroupEnabled", {
	fallback: DEFAULT_STATE.systemGroupEnabled
})

/** Protected group names per window (UI-10); owned by ProtectedGroupService. */
export const protectedGroupsByWindow = storage.defineItem<ProtectedGroupsByWindow>(
	"local:protectedGroupsByWindow",
	{ fallback: {} }
)

/** Closed-window protected snapshots waiting for a matching window (UI-10). */
export const protectedGroupSnapshots = storage.defineItem<ProtectedGroupSnapshots>(
	"local:protectedGroupSnapshots",
	{ fallback: [] }
)

/**
 * Pre-UI-10 global protected list. Read once by ProtectedGroupService to
 * distribute its entries across the windows that have those groups, then
 * cleared; never used as live state again.
 */
export const legacyProtectedGroupTitles = storage.defineItem<string[]>(
	"local:protectedGroupTitles",
	{ fallback: [] }
)

export const deferGroupingUntilSeen = storage.defineItem<boolean>("local:deferGroupingUntilSeen", {
	fallback: DEFAULT_STATE.deferGroupingUntilSeen
})

export const groupByMode = storage.defineItem<GroupByMode>("local:groupByMode", {
	fallback: DEFAULT_STATE.groupByMode
})

export const customRules = storage.defineItem<CustomRulesMapping>("local:customRules", {
	fallback: DEFAULT_STATE.customRules
})

export const groupColorMapping = storage.defineItem<GroupColorMapping>("local:groupColorMapping", {
	fallback: DEFAULT_STATE.groupColorMapping
})

/**
 * Last known title and window of every tab group, by group id (UI-06, UI-10).
 *
 * A group id is meaningful only while the browser session lasts, so this lives
 * in the session area and expires with the ids it names. It still survives the
 * service worker stopping, which is what makes a rename or a cross-window move
 * detectable when the worker was asleep when it happened. Old string-only
 * entries from before UI-10 are still accepted by the service and upgraded on
 * the next write.
 */
export const groupTitleById = storage.defineItem<Record<string, GroupTitleLedgerEntry | string>>(
	"session:groupTitleById",
	{
		fallback: {}
	}
)

export const minimumTabsForGroup = storage.defineItem<number>("local:minimumTabsForGroup", {
	fallback: DEFAULT_STATE.minimumTabsForGroup
})

export const autoCollapseEnabled = storage.defineItem<boolean>("local:autoCollapseEnabled", {
	fallback: DEFAULT_STATE.autoCollapseEnabled
})

export const autoCollapseDelayMs = storage.defineItem<number>("local:autoCollapseDelayMs", {
	fallback: DEFAULT_STATE.autoCollapseDelayMs
})

export const aiEnabled = storage.defineItem<boolean>("local:aiEnabled", {
	fallback: DEFAULT_STATE.aiEnabled
})

export const aiProvider = storage.defineItem<AiProvider>("local:aiProvider", {
	fallback: DEFAULT_STATE.aiProvider
})

export const aiModelId = storage.defineItem<string>("local:aiModelId", {
	fallback: DEFAULT_STATE.aiModelId
})

export const openTabNextToCurrent = storage.defineItem<boolean>("local:openTabNextToCurrent", {
	fallback: DEFAULT_STATE.openTabNextToCurrent
})

export const sortGroupsAlphabetically = storage.defineItem<boolean>(
	"local:sortGroupsAlphabetically",
	{ fallback: DEFAULT_STATE.sortGroupsAlphabetically }
)

export const sortGroupsDirection = storage.defineItem<SortDirection>("local:sortGroupsDirection", {
	fallback: DEFAULT_STATE.sortGroupsDirection
})

export const indexGroupTitles = storage.defineItem<boolean>("local:indexGroupTitles", {
	fallback: DEFAULT_STATE.indexGroupTitles
})

export const hideContextMenu = storage.defineItem<boolean>("local:hideContextMenu", {
	fallback: DEFAULT_STATE.hideContextMenu
})

export const userLocale = storage.defineItem<UserLocale>("local:userLocale", {
	fallback: DEFAULT_STATE.userLocale
})

/**
 * Cached AI suggestions (survives popup reopens, not a user setting)
 */
export const cachedAiSuggestions = storage.defineItem<CachedAiSuggestions | null>(
	"local:cachedAiSuggestions",
	{ fallback: null }
)

/**
 * Get a specific group's saved color
 */
export async function getGroupColor(groupTitle: string): Promise<string | null> {
	const mapping = await groupColorMapping.getValue()
	return mapping[groupTitle] || null
}

/**
 * Update a specific group's color
 */
export async function updateGroupColor(groupTitle: string, color: TabGroupColor): Promise<void> {
	const mapping = await groupColorMapping.getValue()
	const updatedMapping = { ...mapping, [groupTitle]: color }
	await groupColorMapping.setValue(updatedMapping)
}

/**
 * Clear a specific group's saved color
 */
export async function clearGroupColor(groupTitle: string): Promise<void> {
	const mapping = await groupColorMapping.getValue()
	const { [groupTitle]: _, ...rest } = mapping
	await groupColorMapping.setValue(rest)
}
