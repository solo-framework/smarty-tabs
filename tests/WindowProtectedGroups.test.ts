/**
 * UI-10 — protected groups belong to a window.
 *
 * Each window has its own list; closing the last group with a protected name
 * removes the entry from that window, the old global list is distributed once,
 * window state survives with the restored window, moves do not carry protection
 * and the settings module no longer owns the list.
 */

import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_STATE } from "../types/storage"
import { adoptState } from "./helpers/state"
import { mockBrowser } from "./setup"

const h = vi.hoisted(() => {
	const state = {
		byWindow: {} as Record<string, string[]>,
		snapshots: [] as string[][],
		legacy: [] as string[],
		ledger: {} as Record<string, unknown>
	}

	const item = (get: () => unknown, set: (value: unknown) => void = () => {}) => ({
		getValue: vi.fn(async () => get()),
		setValue: vi.fn(async (value: unknown) => set(value)),
		watch: vi.fn(() => () => {})
	})

	return {
		state,
		protectedGroupsByWindow: item(
			() => structuredClone(state.byWindow),
			value => {
				state.byWindow = structuredClone(value as Record<string, string[]>)
			}
		),
		protectedGroupSnapshots: item(
			() => structuredClone(state.snapshots),
			value => {
				state.snapshots = structuredClone(value as string[][])
			}
		),
		legacyProtectedGroupTitles: item(
			() => [...state.legacy],
			value => {
				state.legacy = [...(value as string[])]
			}
		),
		groupTitleById: item(
			() => structuredClone(state.ledger),
			value => {
				state.ledger = structuredClone(value as Record<string, unknown>)
			}
		)
	}
})

vi.mock("../utils/storage", async () => ({
	...(await import("./helpers/storage")).settingsStorageItems(),
	...h,
	getGroupColor: vi.fn().mockResolvedValue(null),
	updateGroupColor: vi.fn().mockResolvedValue(undefined),
	groupColorMapping: { getValue: vi.fn().mockResolvedValue({}) }
}))

import { contextMenuService } from "../services/ContextMenuService"
import { GroupRenameService } from "../services/GroupRenameService"
import { ProtectedGroupService, protectedGroupService } from "../services/ProtectedGroupService"
import { rulesService } from "../services/RulesService"
import { settings } from "../services/Settings"
import { tabGroupService } from "../services/TabGroupService"
import { tabSortService } from "../services/TabSortService"
import { renderSettingsScreen } from "../ui/settingsView"
import { SETTINGS_KEYS } from "../utils/settingsSchema"

const read = (path: string): string => readFileSync(join(process.cwd(), path), "utf8")

