/**
 * First-run setup.
 *
 * Everything here runs once, before the extension has ever touched the
 * browser's tab groups.
 */

import { protectedNameKey } from "../utils/ProtectedGroupName"

/**
 * Persists the protected titles. Injected so the settings module stays the only
 * writer of its keys and this file keeps no storage knowledge.
 */
export type PersistProtectedTitles = (titles: string[]) => Promise<void>

/**
 * Protects the tab groups that already exist when the extension first runs.
 *
 * A group present before the extension has ever run cannot have been created
 * by it — that is a fact, not a heuristic, and it is the one moment we can
 * safely say a group belongs to the user. Without this, the startup
 * groupAllTabs() dissolves someone's manual organization seconds after
 * install, before they have touched a single setting.
 *
 * An empty storage.local is what identifies a first run: an update always
 * leaves keys behind. This must therefore run before anything writes to
 * storage.
 *
 * @returns the titles that were protected, empty when this was not a first run
 */
export async function seedProtectedGroupsOnFirstRun(
	persist: PersistProtectedTitles
): Promise<string[]> {
	try {
		const existingStorage = await browser.storage.local.get(null)
		if (Object.keys(existingStorage).length > 0) return []

		if (!browser.tabGroups) return []

		const groups = await browser.tabGroups.query({})
		// One entry per name, in the spelling of the first group that carries it:
		// two groups called "Work" and "work" are one protection, not two.
		const titles: string[] = []
		const seen = new Set<string>()
		for (const group of groups) {
			if (!group.title) continue
			const key = protectedNameKey(group.title)
			if (!key || seen.has(key)) continue
			seen.add(key)
			titles.push(group.title)
		}

		// Write even when there is nothing to protect. Storage stays empty until the
		// user changes a setting, and MV3 shuts down idle service workers — so
		// without this marker a restart hours later would look like a fresh install
		// all over again and protect groups the extension created itself.
		await persist(titles)

		if (titles.length > 0) {
			console.log(
				`[FirstRunService] First run — protecting ${titles.length} pre-existing group(s):`,
				titles
			)
		}
		return titles
	} catch (error) {
		// Never block startup over this
		console.error("[FirstRunService] Failed to seed protected groups:", error)
		return []
	}
}
