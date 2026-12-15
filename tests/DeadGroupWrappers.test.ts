import { describe, expect, it, vi } from "vitest"

vi.mock("../utils/storage", async () => ({
	...(await import("./helpers/storage")).settingsStorageItems(),
	getGroupColor: vi.fn().mockResolvedValue(null),
	updateGroupColor: vi.fn().mockResolvedValue(undefined),
	groupColorMapping: {
		getValue: vi.fn().mockResolvedValue({})
	}
}))

import { tabGroupService } from "../services/TabGroupService"

/**
 * ST-12-T1: the dead wrappers stay off the public surface.
 *
 * The `@ts-expect-error` markers make this a compile-time check: `typecheck`
 * fails as soon as either name comes back on `TabGroupService`.
 */
describe("ST-12 — dead group wrappers", () => {
	it("ST-12-T1 — removed wrappers are not part of TabGroupService", () => {
		// @ts-expect-error ST-12: preserveExistingGroupColors was removed
		expect(tabGroupService.preserveExistingGroupColors).toBeUndefined()
		// @ts-expect-error ST-12: removeEmptyGroup was removed
		expect(tabGroupService.removeEmptyGroup).toBeUndefined()
	})
})
