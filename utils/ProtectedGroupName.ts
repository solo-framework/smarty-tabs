/**
 * Names of groups the user creates already protected from auto-grouping.
 *
 * A name is an identity here: the group title, the entry in the protected list
 * and the duplicate check all compare the same key. Two pieces of decoration are
 * not part of the name: the sort-index prefix, stripped with the same helper
 * `Settings.protect` uses, and the case, because "Work" and "work" are the same
 * label to a reader and only the extension can tell them apart.
 */

import { stripIndexPrefix } from "./TitlePrefix"

/** Same limit as a custom rule's name (`services/RulesService.ts`). */
export const PROTECTED_GROUP_NAME_MAX_LENGTH = 50

/** "1." with nothing after it is a leftover prefix, not a name. */
const BARE_INDEX_PREFIX = /^\d+\.$/

export type ProtectedGroupNameError = "empty" | "too-long" | "reserved"

/**
 * The name as it is stored, compared and used as the group title.
 * "  1. Work  " and "Work" are the same name; a bare "1." is no name at all.
 */
export function normalizeProtectedGroupName(value: string): string {
	const name = stripIndexPrefix(value.trim()).trim()
	return BARE_INDEX_PREFIX.test(name) ? "" : name
}

/**
 * "System" is not a topic a user can claim: the extension owns that title for
 * browser pages, and `ungroupSystemTabs` dissolves any group carrying it. Case
 * variants are rejected too, so "system" cannot be mistaken for it.
 */
export function isReservedProtectedGroupName(name: string): boolean {
	return name.toLowerCase() === "system"
}

export function validateProtectedGroupName(value: string): ProtectedGroupNameError | null {
	const name = normalizeProtectedGroupName(value)

	if (!name) return "empty"
	if (name.length > PROTECTED_GROUP_NAME_MAX_LENGTH) return "too-long"
	if (isReservedProtectedGroupName(name)) return "reserved"
	return null
}

/**
 * The string every comparison uses: normalised and case-folded. `toLowerCase`
 * without a locale, so the Turkish "I" does not turn "iOS" into "ıos".
 */
export function protectedNameKey(value: string): string {
	return normalizeProtectedGroupName(value).toLowerCase()
}

/** Whether an existing group title is the same name. Case is not part of a name. */
export function groupTitleMatchesName(title: string | undefined, name: string): boolean {
	if (!title) return false
	return protectedNameKey(title) === protectedNameKey(name)
}
