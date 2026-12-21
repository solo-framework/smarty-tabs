/**
 * E2E Tests: Sidebar
 *
 * The popup and the sidebar are rendered from one template
 * (`ui/settingsView.ts`) in two frames. Every test here targets that frame: a
 * control that renders in one surface and not the other, or a control that is
 * rendered but never connected to the background.
 */

import { type BrowserContext, expect, type Page, test } from "@playwright/test"
import {
	closeTestTabs,
	createTab,
	disableAutoGroup,
	getExtensionId,
	getSettings,
	getTabGroups,
	launchExtensionContext,
	openPopup,
	openSidebar,
	sendMessage,
	setGroupByMode,
	setMinimumTabs,
	TEST_URLS,
	ungroupAllTabs,
	updateSettings,
	waitForGroup
} from "./helpers/extension-helpers"

let context: BrowserContext
let extensionId: string
let popupPage: Page
let sidebarPage: Page

/**
 * Controls that are deliberately not in both surfaces. Empty today — if you
 * add a sidebar-only or popup-only control, list it here so the divergence is
 * a decision rather than an accident.
 */
const KNOWN_DIFFERENCES = new Set<string>([])

async function elementIds(page: Page): Promise<string[]> {
	return await page.evaluate(() =>
		Array.from(document.querySelectorAll("[id]"))
			.map(element => element.id)
			.sort()
	)
}

test.beforeAll(async () => {
	context = await launchExtensionContext()
	extensionId = await getExtensionId(context)
})

test.afterAll(async () => {
	await context.close()
})

test.beforeEach(async () => {
	await closeTestTabs(context)
	popupPage = await openPopup(context, extensionId)
	await disableAutoGroup(popupPage)
	await ungroupAllTabs(popupPage)
	await setMinimumTabs(popupPage, 1)
	await setGroupByMode(popupPage, "domain")
	sidebarPage = await openSidebar(context, extensionId)
})

test.afterEach(async () => {
	if (sidebarPage && !sidebarPage.isClosed()) await sidebarPage.close()
	if (popupPage && !popupPage.isClosed()) {
		await disableAutoGroup(popupPage)
		await ungroupAllTabs(popupPage)
		await popupPage.close()
	}
	await closeTestTabs(context)
})

test.describe("Sidebar", () => {
	test("exposes the same controls as the popup", async () => {
		const [popupIds, sidebarIds] = await Promise.all([
			elementIds(popupPage),
			elementIds(sidebarPage)
		])

		const missingFromSidebar = popupIds.filter(
			id => !sidebarIds.includes(id) && !KNOWN_DIFFERENCES.has(id)
		)
		const missingFromPopup = sidebarIds.filter(
			id => !popupIds.includes(id) && !KNOWN_DIFFERENCES.has(id)
		)

		expect(missingFromSidebar).toEqual([])
		expect(missingFromPopup).toEqual([])
	})

	test("auto-group toggle round-trips through the background", async () => {
		const toggle = sidebarPage.locator("#autoGroupToggle")

		// The sidebar fills its toggles asynchronously, so wait for it to agree
		// with the background before touching anything
		await expect(toggle).not.toBeChecked()

		await toggle.locator("xpath=ancestor::label").click()
		await expect(toggle).toBeChecked()

		expect((await getSettings(popupPage)).autoGroupingEnabled).toBe(true)
	})

	test("groups and ungroups real tabs from its buttons", async () => {
		await createTab(context, TEST_URLS.domain1)

		await sidebarPage.locator("#group").click()
		await waitForGroup(popupPage, "Example")

		await sidebarPage.locator("#ungroup").click()
		await expect(async () => {
			expect(await getTabGroups(popupPage)).toEqual([])
		}).toPass()
	})

	test("System group toggle disables the dependent new-empty-tabs toggle", async () => {
		const systemToggle = sidebarPage.locator("#systemGroupToggle")
		const newTabsToggle = sidebarPage.locator("#groupNewTabsToggle")

		await expect(systemToggle).toBeChecked()
		await expect(newTabsToggle).toBeEnabled()

		await systemToggle.locator("xpath=ancestor::label").click()

		await expect(systemToggle).not.toBeChecked()
		await expect(newTabsToggle).toBeDisabled()

		// and the background actually heard about it
		expect((await getSettings(popupPage)).systemGroupEnabled).toBe(false)

		await updateSettings(popupPage, { systemGroupEnabled: true })
	})

	test("lists protected groups and removes one", async () => {
		const windowId = await popupPage.evaluate(
			async () => (await chrome.windows.getCurrent()).id
		)
		await sendMessage(popupPage, "addProtectedGroup", { windowId, title: "My Reading List" })

		const sidebar = await openSidebar(context, extensionId)
		const chip = sidebar.locator(".protected-group-chip")
		await expect(chip).toHaveCount(1)
		await expect(chip).toContainText("My Reading List")

		await chip.locator("button").click()
		await expect(sidebar.locator(".protected-group-chip")).toHaveCount(0)

		const remaining = (await sendMessage(popupPage, "getProtectedGroups", { windowId })) as {
			titles: string[]
		}
		expect(remaining.titles).toEqual([])

		await sidebar.close()
	})

	test("creates a protected group from the setting row", async () => {
		await sidebarPage.locator("#createProtectedGroupButton").click()

		const dialog = sidebarPage.locator("#protectedGroupDialog")
		const create = sidebarPage.locator("#protectedGroupCreate")
		await expect(dialog).toBeVisible()
		await expect(create).toBeDisabled()

		await sidebarPage.locator("#protectedGroupNameInput").fill("Project")
		await expect(create).toBeEnabled()
		await create.click()

		await expect(dialog).not.toBeVisible()
		await expect(sidebarPage.locator(".protected-group-chip")).toContainText("Project")

		await expect
			.poll(async () =>
				(await getTabGroups(popupPage)).some(group => group.title === "Project")
			)
			.toBe(true)

		const windowId = await popupPage.evaluate(
			async () => (await chrome.windows.getCurrent()).id
		)
		const titles = (await sendMessage(popupPage, "getProtectedGroups", { windowId })) as {
			titles: string[]
		}
		expect(titles.titles).toContain("Project")

		// Clean up by hand: the group is protected, so "Ungroup all" would skip it.
		const group = (await getTabGroups(popupPage)).find(item => item.title === "Project")
		if (!group) throw new Error("The protected group disappeared before cleanup")
		await popupPage.evaluate(async groupId => {
			const tabs = await chrome.tabs.query({ groupId })
			await chrome.tabs.remove(tabs.map(tab => tab.id as number))
		}, group.id)
		await sendMessage(popupPage, "removeProtectedGroup", { windowId, title: "Project" })
	})

	test("keeps the minimum tabs input in sync with the background", async () => {
		await setMinimumTabs(popupPage, 3)

		const sidebar = await openSidebar(context, extensionId)
		await expect(sidebar.locator("#minimumTabsInput")).toHaveValue("3")

		await sidebar.close()
		await setMinimumTabs(popupPage, 1)
	})
})
