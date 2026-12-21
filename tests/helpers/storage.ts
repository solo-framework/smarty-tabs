/**
 * Storage items for tests that mock `utils/storage`.
 *
 * `services/Settings` reads its 14 item bindings at module evaluation, so a
 * partial mock factory has to provide all of them even when the test only calls
 * `settings.adopt`. No-op items are enough; tests that check writes mock the
 * specific item themselves. The protected groups items are included because
 * every test that loads TabGroupService also loads ProtectedGroupService.
 */

import { vi } from "vitest"

export const SETTINGS_STORAGE_KEYS = [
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
] as const

export function settingsStorageItems(): Record<string, unknown> {
	const items = Object.fromEntries(
		SETTINGS_STORAGE_KEYS.map(key => [
			key,
			{
				getValue: vi.fn().mockResolvedValue(undefined),
				setValue: vi.fn().mockResolvedValue(undefined),
				watch: vi.fn(() => () => {})
			}
		])
	)
	return {
		...items,
		protectedGroupsByWindow: {
			getValue: vi.fn().mockResolvedValue({}),
			setValue: vi.fn().mockResolvedValue(undefined),
			watch: vi.fn(() => () => {})
		},
		protectedGroupSnapshots: {
			getValue: vi.fn().mockResolvedValue([]),
			setValue: vi.fn().mockResolvedValue(undefined),
			watch: vi.fn(() => () => {})
		},
		legacyProtectedGroupTitles: {
			getValue: vi.fn().mockResolvedValue([]),
			setValue: vi.fn().mockResolvedValue(undefined),
			watch: vi.fn(() => () => {})
		}
	}
}
