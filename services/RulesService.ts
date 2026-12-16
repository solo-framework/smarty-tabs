/**
 * Simplified Rules Service - Browser as SSOT
 * Manages custom tab grouping rules with stateless operations
 */

import type { CustomRule, CustomRulesMapping, RuleData, RulesStats, TabGroupColor } from "../types"
import { isValidColor } from "../utils/Constants"
import { extractDomain } from "../utils/DomainUtils"
import { customRules as customRulesStorage } from "../utils/storage"
import { urlPatternMatcher } from "../utils/UrlPatternMatcher"

/**
 * Extended rule with match information
 */
export interface MatchedRule extends CustomRule {
	matchInfo: {
		matched: boolean
		extractedValues: Record<string, string>
		groupName: string | null
	}
	effectiveGroupName: string
}

/**
 * Rule validation result
 */
interface RuleValidation {
	isValid: boolean
	errors: string[]
}

/**
 * Import result
 */
interface ImportResult {
	success: boolean
	imported: number
	total: number
	skipped: number
	validationErrors?: string[]
	replacedExisting?: boolean
	error?: string
}

class RulesService {
	/**
	 * The rule map belongs to this service. Nothing else writes it, so a rule
	 * edit no longer travels through the settings snapshot.
	 */
	private readonly rules = new Map<string, CustomRule>()

	/**
	 * Loads the stored rules into memory. Runs once per service worker start.
	 */
	async initialize(): Promise<void> {
		this.adopt(await customRulesStorage.getValue())
	}

	/**
	 * Accepts a rule map into memory without writing storage. Used by
	 * `initialize` and by tests that need a prepared set of rules.
	 */
	adopt(rules: CustomRulesMapping): void {
		this.rules.clear()
		for (const [ruleId, rule] of Object.entries(rules)) {
			this.rules.set(ruleId, rule)
		}
	}

	/**
	 * A catch-all rule is one with a lone "*" include pattern — it matches every
	 * URL, so it is never treated as a normal rule. It is consulted only after
	 * everything else has declined the tab, via findCatchAllRule().
	 */
	isCatchAllRule(rule: CustomRule): boolean {
		const { includePatterns } = this.splitPatterns(rule.domains)
		return includePatterns.some(pattern => pattern.trim() === "*")
	}

	/**
	 * Finds a matching custom rule for a given URL
	 * Uses two-pass matching: exact matches first, then auto-www matches
	 * This ensures explicit www.domain.com rules take priority over domain.com with auto-www
	 */
	async findMatchingRule(url: string, title?: string): Promise<MatchedRule | null> {
		if (!url) return null

		const customRules = this.getCustomRules()
		const groupingRules = Object.values(customRules).filter(
			r => !r.isBlacklist && !this.isCatchAllRule(r)
		)

		console.log(`[RulesService] Found ${groupingRules.length} grouping rules to check`)

		// First pass: exact matches only (no auto-subdomain)
		const exactMatch = this.findMatchInRules(url, groupingRules, false, title)
		if (exactMatch) return exactMatch

		// Second pass: auto-subdomain matches (domain.com matches *.domain.com)
		return this.findMatchInRules(url, groupingRules, true, title)
	}

	/**
	 * Finds the catch-all rule for a given URL, if one exists and applies.
	 * Exclusion patterns still count, so a catch-all can carve out exceptions
	 * (e.g. "*" plus "!github.com" catches everything except GitHub).
	 */
	async findCatchAllRule(url: string, title?: string): Promise<MatchedRule | null> {
		if (!url) return null

		// Browser/system pages belong to the System group (or nowhere), never to a
		// leftovers bucket. Note chrome://settings/ parses with hostname "settings",
		// which a bare "*" would otherwise happily match.
		if (extractDomain(url, false) === "system") return null

		const customRules = this.getCustomRules()
		const catchAllRules = Object.values(customRules).filter(
			r => !r.isBlacklist && this.isCatchAllRule(r)
		)

		if (catchAllRules.length === 0) return null

		return this.findMatchInRules(url, catchAllRules, false, title)
	}

	/**
	 * Finds a matching blacklist rule for a given URL.
	 * Blacklist rules prevent tabs from being grouped entirely.
	 */
	async findBlacklistMatch(url: string, title?: string): Promise<MatchedRule | null> {
		if (!url) return null

		const customRules = this.getCustomRules()
		const blacklistRules = Object.values(customRules).filter(r => r.isBlacklist === true)

		if (blacklistRules.length === 0) return null

		// First pass: exact matches only
		const exactMatch = this.findMatchInRules(url, blacklistRules, false, title)
		if (exactMatch) return exactMatch

		// Second pass: auto-subdomain matches
		return this.findMatchInRules(url, blacklistRules, true, title)
	}

