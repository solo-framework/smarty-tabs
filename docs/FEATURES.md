# Features

## Pinned Tabs

Pinned tabs are never moved to groups and remain at the beginning of the tab bar.

### Behavior of Pinned Tabs

- **Pinned tab created**: Stays ungrouped
- **Existing tab pinned**: Removed from group, moves to tab bar start
- **Pinned tab unpinned**: Automatically grouped based on URL
- **Pinned tab URL changed**: Stays pinned and ungrouped

### Implementation

```javascript
// In handleTabUpdate
if (tab.pinned) {
  return false // Skip grouping
}

// In background.js - detect unpinning
if (changeInfo.pinned === false) {
  await tabGroupService.handleTabUpdate(tabId)
}
```

## Protected Groups

Auto-grouping never touches a group whose title is on the protected list of its
window. Each window has its own list, and the popup or sidebar shows the list of
the window it belongs to. The list is always explicit — the extension does not
try to work out which groups you made yourself.

- **Adding**: right-click a tab in the group → "Protect group from auto-grouping".
  Or open the popup or sidebar, click **Create protected group**, name it, and a
  new tab opens in that group: it is protected from the start. A name that already
  belongs to a group in the same window, in any case, is refused with a warning.
  You can also assign a shortcut to the **Create protected group** command: the
  popup opens with this form in the window that had focus when you pressed the
  keys; after creating or cancelling, the popup closes.
- **Removing**: removing a protected entry with its cross hands the group
  straight back to auto-grouping in that window. Closing the last tab of the
  last group with a protected name, or ungrouping all its tabs, removes the
  entry from that window's list without rearranging any tabs. An entry stays
  while another group in the same window still carries the same name.
- **Closing a window**: keeps that window's list as a saved snapshot. When the
  window comes back — undo close, session restore, or a new window that holds a
  group with a protected name from the snapshot — the protection returns. The
  snapshot survives browser restarts and is kept until a window with a matching
  protected group appears; each matched name is consumed from it, and unmatched
  names wait for another window. Session managers that create groups first and
  set their titles afterwards are matched when the title arrives.
- **At install**: groups that already existed the first time the extension runs
  are protected automatically in their windows. A group present before the
  extension has ever run cannot have been created by it, so this needs no
  guesswork — it stops a fresh install from dissolving organization you built by
  hand.

Protected groups are skipped by automatic grouping, by the "Group Tabs" button,
and by "Ungroup All". To dissolve one, use the browser's own right-click menu.

Titles are matched with any sort-index prefix stripped, so the "Number groups"
setting doesn't break protection. Renaming a protected group moves the protection
to the new name in the same window; another window has its own list and is not
changed. The browser reports the title on every keystroke while it is being
edited, including a temporary empty value or "System"; those values never
replace the last meaningful name while the group exists, however long the field
stays empty, so the entry keeps the previous name until a usable title is typed
and then follows it. The list is window state: a browser restart or session
manager restore brings the list back for the groups that returned, while entries
without a live group leave the window's list; an unclaimed snapshot keeps its
names for a later restore. Moving a group to another window does not move its
protection; protect it there again. Renames made while the extension is disabled
are not seen — protect the group again from the tab's context menu. Renaming
never rearranges the strip.

## Consolidating Groups Across Windows

When the same group exists in more than one window, Advanced shows a row saying
so. Clicking **Review** lists what would move; clicking again merges each group
into the window that already holds most of it.

The row only appears when something is actually split, and the two-step flow is
deliberate: **this cannot be undone.** Nothing records which window a tab came
from, so there is no way back. The preview is also a quick answer to "where did
my groups end up".

Skipped by design: protected groups, the System group, and
pinned tabs. There is no keyboard shortcut — an unrecoverable action shouldn't
be one keypress away.

## Moving a Tab to Its Group's Window

Right-click a tab and choose "Move tab to its group's window" to send it to the
window where that group already lives. There's a keyboard command for it too,
unassigned like the others.

Nothing happens automatically — grouping never moves tabs between windows on its
own. This is for when you keep windows roughly by topic and a tab lands in the
wrong one.

