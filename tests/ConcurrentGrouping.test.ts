/**
 * ATG-05 — a restored session creates one group per tab.
 *
 * The browser fires `tabs.onCreated` and `tabs.onUpdated` for every tab of a
 * restored session without waiting for the previous handler. These tests drive
 * the same entry point (`handleTabUpdate`) concurrently against a stateful
 * browser double, so a check-then-create race shows up as two groups with the
 * same title.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_STATE } from "../types/storage"
import { adoptState } from "./helpers/state"
import { mockBrowser } from "./setup"

vi.mock("../utils/storage", async () => ({
	...(await import("./helpers/storage")).settingsStorageItems(),
	getGroupColor: vi.fn().mockResolvedValue(null),
	updateGroupColor: vi.fn().mockResolvedValue(undefined),
	groupColorMapping: { getValue: vi.fn().mockResolvedValue({}) }
}))

import { tabGroupService } from "../services/TabGroupService"

interface FakeTab {
	id: number
	url: string
	title: string
	pinned: boolean
	windowId: number
	groupId: number
	index: number
	active: boolean
}

interface FakeGroup {
	id: number
	title: string
	windowId: number
	color: string
}

let tabs: FakeTab[] = []
let groups: FakeGroup[] = []
let nextGroupId = 100

const copy = <T>(value: T): T => ({ ...value })

function findTab(tabId: number): FakeTab {
	const tab = tabs.find(candidate => candidate.id === tabId)
	if (!tab) throw new Error(`No tab ${tabId}`)
	return tab
}

function seed(tabIds: number[], url: string, windowId = 1): void {
	for (const tabId of tabIds) {
		tabs.push({
			id: tabId,
			url,
			title: "",
			pinned: false,
			windowId,
			groupId: -1,
			index: tabs.length,
			active: false
		})
	}
}

beforeEach(() => {
	tabs = []
	groups = []
	nextGroupId = 100

	adoptState({ ...DEFAULT_STATE, minimumTabsForGroup: 2 })

	mockBrowser.tabs.get.mockImplementation(async (tabId: number) => copy(findTab(tabId)))

	mockBrowser.tabs.query.mockImplementation(async (query: Record<string, unknown> = {}) => {
		let result = tabs
		if (typeof query.windowId === "number") {
			result = result.filter(tab => tab.windowId === query.windowId)
		}
		if (typeof query.groupId === "number") {
			result = result.filter(tab => tab.groupId === query.groupId)
		}
		if (query.currentWindow) {
			result = result.filter(tab => tab.windowId === 1)
		}
		return result.map(copy)
	})

	mockBrowser.tabGroups.query.mockImplementation(async (query: Record<string, unknown> = {}) => {
		let result = groups
		if (typeof query.windowId === "number") {
			result = result.filter(group => group.windowId === query.windowId)
		}
		return result.map(copy)
	})

	mockBrowser.tabGroups.get.mockImplementation(async (groupId: number) => {
		const group = groups.find(candidate => candidate.id === groupId)
		if (!group) throw new Error(`No group ${groupId}`)
		return copy(group)
	})

	mockBrowser.tabGroups.update.mockImplementation(
		async (groupId: number, properties: Partial<FakeGroup>) => {
			const group = groups.find(candidate => candidate.id === groupId)
			if (!group) throw new Error(`No group ${groupId}`)
			Object.assign(group, properties)
			return copy(group)
		}
	)

	mockBrowser.tabs.group.mockImplementation(
		async ({ tabIds, groupId }: { tabIds: number | number[]; groupId?: number }) => {
			const ids = Array.isArray(tabIds) ? tabIds : [tabIds]
			let targetId = groupId
			if (targetId === undefined) {
				targetId = nextGroupId++
				groups.push({
					id: targetId,
					title: "",
					windowId: findTab(ids[0]).windowId,
					color: "grey"
				})
			}
			for (const tabId of ids) {
				findTab(tabId).groupId = targetId
			}
			return targetId
		}
	)

	mockBrowser.tabs.ungroup.mockImplementation(async (tabIds: number | number[]) => {
		for (const tabId of Array.isArray(tabIds) ? tabIds : [tabIds]) {
			findTab(tabId).groupId = -1
		}
	})
})

afterEach(() => {
	vi.clearAllMocks()
})

function groupsTitled(title: string): FakeGroup[] {
	return groups.filter(group => group.title === title)
}

describe("ATG-05 concurrent grouping", () => {
	it("ATG-05-T1 — concurrent updates for one domain make one group", async () => {
		seed([1, 2], "https://habr.com/")

		await Promise.all([tabGroupService.handleTabUpdate(1), tabGroupService.handleTabUpdate(2)])

		const habr = groupsTitled("Habr")
		expect(habr).toHaveLength(1)
		expect(tabs.map(tab => tab.groupId)).toEqual([habr[0].id, habr[0].id])
	})

	it("ATG-05-T2 — a mixed burst keeps one group per title", async () => {
		seed([1, 2], "https://habr.com/")
		seed([3, 4], "https://github.com/")

		await Promise.all([1, 2, 3, 4].map(tabId => tabGroupService.handleTabUpdate(tabId)))

		expect(groupsTitled("Habr")).toHaveLength(1)
		expect(groupsTitled("Github")).toHaveLength(1)
		expect(tabs.filter(tab => tab.groupId === groupsTitled("Habr")[0].id)).toHaveLength(2)
		expect(tabs.filter(tab => tab.groupId === groupsTitled("Github")[0].id)).toHaveLength(2)
	})

	it("ATG-05-T3 — the same title in two windows stays one group per window", async () => {
		seed([1, 2], "https://habr.com/", 1)
		seed([3, 4], "https://habr.com/", 2)

		await Promise.all([1, 2, 3, 4].map(tabId => tabGroupService.handleTabUpdate(tabId)))

		const habr = groupsTitled("Habr")
		expect(habr).toHaveLength(2)
		expect(habr.map(group => group.windowId).sort()).toEqual([1, 2])
	})

	it("ATG-05-T4 — a burst below the threshold still creates no group", async () => {
		adoptState({ minimumTabsForGroup: 3 })
		seed([1, 2], "https://habr.com/")

		await Promise.all([tabGroupService.handleTabUpdate(1), tabGroupService.handleTabUpdate(2)])

		expect(groups).toHaveLength(0)
	})

	it("ATG-05-T5 — a repeated event for the same tab does no second pass", async () => {
		seed([1, 2], "https://habr.com/")

		await Promise.all([
			tabGroupService.handleTabUpdate(1),
			tabGroupService.handleTabUpdate(1),
			tabGroupService.handleTabUpdate(2)
		])

		expect(groupsTitled("Habr")).toHaveLength(1)
		expect(tabs.map(tab => tab.groupId)).toEqual([groups[0].id, groups[0].id])
	})
})
