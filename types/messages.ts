/**
 * Type definitions for background script messages
 */

import type { AiMessage, AiMessageAction } from "./ai-messages"
import type { CustomRule, RuleData, RulesExportData, RulesStats } from "./rules"
import type { SettingsPatch, SettingsSnapshot } from "./storage"

/**
 * All possible message actions
 */
export type MessageAction =
	| "group"
	| "ungroup"
	| "generateNewColors"
	| "restoreSavedColors"
	| "collapseAll"
	| "expandAll"
	| "toggleCollapse"
	| "getGroupsCollapseState"
	| "getSettings"
	| "updateSettings"
	| "moveTabToGroupWindow"
	| "planGroupConsolidation"
	| "consolidateGroups"
	| "getProtectedGroups"
	| "addProtectedGroup"
	| "removeProtectedGroup"
	| "createProtectedGroup"
	| "getCustomRules"
	| "addCustomRule"
	| "updateCustomRule"
	| "deleteCustomRule"
	| "addDomainToRule"
	| "getRulesStats"
	| "exportRules"
	| "importRules"
	| "getExportStats"
	| AiMessageAction

/**
 * Base message structure
 */
interface BaseMessage {
	action: MessageAction
}

/**
 * Messages that don't require additional parameters
 */
export interface SimpleMessage extends BaseMessage {
	action:
		| "group"
		| "ungroup"
		| "generateNewColors"
		| "restoreSavedColors"
		| "collapseAll"
		| "expandAll"
		| "toggleCollapse"
		| "getGroupsCollapseState"
		| "planGroupConsolidation"
		| "consolidateGroups"
		| "getCustomRules"
		| "getRulesStats"
		| "exportRules"
		| "getExportStats"
		| "getAiState"
		| "getAiModelStatus"
		| "loadAiModel"
		| "unloadAiModel"
		| "checkWebGpuSupport"
		| "suggestGroups"
}

/**
 * Read every setting in one request. The answer is `SettingsResponse`.
 */
export interface GetSettingsMessage extends BaseMessage {
	action: "getSettings"
}

/**
 * Write a subset of the settings. The answer is the full snapshot after the
 * write, or an `ErrorResponse` if any value in the patch was rejected.
 */
export interface UpdateSettingsMessage extends BaseMessage {
	action: "updateSettings"
	patch: SettingsPatch
}

/**
 * Send a tab to the window where its group already lives
 */
export interface MoveTabToGroupWindowMessage extends BaseMessage {
	action: "moveTabToGroupWindow"
	tabId: number
}

/**
 * Read the protected group names of one window.
 */
export interface GetProtectedGroupsMessage extends BaseMessage {
	action: "getProtectedGroups"
	windowId: number
}

/**
 * Add a group title to the protected list of one window
 */
export interface AddProtectedGroupMessage extends BaseMessage {
	action: "addProtectedGroup"
	windowId: number
	title: string
}

/**
 * Create a group that is protected from auto-grouping from the start: one empty
 * tab in a new group of the given name, in the window the surface belongs to.
 */
export interface CreateProtectedGroupMessage extends BaseMessage {
	action: "createProtectedGroup"
	title: string
	windowId: number
}

/**
 * Why a group could not be created. The surface maps each code to a string; the
 * background re-checks everything, so a code can arrive even when the dialog
 * accepted the input.
 */
export type ProtectedGroupError =
	| "empty"
	| "too-long"
	| "reserved"
	| "duplicate"
	| "unsupported"
	| "failed"

export interface CreateProtectedGroupResult {
	success: boolean
	title?: string
	groupId?: number
	tabId?: number
	error?: ProtectedGroupError
}

/**
 * Background asks an already open popup to show the create protected group
 * dialog for the window that was focused when the shortcut was pressed.
 */
export interface ShowProtectedGroupDialogMessage {
	action: "showProtectedGroupDialog"
	windowId: number
}

export interface ShowProtectedGroupDialogResponse {
	delivered: boolean
}

/**
 * Remove a group title from the protected list of one window
 */
export interface RemoveProtectedGroupMessage extends BaseMessage {
	action: "removeProtectedGroup"
	windowId: number
	title: string
}

/**
 * Add custom rule message
 */
export interface AddCustomRuleMessage extends BaseMessage {
	action: "addCustomRule"
	ruleData: RuleData
}

/**
 * Update custom rule message
 */
export interface UpdateCustomRuleMessage extends BaseMessage {
	action: "updateCustomRule"
	ruleId: string
	ruleData: RuleData
}

/**
 * Delete custom rule message
 */
export interface DeleteCustomRuleMessage extends BaseMessage {
	action: "deleteCustomRule"
	ruleId: string
}

/**
 * Add a domain to an existing rule message
 */
export interface AddDomainToRuleMessage extends BaseMessage {
	action: "addDomainToRule"
	ruleId: string
	domain: string
}

/**
 * Import rules message
 */
export interface ImportRulesMessage extends BaseMessage {
	action: "importRules"
	jsonData: string
	replaceExisting: boolean
}

/**
 * Union of all possible messages
 */
export type Message =
	| SimpleMessage
	| GetSettingsMessage
	| UpdateSettingsMessage
	| MoveTabToGroupWindowMessage
	| GetProtectedGroupsMessage
	| AddProtectedGroupMessage
	| RemoveProtectedGroupMessage
	| CreateProtectedGroupMessage
	| AddCustomRuleMessage
	| UpdateCustomRuleMessage
	| DeleteCustomRuleMessage
	| AddDomainToRuleMessage
	| ImportRulesMessage
	| AiMessage

/**
 * Base response structure
 */
interface BaseResponse {
	success?: boolean
	error?: string
}

/**
 * Response for simple success operations
 */
export interface SuccessResponse extends BaseResponse {
	success: true
}

/**
 * Response for error operations
 */
export interface ErrorResponse extends BaseResponse {
	success: false
	error: string
}

/**
 * Response for toggle collapse
 */
export interface ToggleCollapseResponse extends BaseResponse {
	success: true
	isCollapsed: boolean
}

/**
 * Response for get collapse state
 */
export interface CollapseStateResponse {
	isCollapsed: boolean
}

/**
 * Response for getSettings and for a successful updateSettings: the whole
 * snapshot, so the surface can redraw itself from one answer.
 */
export interface SettingsSnapshotResponse {
	settings: SettingsSnapshot
}

/**
 * Answer of either settings action. A rejected patch is an `ErrorResponse`,
 * never a partial snapshot.
 */
export type SettingsResponse = SettingsSnapshotResponse | ErrorResponse

/**
 * Response for get custom rules
 */
export interface CustomRulesResponse {
	customRules: CustomRule[]
}

/**
 * Response for add rule
 */
export interface AddRuleResponse extends BaseResponse {
	success: boolean
	ruleId?: string
}

/**
 * Response for get rules stats
 */
export interface RulesStatsResponse {
	stats: RulesStats
}

/**
 * Response for export rules
 */
export interface ExportRulesResponse extends BaseResponse {
	success: boolean
	data?: RulesExportData
}

/**
 * Response for import rules
 */
export interface ImportRulesResponse extends BaseResponse {
	success: boolean
	imported?: number
	skipped?: number
	errors?: string[]
}

/**
 * Response for export stats
 */
export interface ExportStatsResponse extends BaseResponse {
	success: boolean
	stats?: RulesStats
}