If several windows hold a group of that name, the largest one wins, which is
usually the main window for that topic. If no other window has it, nothing
happens.

## Waiting Until a Tab Is Viewed

Off by default. When on, a tab opened **in the background from another tab**
stays next to the tab it came from until you switch to it — then it is grouped
as usual.

This exists because filing a tab the instant it appears is what makes it seem
to vanish: you middle-click a search result, look away, and it has already been
moved to a group elsewhere in a long tab strip.

- Tabs opened in the foreground are unaffected — they are active immediately,
  so they group exactly as before.
- Tabs with no opener (address bar, bookmarks, restored sessions) are unaffected.
- "Group Tabs" files everything, including tabs still waiting to be viewed.

The grouping decision itself is unchanged — still purely a function of the URL.
Only its timing moves.

## Keyboard Shortcuts

The extension registers eight commands, plus the browser's built-in "open the
popup":

| Command | Does |
| ------- | ---- |
| Turn auto-grouping on or off | Same as the Auto-Group Mode toggle |
| Group all tabs now | Same as the Group Tabs button |
| Ungroup all tabs | Same as the Ungroup All button |
| Collapse or expand all groups | Same as Collapse All / Expand All |
| Move tab to its group's window | Sends the current tab to the window where its group lives |
| Switch to previous tab | Activates the last active tab in the current window; press again to return |
| New tab in the active group | Opens a new tab inside the group the active tab is in |
| Create protected group | Opens the popup with the protected group form for the focused window |

**Create protected group** captures the window that was focused when the keys
were pressed and opens the popup with the existing form. Creating or cancelling
closes that popup. If the popup was already open, the form opens in it and the
settings screen stays open; if the form is already open, another press does
nothing and keeps the typed name. The sidebar is not involved. The command
relies on the browser's popup-opening API and requires Chrome 127+ or
Firefox 149+; when the browser refuses, the error is logged and no second
interface opens.

**New tab in the active group** reads the active tab every time it runs, so the
target is the group you can see, never a remembered one. The new tab opens on
the browser's new-tab page, becomes active, and follows the "Open new tabs next
to current" setting: directly after the active tab when it is on, at the end of
the group when it is off. A collapsed group opens, so the tab is not hidden. A
pinned tab, or a tab outside any group, names no group to join — the command
then opens a plain new tab. Protected groups and a switched-off auto-grouping do
not stand in the way: this is a manual action, not a sweep. A blank tab that
already sits in a group also stays there with "New tabs in System" on: the
System group collects empty tabs that have no home of their own.

**Switch to previous tab** keeps one previous tab per window for the current
browser session. A closed, moved or replaced tab is ignored: the command simply
does nothing. If the target tab is in a collapsed group, the group opens.

**No keys are assigned.** The manifest suggests none deliberately, so installing
the extension never takes a shortcut you already use, and nothing fires until
you assign keys yourself. Advanced → Keyboard shortcuts — click the row, not
only the "Set up" button — opens the browser's own shortcut settings: the
shortcut view of the Add-ons Manager in Firefox, `chrome://extensions/shortcuts`
in Chrome. That is the only place keys can be bound — extensions cannot assign
them for you.

## URL Patterns

Custom rules support advanced URL pattern matching beyond simple domains.

### Pattern Types

| Pattern | Example | Matches |
| ------- | ------- | ------- |
| Domain Only | `google.com` | `google.com/*` |
| Subdomain Wildcard | `*.google.com` | `docs.google.com/*` |
| Domain + Path | `docs.google.com/forms` | `docs.google.com/forms*` |
| TLD Wildcard | `google.**/forms` | `google.com/forms`, `google.org/forms` |
| Subdomain + TLD | `*.google.**` | `docs.google.com`, `mail.google.co.uk` |
| Path Wildcard | `site.com/**/admin` | `site.com/any/path/admin` |
| Catch-All | `*` | everything no other rule took |
| Query String | `site.com/?ticket=VZ01` | that exact query |
| Query Extraction | `site.com/?ticket={ticket}` | a group per ticket value |
| Page Title | `title:Barely Sociable` | any tab whose title says that |