	/**
	 * Searches rules for a matching URL, respecting exclusion patterns.
	 * Exclusion patterns (prefixed with !) prevent a URL from matching a rule
	 * even when it matches an include pattern.
	 */
	private findMatchInRules(
		url: string,
		rules: CustomRule[],
		allowAutoSubdomain: boolean,
		title?: string
	): MatchedRule | null {
		const passLabel = allowAutoSubdomain ? " (auto-subdomain)" : ""

		for (const rule of this.byPriority(rules)) {
			if (!rule.enabled) continue

			const { includePatterns, excludePatterns } = this.splitPatterns(rule.domains)

			for (const rulePattern of includePatterns) {
				const matchResult = urlPatternMatcher.match(url, rulePattern, {
					ruleName: rule.name,
					allowAutoSubdomain,
					title
				})

				if (matchResult.matched) {
					if (this.isExcludedByRule(url, excludePatterns, allowAutoSubdomain, title)) {
						console.log(
							`[RulesService] URL "${url}" matches rule "${rule.name}" but is excluded${passLabel}`
						)
						break
					}

					console.log(
						`[RulesService] URL "${url}" matches rule "${rule.name}" with pattern "${rulePattern}"${passLabel}`
					)

					return {
						...rule,
						matchInfo: matchResult,
						effectiveGroupName: matchResult.groupName || rule.name
					}
				}
			}
		}

		return null
	}

	/**
	 * Orders rules for matching: highest priority first. Array.prototype.sort is
	 * stable, so rules that share a priority keep their existing order — which
	 * preserves the previous first-created-wins behavior for the common case
	 * where every rule sits at the default priority of 1.
	 */
	private byPriority(rules: readonly CustomRule[]): CustomRule[] {
		return [...rules].sort((a, b) => (b.priority || 1) - (a.priority || 1))
	}

	/**
	 * Splits a rule's domain patterns into include and exclude lists
	 */
	private splitPatterns(domains: string[]): {
		includePatterns: string[]
		excludePatterns: string[]
	} {
		const includePatterns: string[] = []
		const excludePatterns: string[] = []

		for (const pattern of domains) {
			if (urlPatternMatcher.isExclusionPattern(pattern)) {
				excludePatterns.push(pattern.trim().substring(1))
			} else {
				includePatterns.push(pattern)
			}
		}

		return { includePatterns, excludePatterns }
	}

	/**
	 * Checks if a URL matches any of the exclusion patterns
	 */
	private isExcludedByRule(
		url: string,
		excludePatterns: string[],
		allowAutoSubdomain: boolean,
		title?: string
	): boolean {
		return excludePatterns.some(
			exclPattern =>
				urlPatternMatcher.match(url, exclPattern, { allowAutoSubdomain, title }).matched
		)
	}

	/**
	 * Whether any enabled rule matches on the page title.
	 *
	 * Titles change far more often than URLs — every load, and again on every
	 * client-side navigation — so the background only re-files a tab on a title
	 * change when some rule actually cares about titles.
	 */
	hasTitleRules(): boolean {
		return Object.values(this.getCustomRules()).some(
			rule =>
				rule.enabled &&
				rule.domains.some(pattern => urlPatternMatcher.isTitlePattern(pattern))
		)
	}

	/**
	 * Checks if a URL matches a rule pattern
	 */
	urlMatches(tabUrl: string, rulePattern: string): boolean {
		if (!tabUrl || !rulePattern) return false
		const matchResult = urlPatternMatcher.match(tabUrl, rulePattern)
		return matchResult.matched
	}

	/**
	 * Gets all custom rules as an object keyed by rule id.
	 */
	getCustomRules(): Record<string, CustomRule> {
		const rules: Record<string, CustomRule> = {}
		for (const [ruleId, rule] of this.rules) {
			rules[ruleId] = rule
		}
		return rules
	}

	/**
	 * Gets a single rule by id.
	 */
	getCustomRule(ruleId: string): CustomRule | undefined {
		return this.rules.get(ruleId)
	}

