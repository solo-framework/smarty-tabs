/**
 * UI-06 — a protected group stays protected when the user renames it.
 *
 * The protected list holds names per window, and `tabGroups.onUpdated` carries
 * the new title but not the old one. The service remembers the previous title
 * and window per group id in session storage, then moves the entry only for the
 * group that was renamed — and only when no other group in that window still
 * answers to the old name.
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
import { protectedGroupService } from "../services/ProtectedGroupService"
import { settings } from "../services/Settings"
import { groupTitleById, protectedGroupsByWindow } from "../utils/storage"

const sessionGet = vi.mocked(groupTitleById.getValue)
const sessionSet = vi.mocked(groupTitleById.setValue)
const listWrite = vi.mocked(protectedGroupsByWindow.setValue)

function group(id: number, title: string | undefined, windowId = 1) {
	return { id, title, windowId, color: "blue", collapsed: false, shared: false }
}

function update(id: number, title: string | undefined, windowId = 1) {
	return { id, title, windowId }
}

describe("UI-06 — a protected group follows its rename", () => {
	beforeEach(() => {
		vi.clearAllMocks()
		adoptState({ ...DEFAULT_STATE, minimumTabsForGroup: 1 })
		protectedGroupService.adopt({})
		settings.adopt({ autoGroupingEnabled: true })
		sessionGet.mockResolvedValue({})
		sessionSet.mockResolvedValue(undefined)
		mockBrowser.tabGroups.query.mockResolvedValue([])
	})

	afterEach(() => {
		vi.useRealTimers()
		settings.registerReactions(null)
		protectedGroupService.registerRemovalReaction(null)
		protectedGroupService.adopt({})
		vi.clearAllMocks()
	})

	function protect(...titles: string[]): void {
		protectedGroupService.adopt({ "1": titles })
		settings.adopt({ autoGroupingEnabled: true })
	}

	it("UI-06-T1 — the entry moves to the new name", async () => {
		protect("Work")
		sessionGet.mockResolvedValue({ "42": { title: "Work", windowId: 1 } })
		mockBrowser.tabGroups.query.mockResolvedValue([group(42, "Job")])

		const changed = await new GroupRenameService().handleUpdated(update(42, "Job"))

		expect(changed).toBe(true)
		expect(protectedGroupService.getTitles(1)).toEqual(["Job"])
		expect(listWrite).toHaveBeenCalledTimes(1)
		expect(mockBrowser.tabs.group).not.toHaveBeenCalled()
		expect(mockBrowser.tabs.ungroup).not.toHaveBeenCalled()
		expect(mockBrowser.tabs.move).not.toHaveBeenCalled()
	})

	it("UI-06-T2 — the old name stays while another group in the same window carries it", async () => {
		protect("Work")
		sessionGet.mockResolvedValue({ "42": { title: "Work", windowId: 1 } })
		mockBrowser.tabGroups.query.mockResolvedValue([group(42, "Job", 1), group(43, "Work", 1)])

		await new GroupRenameService().handleUpdated(update(42, "Job"))

		expect(protectedGroupService.getTitles(1)).toEqual(["Work", "Job"])
	})

	it("UI-06-T2 — an unreadable group list keeps the old entry", async () => {
		protect("Work")
		sessionGet.mockResolvedValue({ "42": { title: "Work", windowId: 1 } })
		mockBrowser.tabGroups.query.mockRejectedValue(new Error("no groups"))

		await new GroupRenameService().handleUpdated(update(42, "Job"))

		// Losing protection is not recoverable; a spare entry is.
		expect(protectedGroupService.getTitles(1)).toEqual(["Work", "Job"])
	})

	it("UI-06-T3 — a case-only rename rewrites the spelling in place", async () => {
		protect("Work")
		sessionGet.mockResolvedValue({ "42": { title: "Work", windowId: 1 } })

		await new GroupRenameService().handleUpdated(update(42, "WORK"))

		expect(protectedGroupService.getTitles(1)).toEqual(["WORK"])
		expect(listWrite).toHaveBeenCalledTimes(1)
		expect(mockBrowser.tabGroups.query).not.toHaveBeenCalled()
	})

	it("UI-06-T3 — a sort-index prefix does not touch the list", async () => {
		protect("Work")
		sessionGet.mockResolvedValue({ "42": { title: "Work", windowId: 1 } })

		const changed = await new GroupRenameService().handleUpdated(update(42, "7. Work"))

		expect(changed).toBe(false)
		expect(protectedGroupService.getTitles(1)).toEqual(["Work"])
		expect(listWrite).not.toHaveBeenCalled()
	})

	it("UI-06-T3 — an empty title keeps the protection", async () => {
		protect("Work")
		sessionGet.mockResolvedValue({ "42": { title: "Work", windowId: 1 } })

		const changed = await new GroupRenameService().handleUpdated(update(42, ""))

		expect(changed).toBe(false)
		expect(protectedGroupService.getTitles(1)).toEqual(["Work"])
		expect(listWrite).not.toHaveBeenCalled()
	})

	it("UI-06-T3 — renaming to System keeps the protection", async () => {
		protect("Work")
		sessionGet.mockResolvedValue({ "42": { title: "Work", windowId: 1 } })

		const changed = await new GroupRenameService().handleUpdated(update(42, "System"))

		expect(changed).toBe(false)
		expect(protectedGroupService.getTitles(1)).toEqual(["Work"])
		expect(listWrite).not.toHaveBeenCalled()
	})

	it("UI-06-T3 — a name longer than 50 characters is kept", async () => {
		protect("Work")
		sessionGet.mockResolvedValue({ "42": { title: "Work", windowId: 1 } })
		const long = "a".repeat(60)
		mockBrowser.tabGroups.query.mockResolvedValue([group(42, long)])

		await new GroupRenameService().handleUpdated(update(42, long))

		expect(protectedGroupService.getTitles(1)).toEqual([long])
	})

	it("UI-06-T4 — a rename runs no reactions; an explicit removal does", async () => {
		const reaction = vi.fn().mockResolvedValue(undefined)
		protectedGroupService.registerRemovalReaction(reaction)
		protect("Work")
		sessionGet.mockResolvedValue({ "42": { title: "Work", windowId: 1 } })
		mockBrowser.tabGroups.query.mockResolvedValue([group(42, "Job")])

		await new GroupRenameService().handleUpdated(update(42, "Job"))

		expect(reaction).not.toHaveBeenCalled()

		// Taking the plaquette off by hand is the case the reaction is for.
		await protectedGroupService.unprotect(1, "Job", { refile: true })
		expect(reaction).toHaveBeenCalledWith(1)
	})

	it("UI-06-T5 — a group that is not protected is left out of the list", async () => {
		protect("Other")
		sessionGet.mockResolvedValue({ "42": { title: "Work", windowId: 1 } })

		const changed = await new GroupRenameService().handleUpdated(update(42, "Job"))

		expect(changed).toBe(false)
		expect(protectedGroupService.getTitles(1)).toEqual(["Other"])
		expect(listWrite).not.toHaveBeenCalled()
	})

	it("UI-06-T5 — an unknown group only enters the ledger", async () => {
		protect("Other")

		const changed = await new GroupRenameService().handleUpdated(update(42, "Job"))

		expect(changed).toBe(false)
		expect(protectedGroupService.getTitles(1)).toEqual(["Other"])
		expect(listWrite).not.toHaveBeenCalled()
		expect(sessionSet).toHaveBeenCalledWith({ "42": { title: "Job", windowId: 1 } })
	})

	it("UI-06-T6 — the extension's own numbering never writes the list", async () => {
		protect("Work")
		sessionGet.mockResolvedValue({ "42": { title: "Work", windowId: 1 } })
		const service = new GroupRenameService()

		expect(await service.handleUpdated(update(42, "1. Work"))).toBe(false)
		expect(await service.handleUpdated(update(42, "Work"))).toBe(false)

		expect(protectedGroupService.getTitles(1)).toEqual(["Work"])
		expect(listWrite).not.toHaveBeenCalled()
	})

	it("UI-06-T7 — the ledger survives a service worker restart", async () => {
		protect("Work")
		sessionGet.mockResolvedValue({
			"42": { title: "Work", windowId: 1 },
			"77": { title: "Gone", windowId: 1 }
		})
		mockBrowser.tabGroups.query.mockResolvedValue([group(42, "Job")])

		// A fresh service instance has no ledger in memory; the session does.
		await new GroupRenameService().seed()

		expect(protectedGroupService.getTitles(1)).toEqual(["Job"])
		expect(sessionSet).toHaveBeenCalledWith({ "42": { title: "Job", windowId: 1 } })
	})

	it("UI-06-T7 — an empty session only records the current titles", async () => {
		protect("Work")
		mockBrowser.tabGroups.query.mockResolvedValue([group(42, "Job")])

		await new GroupRenameService().seed()

		expect(protectedGroupService.getTitles(1)).toEqual(["Work"])
		expect(listWrite).not.toHaveBeenCalled()
		expect(sessionSet).toHaveBeenCalledWith({ "42": { title: "Job", windowId: 1 } })
	})

	it("UI-06-T8 — a missing ledger record changes nothing", async () => {
		protect("Work")

		const changed = await new GroupRenameService().handleUpdated(update(42, "Job"))

		expect(changed).toBe(false)
		expect(protectedGroupService.getTitles(1)).toEqual(["Work"])
		expect(listWrite).not.toHaveBeenCalled()
		expect(sessionSet).toHaveBeenCalledWith({ "42": { title: "Job", windowId: 1 } })
	})
})
