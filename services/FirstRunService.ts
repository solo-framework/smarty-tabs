/**
 * First-run setup.
 *
 * Everything here runs once, before the extension has ever touched the
 * browser's tab groups.
 */

import type { ProtectedGroupsByWindow } from "../types"
import { protectedNameKey } from "../utils/ProtectedGroupName"

/**
 * Persists the protected titles per window. Injected so the protected groups
 * module stays the only writer of its storage and this file keeps no storage
 * knowledge.
 */
export type PersistProtectedGroupsByWindow = (lists: ProtectedGroupsByWindow) => Promise<void>

/**
 * Protects the tab groups that already exist when the extension first runs,
 * each in the list of the window that holds it.
 *
 * A group present before the extension has ever run cannot have been created
 * by it — that is a fact, not a heuristic, and it is the one moment we can
 * safely say a group belongs to the user. Without this, the startup
 * groupAllTabs() dissolves someone's manual organization seconds after
 * install, before the user has touched a single setting.
 *
 * An empty storage.local is what identifies a first run: an update always
 * leaves keys behind. This must therefore run before anything writes to
 * storage.
 *
 * @returns the protected titles per window, empty when this was not a first run
 */
export async function seedProtectedGroupsOnFirstRun(
	persist: PersistProtectedGroupsByWindow
): Promise<ProtectedGroupsByWindow> {
	try {
		const existingStorage = await browser.storage.local.get(null)
		if (Object.keys(existingStorage).length > 0) return {}

		if (!browser.tabGroups) return {}

		const groups = await browser.tabGroups.query({})
		// One entry per name in each window, in the spelling of the first group
		// that carries it: two groups called "Work" and "work" in one window are
		// one protection, not two.
		const lists: ProtectedGroupsByWindow = {}
		for (const group of groups) {
			if (typeof group.windowId !== "number" || !group.title) continue
			const key = protectedNameKey(group.title)
			if (!key) continue

			const windowKey = String(group.windowId)
			let titles = lists[windowKey]
			if (!titles) {
				titles = []
				lists[windowKey] = titles
			}
			if (titles.some(entry => protectedNameKey(entry) === key)) continue
			titles.push(group.title)
		}

		// Write even when there is nothing to protect. Storage stays empty until the
		// user changes a setting, and MV3 shuts down idle service workers — so
		// without this marker a restart hours later would look like a fresh install
		// all over again and protect groups the extension created itself.
		await persist(lists)

		const count = Object.values(lists).reduce((sum, titles) => sum + titles.length, 0)
		if (count > 0) {
			console.log(
				`[FirstRunService] First run — protecting ${count} pre-existing group(s):`,
				lists
			)
		}
		return lists
	} catch (error) {
		// Never block startup over this
		console.error("[FirstRunService] Failed to seed protected groups:", error)
		return {}
	}
}
