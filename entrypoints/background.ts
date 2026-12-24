/**
 * Main background service worker for the Smarty Tabs extension (Manifest V3)
 *
 * IMPORTANT: Single Source of Truth (SSOT) Architecture
 * - Browser storage is the authoritative source for all state
 * - In-memory state is only used for performance optimization
 * - Service workers can restart at any time, losing all in-memory state
 * - All operations must ensure state is loaded from storage before proceeding
 */

import {
	aiService,
	contextMenuService,
	groupRenameService,
	handleSettingsMessage,
	previousTabService,
	protectedGroupService,
	rulesService,
	settings,
	tabCloseFocusService,
	tabGroupService,
	tabGroupState
} from "../services"
import { handleCommand } from "../services/CommandService"
import { seedProtectedGroupsOnFirstRun } from "../services/FirstRunService"
import {
	runProtectedGroupRemovalReaction,
	runSettingReactions
} from "../services/SettingsReactions"
import type { Message } from "../types/messages"
import {
	parseAiRuleResponse,
	parseAiSuggestionResponse,
	parseConflictResolutionResponse
} from "../utils/AiResponseParser"
import { initI18n } from "../utils/i18n"
import {
	conflictResolutionPrompt,
	ruleGenerationPrompt,
	tabGroupSuggestionPrompt
} from "../utils/PromptTemplates"
import { detectConflicts } from "../utils/RuleConflictDetector"
import { cachedAiSuggestions } from "../utils/storage"

