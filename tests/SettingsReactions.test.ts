import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Tests for ST-10: the reactions a settings change triggers.
 *
 * The settings module waits for the interpreter, so "the update returned" means
 * "the strip and the menus already match". The service calls are mocked: these
 * tests are about which reaction runs, in what order, and how often.
 */

interface TestItem {
	getValue: ReturnType<typeof vi.fn>
	setValue: ReturnType<typeof vi.fn>
	watch: ReturnType<typeof vi.fn>
}

const h = vi.hoisted(() => {
	const items = new Map<string, TestItem>()
	const watchers = new Map<string, (value: unknown) => void>()

	const makeItem = (key: string): TestItem => {
		const item: TestItem = {
			getValue: vi.fn().mockResolvedValue(undefined),
			setValue: vi.fn().mockResolvedValue(undefined),
			watch: vi.fn((callback: (value: unknown) => void) => {
				watchers.set(key, callback)
				return () => {}
			})
		}
		items.set(key, item)
		return item
	}

	return {
		items,
		watchers,
		makeItem,
		tabGroupService: {
			groupAllTabs: vi.fn().mockResolvedValue(true),
			groupAllTabsForWindow: vi.fn().mockResolvedValue(true),
			ungroupAllTabs: vi.fn().mockResolvedValue(true),
			ungroupSystemTabs: vi.fn().mockResolvedValue(true),
			checkAllGroupsThreshold: vi.fn().mockResolvedValue(undefined)
		},
		tabSortService: {
			sortGroups: vi.fn().mockResolvedValue(undefined),
			stripAllIndexPrefixes: vi.fn().mockResolvedValue(undefined)
		},
		contextMenuService: {
			applyVisibility: vi.fn().mockResolvedValue(undefined),
			rebuildMenus: vi.fn().mockResolvedValue(undefined)
		},
		initI18n: vi.fn().mockResolvedValue(undefined)
	}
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
		"userLocale"
	]) {
		module[key] = h.makeItem(key)
	}
	return module
})

vi.mock("../services/TabGroupService", () => ({ tabGroupService: h.tabGroupService }))
vi.mock("../services/TabSortService", () => ({
	tabSortService: h.tabSortService,
	stripIndexPrefix: (title: string) => title
}))
vi.mock("../services/ContextMenuService", () => ({ contextMenuService: h.contextMenuService }))
vi.mock("../utils/i18n", () => ({ initI18n: h.initI18n }))

import { settings, tabGroupState } from "../services/Settings"
import { runSettingReactions } from "../services/SettingsReactions"
import { settingsDefaults } from "../utils/settingsSchema"

const written = (key: string) => h.items.get(key)?.setValue

const callOrderOf = (fn: ReturnType<typeof vi.fn>, index = 0): number =>
	fn.mock.invocationCallOrder[index]

