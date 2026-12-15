/**
 * The settings module.
 *
 * Owns the 15 settings keys: their defaults, validation, the single write path
 * and the read projection other modules use. A setting is described once, in
 * `utils/settingsSchema`; this module turns that description into behaviour.
 *
 * Reading stays cheap and synchronous: `tabGroupState` is the live projection,
 * so the ~120 reads across services are unchanged.
 */

import type { SettingsPatch, SettingsSnapshot } from "../types"
import {
	isReservedProtectedGroupName,
	normalizeProtectedGroupName,
	protectedNameKey
} from "../utils/ProtectedGroupName"
import {
	type ReactionName,
	reactionFor,
	SETTINGS_KEYS,
	SETTINGS_SCHEMA,
	type SettingsKey,
	settingsDefaults
} from "../utils/settingsSchema"
import {
	autoCollapseDelayMs,
	autoCollapseEnabled,
	autoGroupingEnabled,
	deferGroupingUntilSeen,
	groupByMode,
	groupNewTabs,
	hideContextMenu,
	indexGroupTitles,
	minimumTabsForGroup,
	openTabNextToCurrent,
	protectedGroupTitles,
	sortGroupsAlphabetically,
	sortGroupsDirection,
	systemGroupEnabled,
	userLocale
} from "../utils/storage"

type Unwatch = () => void

/**
 * Everything a reaction may need besides the projection it already reads.
 * Declared here so the settings module can call the interpreter without
 * importing it; only the background entry point wires the two together.
 */
export interface ReactionContext {
	/** Settings as they were before the write, for reactions that compare. */
	readonly before: Readonly<SettingsSnapshot>
	/**
	 * Persists an extra key inside the same update. The extra key does not run
	 * its own reaction: `sort-off` already does what `index-off` would do.
	 */
	write: (patch: SettingsPatch) => Promise<void>
}

/**
 * The reaction interpreter. `update` awaits it, so when the answer reaches the
 * caller the tabs and menus already match the settings.
 */
export type ReactionRunner = (
	reactions: readonly ReactionName[],
	context: ReactionContext
) => Promise<void>

interface UpdateOptions {
	/**
	 * Write the patch's keys even when their values already match the cache.
	 * Used once, by the first-run seeding: an empty protected list still has to
	 * leave a key behind, because an empty storage is what marks a first run.
	 */
	force?: boolean
	/**
	 * Write the patch and update the cache without running the schema's
	 * reactions. Used by a rename: the list changes, but nothing about the tabs
	 * does — the reactions answer "the user took an exclusion back", which is a
	 * different act from renaming the group.
	 */
	skipReactions?: boolean
}

/**
 * The part of a WXT storage item this module needs. The `never` parameter keeps
 * items of different value types assignable to one map.
 */
interface SettingItem {
	getValue: () => Promise<unknown>
	setValue: (value: never) => Promise<void>
	watch: (callback: (value: unknown) => void) => Unwatch
}

const SETTING_ITEMS = {
	autoGroupingEnabled,
	groupNewTabs,
	systemGroupEnabled,
	groupByMode,
	minimumTabsForGroup,
	autoCollapseEnabled,
	autoCollapseDelayMs,
	openTabNextToCurrent,
	deferGroupingUntilSeen,
	sortGroupsAlphabetically,
	sortGroupsDirection,
	indexGroupTitles,
	hideContextMenu,
	userLocale,
	protectedGroupTitles
} satisfies Record<SettingsKey, SettingItem>

function cloneValue<K extends SettingsKey>(value: SettingsSnapshot[K]): SettingsSnapshot[K] {
	return (Array.isArray(value) ? [...value] : value) as SettingsSnapshot[K]
}

function sameValue(a: unknown, b: unknown): boolean {
	if (Array.isArray(a) && Array.isArray(b)) {
		return a.length === b.length && a.every((item, index) => item === b[index])
	}
	return Object.is(a, b)
}

function describe(value: unknown): string {
	try {
		return JSON.stringify(value) ?? String(value)
	} catch {
		return String(value)
	}
}

class Settings {
	private readonly cache: SettingsSnapshot = settingsDefaults()
	private unwatch: Unwatch | null = null
	private reactions: ReactionRunner | null = null

