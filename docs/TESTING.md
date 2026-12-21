# Testing Guide

## Running Tests

Unit tests run in Docker on Node, because Bun's own test runner does not apply
`vi.mock` and the tests then hit the real modules:

```bash
./scripts/docker-test.sh                                      # all unit tests
./scripts/docker-test.sh tests/CloseFocus.test.ts             # one file
./scripts/docker-test.sh tests/CloseFocus.test.ts -t "ATG-04-T1"   # one test
./scripts/docker-test.sh --coverage                           # coverage report
```

The container command behind the script:

```bash
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD":/app -w /app node:22-bookworm-slim \
  node node_modules/vitest/vitest.mjs run
```

End-to-end tests need Playwright and a display, so they run outside Docker:

```bash
bun run test:e2e   # E2E tests (Playwright)
```

## E2E Test Structure

```tree
tests/e2e/
├── extension.spec.ts       # UI tests
├── tab-grouping.spec.ts    # Domain grouping
├── auto-grouping.spec.ts   # Auto-group toggle
├── custom-rules.spec.ts    # Custom rules
├── group-operations.spec.ts # Collapse/expand
├── minimum-tabs.spec.ts    # Threshold tests (skipped)
└── helpers/
    └── extension-helpers.ts
```

## Test Suites

### Tab Grouping by Domain

- Groups tabs from same domain into one group
- Separates tabs from different domains
- Handles ccSLD correctly (bbc.co.uk -> "bbc")
- Does not group pinned tabs
- Handles subdomain mode

### Auto-Grouping Toggle

- Groups tabs automatically when enabled
- Does not group when disabled
- Manual group works when disabled
- Ungroup all removes all groups

### Test Suites - Custom Rules

- Rule groups matching tabs under rule name
- Rule takes priority over domain grouping
- Disabled rule does not apply
- Delete rule regroups tabs by domain

### Group Operations

- Collapse all groups
- Expand all groups
- Toggle collapse state

### Auto-Collapse / Focus Mode

- Collapses other groups when switching tabs
- Expands active tab's group if collapsed
- Handles ungrouped active tabs (collapses all)
- Skips already collapsed groups
- Exponential backoff retry on transient errors

## Manual Testing Checklist

### Basic Grouping

- [ ] New tab to `chatgpt.com` creates "ChatGPT" group
- [ ] New tab to `github.com` creates "GitHub" group
- [ ] Tab URL change moves tab to correct group
- [ ] Multiple same-domain tabs share one group

### Subdomain Mode

- [ ] Enabled: `mail.google.com` and `drive.google.com` create separate groups
- [ ] Disabled: Both grouped under "Google"

### Manual Testing - Custom Rules

- [ ] Rule domain groups under rule name (not domain)
- [ ] Rule color applied to group
- [ ] Edit rule updates existing groups
- [ ] Delete rule regroups by domain

### URL Patterns

- [ ] `docs.google.com/forms` matches `docs.google.com/forms/create`
- [ ] `google.**/forms` matches `google.com/forms` and `google.org/forms`
- [ ] `chrome.google.com/**/devconsole` matches variable paths

### Pinned Tabs

- [ ] Pinned tabs never grouped
- [ ] Unpinning triggers grouping
- [ ] URL change in pinned tab keeps it ungrouped

### Protected Groups

- [ ] Right-click a tab in a group → "Protect group from auto-grouping": the
      name appears in the list of that tab's window
- [ ] With auto-grouping on, a tab in that group keeps its place after
      navigating
- [ ] A group with the same name in another window is not protected there; the
      second window keeps its own list and its own protection
- [ ] Closing the last tab of a protected group removes its chip from that
      window without moving other tabs; a same-name group left in the same window
      keeps the chip
- [ ] Ungrouping all tabs of a protected group (browser context menu) removes
      its chip; "Ungroup all" in the extension leaves the group protected
- [ ] Clicking the chip's cross removes it from this window only and refiles
      tabs in this window; closing the group does not refile anything
- [ ] Closing a window keeps its list as a snapshot; reopening it with the
      protected group (undo close or session restore) brings the chip back
- [ ] A new window that holds a group with a protected name from a closed
      window's snapshot gets that protection; the snapshot is consumed name by
      name, so another name from it can return in another window later
- [ ] After restarting the browser without restoring a closed window, its
      snapshot survives; restoring that session later with a session manager
      (groups may be created before their titles are set) brings the protection
      back. A restored window gets its protected list back for the groups that
      returned, and entries without a live group are gone from that window
- [ ] Moving a protected group to another window removes the entry from the old
      window when no group with that name remains there, and does not protect it
      in the new window
- [ ] Rename the group in the strip: the entry follows the new name in the same
      window; a same-name window in another window is unchanged
- [ ] Clear the old name, leave the field empty for more than a couple of
      seconds, then type a new one (for example from English to Russian): the
      entry keeps the old name while empty and follows the final title, and
      renaming it back keeps it protected
- [ ] Rename it while another group in the same window has the old name: both
      names stay in the list