### Catch-All Rules

A rule whose pattern is a lone `*` is a catch-all: a bucket for tabs nothing else
claimed. It never competes with normal rules — it is consulted only after every
other rule has declined the tab.

- **Rules-only mode**: collects every tab no rule matched.
- **Domain/sub-domain mode**: collects tabs that can't form their own group,
  i.e. domains below the minimum group size.
- Browser/system pages are never collected — they belong to the System group.
- Blacklist rules still win.
- Exclusions work as usual: `*` plus `!github.com` catches everything except GitHub.
- The global minimum group size does not apply to a catch-all group (it defaults
  to 1); set the rule's own minimum if you want one.

### Examples

```txt
github.com/**/issues        -> github.com/owner/repo/issues
*.google.**/forms           -> docs.google.com/forms
console.cloud.google.com/** -> any path on console.cloud.google.com
```

### Rule Priority

When two rules match the same tab, the one with the higher `priority` wins.
Rules default to priority `1`, and rules that tie keep creation order — so the
older rule wins, as before.

Two caveats:

- An exact pattern still beats an implied one regardless of priority:
  `www.example.com` wins over `example.com` matching `www.example.com` by
  auto-subdomain, even if the latter has a higher priority.
- Priority has no UI yet. Set it the same way as `minimumTabs`: export your
  rules, edit the JSON, re-import.

### Query Strings

A pattern that contains `?` is matched against the query string as well as the
host and path, so tabs on one domain can be split by a parameter:

```txt
domain.cz/?ticket={ticket}          -> a group per ticket value
domain.cz/?ticket=VZ01              -> only that ticket
/.*domain\.cz.*ticket=([a-z0-9-]+)/ -> same, via regex; the capture names the group
```

With `{variable}` or a regex capture, the captured value becomes the group
title — so `?ticket=VZ01` and `?ticket=VZ02` land in separate groups.

The query is only consulted after host and path have failed to match, so
patterns written before this existed behave exactly as they did.

A query written straight after the host needs no path in between:

```txt
youtube.com?ab_channel=BarelySociable
```

reads as "anywhere on this host", which is why the parameter can sit anywhere
in the query. Written with a path — `youtube.com/watch?ab_channel=...` — the
parameter has to be the first one, so put a `*` before it if it might not be:
`youtube.com/watch?*ab_channel=...`.

### Hash Routes

Single-page apps often put the real route after a `#`. A pattern containing `#`
is matched against the fragment too, so those routes can be split apart:

```txt
apps.example.com/directory/#/admin/*     -> one group
apps.example.com/directory/#/analytics/* -> another
app.io/directory/#/{section}             -> a group per section
```

Write the `#` as-is — no escaping. Like the query, the fragment is only
consulted after host and path have failed to match.

### Page Titles

A pattern prefixed with `title:` is matched against the tab's title instead of
its URL. Useful when the page's address says nothing about what it is:

```txt
title:Barely Sociable      -> any tab with that text in its title
title:*- Figma             -> every Figma document
!title:*Private*           -> as an exclusion, like any other pattern
```

- The text has to appear somewhere in the title; `*` stands for any run of
  characters. Everything else, braces included, is literal.
- Matching ignores case, and the group is named after the rule.
- Titles arrive after the URL and change again on client-side navigation, so a
  tab is re-filed whenever its title changes — but only while some enabled rule
  actually matches on titles.
- There is no `{variable}` capture here: a title is prose, so
  `title:{channel} - YouTube` has no single right answer on
  `Video - Channel - YouTube`. Extraction stays on the URL side, where the
  structure makes it unambiguous.

### Limitations

- Single `**` per domain or path component
- Case-insensitive matching
- Protocol agnostic (works with http/https)
- An extraction pattern may hold at most 4 wildcards and `{variables}`
  combined. Matching them is exponential in that count, and a rules file you
  imported from someone else is not something to run unbounded work for.
