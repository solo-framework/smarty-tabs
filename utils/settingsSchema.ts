/**
 * The settings schema: one entry per setting the module owns.
 *
 * The entry carries the default, the check `settings.update` runs before
 * writing, and the name of the reaction to run afterwards. Reactions resolve
 * names into behaviour in `services/SettingsReactions` (ST-10); keeping a name
 * here keeps knowledge about tab groups out of the settings module.
 */

import type { GroupByMode, SettingsSnapshot, SortDirection, UserLocale } from "../types/storage"

export type SettingsKey = keyof SettingsSnapshot

/**
 * Names of the reactions a setting can trigger. `none` means the value is read
 * at the moment a tab event happens, so nothing has to be rebuilt.
 */
export type SettingEffect =
	| "none"
	| "refile"
	| "refile-or-ungroup-system"
	| "system-group-changed"
	| "rebuild-from-scratch"
	| "recheck-and-refile"
	| "sort-on"
	| "sort-off"
	| "resort"
	| "index-on"
	| "index-off"
	| "menus-visibility"
	| "reinit-i18n"
	| "refile-when-removed"

/**
 * The names that reach the reaction interpreter. `none` never leaves the
 * settings module, so the interpreter does not have to handle it.
 */
export type ReactionName = Exclude<SettingEffect, "none">

/**
 * One schema entry. The value type is tied to its key, so a wrong default or
 * validator cannot be attached to a key of another type.
 */
export interface SettingSchemaEntry<K extends SettingsKey> {
	readonly default: SettingsSnapshot[K]
	readonly validate: (value: unknown) => boolean
	readonly effect: SettingEffect
}

const isBoolean = (value: unknown): boolean => typeof value === "boolean"

const GROUP_BY_MODES: readonly GroupByMode[] = ["rules-only", "domain", "subdomain"]

const SORT_DIRECTIONS: readonly SortDirection[] = ["asc", "desc"]

const USER_LOCALES: readonly UserLocale[] = ["auto", "en", "de", "es", "ru"]

/**
 * The threshold and the collapse delay are edited by number inputs, so the
 * bounds here are the same ones the interface exposes with `min`/`max`.
 */
export const MINIMUM_TABS_RANGE = { min: 1, max: 10 } as const
export const AUTO_COLLAPSE_DELAY_RANGE = { min: 0, max: 5000 } as const

const isIntegerInRange =
	(min: number, max: number) =>
	(value: unknown): boolean =>
		typeof value === "number" && Number.isInteger(value) && value >= min && value <= max

export const SETTINGS_SCHEMA = {
	autoGroupingEnabled: {
		default: true,
		validate: isBoolean,
		effect: "refile"
	},
	groupNewTabs: {
		default: true,
		validate: isBoolean,
		effect: "refile-or-ungroup-system"
	},
	systemGroupEnabled: {
		default: true,
		validate: isBoolean,
		effect: "system-group-changed"
	},
	groupByMode: {
		default: "domain",
		validate: (value: unknown): boolean =>
			typeof value === "string" && GROUP_BY_MODES.includes(value as GroupByMode),
		effect: "rebuild-from-scratch"
	},
	minimumTabsForGroup: {
		default: 2,
		validate: isIntegerInRange(MINIMUM_TABS_RANGE.min, MINIMUM_TABS_RANGE.max),
		effect: "recheck-and-refile"
	},
	autoCollapseEnabled: {
		default: false,
		validate: isBoolean,
		effect: "none"
	},
	autoCollapseDelayMs: {
		default: 0,
		validate: isIntegerInRange(AUTO_COLLAPSE_DELAY_RANGE.min, AUTO_COLLAPSE_DELAY_RANGE.max),
		effect: "none"
	},
	openTabNextToCurrent: {
		default: false,
		validate: isBoolean,
		effect: "none"
	},
	deferGroupingUntilSeen: {
		default: false,
		validate: isBoolean,
		effect: "none"
	},
	sortGroupsAlphabetically: {
		default: false,
		validate: isBoolean,
		effect: "sort-on"
	},
	sortGroupsDirection: {
		default: "asc",
		validate: (value: unknown): boolean =>
			typeof value === "string" && SORT_DIRECTIONS.includes(value as SortDirection),
		effect: "resort"
	},
	indexGroupTitles: {
		default: false,
		validate: isBoolean,
		effect: "index-on"
	},
	hideContextMenu: {
		default: false,
		validate: isBoolean,
		effect: "menus-visibility"
	},
	userLocale: {
		default: "auto",
		validate: (value: unknown): boolean =>
			typeof value === "string" && USER_LOCALES.includes(value as UserLocale),
		effect: "reinit-i18n"
	},
	protectedGroupTitles: {
		default: [],
		validate: (value: unknown): boolean =>
			Array.isArray(value) &&
			value.every(title => typeof title === "string" && title.trim().length > 0),
		effect: "refile-when-removed"
	}
} satisfies { [K in SettingsKey]: SettingSchemaEntry<K> }

export const SETTINGS_KEYS = Object.keys(SETTINGS_SCHEMA) as SettingsKey[]

/**
 * Reactions that exist in an "on" and an "off" variant. The schema entry names
 * the "on" one, because the entry is static; the write picks the variant by the
 * value that was actually written.
 */
const OFF_VARIANT: Partial<Record<SettingEffect, SettingEffect>> = {
	"sort-on": "sort-off",
	"index-on": "index-off"
}

/**
 * The reaction one key fires after writing `value`. `false` selects the "off"
 * variant where one exists; every other value keeps the schema's name.
 */
export function reactionFor(key: SettingsKey, value: unknown): SettingEffect {
	const effect = SETTINGS_SCHEMA[key].effect
	return value === false ? (OFF_VARIANT[effect] ?? effect) : effect
}

function cloneDefault<K extends SettingsKey>(value: SettingsSnapshot[K]): SettingsSnapshot[K] {
	return (Array.isArray(value) ? [...value] : value) as SettingsSnapshot[K]
}

/**
 * Builds a fresh settings snapshot from the schema. Arrays are copied, so the
 * cache and the defaults never share a mutable list.
 */
export function settingsDefaults(): SettingsSnapshot {
	const snapshot = {} as SettingsSnapshot
	for (const key of SETTINGS_KEYS) {
		snapshot[key] = cloneDefault(SETTINGS_SCHEMA[key].default) as never
	}
	return snapshot
}

export const SETTINGS_DEFAULTS: SettingsSnapshot = settingsDefaults()