- [ ] Rename it changing only the case: the entry shows the new spelling
- [ ] Leave it empty or name it "System", then rename it to a normal name: the
      entry keeps its old name until then and follows the new one
- [ ] With "Number groups" on, a renamed group does not gain or lose an entry
- [ ] Renaming never reorders tabs or groups
- [ ] With the extension disabled, rename a group: the list keeps the old name
      (known limitation), and protecting the group again fixes it
- [ ] After updating from an older version, old protected entries are split
      between the windows that have those groups; entries without a live group
      are gone

### Manual Testing - Auto-Grouping Toggle

- [ ] Disabled: new tabs ungrouped
- [ ] Re-enabled: new tabs grouped again
- [ ] Manual "Group Tabs" works when disabled

### Collapse/Expand

- [ ] "Collapse All" collapses all groups
- [ ] "Expand All" expands all groups
- [ ] Firefox: active tab's group stays expanded
- [ ] Shortcut "Collapse or expand all groups": first press collapses every
      group except the active one, second press expands all of them

### Keyboard Shortcuts

- [ ] Assign a key to "Switch to previous tab" in the browser's shortcut settings
- [ ] "Switch to previous tab": after switching from tab A to tab B, the command
      returns to A
- [ ] Pressing it again returns to B
- [ ] With no previous tab, the command does nothing
- [ ] Closing the previous tab, then pressing the command, does nothing
- [ ] Switching to a tab in a collapsed group opens the group
- [ ] Assign a key to "New tab in the active group"
- [ ] With the active tab in a group: the command opens a new tab inside that
      group, and the new tab is the active one
- [ ] With the active tab outside any group: the command opens a plain new tab
- [ ] The new tab lands directly after the active one with "Open new tabs next
      to current" on, and at the end of the group with it off
- [ ] A collapsed group opens, so the new tab is visible
- [ ] The command still groups with auto-grouping switched off and with the
      group on the protected list
- [ ] With "New tabs in System" on, the new tab stays in the active group and is
      not pulled into System
- [ ] Assign a key to "Create protected group"
- [ ] Pressing it opens the popup with the "Create protected group" form for the
      focused window; Create creates the protected group and closes the popup,
      Cancel and Escape close the popup without creating anything
- [ ] With two windows open, the group is created in the window that was focused
      when the shortcut was pressed
- [ ] With the popup already open, pressing the shortcut opens the form in it;
      after Create or Cancel the settings screen stays open
- [ ] With the form already open, pressing the shortcut again keeps the typed
      name and does not reset the form

### Focus Mode (Auto-Collapse)

- [ ] Enable Focus Mode in settings
- [ ] Switch tabs: other groups collapse, active group expands
- [ ] Switch to ungrouped tab: all groups collapse
- [ ] Manually expand a group: stays expanded until tab switch
- [ ] Rapid tab switching: groups collapse reliably (~95%)
- [ ] Disable Focus Mode: groups stay as-is when switching

### Edge Cases

- [ ] `about:blank`, `chrome://` URLs ignored
- [ ] Extension stable with 10+ rapid tab creations
- [ ] Multiple windows maintain separate groups

### Persistence

- [ ] Settings survive browser restart
- [ ] Groups restored after restart
- [ ] Colors persist across sessions

## Test Environment Setup

1. Install extension in dev mode
2. Open developer console (F12)
3. Clear existing tab groups
4. Reset settings to defaults

### AI Features

- [ ] Enable AI in popup -> AI Features section appears
- [ ] Select model -> model appears in dropdown
- [ ] Load model -> progress bar fills, status shows "Ready"
- [ ] "Suggest Groups" -> suggestions appear with group names and tab lists
- [ ] Apply a suggestion -> tab group created in browser
- [ ] Reopen popup after apply -> cached suggestions shown, applied one marked "Applied!"
- [ ] Apply remaining suggestions one by one
- [ ] "Dismiss" clears suggestions
- [ ] "Suggest Groups" again -> fresh suggestions replace old cache
- [ ] Unload model -> status returns to "Idle"
- [ ] Disable AI -> AI section hidden

### AI Edge Cases

- [ ] Suggest with 0 eligible tabs shows error
- [ ] Suggest with pinned-only tabs shows "No eligible tabs"
- [ ] Close tabs after suggest, apply -> stale tabs handled gracefully
- [ ] Service worker restart -> model unloaded, settings preserved
- [ ] No WebGPU -> warning shown, load button disabled

## Unit Test Suites

### AI Tests

Located in `tests/`:

- **`AiService.test.ts`** - Service orchestration, model lifecycle, settings persistence
- **`WebLlmProvider.test.ts`** - Model loading, completion, response_format passthrough
- **`AiResponseParser.test.ts`** - JSON extraction strategies, suggestion parsing, rule parsing, edge cases
- **`PromptTemplates.test.ts`** - Prompt structure, few-shot examples, tab formatting
- **`WebGpuUtils.test.ts`** - WebGPU capability detection

## Common Issues

- Tabs not grouped when expected
- Duplicate groups created
- Settings not persisting
- Console errors during operations
- AI model fails to load: check WebGPU availability and VRAM
- AI suggestions empty: check browser console for parse errors
