/**
 * E2E Tests: live settings sync
 *
 * The popup and the sidebar can be open at the same time. Both render from the
 * same settings snapshot and both follow `settings.watch`, so a change made in
 * one surface must redraw the other without a reload.
 */

import { type BrowserContext, expect, type Page, test } from "@playwright/test"
import {
	closeTestTabs,
	disableAutoGroup,
	getExtensionId,
	launchExtensionContext,
	openPopup,
	openSidebar,
	updateSettings
} from "./helpers/extension-helpers"

let context: BrowserContext
let extensionId: string
let popupPage: Page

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
})

test.afterEach(async () => {
	if (popupPage && !popupPage.isClosed()) await popupPage.close()
	await closeTestTabs(context)
})

test("ST-11-T6 — a change in one surface redraws the other", async () => {
	const sidebarPage = await openSidebar(context, extensionId)

	try {
		const popupToggle = popupPage.locator("#autoGroupToggle")
		const sidebarToggle = sidebarPage.locator("#autoGroupToggle")

		await expect(popupToggle).not.toBeChecked()
		await expect(sidebarToggle).not.toBeChecked()

		// Background-side write: the sidebar should follow through watch.
		await updateSettings(popupPage, { autoGroupingEnabled: true })
		await expect(sidebarToggle).toBeChecked()

		// User-side write: the popup should follow the sidebar's click.
		await sidebarToggle.locator("xpath=ancestor::label").click()
		await expect(popupToggle).not.toBeChecked()
	} finally {
		await sidebarPage.close()
	}
})
