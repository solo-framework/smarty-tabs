import { readFileSync } from "node:fs"
import { join } from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { renderSettingsScreen } from "../ui/settingsView"

const h = vi.hoisted(() => {
	const items = new Map<
		string,
		{
			getValue: ReturnType<typeof vi.fn>
			setValue: ReturnType<typeof vi.fn>
			watch: ReturnType<typeof vi.fn>
		}
	>()

	const makeItem = (key: string) => {
		const item = {
			getValue: vi.fn().mockResolvedValue(undefined),
			setValue: vi.fn().mockResolvedValue(undefined),
			watch: vi.fn(() => () => {})
		}
		items.set(key, item)
		return item
	}

	return { items, makeItem }
})

vi.mock("../utils/storage", () => {
	const module: Record<string, unknown> = {}

	for (const key of [
		"autoGroupingEnabled",
		"groupNewTabs",
		"systemGroupEnabled",
		"groupByMode",
		"minimumTabsForGroup",
		"autoCollapseEnabled",
		"autoCollapseDelayMs",
		"openTabNextToCurrent",
		"deferGroupingUntilSeen",
		"sortGroupsAlphabetically",
		"sortGroupsDirection",
		"indexGroupTitles",
		"hideContextMenu",
		"userLocale",
		"protectedGroupTitles"
	]) {
		module[key] = h.makeItem(key)
	}

	return module
})

import { settings } from "../services/Settings"
import { handleSettingsMessage } from "../services/SettingsMessages"
import type { Message, SettingsResponse } from "../types/messages"
import type { SettingsSnapshot } from "../types/storage"
import { SETTINGS_KEYS, settingsDefaults } from "../utils/settingsSchema"

const ROOT = process.cwd()

const REMOVED_ACTIONS = [
	"getAutoGroupState",
	"toggleAutoGroup",
	"getGroupNewTabsState",
	"toggleGroupNewTabs",
	"getSystemGroupEnabled",
	"toggleSystemGroup",
	"getGroupByMode",
	"setGroupByMode",
	"getMinimumTabsForGroup",
	"setMinimumTabsForGroup",
	"getOpenTabNextToCurrent",
	"toggleOpenTabNextToCurrent",
	"getDeferGroupingUntilSeen",
	"toggleDeferGroupingUntilSeen",
	"getSortGroupsAlphabetically",
	"toggleSortGroupsAlphabetically",
	"getSortGroupsDirection",
	"setSortGroupsDirection",
	"getIndexGroupTitles",
	"toggleIndexGroupTitles",
	"getHideContextMenu",
	"toggleHideContextMenu",
	"getUserLocale",
	"setUserLocale",
	"getOnlyApplyToNewTabs",
	"updateAutoCollapse",
	"getAutoCollapseState"
]

function read(path: string): string {
	return readFileSync(join(ROOT, path), "utf8")
}

function writtenKeys(): string[] {
	return SETTINGS_KEYS.filter(key => h.items.get(key)?.setValue.mock.calls.length)
}

function snapshotOf(response: SettingsResponse): SettingsSnapshot {
	if (!("settings" in response)) {
		throw new Error(`Expected a snapshot, got ${response.error}`)
	}
	return response.settings
}

describe("ST-11 — settings messages and one snapshot", () => {
	beforeEach(() => {
		vi.clearAllMocks()
		settings.adopt(settingsDefaults())
	})

	it("ST-11-T1 — getSettings returns every owned key", async () => {
		const response = await handleSettingsMessage({ action: "getSettings" } as Message)
		const snapshot = snapshotOf(response)

		expect(Object.keys(snapshot).sort()).toEqual([...SETTINGS_KEYS].sort())
		expect(snapshot).toEqual(settings.get())
	})

	it("ST-11-T2 — updateSettings writes one key and returns the whole snapshot", async () => {
		const before = settings.get()
		const response = await handleSettingsMessage({
			action: "updateSettings",
			patch: { minimumTabsForGroup: 3 }
		} as Message)
		const snapshot = snapshotOf(response)

		expect(snapshot.minimumTabsForGroup).toBe(3)
		for (const key of SETTINGS_KEYS) {
			if (key !== "minimumTabsForGroup") {
				expect(snapshot[key]).toEqual(before[key])
			}
		}
		expect(writtenKeys()).toEqual(["minimumTabsForGroup"])
	})

	it("ST-11-T3 — a rejected patch is an error and changes nothing", async () => {
		const before = settings.get()
		const response = await handleSettingsMessage({
			action: "updateSettings",
			patch: { minimumTabsForGroup: 11 }
		} as Message)

		expect(response).toEqual({
			success: false,
			error: expect.stringContaining("minimumTabsForGroup")
		})
		expect(settings.get()).toEqual(before)
		expect(writtenKeys()).toEqual([])
	})

	it("ST-11-T4 — the deleted settings actions are no longer handled", () => {
		const background = read("entrypoints/background.ts")
		const contract = read("types/messages.ts")

		for (const action of REMOVED_ACTIONS) {
			expect(background, action).not.toContain(`case "${action}"`)
			expect(contract, action).not.toContain(`"${action}"`)
		}

		expect(background).toContain('case "getSettings"')
		expect(background).toContain('case "updateSettings"')
	})

	it("ST-11-T5 — both surfaces carry exactly one path per setting", () => {
		const controls = read("ui/settingsUi.ts")

		for (const frame of ["popup", "sidebar"] as const) {
			const html = renderSettingsScreen({ frame })
			const paths = [...html.matchAll(/data-settings-path="([^"]+)"/g)].map(match => match[1])

			expect(new Set(paths).size, `${frame} has a duplicate path`).toBe(paths.length)
			expect([...paths].sort(), frame).toEqual([...SETTINGS_KEYS].sort())
		}

		// Every path also has a row in the control table, otherwise nothing renders
		// or writes it.
		for (const key of SETTINGS_KEYS) {
			expect(controls, `ui/settingsUi.ts has no control for ${key}`).toContain(
				`path: "${key}"`
			)
		}
	})

	it("ST-11-T6 — watch hands the surface a complete updated snapshot", () => {
		settings.adopt(settingsDefaults())
		const snapshots: SettingsSnapshot[] = []
		const unwatch = settings.watch(snapshot => snapshots.push(snapshot))

		try {
			const watch = h.items.get("autoGroupingEnabled")?.watch
			expect(watch).toHaveBeenCalledTimes(1)
			watch?.mock.calls[0][0](false)

			const latest = snapshots.at(-1)
			expect(latest?.autoGroupingEnabled).toBe(false)
			// The rest of the snapshot is not reset to defaults by a one-key change.
			expect(latest?.minimumTabsForGroup).toBe(settingsDefaults().minimumTabsForGroup)
			expect(Object.keys(latest ?? {}).sort()).toEqual([...SETTINGS_KEYS].sort())
		} finally {
			unwatch()
		}
	})
})