export default defineBackground(() => {
	// What follows a setting change lives in one module, not in the branches
	// below. Registered before the first update (first-run seeding included), so
	// every write is followed by its reactions.
	settings.registerReactions(runSettingReactions)
	protectedGroupService.registerRemovalReaction(runProtectedGroupRemovalReaction)

	// One shared load promise: parallel handlers waking the worker must not read
	// and seed the same storage twice. A failed load resets it so the next call
	// can try again.
	let stateLoad: Promise<void> | null = null

	// A tab close can make the browser activate a neighbour; that activation is
	// the browser's choice, not the user looking at the tab. Remembered here so
	// the deferred-grouping path does not treat it as a first view (ADR 0001).
	let lastTabCloseAt = 0
	const CLOSE_ACTIVATION_WINDOW_MS = 500
	const STRIP_SNAPSHOT_SEED_DELAY_MS = 500
	const SESSION_STARTED_KEY = "browserSessionStarted"

	interface SessionArea {
		get(key: string): Promise<Record<string, unknown>>
		set(items: Record<string, unknown>): Promise<void>
	}

	function getSessionArea(): SessionArea | null {
		try {
			const storage = browser.storage as unknown as { session?: SessionArea }
			return storage.session ?? null
		} catch {
			return null
		}
	}

	async function sessionAlreadyStarted(): Promise<boolean> {
		const area = getSessionArea()
		if (!area) return false
		try {
			const stored = await area.get(SESSION_STARTED_KEY)
			return stored[SESSION_STARTED_KEY] === true
		} catch (error) {
			console.error("Could not read the browser session marker:", error)
			return false
		}
	}

	async function markSessionStarted(): Promise<void> {
		const area = getSessionArea()
		if (!area) return
		try {
			await area.set({ [SESSION_STARTED_KEY]: true })
		} catch (error) {
			console.error("Could not write the browser session marker:", error)
		}
	}

	/**
	 * Ensures state is loaded from storage (SSOT) before any operations
	 */
	async function initializeState(): Promise<void> {
		try {
			console.log("Service worker starting - loading state from storage...")
			await settings.initialize()
			await rulesService.initialize()

			// Must run before anything writes to storage: an empty storage.local is
			// what identifies a first run.
			await seedProtectedGroupsOnFirstRun(byWindow =>
				protectedGroupService.replaceAll(byWindow)
			)

			await aiService.initialize()
			await initI18n(tabGroupState.userLocale)

			// Load the per-window lists, migrate the old global list if present,
			// and reconcile saved windows with the live groups before anything
			// rearranges the strip or handles a rename (UI-10).
			await protectedGroupService.initialize({
				freshBrowserSession: !(await sessionAlreadyStarted())
			})

			// A rename that happened while the worker was asleep is already in
			// the browser; the session ledger still has the old title. Compare
			// them before anything rearranges the strip (UI-06).
			await groupRenameService.seed()

			console.log("State loaded successfully from storage")
			console.log("Auto-grouping enabled:", tabGroupState.autoGroupingEnabled)
			console.log("Custom rules count:", Object.keys(rulesService.getCustomRules()).length)

			// Load the "group → rightmost tab" snapshot before any tab event
			// handler runs. Recording it here would be too late for a close that
			// woke the service worker: that tab is already gone.
			await tabCloseFocusService.initialize()

			// Seed the per-window "current → previous" pair so the first switch
			// after a browser restart already has somewhere to go.
			await previousTabService.initialize()
		} catch (error) {
			console.error("Error loading state from storage:", error)
			throw error
		}
	}

	function ensureStateLoaded(): Promise<void> {
		if (!stateLoad) {
			stateLoad = initializeState().catch(error => {
				stateLoad = null
				throw error
			})
		}
		return stateLoad
	}

	/**
	 * Startup work follows a browser session, not every service-worker wake:
	 * storage.session survives worker restarts and clears when the browser
	 * restarts. Menus, colors and the initial grouping therefore run once per
	 * session, while state loading still runs on every wake.
	 */
	async function runSessionStartup(): Promise<void> {
		try {
			await ensureStateLoaded()
			if (await sessionAlreadyStarted()) return

			try {
				await contextMenuService.initialize()
				await tabGroupService.restoreSavedColors()

				if (tabGroupState.autoGroupingEnabled) {
					console.log("Auto-grouping is enabled, grouping existing tabs...")
					await tabGroupService.groupAllTabs()
				} else {
					console.log("Auto-grouping is disabled")
				}
			} catch (error) {
				console.error("Error during initial auto-grouping:", error)
			}

			await markSessionStarted()

			// Seed the strip snapshot for a fresh browser session. The delay keeps
			// it from overwriting the snapshot a close is still reading when the
			// service worker was woken by that close.
			setTimeout(() => tabCloseFocusService.scheduleRecord(), STRIP_SNAPSHOT_SEED_DELAY_MS)
		} catch (error) {
			console.error("Critical error: Failed to load state on service worker start:", error)
		}
	}

	let sessionStartup: Promise<void> | null = null
	function startSession(): Promise<void> {
		if (!sessionStartup) {
			sessionStartup = runSessionStartup()
		}
		return sessionStartup
	}

	// Always load state when service worker starts - SSOT from browser storage
	void startSession()

	// A browser start does not necessarily wake the service worker on its own.
	// Listening here makes it start and seed the active tab before the user makes
	// the first switch, so "previous tab" works from that first switch.
	browser.runtime.onStartup?.addListener(() => {
		void startSession()
	})

	if (browser.runtime.onInstalled) {
		browser.runtime.onInstalled.addListener(() => {
			void startSession()
		})
	}

	// Context menu clicks wake an idle worker. The click listener has to exist
	// synchronously on every worker start: the per-session startup that builds
	// the menus is skipped on wake, and a listener attached after the state load
	// would miss the click that woke the worker.
	contextMenuService.attachClickListener(ensureStateLoaded)

	// Keyboard commands. Inert until the user assigns keys in the browser's
	// shortcuts page — the manifest suggests none.
	browser.commands?.onCommand.addListener(async command => {
		try {
			await ensureStateLoaded()
			await handleCommand(command)
		} catch (error) {
			console.error(`Error handling command "${command}":`, error)
		}
	})

	// Message handler for popup communication
	browser.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
		;(async () => {
			try {
				await ensureStateLoaded()

				let result: Record<string, unknown>

				switch (msg.action) {
					case "group":
						await tabGroupService.groupAllTabsManually()
						result = { success: true }
						break

					case "ungroup":
						await tabGroupService.ungroupAllTabs()
						result = { success: true }
						break

					case "generateNewColors":
						await tabGroupService.generateNewColors()
						result = { success: true }
						break

					case "restoreSavedColors":
						await tabGroupService.restoreSavedColors()
						result = { success: true }
						break

					case "collapseAll":
						await tabGroupService.collapseAllGroups()
						result = { success: true }
						break

					case "expandAll":
						await tabGroupService.expandAllGroups()
						result = { success: true }
						break

					case "toggleCollapse": {
						const collapseResult = await tabGroupService.toggleAllGroupsCollapse()
						result = { success: true, isCollapsed: collapseResult.isCollapsed }
						break
					}

					case "getGroupsCollapseState": {
						const collapseState = await tabGroupService.getGroupsCollapseState()
						result = { isCollapsed: collapseState.isCollapsed }
						break
					}

					case "getSettings":
					case "updateSettings":
						result = (await handleSettingsMessage(msg as Message)) as unknown as Record<
							string,
							unknown
						>
						break

					case "planGroupConsolidation":
						result = { moves: await tabGroupService.planGroupConsolidation() }
						break

					case "consolidateGroups":
						result = await tabGroupService.consolidateGroups()
						break

					case "moveTabToGroupWindow":
						result = await tabGroupService.moveTabToItsGroupWindow(msg.tabId)
						break

					case "getProtectedGroups":
						result = { titles: protectedGroupService.getTitles(msg.windowId) }
						break

					case "addProtectedGroup": {
						await protectedGroupService.protect(msg.windowId, msg.title)
						result = { titles: protectedGroupService.getTitles(msg.windowId) }
						break
					}

					case "removeProtectedGroup": {
						await protectedGroupService.unprotect(msg.windowId, msg.title, {
							refile: true
						})
						result = { titles: protectedGroupService.getTitles(msg.windowId) }
						break
					}

					case "createProtectedGroup":
						result = (await tabGroupService.createProtectedGroup(
							msg.title,
							msg.windowId
						)) as unknown as Record<string, unknown>
						break

					// Custom Rules Management
					case "getCustomRules": {
						const rules = await rulesService.getCustomRules()
						result = { customRules: rules }
						break
					}

					case "addCustomRule":
						console.log("[Background] Received addCustomRule message:", msg.ruleData)
						try {
							const ruleId = await rulesService.addRule(msg.ruleData)
							console.log("[Background] Rule added successfully with ID:", ruleId)
							result = { success: true, ruleId }

							if (tabGroupState.autoGroupingEnabled) {
								if (msg.ruleData?.isBlacklist) {
									// Blacklist rules need to ungroup currently grouped tabs that match
									await tabGroupService.ungroupAllTabs()
								}
								await tabGroupService.groupAllTabs()
							}

							await contextMenuService.refreshRuleSubMenuItems()
						} catch (error) {
							result = { success: false, error: (error as Error).message }
						}
						break

					case "updateCustomRule":
						try {
							await rulesService.updateRule(msg.ruleId, msg.ruleData)
							result = { success: true }

							if (tabGroupState.autoGroupingEnabled) {
								await tabGroupService.ungroupAllTabs()
								await tabGroupService.groupAllTabs()
							}

							await contextMenuService.refreshRuleSubMenuItems()
						} catch (error) {
							result = { success: false, error: (error as Error).message }
						}
						break

					case "deleteCustomRule":
						try {
							await rulesService.deleteRule(msg.ruleId)
							result = { success: true }

							if (tabGroupState.autoGroupingEnabled) {
								await tabGroupService.ungroupAllTabs()
								await tabGroupService.groupAllTabs()
							}

							await contextMenuService.refreshRuleSubMenuItems()
						} catch (error) {
							result = { success: false, error: (error as Error).message }
						}
						break

					case "addDomainToRule":
						try {
							const addResult = await contextMenuService.addDomainToRule(
								msg.ruleId,
								msg.domain
							)

							if (addResult.success && !addResult.alreadyExists) {
								// Always re-group after adding a domain — user explicitly took this action
								await tabGroupService.ungroupAllTabs()
								await tabGroupService.groupAllTabsManually()
							}

							result = { ...addResult }
						} catch (error) {
							result = { success: false, error: (error as Error).message }
						}
						break

					case "getRulesStats": {
						const stats = await rulesService.getRulesStats()
						result = { stats }
						break
					}

					case "exportRules":
						try {
							const exportData = await rulesService.exportRules()
							result = { success: true, data: exportData }
						} catch (error) {
							result = { success: false, error: (error as Error).message }
						}
						break

					case "importRules":
						try {
							const importResult = await rulesService.importRules(
								msg.jsonData,
								msg.replaceExisting
							)
							result = { ...importResult }

							if (importResult.success && tabGroupState.autoGroupingEnabled) {
								await tabGroupService.ungroupAllTabs()
								await tabGroupService.groupAllTabs()
							}

							if (importResult.success) {
								await contextMenuService.refreshRuleSubMenuItems()
							}
						} catch (error) {
							result = { success: false, error: (error as Error).message }
						}
						break

					case "getExportStats":
						try {
							const exportStats = await rulesService.getExportStats()
							result = { success: true, stats: exportStats }
						} catch (error) {
							result = { success: false, error: (error as Error).message }
						}
						break

					// AI Features
					case "getAiState":
						result = {
							settings: aiService.getSettings(),
							modelStatus: aiService.getModelStatus(),
							availableModels: aiService.getAvailableModels()
						}
						break

					case "setAiEnabled":
						await aiService.setEnabled(msg.enabled)
						result = { enabled: aiService.isEnabled() }
						break

					case "setAiProvider":
						await aiService.setProvider(msg.provider)
						result = { provider: aiService.getSelectedProvider() }
						break

					case "setAiModelId":
						await aiService.setModelId(msg.modelId)
						result = { modelId: aiService.getSelectedModelId() }
						break

					case "getAiModelStatus":
						result = { modelStatus: aiService.getModelStatus() }
						break

					case "loadAiModel":
						// Fire-and-forget — model loading is long-running, UI polls status
						aiService.loadModel().catch(err => {
							console.error("[Background] AI model load failed:", err)
						})
						result = { success: true }
						break

					case "unloadAiModel":
						await aiService.unloadModel()
						result = { success: true }
						break

					case "checkWebGpuSupport": {
						const webGpu = await aiService.checkWebGpuSupport()
						result = { webGpu }
						break
					}

					case "generateRule": {
						if (typeof msg.description !== "string" || !msg.description.trim()) {
							result = { success: false, error: "Description is required" }
							break
						}
						if (msg.description.length > 500) {
							result = {
								success: false,
								error: "Description too long (max 500 characters)"
							}
							break
						}
						if (!Array.isArray(msg.existingDomains)) {
							result = { success: false, error: "existingDomains must be an array" }
							break
						}
						if (!aiService.isEnabled()) {
							result = { success: false, error: "AI features are disabled" }
							break
						}
						const modelStatus = aiService.getModelStatus()
						if (modelStatus.status !== "ready") {
							result = {
								success: false,
								error: "AI model is not loaded. Please load a model first."
							}
							break
						}

						console.log("[AI] generateRule prompt:", {
							description: msg.description,
							existingDomains: msg.existingDomains
						})

						const prompt = ruleGenerationPrompt(msg.description, msg.existingDomains)
						const completion = await aiService.complete({
							messages: prompt,
							temperature: 0.3,
							maxTokens: 256,
							responseFormat: "json"
						})

						console.log("[AI] generateRule raw output:", completion.content)

						const parsed = parseAiRuleResponse(completion.content)
						console.log("[AI] generateRule parse result:", {
							success: parsed.success,
							error: parsed.error,
							warnings: parsed.warnings,
							ruleName: parsed.rule?.name
						})

						result = parsed as unknown as Record<string, unknown>
						break
					}

					case "suggestGroups": {
						if (!aiService.isEnabled()) {
							result = { success: false, error: "AI features are disabled" }
							break
						}
						const suggestModelStatus = aiService.getModelStatus()
						if (suggestModelStatus.status !== "ready") {
							result = {
								success: false,
								error: "AI model is not loaded. Please load a model first."
							}
							break
						}

						const allTabs = await browser.tabs.query({ currentWindow: true })
						const eligibleTabs = allTabs.filter(
							tab =>
								tab.id !== undefined &&
								!tab.pinned &&
								tab.url &&
								!tab.url.startsWith("chrome-extension://") &&
								!tab.url.startsWith("moz-extension://") &&
								!tab.url.startsWith("chrome://") &&
								!tab.url.startsWith("about:")
						)

						if (eligibleTabs.length === 0) {
							result = { success: false, error: "No eligible tabs to analyze" }
							break
						}

						const tabsToAnalyze = eligibleTabs.slice(0, 50)
						const tabsInfo = tabsToAnalyze.map(tab => ({
							title: tab.title || "Untitled",
							url: tab.url!
						}))
						const tabsWithIds = tabsToAnalyze.map(tab => ({
							tabId: tab.id!,
							title: tab.title || "Untitled",
							url: tab.url!
						}))

						console.log(
							"[AI] suggestGroups: analyzing",
							tabsWithIds.length,
							"tabs:",
							tabsInfo.map((t, i) => `${i + 1}. "${t.title}" - ${t.url}`)
						)

						const suggestPrompt = tabGroupSuggestionPrompt(tabsInfo)

						const existingRuleNames = Object.values(rulesService.getCustomRules()).map(
							rule => rule.name
						)
						const suggestCompletion = await aiService.complete({
							messages: suggestPrompt,
							temperature: 0.3,
							maxTokens: 512,
							responseFormat: "json"
						})

						console.log("[AI] suggestGroups raw output:", suggestCompletion.content)

						const suggestParsed = parseAiSuggestionResponse(
							suggestCompletion.content,
							tabsWithIds
						)

						// Filter out suggestions that duplicate existing custom rules
						const ruleNamesLower = new Set(existingRuleNames.map(n => n.toLowerCase()))
						const filtered = suggestParsed.suggestions.filter(
							s => !ruleNamesLower.has(s.groupName.toLowerCase())
						)

						console.log("[AI] suggestGroups parse result:", {
							success: suggestParsed.success,
							count: filtered.length,
							filteredOut: suggestParsed.suggestions.length - filtered.length,
							error: suggestParsed.error,
							warnings: suggestParsed.warnings
						})

						const filteredResult = {
							...suggestParsed,
							suggestions: filtered
						}

						if (filteredResult.success) {
							await cachedAiSuggestions.setValue({
								suggestions: [...filtered],
								appliedIndices: [],
								timestamp: Date.now()
							})
						}

						result = filteredResult as unknown as Record<string, unknown>
						break
					}

					case "applySuggestion": {
						if (
							!msg.suggestion ||
							!msg.suggestion.groupName ||
							!Array.isArray(msg.suggestion.tabs)
						) {
							result = { success: false, error: "Invalid suggestion data" }
							break
						}

						const {
							groupName: sugGroupName,
							color: sugColor,
							tabs: sugTabs
						} = msg.suggestion
						const staleTabIds: number[] = []
						const validTabIds: number[] = []

						for (const tabInfo of sugTabs) {
							try {
								await browser.tabs.get(tabInfo.tabId)
								validTabIds.push(tabInfo.tabId)
							} catch {
								staleTabIds.push(tabInfo.tabId)
							}
						}

						if (validTabIds.length === 0) {
							result = {
								success: false,
								error: "All suggested tabs have been closed",
								staleTabIds
							}
							break
						}

						try {
							if (!browser.tabGroups) {
								result = { success: false, error: "Tab groups API not available" }
								break
							}

							const sugGroupId = await browser.tabs.group({
								tabIds: validTabIds as [number, ...number[]]
							})
							await browser.tabGroups.update(sugGroupId, {
								title: sugGroupName,
								color: (sugColor || "blue") as Parameters<
									typeof browser.tabGroups.update
								>[1]["color"]
							})

							// Mark this suggestion as applied in cache
							const cached = await cachedAiSuggestions.getValue()
							if (cached) {
								const idx = cached.suggestions.findIndex(
									s => s.groupName === sugGroupName
								)
								if (idx !== -1 && !cached.appliedIndices.includes(idx)) {
									await cachedAiSuggestions.setValue({
										...cached,
										appliedIndices: [...cached.appliedIndices, idx]
									})
								}
							}

							result = {
								success: true,
								groupId: sugGroupId,
								...(staleTabIds.length > 0 ? { staleTabIds } : {})
							}
						} catch (error) {
							result = { success: false, error: (error as Error).message }
						}
						break
					}

					case "analyzeRuleConflicts": {
						if (!msg.ruleData || !Array.isArray(msg.ruleData.domains)) {
							result = {
								success: false,
								hasConflicts: false,
								conflicts: [],
								resolutions: [],
								error: "Invalid rule data"
							}
							break
						}

						const existingRules = Object.values(rulesService.getCustomRules())
						const conflicts = detectConflicts(
							msg.ruleData.domains,
							existingRules,
							msg.excludeRuleId
						)

						let resolutions: string[] = []
						if (
							conflicts.length > 0 &&
							aiService.isEnabled() &&
							aiService.getModelStatus().status === "ready"
						) {
							try {
								const conflictRuleIds = [
									...new Set(conflicts.map(c => c.targetRuleId))
								]
								const conflictingRules = existingRules
									.filter(r => conflictRuleIds.includes(r.id))
									.map(r => ({ name: r.name, domains: r.domains }))

								const resolutionPrompt = conflictResolutionPrompt(
									msg.ruleData.name || "",
									msg.ruleData.domains,
									conflicts,
									conflictingRules
								)
								const resolutionCompletion = await aiService.complete({
									messages: resolutionPrompt,
									temperature: 0.3,
									maxTokens: 512,
									responseFormat: "json"
								})
								const resolutionParsed = parseConflictResolutionResponse(
									resolutionCompletion.content
								)
								if (resolutionParsed.success) {
									resolutions = resolutionParsed.resolutions
								}
							} catch (error) {
								console.error("[AI] conflict resolution failed:", error)
							}
						}

						result = {
							success: true,
							hasConflicts: conflicts.length > 0,
							conflicts,
							resolutions
						}
						break
					}

					default:
						result = { error: "Unknown action" }
				}

				sendResponse(result)
			} catch (error) {
				console.error("Background script error:", error)
				sendResponse({ error: (error as Error).message })
			}
		})()

		// Return true to indicate we will respond asynchronously
		return true
	})

	// Tab event listeners
	browser.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
		try {
			console.log(`[tabs.onUpdated] Tab ${tabId} updated:`, changeInfo)
			if (changeInfo.groupId !== undefined || Object.hasOwn(changeInfo, "pinned")) {
				// Group membership or pinning changed: the "rightmost tab of the
				// group" snapshot may be stale.
				tabCloseFocusService.scheduleRecord()
			}
			if (changeInfo.url) {
				console.log(`[tabs.onUpdated] URL changed to: ${changeInfo.url}`)
				await ensureStateLoaded()
				await tabGroupService.handleTabUpdate(tabId)
			} else if (Object.hasOwn(changeInfo, "pinned") && changeInfo.pinned === false) {
				console.log(`[tabs.onUpdated] Tab ${tabId} was unpinned, applying grouping`)
				await ensureStateLoaded()
				await tabGroupService.handleTabUpdate(tabId)
			} else if (changeInfo.title) {
				// Titles arrive after the URL and change again on client-side
				// navigation, so this only costs anything when a rule matches on them
				await ensureStateLoaded()
				if (rulesService.hasTitleRules()) {
					console.log(`[tabs.onUpdated] Title changed to: ${changeInfo.title}`)
					await tabGroupService.handleTabUpdate(tabId)
				}
			}
		} catch (error) {
			console.error(`[tabs.onUpdated] Error handling tab ${tabId} update:`, error)
		}
	})

	browser.tabs.onCreated.addListener(async tab => {
		try {
			console.log(`[tabs.onCreated] Tab ${tab.id} created with URL: ${tab.url}`)
			if (tab.id) {
				tabGroupService.markAsNewTab(tab.id)
			}
			// When a tab is opened via "Open link in new tab" (has openerTabId),
			// the browser may initially report a system URL (about:blank, chrome://newtab, etc.)
			// before the real destination URL arrives via onUpdated. Defer grouping to
			// avoid bouncing the tab through the System group.
			if (tab.openerTabId && tab.url && tabGroupService.isNewTabUrl(tab.url)) {
				console.log(
					`[tabs.onCreated] Tab ${tab.id} has opener and system URL "${tab.url}", deferring to onUpdated`
				)
				return
			}
			if (tab.openerTabId && tab.url === "about:blank") {
				console.log(
					`[tabs.onCreated] Tab ${tab.id} is pending navigation (about:blank with opener), deferring to onUpdated`
				)
				return
			}

			if (tab.url && tab.id) {
				await ensureStateLoaded()
				await tabGroupService.handleTabUpdate(tab.id)
			}
			tabCloseFocusService.scheduleRecord()
		} catch (error) {
			console.error(`[tabs.onCreated] Error handling tab creation:`, error)
		}
	})

	browser.tabs.onRemoved.addListener(async tabId => {
		try {
			console.log(`[tabs.onRemoved] Tab ${tabId} removed`)

			// Closing a tab is layout-neutral (ADR 0001): the browser has already
			// picked the next tab and closed the gap. Re-sorting, sweeping the
			// minimum-tabs threshold, or grouping on the resulting activation would
			// rearrange the strip behind the user's back.
			lastTabCloseAt = Date.now()
			await ensureStateLoaded()

			// Focus exception (ADR 0002): closing a group's rightmost tab lands on
			// the tab just before it, which is the group's new rightmost tab. Done
			// before the snapshot is refreshed, so the closed tab is still in it.
			await tabCloseFocusService.handleTabClosed(tabId)
			tabCloseFocusService.scheduleRecord()
		} catch (error) {
			console.error(`[tabs.onRemoved] Error handling tab ${tabId} removal:`, error)
		}
	})

	browser.tabs.onMoved.addListener(async tabId => {
		try {
			await ensureStateLoaded()

			// Dragging or reordering changes which tab is rightmost in its group.
			tabCloseFocusService.scheduleRecord()

			// Skip tabs already in a group — this move was likely triggered by
			// our own tabs.group() call. Re-triggering handleTabUpdate here
			// would race with the in-progress title update and could create
			// duplicate untitled groups.
			const tab = await browser.tabs.get(tabId)
			if (tab.groupId && tab.groupId !== -1) {
				return
			}

			console.log(`[tabs.onMoved] Tab ${tabId} moved (ungrouped), re-evaluating`)
			await tabGroupService.moveTabToGroup(tabId)
		} catch (error) {
			console.error(`[tabs.onMoved] Error handling tab ${tabId} move:`, error)
		}
	})

	// A tab joining or leaving a window can change which tab is rightmost in its
	// group; these events carry no grouping work of their own.
	browser.tabs.onAttached.addListener(() => {
		tabCloseFocusService.scheduleRecord()
	})

	browser.tabs.onDetached.addListener(() => {
		tabCloseFocusService.scheduleRecord()
	})

	// Auto-collapse: Track timeout for debouncing
	let autoCollapseTimeoutId: ReturnType<typeof setTimeout> | null = null

	// Handle tab activation for auto-collapse
	browser.tabs.onActivated.addListener(async activeInfo => {
		try {
			await ensureStateLoaded()

			// The previous-tab command needs to know where the user came from, so
			// every activation is recorded, including one the browser made after a
			// close or the extension made itself.
			await previousTabService.recordActivation(activeInfo.tabId, activeInfo.windowId)

			// A tab that was left alone until first view gets grouped now — unless
			// the browser activated it by itself because the previous active tab
			// was closed (ADR 0001). That is not the user looking at it.
			const activatedByClose = Date.now() - lastTabCloseAt < CLOSE_ACTIVATION_WINDOW_MS
			if (
				tabGroupState.deferGroupingUntilSeen &&
				tabGroupState.autoGroupingEnabled &&
				!activatedByClose
			) {
				await tabGroupService.handleTabUpdate(activeInfo.tabId)
			}

			if (!tabGroupState.autoCollapseEnabled) return

			// Clear any pending collapse
			if (autoCollapseTimeoutId) {
				clearTimeout(autoCollapseTimeoutId)
				autoCollapseTimeoutId = null
			}

			const delayMs = tabGroupState.autoCollapseDelayMs

			if (delayMs === 0) {
				// Immediate mode - call directly without delay
				// collapseOtherGroups queries for fresh active tab state
				await tabGroupService.collapseOtherGroups(activeInfo.tabId)
			} else {
				// Delayed mode - use the configured delay
				autoCollapseTimeoutId = setTimeout(async () => {
					await tabGroupService.collapseOtherGroups(activeInfo.tabId)
					autoCollapseTimeoutId = null
				}, delayMs)
			}
		} catch (error) {
			console.error(`[tabs.onActivated] Error handling tab activation:`, error)
		}
	})

	// A group made by hand is unknown until its first event; recording it when it
	// is created is what lets the next rename be recognised as a rename (UI-06).
	if (browser.tabGroups?.onCreated) {
		browser.tabGroups.onCreated.addListener(async group => {
			try {
				await ensureStateLoaded()
				await groupRenameService.remember(group)
				await protectedGroupService.attachSnapshotsToWindow(group.windowId)
			} catch (error) {
				console.error("[tabGroups.onCreated] Error handling group creation:", error)
			}
		})
	}

	// A window created or restored with protected groups gets the saved list of
	// a closed window back (UI-10 Q1/Q2). tabGroups.onCreated catches restored
	// groups; this delayed pass catches a window whose groups arrive after the
	// window event itself.
	if (browser.windows?.onCreated) {
		browser.windows.onCreated.addListener(createdWindow => {
			const windowId = createdWindow?.id
			if (typeof windowId !== "number") return
			setTimeout(async () => {
				try {
					await ensureStateLoaded()
					await protectedGroupService.attachSnapshotsToWindow(windowId)
				} catch (error) {
					console.error("[windows.onCreated] Error restoring protected groups:", error)
				}
			}, 500)
		})
	}

	// Listen for tab group updates (including color changes)
	if (browser.tabGroups?.onUpdated) {
		browser.tabGroups.onUpdated.addListener(async group => {
			try {
				await ensureStateLoaded()

				// A renamed protected group keeps its protection under the new name.
				// Enqueue the title update before any other await so rapid events are
				// handled in the order the browser delivered them.
				const renamed = groupRenameService.handleUpdated(group)

				// Keeps a hand-picked colour as the one we rebuild the group with
				await tabGroupService.rememberGroupColor(group)

				await renamed

				// Session managers create a group first and set its title in a later
				// update. Now that the name is known, a snapshot from a closed window
				// can claim it (UI-10 Q17).
				if (group.title) {
					await protectedGroupService.attachSnapshotsToWindow(group.windowId)
				}
			} catch (error) {
				console.error("[tabGroups.onUpdated] Error handling group update:", error)
			}
		})
	}

	// A group moved to another window keeps its id only in Firefox; protection
	// stays with the old window and is handled there (UI-10 Q10).
	if (browser.tabGroups?.onMoved) {
		browser.tabGroups.onMoved.addListener(async group => {
			try {
				await ensureStateLoaded()
				await groupRenameService.handleMoved(group)
			} catch (error) {
				console.error("[tabGroups.onMoved] Error handling group move:", error)
			}
		})
	}

	// Listen for tab group removal. Removing a group is another layout-neutral
	// event (ADR 0001): the tabs that left it keep the order the browser gave
	// them, so there is nothing to re-sort here.
	if (browser.tabGroups?.onRemoved) {
		browser.tabGroups.onRemoved.addListener(async group => {
			try {
				console.log(`[tabGroups.onRemoved] Group ${group.id} was removed`)
				await ensureStateLoaded()
				await groupRenameService.handleRemoved(group)
				tabCloseFocusService.scheduleRecord()
			} catch (error) {
				console.error("[tabGroups.onRemoved] Error handling group removal:", error)
			}
		})
	}
})
