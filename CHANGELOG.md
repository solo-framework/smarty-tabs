# Changelog

All notable changes to Smarty Tabs are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Releases before 3.5.2 predate this file; see the
[commit history](https://github.com/nitzanpap/auto-tab-groups/commits/master)
for those.

## [Unreleased]

### Added

- The "Create protected group" keyboard command opens the popup with the
  protected group form for the window that was focused when the shortcut was
  pressed. After creating or cancelling, the popup closes. It is unassigned by
  default, like the other commands. The extension now requires Firefox 149+ and
  Chrome 127+, where the browser lets a command open the extension popup.
- The "New tab in the active group" keyboard command opens a new tab inside the
  group the active tab is in, and a plain new tab when the active tab has no
  group. It is unassigned by default, like the other commands.

### Changed

- The AI section is hidden from the interface until it is reworked in a later
  version. The markup stays in `ui/settingsView.ts` inside an HTML comment, and
  the controller and stylesheet keep their AI code and rules, so bringing it
  back is uncommenting the block and dropping the `aiSectionPresent` guards.
  The rule editor loses its AI Assist block the same way.
- The rule row's "add tab" hint now reads "Add current tab to this rule" instead
  of "Add Tab to Existing Rule".
- The settings screen is built from design tokens with an automatic dark theme,
  and the popup and sidebar now render the same markup from one template
  (`ui/settingsView.ts`) instead of two HTML files kept in step by hand.
  Fifteen settings are grouped into "Grouping", "New tabs" and "Tab groups";
  rules and the blacklist are on screen from the first paint, while AI and
  Advanced fold away. The language picker moved to the footer.
- Interface labels follow one case and one voice across four languages:
  for example "Auto-Group Mode" is now "Group tabs automatically", and the two
  surfaces no longer use different words for the same group-by mode.
- A group left alone by auto-grouping is now called a **protected group** in
  the interface, help page and documentation, matching the code. The context menu says "Protect group from auto-grouping"
  and the button says "Create protected group". The old wording called it an
  excluded group.
- Protected groups now belong to a window: each window has its own list, the
  settings screen shows the current window's list, and the settings module no
  longer owns the list. Closing the last group with a protected name in a
  window (last tab closed or tabs ungrouped) removes its entry from that window;
  closing a window keeps its list as a snapshot and returns the protection when
  the window comes back with a matching group; the snapshot survives browser
  restarts and is consumed name by name until claimed, including sessions
  restored later by session managers. Matching also runs when a group title
  arrives after creation. Moving a group to another window does not move its
  protection. The old global list is split between windows with live groups
  once on update. See `docs/adr/0004-protected-group-belongs-to-window.md`.

### Removed

- The Arabic, Hebrew, Hindi and Chinese catalogs, together with right-to-left
  layout support. The extension ships English, German, Spanish and Russian;
  a stored language that no longer exists falls back to the browser's.
  See `docs/adr/0003-four-ui-locales.md`.

### Fixed

- Renaming a protected group no longer ends its protection: the entry follows
  the group to its new name, and the old name stays while another window still
  has a group carrying it. While a group's name is being typed, including
  clearing the field — for any length of time — or passing through "System",
  the entry keeps the previous name until a usable title is typed, so renaming
  between languages no longer drops the protected group.
- The "Feedback & Requests & Support" link in the popup and the sidebar pointed
  at `https://` and opened nothing; it now goes to the repository's issue
  tracker.
- The sidebar no longer scrolls horizontally in a narrow panel: the screen
  adapts to the width it is given instead of demanding 440 px.
- The collapse-delay help text claimed the delay starts at 100 ms while the
  field accepts 0, and the minimum-tabs field shipped with a stale `1` while
  the default is 2.

## [1.0.0]

Smarty Tabs starts here. The code is a continuation of Auto Tab Groups 3.15.5,
renamed and moved to its own repository and its own add-on identifier.

### Changed

- The extension is called Smarty Tabs in the browser UI, in all eight locales.
- The Firefox add-on identifier is `{ec50db30-eb0e-499d-8c93-012e6e0d938f}`.
  Settings and rules do not carry over from Auto Tab Groups, and both add-ons
  must not be enabled at the same time.
- Package, repository, author and version metadata follow the new project.
- Version numbering restarts at 1.0.0.

### Added

- The "Switch to previous tab" keyboard command returns to the last active tab
  in the current window and toggles back on the next press. It is unassigned by
  default, like the other commands.
- `scripts/docker-install.sh` and `scripts/docker-build.sh` — dependencies and
  builds run in Docker, nothing is installed on the host.
- `scripts/sign-unlisted.sh` — signs the Firefox build through AMO on the
  unlisted channel; signing is not publishing.
- `docs/INSTALL-FROM-FILE.md` — how to build, sign and install from a file.

### Fixed

- Advanced → Keyboard shortcuts now opens the actual shortcut settings — the
  shortcut view of the Add-ons Manager in Firefox, `chrome://extensions/shortcuts`
  in Chrome. Before, Firefox opened the add-ons list, which has no key inputs,
  and clicking the row's label did nothing because only the small button had a
  handler.
- The “Collapse or expand all groups” shortcut now expands the groups on the
  second press. It used to collapse them again: the toggle direction counted the
  active tab's group, which the command deliberately leaves expanded, so every
  later press chose “collapse” once more.

## [3.15.5]

### Fixed

- A tab could blink in and out of its group indefinitely when another extension or
  browser feature kept moving it out, because the extension put it back every time.
  A tab is now put back at most 3 times a minute, then left where it was moved
  until things settle ([#110], refs [#109]).

## [3.15.4]

### Fixed

- Empty rule imports now clear existing rules when Replace mode is selected ([#104]).
- Rule deletion uses an in-page confirmation so it works when browser confirmation
  dialogs are suppressed ([#104]).

## [3.15.3]

### Fixed

- A tab group color picked by hand reverted on its own, seemingly when another
  group was opened. The color mapping a group is rebuilt from was only ever
  written by the extension, so a manual color was never recorded and the next
  rebuild — a group dropping below its minimum-tabs threshold and coming back,
  or the startup color restore — repainted it with the extension's old choice.
  A manual recolor is recorded now. The startup restore also skipped every
  group while tab sorting was on, because it looked up the title with its sort
  index still attached ([#103]).

## [3.15.2]

### Fixed

- `*.google.**` — any subdomain, any TLD — matched no host at all, though the
  docs have always shown it. The halves around a `**` were compared literally,
  so a `*` in them could only ever match a literal `*` in the host. They are
  globs now, like every other part of a pattern ([#98]).

## [3.15.1]

### Security

- Rule patterns could hang the extension. Every pattern type compiled to a
  regex that backtracks exponentially, so a pattern like `*a*a*a…b` with twenty
  wildcards took over a minute in a single match — with the service worker
  blocked for all of it, on every tab update, for every rule. Rules import from
  a JSON file, so a shared rules pack could do this to whoever imported it.
  Wildcard, path and title patterns are now scanned instead of compiled and
  cost the same whoever wrote them; extraction patterns are capped at 4
  wildcards and variables; a regex that backtracks catastrophically is refused
  when the rule is saved or imported, and one that slips through is skipped
  after its first slow run ([#98]).

## [3.15.0]

### Added

- Rules can match the page title. A pattern prefixed with `title:` —
  `title:Barely Sociable`, `title:*- Figma` — is matched against the tab's
  title instead of its URL, for pages whose address says nothing about what
  they are. Works as an exclusion too, and tabs are re-filed when a title
  changes ([#98]).

### Fixed

- A query written straight after the host (`youtube.com?ab_channel=Name`) was
  rejected as an invalid pattern: the host half swallowed the query and then
  refused it for containing `?` and `=`. It now reads as "anywhere on this
  host", so the parameter can sit anywhere in the query ([#98]).
- A `{variable}` in a query string captured everything after it, so a rule on
  `?ab_channel={channel}` named its group `Name&v=abc123` whenever the
  parameter was not the last one. A capture now stops at the next parameter
  ([#98]).
- Extraction patterns ignored the auto-subdomain pass that wildcard patterns
  get, so `youtube.com/watch?*v={id}` matched nothing on `www.youtube.com`
  while the same rule without `{id}` matched. Both behave the same way now
  ([#98]).

## [3.14.1]

### Fixed

- The minimum-tabs threshold took apart tab groups belonging to other
  extensions. Every tab close swept all groups in the window, and a group
  another extension created and kept below the minimum was ungrouped out from
  under it; the same happened per tab when a tab in such a group navigated.
  Extensions that name their groups per session could not be protected by
  title, so the threshold now only disbands groups Smarty Tabs would have
  created itself, and no longer disbands protected ones ([#96], [#95]).

## [3.14.0]

### Added

- Merge groups that are split across windows. When the same group exists in
  several windows, Advanced offers to consolidate them into the window already
  holding most of each one. It shows exactly what will move before doing it,
  because the move cannot be undone. Groups excluded from auto-grouping, the
  System group and pinned tabs are left alone ([#94], follows [#68]).

## [3.13.1]

### Fixed

- Rules could not address anything after a `#`, so single-page apps that route
  through the fragment — `apps.example.com/directory/#/admin/` and
  `.../#/analytics/` — all collapsed into one group. A pattern containing `#` is
  now matched against the fragment as well ([#93], closes [#92]).

### Changed

- Rules import from the sidebar now opens the same dedicated page the popup
  uses, instead of an inline file picker.

## [3.13.0]

### Added

- "Move tab to its group's window", from the right-click menu or an (unassigned)
  keyboard shortcut. Sends a tab to the window where its group already lives,
  for people who keep windows roughly by topic. Grouping still never moves tabs
  between windows on its own ([#90], closes [#68]).

## [3.12.0]

### Added

- Optional "wait until I view a new tab before grouping it". Off by default.
  When on, a tab opened in the background from another tab stays next to the
  tab it came from until you switch to it, instead of being filed away before
  you have seen it. Foreground tabs, tabs with no opener, and the "Group Tabs"
  button are unaffected ([#89], addresses [#68] / [#88]).

## [3.11.0]

### Added

- Rules can match query strings. A pattern containing `?` is matched against
  the query as well as the host and path, so tabs on one domain can be split by
  a parameter — `domain.cz/?ticket={ticket}` puts each ticket in its own group,
  and a regex capture does the same. Patterns written before this behave
  exactly as they did ([#87], closes [#27]).

## [3.10.0]

### Added

- Keyboard shortcuts for turning auto-grouping on or off, grouping all tabs,
  ungrouping all tabs, and collapsing or expanding every group. No keys are
  assigned by default — installing takes none of your existing shortcuts, and
  nothing fires until you assign keys in the browser's own shortcut settings.
  Advanced → Keyboard shortcuts opens that page ([#86], closes [#25]).

## [3.9.1]

### Fixed

- The first-run setup could fire long after install. Storage stays empty until
  you change a setting, and the browser shuts down idle service workers — so a
  later restart looked like a fresh install and excluded whatever groups existed
  by then, including ones the extension had created itself. Auto-grouping then
  silently stopped managing them ([#84]).

## [3.9.0]

### Added

- Groups can be excluded from auto-grouping. Right-click a tab to exclude its
  group; the popup and sidebar list every exclusion and let you remove one.
  Groups that already exist when the extension is first installed are excluded
  automatically, so installing no longer dissolves organization you built by
  hand ([#82], closes [#23]).

## [3.8.1]

### Fixed

- The rule editor always showed "Create Custom Rule", even when adding a
  blacklist rule, editing a rule, or creating one from a group. The translation
  pass overwrote the title that mode setup had already applied ([#81]).

## [3.8.0]

### Added

- Rule priority and per-rule minimum tabs are editable in the rule editor.
  Both fields existed and were honoured, but could only be set by exporting
  rules, editing the JSON and re-importing ([#80]).

### Fixed

- Clearing a per-rule minimum had no effect — the previous value was kept.

## [3.7.1]

### Fixed

- Rule priority is honoured when matching tabs. It was documented as
  "higher = more priority" and validated on import, but never read: overlapping
  rules resolved by creation order instead. Rules that share a priority keep
  their existing order, so nothing changes unless you set one ([#79],
  closes [#78]).

## [3.7.0]

### Added

- Catch-all rules. A rule whose pattern is a lone `*` collects tabs nothing else
  claimed — every unmatched tab in rules-only mode, or tabs that can't form
  their own group in domain mode. Browser pages and blacklisted tabs are never
  collected ([#77], closes [#29]).

## [3.6.0]

### Added

- Opt-in setting to remove the "System" group. Off by default; turning it on
  keeps browser pages and new empty tabs ungrouped and dissolves any existing
  System group ([#76], closes [#31]).

### Fixed

- Dissolving the System group only affected the current window, and missed
  groups carrying a sort-index prefix.

## [3.5.2]

### Fixed

- Tab groups for internationalized domains showed punycode — `Xn--mnchen-3ya`
  instead of `München` ([#75], closes [#74]).

[unreleased]: https://github.com/nitzanpap/auto-tab-groups/compare/v3.15.5...HEAD
[3.15.5]: https://github.com/nitzanpap/auto-tab-groups/releases/tag/v3.15.5
[3.15.4]: https://github.com/nitzanpap/auto-tab-groups/releases/tag/v3.15.4
[3.15.3]: https://github.com/nitzanpap/auto-tab-groups/releases/tag/v3.15.3
[3.15.2]: https://github.com/nitzanpap/auto-tab-groups/releases/tag/v3.15.2
[3.15.1]: https://github.com/nitzanpap/auto-tab-groups/releases/tag/v3.15.1
[3.15.0]: https://github.com/nitzanpap/auto-tab-groups/releases/tag/v3.15.0
[3.14.1]: https://github.com/nitzanpap/auto-tab-groups/releases/tag/v3.14.1
[3.14.0]: https://github.com/nitzanpap/auto-tab-groups/releases/tag/v3.14.0
[3.13.1]: https://github.com/nitzanpap/auto-tab-groups/releases/tag/v3.13.1
[3.13.0]: https://github.com/nitzanpap/auto-tab-groups/releases/tag/v3.13.0
[3.12.0]: https://github.com/nitzanpap/auto-tab-groups/releases/tag/v3.12.0
[3.11.0]: https://github.com/nitzanpap/auto-tab-groups/releases/tag/v3.11.0
[3.10.0]: https://github.com/nitzanpap/auto-tab-groups/releases/tag/v3.10.0
[3.9.1]: https://github.com/nitzanpap/auto-tab-groups/releases/tag/v3.9.1
[3.9.0]: https://github.com/nitzanpap/auto-tab-groups/releases/tag/v3.9.0
[3.8.1]: https://github.com/nitzanpap/auto-tab-groups/releases/tag/v3.8.1
[3.8.0]: https://github.com/nitzanpap/auto-tab-groups/releases/tag/v3.8.0
[3.7.1]: https://github.com/nitzanpap/auto-tab-groups/releases/tag/v3.7.1
[3.7.0]: https://github.com/nitzanpap/auto-tab-groups/releases/tag/v3.7.0
[3.6.0]: https://github.com/nitzanpap/auto-tab-groups/releases/tag/v3.6.0
[3.5.2]: https://github.com/nitzanpap/auto-tab-groups/releases/tag/v3.5.2
[#23]: https://github.com/nitzanpap/auto-tab-groups/issues/23
[#25]: https://github.com/nitzanpap/auto-tab-groups/issues/25
[#27]: https://github.com/nitzanpap/auto-tab-groups/issues/27
[#68]: https://github.com/nitzanpap/auto-tab-groups/issues/68
[#88]: https://github.com/nitzanpap/auto-tab-groups/issues/88
[#29]: https://github.com/nitzanpap/auto-tab-groups/issues/29
[#31]: https://github.com/nitzanpap/auto-tab-groups/issues/31
[#74]: https://github.com/nitzanpap/auto-tab-groups/issues/74
[#75]: https://github.com/nitzanpap/auto-tab-groups/pull/75
[#76]: https://github.com/nitzanpap/auto-tab-groups/pull/76
[#77]: https://github.com/nitzanpap/auto-tab-groups/pull/77
[#78]: https://github.com/nitzanpap/auto-tab-groups/issues/78
[#79]: https://github.com/nitzanpap/auto-tab-groups/pull/79
[#80]: https://github.com/nitzanpap/auto-tab-groups/pull/80
[#81]: https://github.com/nitzanpap/auto-tab-groups/pull/81
[#82]: https://github.com/nitzanpap/auto-tab-groups/pull/82
[#84]: https://github.com/nitzanpap/auto-tab-groups/pull/84
[#86]: https://github.com/nitzanpap/auto-tab-groups/pull/86
[#87]: https://github.com/nitzanpap/auto-tab-groups/pull/87
[#89]: https://github.com/nitzanpap/auto-tab-groups/pull/89
[#90]: https://github.com/nitzanpap/auto-tab-groups/pull/90
[#92]: https://github.com/nitzanpap/auto-tab-groups/issues/92
[#93]: https://github.com/nitzanpap/auto-tab-groups/pull/93
[#94]: https://github.com/nitzanpap/auto-tab-groups/pull/94
[#95]: https://github.com/nitzanpap/auto-tab-groups/pull/95
[#96]: https://github.com/nitzanpap/auto-tab-groups/issues/96
[#98]: https://github.com/nitzanpap/auto-tab-groups/issues/98
[#103]: https://github.com/nitzanpap/auto-tab-groups/pull/103
[#104]: https://github.com/nitzanpap/auto-tab-groups/pull/104
[#109]: https://github.com/nitzanpap/auto-tab-groups/issues/109
[#110]: https://github.com/nitzanpap/auto-tab-groups/pull/110