- A regex pattern that backtracks catastrophically (`/(a+)+$/` and friends) is
  rejected when the rule is saved or imported. One that gets past the check and
  turns out slow anyway is skipped from then on, and says so in the console.

## Export/Import Rules

### Export

1. Open popup -> Custom Rules -> Export
2. Downloads `smarty-tabs-rules-YYYY-MM-DD.json`

### Import

1. Open popup -> Custom Rules -> Import
2. Select JSON file
3. Choose Replace (all existing rules deleted) or Merge (add alongside existing)

### File Format

```json
{
  "version": "1.0",
  "exportDate": "2025-06-15T12:00:00.000Z",
  "rules": {
    "rule-id": {
      "id": "rule-id",
      "name": "Rule Name",
      "domains": ["example.com", "*.subdomain.com"],
      "color": "blue",
      "enabled": true,
      "minimumTabs": 1,
      "priority": 1
    }
  },
  "totalRules": 1
}
```

### Validation

- Rule name: 1-50 characters
- At least one domain, max 20 per rule
- Valid domain format (supports wildcards)
- Valid color value

## Colors & UI

### Settings Screen

One screen in two frames: the popup and the Chrome side panel / Firefox sidebar
render the same markup from `ui/settingsView.ts`. Settings are grouped by what
they change — **Grouping**, **New tabs**, **Tab groups** — with **Custom
Rules** and **Blacklist** on screen from the first paint. **AI** and
**Advanced** fold away. The language picker and the version sit in the footer.

The theme follows the browser: `color-scheme: light dark`, and every colour in
`ui/styles/tokens.css` is resolved with `light-dark()`. There is no theme
switch, because there is nothing the extension would know that the OS does not.

### Interface Language

The extension ships four catalogs: English, German, Spanish and Russian.
Choosing one overrides the browser's UI language for the extension's own pages;
"Auto" follows the browser. Right-to-left layouts are not supported — see
[ADR 0003](adr/0003-four-ui-locales.md).

### Persistent Color Mapping

Group colors are saved persistently and restored after browser restarts.

- Colors saved when groups created or randomized
- Custom rule colors protected during "Generate New Colors"
- Automatic restoration on extension startup

### Collapse/Expand

Two stateless buttons for predictable behavior:

