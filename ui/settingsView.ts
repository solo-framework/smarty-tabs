/**
 * The settings screen, rendered as markup.
 *
 * The popup and the sidebar are one screen in two frames, so they are built
 * from one template instead of two HTML files kept in step by hand. Everything
 * `ui/settingsUi.ts` looks up by id or by `data-settings-path` is declared here
 * and nowhere else; the element ids and the segmentation classes
 * (`toggle-container`, `toggle-option`) are a contract with that module.
 *
 * English text is the fallback for `data-i18n*`: the i18n pass replaces it on
 * the first frame, and keeps it when a catalog has no entry for the key.
 */

import { chevronDown, compress, expand, help, info, palette } from "./icons"

export type SurfaceFrame = "popup" | "sidebar"

export interface SettingsViewOptions {
	frame: SurfaceFrame
}

const accordionArrow = `<span class="section-toggle__arrow up-arrow" aria-hidden="true">${chevronDown}</span>`

const switchControl = (id: string, path?: string): string => `
        <label class="switch">
          <input type="checkbox" id="${id}"${path ? ` data-settings-path="${path}"` : ""} role="switch" />
          <span class="switch__track" aria-hidden="true"></span>
        </label>`

const checkboxRow = (id: string, path: string | null, labelKey: string, label: string): string => `
      <div class="setting-row toggle-container">
        <span class="setting-row__label" data-i18n="${labelKey}">${label}</span>${switchControl(id, path ?? undefined)}
      </div>`