describe("ST-10 — reactions to a settings change", () => {
	beforeEach(() => {
		vi.clearAllMocks()
		settings.adopt(settingsDefaults())
		settings.registerReactions(runSettingReactions)
	})

	it("ST-10-T1 — a threshold change sweeps groups first, then refiles", async () => {
		settings.adopt({ autoGroupingEnabled: true, minimumTabsForGroup: 2 })

		await settings.update({ minimumTabsForGroup: 3 })

		expect(h.tabGroupService.checkAllGroupsThreshold).toHaveBeenCalledTimes(1)
		expect(h.tabGroupService.groupAllTabs).toHaveBeenCalledTimes(1)
		expect(callOrderOf(h.tabGroupService.checkAllGroupsThreshold)).toBeLessThan(
			callOrderOf(h.tabGroupService.groupAllTabs)
		)
	})

	it("ST-10-T1 — a threshold change touches nothing while auto-grouping is off", async () => {
		settings.adopt({ autoGroupingEnabled: false })

		await settings.update({ minimumTabsForGroup: 4 })

		expect(h.tabGroupService.checkAllGroupsThreshold).not.toHaveBeenCalled()
		expect(h.tabGroupService.groupAllTabs).not.toHaveBeenCalled()
	})

	it("ST-10-T2 — turning sorting off clears numbering and strips prefixes once", async () => {
		settings.adopt({ sortGroupsAlphabetically: true, indexGroupTitles: true })

		const snapshot = await settings.update({ sortGroupsAlphabetically: false })

		expect(written("indexGroupTitles")).toHaveBeenCalledTimes(1)
		expect(written("indexGroupTitles")).toHaveBeenCalledWith(false)
		expect(snapshot.indexGroupTitles).toBe(false)
		expect(tabGroupState.indexGroupTitles).toBe(false)
		expect(h.tabSortService.stripAllIndexPrefixes).toHaveBeenCalledTimes(1)
		expect(h.tabSortService.sortGroups).not.toHaveBeenCalled()
	})

	it("ST-10-T3 — turning the System group off dissolves it with auto-grouping off", async () => {
		settings.adopt({ autoGroupingEnabled: false, systemGroupEnabled: true })

		await settings.update({ systemGroupEnabled: false })

		expect(h.tabGroupService.ungroupSystemTabs).toHaveBeenCalledTimes(1)
		expect(h.tabGroupService.groupAllTabs).not.toHaveBeenCalled()
	})

	it("ST-10-T4 — a locale change reinitialises i18n and rebuilds the menus", async () => {
		await settings.update({ userLocale: "de" })

		expect(h.initI18n).toHaveBeenCalledWith("de")
		expect(h.contextMenuService.rebuildMenus).toHaveBeenCalledTimes(1)
	})

	it("ST-10-T5 — hiding the context menu applies visibility", async () => {
		await settings.update({ hideContextMenu: true })

		expect(h.contextMenuService.applyVisibility).toHaveBeenCalledTimes(1)
	})

	it("ST-10-T6 — settings without reactions move nothing", async () => {
		await settings.update({ autoCollapseEnabled: true, autoCollapseDelayMs: 1200 })

		expect(h.tabGroupService.groupAllTabs).not.toHaveBeenCalled()
		expect(h.tabSortService.sortGroups).not.toHaveBeenCalled()
		expect(h.contextMenuService.applyVisibility).not.toHaveBeenCalled()
		expect(h.initI18n).not.toHaveBeenCalled()
	})

	it("ST-10-T6 — one patch runs each reaction exactly once", async () => {
		await settings.update({ hideContextMenu: true, userLocale: "de" })

		expect(h.contextMenuService.applyVisibility).toHaveBeenCalledTimes(1)
		expect(h.initI18n).toHaveBeenCalledTimes(1)
		expect(h.contextMenuService.rebuildMenus).toHaveBeenCalledTimes(1)
	})

	it("ST-10-T6 — the interpreter receives one deduplicated set per update", async () => {
		const runner = vi.fn().mockResolvedValue(undefined)
		settings.registerReactions(runner)

		await settings.update({ hideContextMenu: true, userLocale: "ru" })
		await settings.update({ autoCollapseEnabled: true, openTabNextToCurrent: true })

		expect(runner).toHaveBeenCalledTimes(1)
		expect(runner.mock.calls[0][0]).toEqual(["menus-visibility", "reinit-i18n"])
	})

	it("ST-10-T7 — two concurrent updates run one after the other", async () => {
		let release!: () => void
		h.contextMenuService.applyVisibility.mockImplementationOnce(
			() =>
				new Promise<void>(resolve => {
					release = resolve
				})
		)

		const first = settings.update({ hideContextMenu: true })
		const second = settings.update({ userLocale: "de" })

		await vi.waitFor(() =>
			expect(h.contextMenuService.applyVisibility).toHaveBeenCalledTimes(1)
		)
		expect(h.initI18n).not.toHaveBeenCalled()

		release()
		await Promise.all([first, second])

		expect(h.initI18n).toHaveBeenCalledWith("de")
		expect(callOrderOf(h.contextMenuService.applyVisibility)).toBeLessThan(
			callOrderOf(h.initI18n)
		)
	})

	it("ST-10-T9 — an external watch event updates the projection and runs nothing", async () => {
		await settings.initialize()

		h.watchers.get("minimumTabsForGroup")?.(5)

		expect(tabGroupState.minimumTabsForGroup).toBe(5)
		expect(h.tabGroupService.checkAllGroupsThreshold).not.toHaveBeenCalled()
		expect(h.tabGroupService.groupAllTabs).not.toHaveBeenCalled()
	})

	it("ST-10 — an explicit protected removal refiles only with auto-grouping on", async () => {
		const { runProtectedGroupRemovalReaction } = await import("../services/SettingsReactions")

		settings.adopt({ autoGroupingEnabled: true })
		await runProtectedGroupRemovalReaction(7)
		expect(h.tabGroupService.groupAllTabsForWindow).toHaveBeenCalledWith(7)
		expect(h.tabGroupService.groupAllTabs).not.toHaveBeenCalled()

		vi.clearAllMocks()
		settings.adopt({ autoGroupingEnabled: false })
		await runProtectedGroupRemovalReaction(7)
		expect(h.tabGroupService.groupAllTabsForWindow).not.toHaveBeenCalled()
	})
})
