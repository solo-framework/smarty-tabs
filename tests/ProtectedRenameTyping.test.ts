/**
 * UI-08 — renaming a protected group while the browser fires title updates on
 * every keystroke keeps the protection and follows the final name.
 *
 * Clearing the field, or passing through a reserved title, is part of typing,
 * not a request to drop the group from the protected list — even when the field
 * stays empty for longer than a moment.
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

describe("UI-08 — a protected group survives a live rename", () => {
	beforeEach(() => {
		vi.clearAllMocks()
		adoptState({ ...DEFAULT_STATE, minimumTabsForGroup: 1 })
		protectedGroupService.adopt({})
		settings.adopt({ autoGroupingEnabled: true })
		sessionGet.mockResolvedValue({ "42": { title: "TEST", windowId: 1 } })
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

	it("UI-08-T1 — a long pause with an empty field keeps protection", async () => {
		vi.useFakeTimers()
		protect("TEST")
		const service = new GroupRenameService()

		await service.handleUpdated(update(42, "TEST"))
		await service.handleUpdated(update(42, ""))
		await vi.advanceTimersByTimeAsync(10000)
		expect(protectedGroupService.getTitles(1)).toEqual(["TEST"])

		await service.handleUpdated(update(42, "Т"))
		await service.handleUpdated(update(42, "ТЕ"))
		await service.handleUpdated(update(42, "ТЕСТ"))

		expect(protectedGroupService.getTitles(1)).toEqual(["ТЕСТ"])
		expect(sessionSet).toHaveBeenLastCalledWith({ "42": { title: "ТЕСТ", windowId: 1 } })

		await service.handleUpdated(update(42, "TEST"))

		expect(protectedGroupService.getTitles(1)).toEqual(["TEST"])
	})

	it("UI-08-T2 — rapid title updates are applied in order", async () => {
		vi.useFakeTimers()
		protect("TEST")
		const service = new GroupRenameService()

		await Promise.all([
			service.handleUpdated(update(42, "")),
			service.handleUpdated(update(42, "Т")),
			service.handleUpdated(update(42, "ТЕ")),
			service.handleUpdated(update(42, "ТЕСТ"))
		])
		await vi.advanceTimersByTimeAsync(10000)

		expect(protectedGroupService.getTitles(1)).toEqual(["ТЕСТ"])
		expect(listWrite).toHaveBeenCalled()
	})

	it("UI-08-T3 — a temporary System title does not drop protection", async () => {
		vi.useFakeTimers()
		protect("TEST")
		const service = new GroupRenameService()

		await service.handleUpdated(update(42, "System"))
		await vi.advanceTimersByTimeAsync(10000)
		expect(protectedGroupService.getTitles(1)).toEqual(["TEST"])

		await service.handleUpdated(update(42, "Systemic"))

		expect(protectedGroupService.getTitles(1)).toEqual(["Systemic"])
	})

	it("UI-08-T4 — returning to the old title keeps the entry", async () => {
		vi.useFakeTimers()
		protect("TEST")
		const service = new GroupRenameService()

		await service.handleUpdated(update(42, ""))
		await service.handleUpdated(update(42, "TEST"))
		await vi.advanceTimersByTimeAsync(10000)

		expect(protectedGroupService.getTitles(1)).toEqual(["TEST"])
	})

	it("UI-08-T5 — an empty group across a worker restart keeps the old name", async () => {
		protect("TEST")
		sessionGet.mockResolvedValue({ "42": { title: "TEST", windowId: 1 } })
		mockBrowser.tabGroups.query.mockResolvedValue([group(42, "")])

		const fresh = new GroupRenameService()
		await fresh.seed()
		expect(protectedGroupService.getTitles(1)).toEqual(["TEST"])

		mockBrowser.tabGroups.query.mockResolvedValue([])
		await fresh.handleUpdated(update(42, "ТЕСТ"))

		expect(protectedGroupService.getTitles(1)).toEqual(["ТЕСТ"])
	})

	it("UI-08-T6 — a direct rename to Cyrillic keeps the protection", async () => {
		protect("TEST")
		const service = new GroupRenameService()

		await service.handleUpdated(update(42, "ТЕСТ"))

		expect(protectedGroupService.getTitles(1)).toEqual(["ТЕСТ"])
		expect(mockBrowser.tabGroups.query).toHaveBeenCalledWith({ windowId: 1 })
	})
})