	/** Tail of the update queue. Every call waits for the one before it. */
	private queue: Promise<void> = Promise.resolve()

	/**
	 * The live snapshot other modules read. Same object for the whole lifetime,
	 * so `import { tabGroupState }` keeps working after every update.
	 */
	get projection(): Readonly<SettingsSnapshot> {
		return this.cache
	}

	/**
	 * Reads every owned key into the cache and starts following external writes.
	 * Runs once per service worker start.
	 */
	async initialize(): Promise<void> {
		const values = await Promise.all(SETTINGS_KEYS.map(key => SETTING_ITEMS[key].getValue()))
		const snapshot = {} as SettingsSnapshot

		SETTINGS_KEYS.forEach((key, index) => {
			const value = values[index]
			snapshot[key] = (
				SETTINGS_SCHEMA[key].validate(value)
					? value
					: cloneValue(SETTINGS_SCHEMA[key].default)
			) as never
		})

		this.adopt(snapshot)

		if (!this.unwatch) {
			this.unwatch = this.watch()
		}
	}

	/**
	 * A frozen copy of the current settings. Writing goes through `update`;
	 * accepting a snapshot without touching storage is `adopt`.
	 */
	get(): SettingsSnapshot {
		const snapshot = {} as SettingsSnapshot
		for (const key of SETTINGS_KEYS) {
			snapshot[key] = cloneValue(this.cache[key]) as never
		}
		return Object.freeze(snapshot)
	}

	/**
	 * Accepts a snapshot into the cache without writing storage and without
	 * running reactions. This is how `initialize` loads and how tests seed.
	 */
	adopt(patch: SettingsPatch): void {
		for (const key of SETTINGS_KEYS) {
			const value = patch[key]
			if (value !== undefined) {
				this.cache[key] = cloneValue(value) as never
			}
		}
	}

	/**
	 * Connects the reaction interpreter. The background entry point calls this
	 * once with `runSettingReactions`; elsewhere it is left unset, so a setting
	 * changed from the popup writes storage without touching tabs.
	 */
	registerReactions(runner: ReactionRunner | null): void {
		this.reactions = runner
	}

	/**
	 * Validates the whole patch, writes only the keys that changed, updates the
	 * cache and then runs the reactions named by the schema, awaited before the
	 * answer. A rejected patch leaves both storage and cache untouched.
	 *
	 * Calls are serialized: grouping is not re-entrant, so a second update waits
	 * for the first one to finish its reactions.
	 */
	async update(patch: SettingsPatch, options: UpdateOptions = {}): Promise<SettingsSnapshot> {
		const run = () => this.commit(patch, options)
		const result = this.queue.then(run, run)
		this.queue = result.then(
			() => undefined,
			() => undefined
		)
		return result
	}

	private async commit(patch: SettingsPatch, options: UpdateOptions): Promise<SettingsSnapshot> {
		const keys = this.validKeys(patch)
		const changed = options.force
			? keys
			: keys.filter(key => !sameValue(patch[key], this.cache[key]))
		const before = this.get()

		await this.writeKeys(changed, patch)
		this.adopt(patch)

		const reactions: ReactionName[] = []
		for (const key of changed) {
			const effect = reactionFor(key, patch[key])
			if (effect !== "none" && !reactions.includes(effect)) {
				reactions.push(effect)
			}
		}

		if (reactions.length > 0 && this.reactions && !options.skipReactions) {
			await this.reactions(reactions, {
				before,
				write: extra => this.writeInsideUpdate(extra)
			})
		}

		return this.get()
	}

	/**
	 * Writes a patch returned by a reaction (today only `sort-off`). It stays in
	 * the same update: no queue entry, no second set of reactions.
	 */
	private async writeInsideUpdate(patch: SettingsPatch): Promise<void> {
		const changed = this.validKeys(patch).filter(key => !sameValue(patch[key], this.cache[key]))
		await this.writeKeys(changed, patch)
		this.adopt(patch)
	}

	/** Keys of a patch whose values were supplied, after the whole patch checks out. */
	private validKeys(patch: SettingsPatch): SettingsKey[] {
		const keys = (Object.keys(patch) as SettingsKey[]).filter(key => patch[key] !== undefined)

		for (const key of keys) {
			if (!(key in SETTINGS_SCHEMA)) {
				throw new Error(`Unknown setting "${key}"`)
			}
			const value = patch[key]
			if (!SETTINGS_SCHEMA[key].validate(value)) {
				throw new Error(`Invalid value for setting "${key}": ${describe(value)}`)
			}
		}

		return keys
	}

