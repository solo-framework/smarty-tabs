/**
 * UI-06 — a protected group stays protected when the user renames it.
 *
 * The protected list holds names, and `tabGroups.onUpdated` carries the new
 * title but not the old one. The service remembers the previous title per group
 * id in session storage, then moves the entry only for the group that was
 * renamed — and only when no other group still answers to the old name.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_STATE } from "../types/storage"
import { adoptState } from "./helpers/state"
import { mockBrowser } from "./setup"

vi.mock("../utils/storage", async () => ({
	...(await import("./helpers/storage")).settingsStorageItems(),
	getGroupColor: vi.fn().mockResolvedValue(null),
	updateGroupColor: vi.fn().mockResolvedValue(undefined),
	groupColorMapping: {
		getValue: vi.fn().mockResolvedValue({})
	},
	groupTitleById: {
		getValue: vi.fn().mockResolvedValue({}),
		setValue: vi.fn().mockResolvedValue(undefined)
	}
}))

import { GroupRenameService } from "../services/GroupRenameService"
import { settings, tabGroupState } from "../services/Settings"
import { groupTitleById, protectedGroupTitles } from "../utils/storage"

const sessionGet = vi.mocked(groupTitleById.getValue)
const sessionSet = vi.mocked(groupTitleById.setValue)
const listWrite = vi.mocked(protectedGroupTitles.setValue)

function group(id: number, title: string | undefined, windowId = 1) {
	return { id, title, windowId, color: "blue", collapsed: false, shared: false }
}

describe("UI-06 — a protected group follows its rename", () => {
	beforeEach(() => {
		vi.clearAllMocks()
		adoptState({ ...DEFAULT_STATE, minimumTabsForGroup: 1 })
		settings.adopt({ autoGroupingEnabled: true })
		sessionGet.mockResolvedValue({})
		sessionSet.mockResolvedValue(undefined)
		mockBrowser.tabGroups.query.mockResolvedValue([])
	})

	afterEach(() => {
		vi.useRealTimers()
		settings.registerReactions(null)
		vi.clearAllMocks()
	})

	function protect(...titles: string[]): void {
		adoptState({ ...DEFAULT_STATE, minimumTabsForGroup: 1, protectedGroupTitles: titles })
		settings.adopt({ autoGroupingEnabled: true })
	}

	it("UI-06-T1 — the entry moves to the new name", async () => {
		protect("Work")
		sessionGet.mockResolvedValue({ "42": "Work" })
		mockBrowser.tabGroups.query.mockResolvedValue([group(42, "Job")])

		const changed = await new GroupRenameService().handleUpdated({ id: 42, title: "Job" })

		expect(changed).toBe(true)
		expect(tabGroupState.protectedGroupTitles).toEqual(["Job"])
		expect(listWrite).toHaveBeenCalledTimes(1)
		expect(mockBrowser.tabs.group).not.toHaveBeenCalled()
		expect(mockBrowser.tabs.ungroup).not.toHaveBeenCalled()
		expect(mockBrowser.tabs.move).not.toHaveBeenCalled()
	})

	it("UI-06-T2 — the old name stays while another group carries it", async () => {
		protect("Work")
		sessionGet.mockResolvedValue({ "42": "Work" })
		mockBrowser.tabGroups.query.mockResolvedValue([group(42, "Job", 1), group(43, "Work", 2)])

		await new GroupRenameService().handleUpdated({ id: 42, title: "Job" })

		expect(tabGroupState.protectedGroupTitles).toEqual(["Work", "Job"])
	})

	it("UI-06-T2 — an unreadable group list keeps the old entry", async () => {
		protect("Work")
		sessionGet.mockResolvedValue({ "42": "Work" })
		mockBrowser.tabGroups.query.mockRejectedValue(new Error("no groups"))

		await new GroupRenameService().handleUpdated({ id: 42, title: "Job" })

		// Losing protection is not recoverable; a spare entry is.
		expect(tabGroupState.protectedGroupTitles).toEqual(["Work", "Job"])
	})

	it("UI-06-T3 — a case-only rename rewrites the spelling in place", async () => {
		protect("Work")
		sessionGet.mockResolvedValue({ "42": "Work" })

		await new GroupRenameService().handleUpdated({ id: 42, title: "WORK" })

		expect(tabGroupState.protectedGroupTitles).toEqual(["WORK"])
		expect(listWrite).toHaveBeenCalledTimes(1)
		expect(mockBrowser.tabGroups.query).not.toHaveBeenCalled()
	})

	it("UI-06-T3 — a sort-index prefix does not touch the list", async () => {
		protect("Work")
		sessionGet.mockResolvedValue({ "42": "Work" })

		const changed = await new GroupRenameService().handleUpdated({
			id: 42,
			title: "7. Work"
		})

		expect(changed).toBe(false)
		expect(tabGroupState.protectedGroupTitles).toEqual(["Work"])
		expect(listWrite).not.toHaveBeenCalled()
	})

	it("UI-06-T3 — an empty title keeps the protection", async () => {
		protect("Work")
		sessionGet.mockResolvedValue({ "42": "Work" })

		const changed = await new GroupRenameService().handleUpdated({ id: 42, title: "" })

		expect(changed).toBe(false)
		expect(tabGroupState.protectedGroupTitles).toEqual(["Work"])
		expect(listWrite).not.toHaveBeenCalled()
	})

	it("UI-06-T3 — renaming to System keeps the protection", async () => {
		protect("Work")
		sessionGet.mockResolvedValue({ "42": "Work" })

		const changed = await new GroupRenameService().handleUpdated({
			id: 42,
			title: "System"
		})

		expect(changed).toBe(false)
		expect(tabGroupState.protectedGroupTitles).toEqual(["Work"])
		expect(listWrite).not.toHaveBeenCalled()
	})

	it("UI-06-T3 — a name longer than 50 characters is kept", async () => {
		protect("Work")
		sessionGet.mockResolvedValue({ "42": "Work" })
		const long = "a".repeat(60)
		mockBrowser.tabGroups.query.mockResolvedValue([group(42, long)])

		await new GroupRenameService().handleUpdated({ id: 42, title: long })

		expect(tabGroupState.protectedGroupTitles).toEqual([long])
	})

	it("UI-06-T4 — a rename runs no reactions", async () => {
		const reactions = vi.fn().mockResolvedValue(undefined)
		settings.registerReactions(reactions)
		protect("Work")
		sessionGet.mockResolvedValue({ "42": "Work" })
		mockBrowser.tabGroups.query.mockResolvedValue([group(42, "Job")])

		await new GroupRenameService().handleUpdated({ id: 42, title: "Job" })

		expect(reactions).not.toHaveBeenCalled()

		// Taking the plaquette off by hand is the case the reaction is for.
		await settings.unprotect("Job")
		expect(reactions).toHaveBeenCalledWith(["refile-when-removed"], expect.anything())
	})

	it("UI-06-T5 — a group that is not protected is left out of the list", async () => {
		protect("Other")
		sessionGet.mockResolvedValue({ "42": "Work" })

		const changed = await new GroupRenameService().handleUpdated({ id: 42, title: "Job" })

		expect(changed).toBe(false)
		expect(tabGroupState.protectedGroupTitles).toEqual(["Other"])
		expect(listWrite).not.toHaveBeenCalled()
	})

	it("UI-06-T5 — an unknown group only enters the ledger", async () => {
		protect("Other")

		const changed = await new GroupRenameService().handleUpdated({ id: 42, title: "Job" })

		expect(changed).toBe(false)
		expect(tabGroupState.protectedGroupTitles).toEqual(["Other"])
		expect(listWrite).not.toHaveBeenCalled()
		expect(sessionSet).toHaveBeenCalledWith({ "42": "Job" })
	})

	it("UI-06-T6 — the extension's own numbering never writes the list", async () => {
		protect("Work")
		sessionGet.mockResolvedValue({ "42": "Work" })
		const service = new GroupRenameService()

		expect(await service.handleUpdated({ id: 42, title: "1. Work" })).toBe(false)
		expect(await service.handleUpdated({ id: 42, title: "Work" })).toBe(false)

		expect(tabGroupState.protectedGroupTitles).toEqual(["Work"])
		expect(listWrite).not.toHaveBeenCalled()
	})

	it("UI-06-T7 — the ledger survives a service worker restart", async () => {
		protect("Work")
		sessionGet.mockResolvedValue({ "42": "Work", "77": "Gone" })
		mockBrowser.tabGroups.query.mockResolvedValue([group(42, "Job")])

		// A fresh service instance has no ledger in memory; the session does.
		await new GroupRenameService().seed()

		expect(tabGroupState.protectedGroupTitles).toEqual(["Job"])
		expect(sessionSet).toHaveBeenCalledWith({ "42": "Job" })
	})

	it("UI-06-T7 — an empty session only records the current titles", async () => {
		protect("Work")
		mockBrowser.tabGroups.query.mockResolvedValue([group(42, "Job")])

		await new GroupRenameService().seed()

		expect(tabGroupState.protectedGroupTitles).toEqual(["Work"])
		expect(listWrite).not.toHaveBeenCalled()
		expect(sessionSet).toHaveBeenCalledWith({ "42": "Job" })
	})

	it("UI-06-T8 — a missing ledger record changes nothing", async () => {
		protect("Work")

		const changed = await new GroupRenameService().handleUpdated({ id: 42, title: "Job" })

		expect(changed).toBe(false)
		expect(tabGroupState.protectedGroupTitles).toEqual(["Work"])
		expect(listWrite).not.toHaveBeenCalled()
		expect(sessionSet).toHaveBeenCalledWith({ "42": "Job" })
	})
})