export function renderSettingsScreen(options: SettingsViewOptions): string {
	return `
<div class="surface surface--${options.frame}">
  <header class="app-header">
    <span class="app-header__title" data-i18n="popupTitle">Smarty Tabs</span>
  </header>

  <div class="actions">
    <div class="actions__primary">
      <button type="button" id="group" class="button button--primary" data-i18n="popupGroupTabs">Group tabs</button>
      <button type="button" id="ungroup" class="button button--ghost" data-i18n="popupUngroupAll">Ungroup all</button>
    </div>
    <div class="actions__secondary">
      <button type="button" id="collapseAllButton" class="action-chip">
        ${compress}<span data-i18n="popupCollapseAll">Collapse all</span>
      </button>
      <button type="button" id="expandAllButton" class="action-chip">
        ${expand}<span data-i18n="popupExpandAll">Expand all</span>
      </button>
      <button
        type="button"
        id="generateNewColors"
        class="action-chip"
        title="Randomize group colors — saved per domain or rule"
        data-i18n-title="popupGenerateNewColorsTitle"
      >
        ${palette}<span data-i18n="popupGenerateNewColors">New colors</span>
      </button>
    </div>
  </div>

  <main class="sections">
    <section class="section">
      <h2 class="section__title" data-i18n="sectionGrouping">Grouping</h2>
      <div class="section__body">
${checkboxRow("autoGroupToggle", "autoGroupingEnabled", "settingAutoGroupMode", "Group tabs automatically")}
        <div class="setting-row setting-row--stacked toggle-container">
          <span class="setting-row__label-group">
            <span class="setting-row__label" data-i18n="settingGroupBy">Group by</span>
            <button
              type="button"
              id="openHelpButton"
              class="help-icon"
              title="What the grouping modes mean"
              aria-label="What the grouping modes mean"
              data-i18n-title="helpGroupingHint"
              data-i18n-aria-label="helpGroupingHint"
            >${help}</button>
          </span>
          <div class="segmented" data-settings-path="groupByMode" role="group">
            <button type="button" class="toggle-option segmented__option" data-value="rules-only" data-i18n="settingGroupByRulesOnly">Rules only</button>
            <button type="button" class="toggle-option segmented__option active" data-value="domain" data-i18n="settingGroupByDomain">Domains</button>
            <button type="button" class="toggle-option segmented__option" data-value="subdomain" data-i18n="settingGroupBySubdomain">Subdomains</button>
          </div>
        </div>
${checkboxRow("systemGroupToggle", "systemGroupEnabled", "settingSystemGroupEnabled", 'Browser pages in a "System" group')}
        <div class="setting-row setting-row--nested toggle-container">
          <span class="setting-row__label" data-i18n="settingGroupNewEmptyTabs">New empty tabs in "System"</span>
          ${switchControl("groupNewTabsToggle", "groupNewTabs")}
        </div>
        <div class="setting-row toggle-container">
          <span class="setting-row__label" data-i18n="settingMinimumTabsForGroup">Minimum tabs for a group</span>
          <div class="setting-row__control">
            <input
              type="number"
              id="minimumTabsInput"
              data-settings-path="minimumTabsForGroup"
              min="1"
              max="10"
              value="2"
              class="number-field"
            />
          </div>
        </div>
        <div class="setting-row" id="protectedGroupsContainer" data-settings-path="protectedGroupTitles">
          <span class="setting-row__label" data-i18n="settingProtectedGroups">Protected groups</span>
          <div class="setting-row__control">
            <button
              type="button"
              id="createProtectedGroupButton"
              class="shortcuts-button"
              data-i18n="settingProtectedGroupsCreate"
            >Create protected group</button>
          </div>
        </div>
        <div class="chip-list hidden" id="protectedGroupsList"></div>
        <div class="help-text" id="protectedGroupsHelp" data-i18n="settingProtectedGroupsHelp">
          Right-click a tab to protect its group, or create a protected group here. Remove one to resume auto-grouping for it
        </div>
        <div class="note">
          ${info}
          <span data-i18n="settingPinnedTabsNote">Pinned tabs are never grouped automatically</span>
        </div>
      </div>
    </section>

    <section class="section">
      <h2 class="section__title" data-i18n="sectionNewTabs">New tabs</h2>
      <div class="section__body">
${checkboxRow("openTabNextToCurrentToggle", "openTabNextToCurrent", "settingOpenNewTabsNextToCurrent", "Open new tabs next to the current one")}
${checkboxRow("deferGroupingToggle", "deferGroupingUntilSeen", "settingDeferGrouping", "Group a tab only after I open it")}
        <div class="help-text" data-i18n="settingDeferGroupingHelp">
          Tabs opened in the background stay next to the tab they came from until you switch to them
        </div>
      </div>
    </section>

    <section class="section">
      <h2 class="section__title" data-i18n="sectionTabGroups">Tab groups</h2>
      <div class="section__body">
${checkboxRow("autoCollapseToggle", "autoCollapseEnabled", "settingAutoCollapseInactive", "Collapse inactive groups")}
        <div class="setting-row setting-row--nested toggle-container reveal reveal--row" id="collapseDelayContainer">
          <span class="setting-row__label" data-i18n="settingCollapseDelay">Delay</span>
          <div class="setting-row__control">
            <input
              type="number"
              id="collapseDelayInput"
              data-settings-path="autoCollapseDelayMs"
              min="0"
              max="5000"
              step="100"
              value="0"
              class="number-field"
            />
          </div>
        </div>
        <div class="help-text reveal reveal--block" id="collapseHelp" data-i18n="settingCollapseDelayHelp">
          Milliseconds before collapsing; 0 collapses at once
        </div>
${checkboxRow("sortGroupsToggle", "sortGroupsAlphabetically", "settingSortGroupsAlphabetically", "Sort groups alphabetically")}
        <div class="setting-row setting-row--stacked setting-row--nested toggle-container reveal reveal--row" id="sortDirectionContainer">
          <span class="setting-row__label" data-i18n="settingSortDirection">Direction</span>
          <div class="segmented" data-settings-path="sortGroupsDirection" role="group">
            <button type="button" class="toggle-option segmented__option active" data-value="asc" data-i18n="settingSortDirectionAsc">A → Z</button>
            <button type="button" class="toggle-option segmented__option" data-value="desc" data-i18n="settingSortDirectionDesc">Z → A</button>
          </div>
        </div>
        <div class="setting-row setting-row--nested toggle-container reveal reveal--row" id="sortingIndexContainer">
          <span class="setting-row__label" data-i18n="settingNumberGroups">Number the group titles</span>
          ${switchControl("indexGroupTitlesToggle", "indexGroupTitles")}
        </div>
        <div class="help-text reveal reveal--block" id="sortingHelp" data-i18n="settingNumberGroupsHelp">
          Adds 1., 2., 3. before each title
        </div>
      </div>
    </section>

    <section class="section">
      <button type="button" class="section-toggle rules-toggle expanded">
        <span class="section-toggle__title" data-i18n="rulesSectionTitle">Custom Rules</span>
        <span class="count-badge rules-count" id="rulesCount">(0)</span>
        ${accordionArrow}
      </button>
      <div class="section-content rules-content expanded">
        <div class="rules-list" id="rulesList"></div>
        <div class="rules-actions">
          <button type="button" id="addRuleButton" class="rules-button" data-i18n="rulesAddNewRule">Add New Rule</button>
          <div class="rules-import-export">
            <button
              type="button"
              id="exportRulesButton"
              class="rules-button secondary"
              data-i18n="rulesExport"
              data-i18n-title="rulesExportTitle"
              title="Export all rules to JSON file"
            >Export</button>
            <button
              type="button"
              id="importRulesButton"
              class="rules-button secondary"
              data-i18n="rulesImport"
              data-i18n-title="rulesImportTitle"
              title="Import rules from JSON file"
            >Import</button>
          </div>
          <div class="help-text export-import-help" data-i18n="rulesExportImportHelp">
            Export/import rules as JSON files for backup or sharing
          </div>
        </div>
      </div>
    </section>

    <section class="section">
      <button type="button" class="section-toggle blacklist-toggle expanded">
        <span class="section-toggle__title" data-i18n="blacklistSectionTitle">Blacklist</span>
        <span class="count-badge blacklist-count" id="blacklistCount">(0)</span>
        ${accordionArrow}
      </button>
      <div class="section-content blacklist-content expanded">
        <div class="rules-list" id="blacklistList"></div>
        <div class="rules-actions">
          <button type="button" id="addBlacklistButton" class="rules-button" data-i18n="blacklistAddButton">Add to Blacklist</button>
        </div>
        <div class="help-text" data-i18n="blacklistHelp">Blacklisted domains will never be grouped</div>
      </div>
    </section>

    <!--
      AI section is commented out until its interface is reworked (next
      versions). The markup is kept verbatim on purpose: the controller still
      ships the AI code and the stylesheet still styles it, so bringing this
      back means uncommenting the block below and deleting the
      aiSectionPresent early returns in ui/settingsUi.ts.

    <section class="section">
      <button type="button" class="section-toggle ai-toggle">
        <span class="section-toggle__title">
          <span data-i18n="aiSectionTitle">AI</span>
          <span class="ai-experimental" data-i18n="aiExperimentalBadge">Experimental</span>
          <span
            class="ai-help-icon"
            data-tooltip="AI-powered tab grouping suggestions. This feature is experimental. All processing runs locally in your browser — no data is sent to external servers."
            data-i18n-tooltip="aiHelpTooltip"
            tabindex="0"
          >?</span>
        </span>
        <span class="ai-badge" id="aiBadge" data-i18n="aiBadgeOff">Off</span>
        ${accordionArrow}
      </button>
      <div class="section-content ai-content">${checkboxRow("aiEnabledToggle", null, "aiEnable", "Enable AI")}
        <div class="ai-settings reveal reveal--column" id="aiSettings">
          <div class="setting-row toggle-container">
            <span class="setting-row__label" data-i18n="aiModelLabel">Model</span>
            <div class="setting-row__control">
              <select id="aiModelSelect" class="select"></select>
            </div>
          </div>
          <div class="ai-status-row">
            <span class="ai-status-label" data-i18n="aiStatusLabel">Status:</span>
            <span class="ai-status-badge" id="aiStatusBadge" data-i18n="aiStatusIdle">Idle</span>
          </div>
          <div class="ai-progress-bar reveal reveal--block" id="aiProgressBar">
            <div class="ai-progress-fill" id="aiProgressFill"></div>
          </div>
          <button type="button" id="aiLoadButton" class="ai-load-button" data-i18n="aiLoadModel">Load Model</button>
          <div class="ai-webgpu-warning reveal reveal--block" id="aiWebGpuWarning" data-i18n="aiWebGpuUnavailable">
            WebGPU is not available. AI features require a browser with WebGPU support.
          </div>
          <div class="help-text ai-help-text" data-i18n="aiDownloadNote">
            Models run locally in your browser. First load downloads the model (~250MB-900MB).
          </div>
          <div class="ai-suggest-section" id="aiSuggestSection">
            <button type="button" id="aiSuggestButton" class="ai-suggest-button" disabled data-i18n="aiSuggestGroups">Suggest Groups</button>
            <div class="ai-suggest-status" id="aiSuggestStatus"></div>
            <div class="ai-suggestions-container" id="aiSuggestionsContainer"></div>
          </div>
        </div>
      </div>
    </section>
    -->

    <section class="section">
      <button type="button" class="section-toggle advanced-toggle">
        <span class="section-toggle__title" data-i18n="advancedSectionTitle">Advanced</span>
        ${accordionArrow}
      </button>
      <div class="section-content advanced-content">
        <div class="setting-row toggle-container hidden" id="consolidateRow">
          <span class="setting-row__label" id="consolidateLabel">Groups spread across windows</span>
          <div class="setting-row__control">
            <button type="button" class="shortcuts-button" id="consolidateButton" data-i18n="settingConsolidateAction">Review</button>
          </div>
        </div>
        <div class="consolidate-preview hidden" id="consolidatePreview"></div>
        <div class="help-text hidden" id="consolidateHelp" data-i18n="settingConsolidateHelp">
          Merges each group into the window that already holds most of it. This cannot be undone
        </div>
        <div class="setting-row toggle-container" id="shortcutsRow">
          <span class="setting-row__label" data-i18n="settingKeyboardShortcuts">Keyboard shortcuts</span>
          <div class="setting-row__control">
            <button type="button" class="shortcuts-button" id="openShortcutsButton" data-i18n="settingKeyboardShortcutsOpen">Set up</button>
          </div>
        </div>
        <div class="help-text" id="shortcutsHelp" data-i18n="settingKeyboardShortcutsHelp">
          No keys are assigned by default. Choose your own in the browser's shortcut settings
        </div>
${checkboxRow("hideContextMenuToggle", "hideContextMenu", "advancedHideContextMenu", "Hide right-click context menu")}
        <div class="help-text" data-i18n="advancedHideContextMenuHelp">
          When enabled, Smarty Tabs will not add its items to the page right-click menu.
        </div>
      </div>
    </section>
  </main>

  <footer class="footer-container">
    <div>
      <span data-i18n="footerMadeBy">Made by</span>
      <a class="author selectable" href="https://github.com/solo-framework/smarty-tabs" target="_blank" rel="noopener">afi</a>,
      <span data-i18n="footerFor">for</span>
      <span id="browserName">Chrome</span><span id="browserEmoji"></span>
    </div>
    <div class="feedback-link">
      <a
        href="https://github.com/solo-framework/smarty-tabs/issues"
        target="_blank"
        rel="noopener"
        data-i18n="footerFeedback"
      >Feedback &amp; Requests &amp; Support</a>
    </div>
    <div class="version">
      <span data-i18n="footerVersion">Version:</span>
      <span id="versionNumber"></span>
      <a
        class="footer-help-link"
        id="openHelpLink"
        href="help.html"
        target="_blank"
        rel="noopener"
        data-i18n="footerHowToUse"
      >How to use</a>
    </div>
    <div class="setting-row toggle-container footer-language">
      <span class="setting-row__label" data-i18n="settingLanguage">Language</span>
      <div class="setting-row__control">
        <select
          id="languageSelect"
          data-settings-path="userLocale"
          class="select"
          aria-label="Language"
          data-i18n-aria-label="settingLanguage"
        >
          <option value="auto" data-i18n="settingLanguageAuto">Auto (browser default)</option>
          <option value="en">English</option>
          <option value="de">Deutsch</option>
          <option value="es">Español</option>
          <option value="ru">Русский</option>
        </select>
      </div>
    </div>
  </footer>

  <dialog
    class="protected-group-dialog"
    id="protectedGroupDialog"
    aria-labelledby="protectedGroupDialogTitle"
  >
    <form id="protectedGroupForm" class="protected-group-form">
      <h2 id="protectedGroupDialogTitle" data-i18n="protectedGroupDialogTitle">Create protected group</h2>
      <div class="protected-group-field">
        <label for="protectedGroupNameInput" data-i18n="protectedGroupNameLabel">Group name</label>
        <input
          type="text"
          id="protectedGroupNameInput"
          class="text-field"
          maxlength="50"
          autocomplete="off"
          spellcheck="false"
          placeholder="e.g., Work"
          data-i18n-placeholder="protectedGroupNamePlaceholder"
        />
      </div>
      <p class="help-text" data-i18n="protectedGroupNote">A new tab opens in this group. Smarty Tabs will leave it alone.</p>
      <p class="protected-group-error hidden" id="protectedGroupError" role="alert"></p>
      <div class="protected-group-actions">
        <button type="submit" class="button button--primary" id="protectedGroupCreate" disabled data-i18n="protectedGroupCreate">Create</button>
        <button type="button" class="button button--ghost" id="protectedGroupCancel" data-i18n="protectedGroupCancel">Cancel</button>
      </div>
    </form>
  </dialog>
</div>`
}
