/**
 * Seeds both owners from one older-style state object.
 *
 * Before ST-09 a single `tabGroupState.updateFromStorage(...)` carried settings
 * and rules. Now the settings module owns the settings and `RulesService` owns
 * the rule map, so tests that need both call this helper instead.
 */

import { rulesService } from "../../services/RulesService"
import { settings } from "../../services/Settings"
import type { StorageSchema } from "../../types/storage"

export function adoptState(state: Partial<StorageSchema>): void {
	settings.adopt(state)
	rulesService.adopt(state.customRules ?? {})
}