describe("UI-10 — protected groups per window", () => {
	beforeEach(() => {
		vi.clearAllMocks()
		h.state.byWindow = {}
		h.state.snapshots = []
		h.state.legacy = []
		h.state.ledger = {}
		adoptState({ ...DEFAULT_STATE, minimumTabsForGroup: 1 })
		rulesService.adopt({})
		settings.adopt({ autoGroupingEnabled: true, minimumTabsForGroup: 1 })
		protectedGroupService.adopt({}, [])
		protectedGroupService.registerRemovalReaction(null)
		mockBrowser.tabs.query.mockResolvedValue([])
		mockBrowser.tabs.group.mockResolvedValue(100)
		mockBrowser.tabGroups.query.mockResolvedValue([])
		mockBrowser.tabGroups.get.mockResolvedValue({})
		mockBrowser.windows.getAll.mockResolvedValue([{ id: 1 }])
	})

	afterEach(() => {
		vi.restoreAllMocks()
		protectedGroupService.registerRemovalReaction(null)
		protectedGroupService.adopt({}, [])
	})

	it("UI-10-T1 — protection works only in its own window", async () => {
		protectedGroupService.adopt({ "1": ["Work"] })

		const protectedTab = {
			id: 1,
			url: "https://example.com",
			pinned: false,
			windowId: 1,
			groupId: 42
		}
		mockBrowser.tabs.get.mockResolvedValue(protectedTab)
		mockBrowser.tabs.query.mockResolvedValue([protectedTab])
		mockBrowser.tabGroups.get.mockResolvedValue({ id: 42, title: "Work", windowId: 1 })

		expect(await tabGroupService.handleTabUpdate(1)).toBe(false)
		expect(mockBrowser.tabs.group).not.toHaveBeenCalled()
		expect(mockBrowser.tabs.ungroup).not.toHaveBeenCalled()

		vi.clearAllMocks()
		mockBrowser.tabs.group.mockResolvedValue(100)
		const unprotectedTab = {
			id: 2,
			url: "https://example.com",
			pinned: false,
			windowId: 2,
			groupId: 43
		}
		mockBrowser.tabs.get.mockResolvedValue(unprotectedTab)
		mockBrowser.tabs.query.mockResolvedValue([unprotectedTab])
		mockBrowser.tabGroups.get.mockResolvedValue({ id: 43, title: "Work", windowId: 2 })

		expect(await tabGroupService.handleTabUpdate(2)).toBe(true)
		expect(mockBrowser.tabs.group).toHaveBeenCalledWith({ tabIds: [2] })
	})

	it("UI-10-T2 — closing the last group removes its window entry without reactions", async () => {
		protectedGroupService.adopt({ "1": ["Work"], "2": ["Work"] })
		const reaction = vi.fn().mockResolvedValue(undefined)
		protectedGroupService.registerRemovalReaction(reaction)
		mockBrowser.tabGroups.query.mockResolvedValue([])

		await new GroupRenameService().handleRemoved({ id: 42, title: "Work", windowId: 1 })

		expect(protectedGroupService.getTitles(1)).toEqual([])
		expect(protectedGroupService.getTitles(2)).toEqual(["Work"])
		expect(reaction).not.toHaveBeenCalled()
		expect(h.state.byWindow).toEqual({ "2": ["Work"] })
	})

	it("UI-10-T3 — another same-name group in the same window keeps the entry", async () => {
		protectedGroupService.adopt({ "1": ["Work"] })

		mockBrowser.tabGroups.query.mockResolvedValue([{ id: 43, title: "1. WORK", windowId: 1 }])
		expect(await protectedGroupService.removeIfNoLiveGroup(1, "Work", 42)).toBe(false)
		expect(protectedGroupService.getTitles(1)).toEqual(["Work"])

		mockBrowser.tabGroups.query.mockResolvedValue([])
		expect(await protectedGroupService.removeIfNoLiveGroup(1, "Work", 42)).toBe(true)
		expect(protectedGroupService.getTitles(1)).toEqual([])
	})

	it("UI-10-T4 — the cross removes from this window and refiles only this window", async () => {
		protectedGroupService.adopt({ "1": ["Work", "Docs"], "2": ["Work"] })
		const reaction = vi.fn().mockResolvedValue(undefined)
		protectedGroupService.registerRemovalReaction(reaction)

		await protectedGroupService.unprotect(1, "work", { refile: true })

		expect(protectedGroupService.getTitles(1)).toEqual(["Docs"])
		expect(protectedGroupService.getTitles(2)).toEqual(["Work"])
		expect(reaction).toHaveBeenCalledWith(1)
		expect(reaction).toHaveBeenCalledTimes(1)

		reaction.mockClear()
		await protectedGroupService.unprotect(1, "Docs")
		expect(protectedGroupService.getTitles(1)).toEqual([])
		expect(reaction).not.toHaveBeenCalled()
	})

	it("UI-10-T5 — right-click and Create add to the acting window only", async () => {
		mockBrowser.tabGroups.get.mockResolvedValue({ id: 9, title: "Work", windowId: 2 })
		const service = contextMenuService as unknown as {
			handleProtectGroup: (tab: {
				id: number
				windowId: number
				groupId: number
			}) => Promise<void>
		}
		await service.handleProtectGroup({ id: 1, windowId: 2, groupId: 9 })

		expect(protectedGroupService.getTitles(1)).toEqual([])
		expect(protectedGroupService.getTitles(2)).toEqual(["Work"])

		vi.clearAllMocks()
		settings.adopt({ autoGroupingEnabled: false })
		mockBrowser.tabGroups.query.mockResolvedValue([])
		mockBrowser.tabs.create.mockResolvedValue({ id: 77, windowId: 2 })
		mockBrowser.tabs.group.mockResolvedValue(99)
		mockBrowser.tabGroups.update.mockResolvedValue({})
		mockBrowser.tabs.update.mockResolvedValue({})
		vi.spyOn(tabSortService, "applySorting").mockResolvedValue(undefined)

		const result = await tabGroupService.createProtectedGroup("Project", 2)

		expect(result.success).toBe(true)
		expect(protectedGroupService.getTitles(1)).toEqual([])
		expect(protectedGroupService.getTitles(2)).toEqual(["Work", "Project"])
	})

	it("UI-10-T6 — a rename follows inside its window and leaves the other window alone", async () => {
		protectedGroupService.adopt({ "1": ["Work"], "2": ["Work"] })
		h.state.ledger = { "42": { title: "Work", windowId: 1 } }
		mockBrowser.tabGroups.query.mockResolvedValue([{ id: 42, title: "Job", windowId: 1 }])

		const changed = await new GroupRenameService().handleUpdated({
			id: 42,
			title: "Job",
			windowId: 1
		})

		expect(changed).toBe(true)
		expect(protectedGroupService.getTitles(1)).toEqual(["Job"])
		expect(protectedGroupService.getTitles(2)).toEqual(["Work"])
	})

	it("UI-10-T7 — a closed window keeps its snapshot across browser restarts until claimed", async () => {
		protectedGroupService.adopt({ "5": ["Work"] })
		mockBrowser.windows.getAll.mockResolvedValue([{ id: 1 }])
		mockBrowser.tabGroups.query.mockResolvedValue([])
		await new GroupRenameService().handleRemoved({ id: 42, title: "Work", windowId: 5 })
		expect(protectedGroupService.getTitles(5)).toEqual(["Work"])

		mockBrowser.windows.getAll.mockResolvedValue([{ id: 1 }, { id: 106 }])
		mockBrowser.tabGroups.query.mockResolvedValue([{ id: 7, title: "Work", windowId: 106 }])
		expect(await protectedGroupService.attachSnapshotsToWindow(106)).toBe(true)
		expect(protectedGroupService.getTitles(106)).toEqual(["Work"])
		expect(protectedGroupService.getTitles(5)).toEqual([])
		expect(h.state.byWindow).toEqual({ "106": ["Work"] })
		expect(h.state.snapshots).toEqual([])

		// A worker wake within the same browser session keeps snapshots of closed
		// windows in place.
		h.state.byWindow = { "5": ["Work"] }
		h.state.snapshots = []
		h.state.legacy = []
		mockBrowser.windows.getAll.mockResolvedValue([{ id: 1 }])
		mockBrowser.tabGroups.query.mockResolvedValue([])
		const wake = new ProtectedGroupService()
		await wake.initialize({ freshBrowserSession: false })
		expect(wake.getTitles(5)).toEqual(["Work"])
		expect(h.state.byWindow).toEqual({ "5": ["Work"] })
		expect(h.state.snapshots).toEqual([])

		// A fresh browser start no longer drops the unclaimed snapshot: it moves
		// to the snapshot pool, detached from the old window id.
		h.state.byWindow = { "5": ["Work"] }
		h.state.snapshots = []
		h.state.legacy = []
		mockBrowser.windows.getAll.mockResolvedValue([{ id: 1 }])
		mockBrowser.tabGroups.query.mockResolvedValue([])
		const fresh = new ProtectedGroupService()
		await fresh.initialize()
		expect(fresh.getTitles(1)).toEqual([])
		expect(fresh.getTitles(5)).toEqual([])
		expect(h.state.byWindow).toEqual({})
		expect(h.state.snapshots).toEqual([["Work"]])

		// A session restored later by another extension matches the snapshot when
		// its protected group appears.
		mockBrowser.windows.getAll.mockResolvedValue([{ id: 1 }, { id: 7 }])
		mockBrowser.tabGroups.query.mockResolvedValue([{ id: 2, title: "Work", windowId: 7 }])
		expect(await fresh.attachSnapshotsToWindow(7)).toBe(true)
		expect(fresh.getTitles(7)).toEqual(["Work"])
		expect(h.state.byWindow).toEqual({ "7": ["Work"] })
		expect(h.state.snapshots).toEqual([])

		// A restored window gets only entries with live groups; unmatched names
		// stay in the snapshot pool for other windows.
		h.state.byWindow = { "11": ["Work", "Gone"], "22": ["Other"] }
		h.state.snapshots = []
		h.state.legacy = []
		mockBrowser.windows.getAll.mockResolvedValue([{ id: 101 }, { id: 102 }])
		mockBrowser.tabGroups.query.mockResolvedValue([{ id: 1, title: "Work", windowId: 101 }])

		const restored = new ProtectedGroupService()
		await restored.initialize()

		expect(restored.getTitles(101)).toEqual(["Work"])
		expect(restored.getTitles(102)).toEqual([])
		expect(restored.getTitles(11)).toEqual([])
		expect(h.state.byWindow).toEqual({ "101": ["Work"] })
		expect(h.state.snapshots).toEqual([["Gone"], ["Other"]])
	})

	it("UI-10-T13 — snapshots survive id reuse and are consumed name by name", async () => {
		// Old id "1" now names a fresh window without the protected group.
		h.state.byWindow = { "1": ["Work"] }
		h.state.snapshots = [["Docs", "Study"]]
		h.state.legacy = []
		mockBrowser.windows.getAll.mockResolvedValue([{ id: 1 }])
		mockBrowser.tabGroups.query.mockResolvedValue([])

		const service = new ProtectedGroupService()
		await service.initialize()

		expect(service.getTitles(1)).toEqual([])
		expect(h.state.byWindow).toEqual({})
		expect(h.state.snapshots).toEqual([["Docs", "Study"], ["Work"]])

		// A window restored with Work and Docs consumes those names and leaves
		// Study for a group whose title arrives later.
		mockBrowser.windows.getAll.mockResolvedValue([{ id: 1 }, { id: 2 }])
		mockBrowser.tabGroups.query.mockResolvedValue([
			{ id: 10, title: "Work", windowId: 2 },
			{ id: 11, title: "Docs", windowId: 2 }
		])
		expect(await service.attachSnapshotsToWindow(2)).toBe(true)
		expect(service.getTitles(2).sort()).toEqual(["Docs", "Work"])
		expect(h.state.snapshots).toEqual([["Study"]])

		mockBrowser.windows.getAll.mockResolvedValue([{ id: 1 }, { id: 2 }, { id: 3 }])
		mockBrowser.tabGroups.query.mockResolvedValue([{ id: 12, title: "Study", windowId: 3 }])
		expect(await service.attachSnapshotsToWindow(3)).toBe(true)
		expect(service.getTitles(3)).toEqual(["Study"])
		expect(h.state.snapshots).toEqual([])

		// Two closed windows with the same name give one snapshot to each
		// restored window instead of consuming both on the first one.
		service.adopt({}, [["Work"], ["Work"]])
		mockBrowser.windows.getAll.mockResolvedValue([{ id: 4 }, { id: 5 }])
		mockBrowser.tabGroups.query.mockImplementation(async ({ windowId }) => {
			if (windowId === 4) return [{ id: 13, title: "Work", windowId: 4 }]
			if (windowId === 5) return [{ id: 14, title: "Work", windowId: 5 }]
			return []
		})

		expect(await service.attachSnapshotsToWindow(4)).toBe(true)
		expect(service.getTitles(4)).toEqual(["Work"])
		expect(h.state.snapshots).toEqual([["Work"]])
		expect(await service.attachSnapshotsToWindow(5)).toBe(true)
		expect(service.getTitles(5)).toEqual(["Work"])
		expect(h.state.snapshots).toEqual([])
	})

	it("UI-10-T8 — moving a group keeps protection in the old window and adds none to the new", async () => {
		protectedGroupService.adopt({ "1": ["Work"] })
		h.state.ledger = { "42": { title: "Work", windowId: 1 } }
		mockBrowser.tabGroups.query.mockResolvedValue([])
		const moved = new GroupRenameService()

		await moved.handleMoved({ id: 42, title: "Work", windowId: 2 })

		expect(protectedGroupService.getTitles(1)).toEqual([])
		expect(protectedGroupService.getTitles(2)).toEqual([])

		protectedGroupService.adopt({ "1": ["Work"] })
		h.state.ledger = { "42": { title: "Work", windowId: 1 } }
		mockBrowser.tabGroups.query.mockResolvedValue([{ id: 43, title: "Work", windowId: 1 }])
		const movedWithSpare = new GroupRenameService()
		await movedWithSpare.handleMoved({ id: 42, title: "Work", windowId: 2 })
		expect(protectedGroupService.getTitles(1)).toEqual(["Work"])
		expect(protectedGroupService.getTitles(2)).toEqual([])

		// Chrome reports the move as onRemoved in the old window + onCreated in the new.
		protectedGroupService.adopt({ "1": ["Work"] })
		h.state.ledger = { "42": { title: "Work", windowId: 1 } }
		mockBrowser.tabGroups.query.mockResolvedValue([])
		const chrome = new GroupRenameService()
		await chrome.handleRemoved({ id: 42, title: "Work", windowId: 1 })
		await chrome.remember({ id: 99, title: "Work", windowId: 2 })
		expect(protectedGroupService.getTitles(1)).toEqual([])
		expect(protectedGroupService.getTitles(2)).toEqual([])
	})

	it("UI-10-T9 — migration distributes old global entries to windows with live groups once", async () => {
		h.state.byWindow = {}
		h.state.legacy = ["Work", "Gone", "work"]
		mockBrowser.windows.getAll.mockResolvedValue([{ id: 1 }, { id: 2 }])
		mockBrowser.tabGroups.query.mockResolvedValue([
			{ id: 1, title: "Work", windowId: 1 },
			{ id: 2, title: "work", windowId: 2 }
		])

		const first = new ProtectedGroupService()
		await first.initialize()

		expect(first.getTitles(1)).toEqual(["Work"])
		expect(first.getTitles(2)).toEqual(["Work"])
		expect(h.state.byWindow).toEqual({ "1": ["Work"], "2": ["Work"] })
		expect(h.state.legacy).toEqual([])
		expect(h.legacyProtectedGroupTitles.setValue).toHaveBeenCalledWith([])

		h.legacyProtectedGroupTitles.setValue.mockClear()
		const second = new ProtectedGroupService()
		await second.initialize()
		expect(second.getTitles(1)).toEqual(["Work"])
		expect(second.getTitles(2)).toEqual(["Work"])
		expect(h.legacyProtectedGroupTitles.setValue).not.toHaveBeenCalled()
	})

	it("UI-10-T10 — the settings module owns 14 values and the list is window-scoped", () => {
		expect(SETTINGS_KEYS).toHaveLength(14)
		expect(SETTINGS_KEYS).not.toContain("protectedGroupTitles")
		const messages = read("types/messages.ts")
		expect(messages).toMatch(/interface GetProtectedGroupsMessage[\s\S]*?windowId: number/)
		expect(messages).toMatch(/interface AddProtectedGroupMessage[\s\S]*?windowId: number/)
		expect(messages).toMatch(/interface RemoveProtectedGroupMessage[\s\S]*?windowId: number/)
	})

	it("UI-10-T11 — settings show this window's list and localized help says so", () => {
		const rendered = renderSettingsScreen({ frame: "popup" })
		expect(rendered).not.toContain('data-settings-path="protectedGroupTitles"')
		expect(rendered).toContain('data-i18n="settingProtectedGroupsHelp"')
		expect(rendered).toContain('data-i18n="settingProtectedGroups"')

		const controller = read("ui/settingsUi.ts")
		expect(controller).toContain('action: "getProtectedGroups"')
		expect(controller).toContain('action: "removeProtectedGroup"')
		expect(controller).toContain("windowId")

		const expected = {
			en: "in this window",
			de: "in diesem Fenster",
			es: "en esta ventana",
			ru: "в этом окне"
		} as const
		for (const locale of ["en", "de", "es", "ru"] as const) {
			const catalog = JSON.parse(read(`public/_locales/${locale}/messages.json`)) as Record<
				string,
				{ message: string }
			>
			expect(catalog.settingProtectedGroups.message, locale).toBeTruthy()
			expect(catalog.settingProtectedGroupsHelp.message, locale).toContain(expected[locale])
		}
	})

	it("UI-10-T12 — consolidation skips protection only in its own window", async () => {
		protectedGroupService.adopt({ "10": ["Work"] })
		const groups = [
			{ id: 1, title: "Work", windowId: 10 },
			{ id: 2, title: "Work", windowId: 20 },
			{ id: 3, title: "Work", windowId: 30 }
		]
		const tabs = [
			{ id: 101, groupId: 1, pinned: false, windowId: 10 },
			{ id: 102, groupId: 2, pinned: false, windowId: 20 },
			{ id: 103, groupId: 3, pinned: false, windowId: 30 }
		]
		mockBrowser.tabGroups.query.mockResolvedValue(groups)
		mockBrowser.tabs.query.mockResolvedValue(tabs)

		const moves = await tabGroupService.planGroupConsolidation()

		expect(moves).toHaveLength(1)
		expect(moves[0]).toMatchObject({ fromWindowId: 30, toWindowId: 20 })
		expect(moves.some(move => move.fromWindowId === 10)).toBe(false)
	})
})