	/**
	 * Adds a new custom rule
	 */
	async addRule(ruleData: RuleData): Promise<string> {
		const validation = this.validateRule(ruleData)
		if (!validation.isValid) {
			throw new Error(`Invalid rule: ${validation.errors.join(", ")}`)
		}

		const ruleId = this.generateRuleId()
		const rule: CustomRule = {
			id: ruleId,
			name: ruleData.name.trim(),
			domains: ruleData.domains.map(d => d.toLowerCase().trim()).filter(d => d),
			color: (ruleData.color && isValidColor(ruleData.color)
				? ruleData.color
				: "blue") as TabGroupColor,
			enabled: ruleData.enabled !== false,
			priority: ruleData.priority || 1,
			minimumTabs: ruleData.minimumTabs ?? undefined,
			isBlacklist: ruleData.isBlacklist ?? false,
			createdAt: new Date().toISOString()
		}

		this.rules.set(ruleId, rule)
		await this.saveRules()

		console.log(
			`[RulesService] Added new rule: ${rule.name} (${ruleId})${rule.isBlacklist ? " [blacklist]" : ""}`
		)
		return ruleId
	}

	/**
	 * Updates an existing custom rule
	 */
	async updateRule(ruleId: string, ruleData: RuleData): Promise<boolean> {
		const validation = this.validateRule(ruleData)
		if (!validation.isValid) {
			throw new Error(`Invalid rule: ${validation.errors.join(", ")}`)
		}

		const customRules = this.getCustomRules()
		if (!customRules[ruleId]) {
			throw new Error(`Rule with ID ${ruleId} not found`)
		}

		const existingRule = customRules[ruleId]
		const updatedRule: CustomRule = {
			...existingRule,
			name: ruleData.name.trim(),
			domains: ruleData.domains.map(d => d.toLowerCase().trim()).filter(d => d),
			color: (ruleData.color && isValidColor(ruleData.color)
				? ruleData.color
				: existingRule.color) as TabGroupColor,
			enabled: ruleData.enabled !== false,
			priority: ruleData.priority || existingRule.priority,
			// null clears the override; undefined means "not supplied, keep what's there"
			minimumTabs:
				ruleData.minimumTabs === null
					? undefined
					: (ruleData.minimumTabs ?? existingRule.minimumTabs),
			isBlacklist: ruleData.isBlacklist ?? existingRule.isBlacklist ?? false
		}

		this.rules.set(ruleId, updatedRule)
		await this.saveRules()

		console.log(`[RulesService] Updated rule: ${updatedRule.name} (${ruleId})`)
		return true
	}

	/**
	 * Deletes a custom rule
	 */
	async deleteRule(ruleId: string): Promise<boolean> {
		const customRules = this.getCustomRules()
		if (!customRules[ruleId]) {
			throw new Error(`Rule with ID ${ruleId} not found`)
		}

		this.rules.delete(ruleId)
		await this.saveRules()

		console.log(`[RulesService] Deleted rule: ${ruleId}`)
		return true
	}

	/**
	 * Validates rule data
	 */
	validateRule(ruleData: RuleData): RuleValidation {
		const errors: string[] = []

		// Validate name (not required for blacklist rules)
		if (!ruleData.isBlacklist) {
			if (!ruleData.name || typeof ruleData.name !== "string") {
				errors.push("Rule name is required")
			} else if (ruleData.name.trim().length < 1) {
				errors.push("Rule name cannot be empty")
			} else if (ruleData.name.trim().length > 50) {
				errors.push("Rule name cannot exceed 50 characters")
			}
		}

		// Validate patterns
		if (!ruleData.domains || !Array.isArray(ruleData.domains)) {
			errors.push("Patterns must be an array")
		} else if (ruleData.domains.length === 0) {
			errors.push("At least one pattern is required")
		} else {
			for (const pattern of ruleData.domains) {
				if (typeof pattern !== "string" || !pattern.trim()) {
					errors.push("All patterns must be non-empty strings")
					break
				}

				const validation = urlPatternMatcher.validatePattern(pattern.trim())
				if (!validation.isValid) {
					errors.push(`Invalid pattern "${pattern}": ${validation.error}`)
				}
			}
		}

		// Validate minimumTabs
		if (ruleData.minimumTabs !== null && ruleData.minimumTabs !== undefined) {
			const minTabs = Number(ruleData.minimumTabs)
			if (Number.isNaN(minTabs) || minTabs < 1 || minTabs > 10) {
				errors.push("Minimum tabs must be a number between 1 and 10")
			}
		}

		// Validate priority when supplied
		if (ruleData.priority !== null && ruleData.priority !== undefined) {
			const priority = ruleData.priority
			if (typeof priority !== "number" || !Number.isInteger(priority) || priority < 1) {
				errors.push("Priority must be a number of 1 or more")
			}
		}

		return {
			isValid: errors.length === 0,
			errors
		}
	}

	/**
	 * Generates a unique rule ID
	 */
	generateRuleId(): string {
		return `rule-${Date.now()}-${Math.random().toString(36).substring(2, 11)}`
	}