- **Collapse All**: Collapses all groups
- **Expand All**: Expands all groups
- **Firefox**: Respects active tab constraint (active tab's group stays expanded)

The **Collapse or expand all groups** keyboard command toggles between the two:
it collapses every group except the one with the active tab, and when the rest
are already collapsed it expands all of them. The active group is never
collapsed.

## Minimum Tabs Threshold

Groups only created when minimum tab count is met.

### Configuration

- **Global Setting**: Default minimum for all domains
- **Per-Rule Setting**: Override global for specific rules

### Behavior of Threshold

- Below threshold: tabs remain ungrouped
- Meets threshold: group created with all matching tabs
- Falls below threshold: group disbanded, tabs ungrouped
- Only groups the extension itself would have created are disbanded. A group
  another extension or the browser's own "new group" made — anything whose
  title is not `System`, a rule's name, or a title the extension has produced
  before — is left alone, however few tabs it holds

## Focus Mode (Auto-Collapse)

Focus Mode is the documentation name for auto-collapse: it automatically
collapses inactive tab groups when switching tabs, keeping only the active
tab's group expanded. The interface calls it "Collapse inactive groups" — the
behaviour is easier to read than the brand.

### How It Works

1. **Tab Switch Detection**: Listens to `tabs.onActivated` events
2. **Active Group Identification**: Queries browser for fresh active tab state
3. **Collapse Others**: Collapses all groups except the active tab's group
4. **Expand Active**: Expands the active group if it was collapsed

### Settings

- **Toggle**: Enable/disable via popup settings
- **Collapse Delay**: Configurable delay before collapsing (default: 0, meaning collapse at once; up to 5000 ms)

### Behavior

- Only triggers on actual tab switches (event-driven, not polling)
- Respects user intent: manually expanded groups won't auto-collapse until you switch tabs
- Active tab's group always stays expanded
- Ungrouped tabs: all groups collapse when switching to an ungrouped tab

### Reliability Mechanism

Chrome's tab API can throw "Tabs cannot be edited right now" during tab transitions. The feature uses **exponential backoff** to handle this:

| Attempt | Delay  | Cumulative |
| ------- | ------ | ---------- |
| 0       | 0ms    | 0ms        |
| 1       | 25ms   | 25ms       |
| 2       | 50ms   | 75ms       |
| 3       | 100ms  | 175ms      |
| 4       | 200ms  | 375ms      |
| 5       | 400ms  | 775ms      |

This provides ~95% reliability by extending the retry window to ~775ms while keeping fast success on quick machines.

## AI Features (On-Device via WebLLM)

> **Not in the interface yet.** The AI section was removed from the settings
> screen and AI Assist from the rule editor so the interface can be reworked;
> the services, the message contract and the styles are unchanged. See
> [UI-02 — вернуть раздел AI после доработки](https://github.com/solo-framework/smarty-tabs-tasks/issues/36).

All AI features run entirely on-device using [WebLLM](https://github.com/mlc-ai/web-llm) with WebGPU acceleration. No tab data leaves the browser.

### Architecture

- **AiService** (`services/ai/AiService.ts`): Orchestrator managing model lifecycle (load/unload), settings persistence, and provider delegation
- **WebLlmProvider** (`services/ai/WebLlmProvider.ts`): WebLLM backend using dynamic `import()` (never loaded until user triggers it)
- **AiResponseParser** (`utils/AiResponseParser.ts`): Robust JSON extraction with multiple fallback strategies
- **PromptTemplates** (`utils/PromptTemplates.ts`): Engineered prompts for suggestion and rule generation

### Available Models

| Model | Size | VRAM | Notes |
|-------|------|------|-------|
| Qwen2.5 3B (Recommended) | 1750 MB | 2505 MB | Best quality for tab grouping |
| Llama 3.2 3B | 1820 MB | 2264 MB | Good alternative |
| Phi-3.5 Mini 3.8B | 2150 MB | 3672 MB | Largest, most capable |

### Tab Group Suggestions

1. User clicks "Suggest Groups" in popup/sidebar
2. Background queries current window tabs (filters pinned, extension, and system URLs; caps at 50)
3. Prompt instructs model to group by **topic** (not domain) with descriptive category names
4. Model returns `{"groups": [{ groupName, tabIndices, color }]}` (JSON mode enforced)
5. Parser validates, maps indices to tab IDs, deduplicates, and normalizes colors
6. UI renders suggestion cards with "Apply" and "Create Rule" buttons

### Suggestion Caching

Suggestions persist in `browser.storage.local` so they survive popup reopens:

- After `suggestGroups`: cache saved with `appliedIndices: []`
- After `applySuggestion`: the applied suggestion's index is added to `appliedIndices`
- On popup reopen: cached suggestions render with applied ones marked "Applied!" and disabled
- Cache expires after 30 minutes
- "Dismiss" button clears cache; clicking "Suggest Groups" overwrites with fresh results

### AI Rule Generation

1. User describes a rule in natural language (e.g., "Group social media sites")
2. Background sends description + existing domains to model
3. Model returns `{ name, domains[], color }`
4. Parser validates domains and color, returns structured rule for the rules modal

### Response Parsing Strategy

The AI response parser uses multiple extraction strategies for robustness:

1. Direct JSON parse (for clean `json_object` mode output)
2. `{"groups": [...]}` wrapper extraction
3. Markdown code fence extraction
4. Brace/bracket block extraction from surrounding text
5. JSONL (one object per line) concatenation

Each suggestion is individually validated:
- Group name truncated to 30 chars
- Tab indices validated against actual tab list
- Invalid colors normalized to `blue`
- Tabs deduplicated across groups (first-wins)

### Model State Management

- Model state is **ephemeral** (service workers restart); settings are persisted to storage
- UI polls `getAiModelStatus` every 500ms during loading to show progress
- Background fires-and-forgets `loadModel()` (never awaits it in message handler)
- WebGPU capability checked before enabling the load button
