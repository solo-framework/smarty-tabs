import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { CustomRule } from "../types"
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

/**
 * CR-02 — a rule with a variable names its group from the captured value.
 * Creating one value's group must not sweep tabs of another value into it.
 */

interface FakeTab {
	id: number
	url: string
	title: string
	pinned: boolean
	windowId: number
	groupId: number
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

function addTab(tabId: number, url: string): void {
	tabs.push({
		id: tabId,
		url,
		title: "",
		pinned: false,
		windowId: 1,
		groupId: -1
	})
}

function rule(): CustomRule {
	return {
		id: "rule-reddit",
		name: "Reddit",
		domains: ["{sub}.reddit.com"],
		color: "orange",
		enabled: true,
		priority: 1,
		createdAt: "2026-01-01T00:00:00.000Z"
	}
}

beforeEach(() => {
	vi.clearAllMocks()
	tabs = []
	groups = []
	nextGroupId = 100

	adoptState({
		...DEFAULT_STATE,
		minimumTabsForGroup: 1,
		autoGroupingEnabled: true,
		customRules: { "rule-reddit": rule() }
	})

	mockBrowser.tabs.get.mockImplementation(async (tabId: number) => copy(findTab(tabId)))

	mockBrowser.tabs.query.mockImplementation(async (query: Record<string, unknown> = {}) => {
		let result = tabs
		if (typeof query.windowId === "number") {
			result = result.filter(tab => tab.windowId === query.windowId)
		}
		if (typeof query.groupId === "number") {
			result = result.filter(tab => tab.groupId === query.groupId)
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
})

afterEach(() => {
	vi.clearAllMocks()
})

function groupByTitle(title: string): FakeGroup | undefined {
	return groups.find(group => group.title === title)
}

describe("CR-02 — rule variables keep their groups apart", () => {
	it("CR-02-T1 — creating foo's group does not pull in a bar tab", async () => {
		addTab(1, "https://foo.reddit.com/a")
		addTab(2, "https://bar.reddit.com/b")

		await tabGroupService.handleTabUpdate(1)

		const foo = groupByTitle("foo")
		expect(foo).toBeDefined()
		expect(findTab(1).groupId).toBe(foo?.id)
		expect(findTab(2).groupId).toBe(-1)
	})

	it("CR-02-T2 — handling the second tab creates its own group", async () => {
		addTab(1, "https://foo.reddit.com/a")
		addTab(2, "https://bar.reddit.com/b")

		await tabGroupService.handleTabUpdate(1)
		await tabGroupService.handleTabUpdate(2)

		const foo = groupByTitle("foo")
		const bar = groupByTitle("bar")
		expect(foo).toBeDefined()
		expect(bar).toBeDefined()
		expect(foo?.id).not.toBe(bar?.id)
		expect(findTab(1).groupId).toBe(foo?.id)
		expect(findTab(2).groupId).toBe(bar?.id)
		expect(tabs.filter(tab => tab.groupId === foo?.id)).toHaveLength(1)
	})

	it("CR-02-T3 — tabs of the same value still gather into one group in one pass", async () => {
		addTab(1, "https://foo.reddit.com/a")
		addTab(2, "https://foo.reddit.com/b")

		await tabGroupService.handleTabUpdate(1)

		const foo = groupByTitle("foo")
		expect(foo).toBeDefined()
		expect(findTab(1).groupId).toBe(foo?.id)
		expect(findTab(2).groupId).toBe(foo?.id)
	})
})