	/**
	 * Gets statistics about custom rules
	 */
	async getRulesStats(): Promise<RulesStats> {
		const customRules = this.getCustomRules()
		const rulesArray = Object.values(customRules)
		const totalRules = rulesArray.length
		const enabledRules = rulesArray.filter(r => r.enabled).length
		const totalPatterns = rulesArray.reduce((sum, rule) => sum + rule.domains.length, 0)

		return {
			totalRules,
			enabledRules,
			disabledRules: totalRules - enabledRules,
			totalPatterns
		}
	}

	/**
	 * Exports all custom rules as JSON
	 */
	async exportRules(): Promise<string> {
		const customRules = this.getCustomRules()
		const exportData = {
			version: "1.0",
			exportDate: new Date().toISOString(),
			rules: customRules,
			totalRules: Object.keys(customRules).length
		}

		console.log(`[RulesService] Exporting ${exportData.totalRules} custom rules`)
		return JSON.stringify(exportData, null, 2)
	}

	/**
	 * Imports custom rules from JSON data
	 */
	async importRules(jsonData: string, replaceExisting = false): Promise<ImportResult> {
		try {
			const importData = JSON.parse(jsonData)

			if (
				!importData?.rules ||
				typeof importData.rules !== "object" ||
				Array.isArray(importData.rules)
			) {
				throw new Error("Invalid import file: Missing or invalid rules data")
			}

			const importRules = importData.rules as Record<string, RuleData>
			const importCount = Object.keys(importRules).length

			if (importCount === 0 && !replaceExisting) {
				throw new Error("No rules found in import file")
			}

			console.log(
				`[RulesService] Importing ${importCount} rules, replaceExisting: ${replaceExisting}`
			)

			const validationErrors: string[] = []
			const validRules: Record<string, CustomRule> = {}

			for (const [ruleId, ruleData] of Object.entries(importRules)) {
				const validation = this.validateRule(ruleData)
				if (validation.isValid) {
					let finalRuleId = ruleId
					if (!replaceExisting && this.getCustomRule(ruleId)) {
						finalRuleId = this.generateRuleId()
					}

					validRules[finalRuleId] = {
						id: finalRuleId,
						name: ruleData.name?.trim() || "Unnamed Rule",
						domains:
							ruleData.domains?.map(d => d.toLowerCase().trim()).filter(d => d) || [],
						color: (ruleData.color && isValidColor(ruleData.color)
							? ruleData.color
							: "blue") as TabGroupColor,
						enabled: ruleData.enabled !== false,
						priority: ruleData.priority || 1,
						minimumTabs:
							ruleData.minimumTabs === null
								? undefined
								: (ruleData.minimumTabs ?? undefined),
						isBlacklist: ruleData.isBlacklist ?? false,
						createdAt: ruleData.createdAt || new Date().toISOString()
					}
				} else {
					validationErrors.push(
						`Rule "${ruleData.name || ruleId}": ${validation.errors.join(", ")}`
					)
				}
			}

			const validCount = Object.keys(validRules).length
			if (validCount === 0 && importCount > 0) {
				throw new Error(`No valid rules found. Errors: ${validationErrors.join("; ")}`)
			}

			if (replaceExisting) {
				const existingRules = Object.keys(this.getCustomRules())
				existingRules.forEach(ruleId => {
					this.rules.delete(ruleId)
				})
				console.log(`[RulesService] Cleared ${existingRules.length} existing rules`)
			}

			for (const [ruleId, rule] of Object.entries(validRules)) {
				this.rules.set(ruleId, rule)
			}

			await this.saveRules()

			const result: ImportResult = {
				success: true,
				imported: validCount,
				total: importCount,
				skipped: importCount - validCount,
				validationErrors,
				replacedExisting: replaceExisting
			}

			console.log(`[RulesService] Import completed:`, result)
			return result
		} catch (error) {
			console.error(`[RulesService] Import failed:`, error)
			return {
				success: false,
				error: error instanceof Error ? error.message : "Unknown error",
				imported: 0,
				total: 0,
				skipped: 0
			}
		}
	}

	/**
	 * Gets export statistics
	 */
	async getExportStats(): Promise<RulesStats & { exportReady: boolean }> {
		const stats = await this.getRulesStats()
		return {
			...stats,
			exportReady: stats.totalRules > 0
		}
	}

	/**
	 * Writes the rule map. This service is the only writer of `customRules`.
	 */
	private async saveRules(): Promise<void> {
		await customRulesStorage.setValue(this.getCustomRules())
	}
}

export const rulesService = new RulesService()