	private async writeKeys(keys: readonly SettingsKey[], patch: SettingsPatch): Promise<void> {
		await Promise.all(keys.map(key => SETTING_ITEMS[key].setValue(patch[key] as never)))
	}

	/**
	 * Adds a group title to the protected list. The title is normalised first, so
	 * "  3. GitHub " and "GitHub" are the same entry. A title that is already
	 * there in another case is not added twice: "work" and "Work" are one name.
	 */
	async protect(title: string): Promise<SettingsSnapshot> {
		const normalized = normalizeProtectedGroupName(title)
		const key = protectedNameKey(normalized)
		if (
			!normalized ||
			this.cache.protectedGroupTitles.some(entry => protectedNameKey(entry) === key)
		) {
			return this.get()
		}
		return this.update({
			protectedGroupTitles: [...this.cache.protectedGroupTitles, normalized]
		})
	}

	/**
	 * Removes every entry that carries the given name, in any case. Leftover
	 * pairs like "Work" and "work" collapse with the first removal.
	 */
	async unprotect(title: string): Promise<SettingsSnapshot> {
		const key = protectedNameKey(title)
		if (!key) {
			return this.get()
		}

		const titles = this.cache.protectedGroupTitles.filter(
			entry => protectedNameKey(entry) !== key
		)
		if (titles.length === this.cache.protectedGroupTitles.length) {
			return this.get()
		}
		return this.update({ protectedGroupTitles: titles })
	}

	/**
	 * Moves a protected name to a new one after the browser renamed the group.
	 *
	 * One write, in place: the entry keeps its position in the list, and the
	 * reaction that refiles tabs on removal stays silent — a rename does not
	 * hand anything back to auto-grouping. A target that normalises to nothing,
	 * or to "System", ends the protection instead: an unnamed group and browser
	 * pages cannot be protected by name. The spelling of the target is kept as
	 * typed, so a case-only rename still updates what the chip shows.
	 *
	 * Whether another group still carries the old name is the caller's question:
	 * it needs the browser's group list, and this module does not read tabs.
	 */
	async renameProtected(from: string, to: string): Promise<SettingsSnapshot> {
		const fromKey = protectedNameKey(from)
		if (!fromKey) return this.get()

		const current = this.cache.protectedGroupTitles
		const first = current.findIndex(entry => protectedNameKey(entry) === fromKey)
		if (first === -1) return this.get()

		const name = normalizeProtectedGroupName(to)
		const usable = Boolean(name) && !isReservedProtectedGroupName(name)
		// Leftover "Work"/"work" pairs collapse here: the name leaves the list
		// whole, not one spelling at a time.
		const titles = current.filter(entry => protectedNameKey(entry) !== fromKey)
		const insertAt = Math.min(first, titles.length)
		if (usable && !titles.some(entry => protectedNameKey(entry) === protectedNameKey(name))) {
			titles.splice(insertAt, 0, name)
		}

		if (sameValue(titles, current)) return this.get()
		return this.update({ protectedGroupTitles: titles }, { skipReactions: true })
	}

	/**
	 * Follows writes made by other contexts (popup, sidebar, another window) and
	 * keeps the cache in step. The callback, when given, runs after every change.
	 */
	watch(callback?: (snapshot: SettingsSnapshot) => void): Unwatch {
		const unwatchers = SETTINGS_KEYS.map(key =>
			SETTING_ITEMS[key].watch(value => {
				const next = SETTINGS_SCHEMA[key].validate(value)
					? value
					: cloneValue(SETTINGS_SCHEMA[key].default)
				this.adopt({ [key]: next } as SettingsPatch)
				callback?.(this.get())
			})
		)

		return () => {
			for (const unwatch of unwatchers) {
				unwatch()
			}
		}
	}
}

export const settings = new Settings()

/**
 * Read-only projection of the current settings. Kept for the ~120 reads that
 * predate the module; assignment is a compile error.
 */
export const tabGroupState: Readonly<SettingsSnapshot> = settings.projection
