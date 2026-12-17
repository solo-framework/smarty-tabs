# Smarty Tabs

English | [Русский](README.ru.md)

A lightweight cross-browser extension that automatically groups open tabs by
domain and by custom rules, protects groups you want to keep as they are, and
provides keyboard commands for everyday tab management. Works on both Chrome
and Firefox.

[![CI](https://github.com/solo-framework/smarty-tabs/actions/workflows/ci.yml/badge.svg)](https://github.com/solo-framework/smarty-tabs/actions/workflows/ci.yml)

## Installation

The extension is not published in the stores yet. It is installed from a file:
sign the Firefox build as an unlisted add-on, or load the unpacked Chrome build.

Step-by-step instructions: [docs/INSTALL-FROM-FILE.md](docs/INSTALL-FROM-FILE.md).

## Browser Compatibility

| Browser | Version | Status                                              |
| ------- | ------- | --------------------------------------------------- |
| Firefox | 149+    | Supported (Manifest V3, Tab Groups API)             |
| Chrome  | 127+    | Supported (Manifest V3, Tab Groups API)             |

## Use Cases

By default, the extension groups tabs by domain: open a few pages from one site
and they move into a group named after it. That works well, but work rarely fits
on a single site — it always spans several different addresses. For such cases
the extension offers two tools.

A custom rule is a named condition that collects tabs from several sites into
one group. You need it when a topic involves a recurring set of sites: you
describe it once, and after that tabs are filed automatically. A rule takes
priority over automatic domain grouping, and editing it immediately re-arranges
tabs that are already open.

A protected group is a group that automatic grouping does not touch. You need it
when you decide the group's contents yourself.

Below are scenarios in which these tools solve different tasks.

### A Project: Issue Tracker, Repository, Docs, and Staging

Work on an issue usually takes four or five tabs: the issue in the tracker, a
branch or pull request in the repository, a documentation page, and a staging
environment. Different sites, one topic. Without any setup you get four groups —
tracker, github, docs, staging — and to get back to the issue you have to search
for it across the whole tab strip.

Create a custom rule, for example Project Alpha, and list all the addresses in
it. If other tasks use the same site, narrow the URL pattern: for example, the
rule `github.com/org/alpha-repo` matches only that repository, while the other
repositories stay in their own groups. The tracker or documentation can likewise
be limited to the relevant section.

The rule itself can have its own minimum-tabs threshold — then the group does not
appear because of one random page, but forms once there is enough material. When
the project is finished, close the tabs, and delete the rule or adjust it for the
next project.

### Working with a Client: Email, CRM, and Chat

A client involves three or four services: email, CRM, chat, a document drive, and
so on. All of them are one working context, and you keep switching between them.
At the same time there are many clients, and everyone uses the same services, so
automatic domain grouping does not fit here: it would mix the correspondence of
all clients into one group.

Each client gets its own protected group holding all of its tabs: for example, the client's section in the CRM, a chat channel, a folder, or email.

When work on a client is done, the whole group can be closed at once.

### Inbox: File As You Go, Sort Later

During the day, tabs arrive in a stream: a link from chat, an email, an issue,
someone else's article, a repository with an example. There is no time to sort
them right away, and if you leave them as they are, automatic grouping spreads
them across domains and the connection between them is lost.

Create a protected group called Inbox (with the **Create protected group**
button in settings or by pressing the extension's keyboard shortcut). New tabs
get into it in two ways: by dragging or with the **New tab in the active group**
command. In the latter case, make a tab in Inbox active and open a new one — it
appears straight inside the group.

The key here is protection: a tab in Inbox does not move to a group of its own
domain. While the group is unsorted, it can be collapsed so it does not take up
space. In the evening, expand the group: what you need moves to topic groups or
gets a rule, and the rest is closed.

### A Topic Group

You can create a group called Video and set a custom rule with, for example,
`youtube.com`, `vimeo.com`, and `rutube.com`. Tabs opened at these addresses move
into the Video group.

### How to Choose

| Situation | What fits | Why |
| --- | --- | --- |
| One topic across several recurring sites: video on YouTube, Vimeo, and Rutube; a project in the tracker, repository, docs, and staging | Custom rule | Sites are listed once, and after that tabs are filed automatically; the rule takes priority over domain grouping |
| Sites shared by many topics (one GitHub, one tracker) | Custom rule narrowed by URL | Only the relevant repository or section gets into the group; the site's other pages stay in their own groups |
| Multiple clients on the same services | A protected group per client | A domain rule would mix clients, while here you decide the group's contents yourself |
| Tabs pile up in a stream and are sorted later | An Inbox protected group | Automatic grouping does not touch it, so its contents do not scatter across domains |

## Features

- **Grouping modes** — group tabs by domain, by subdomain, or only by custom
  rules.
- **Custom rules** — create named groups that combine multiple domains, match
  URL patterns, and take priority over automatic domain grouping.
- **Protected groups** — keep selected groups out of automatic grouping and out
  of bulk group operations.
- **Blacklist** — exclude domains from automatic grouping.
- **Group management** — collapse and expand groups, sort and number them,
  merge the same group across windows, and move a tab to its group's window.
- **Auto-collapse** — collapse inactive groups when switching tabs, with a
  configurable delay.
- **New tab handling** — open new tabs next to the current one, optionally wait
  until a background tab is viewed before grouping it, or open a new tab in the
  active group with a command.
- **Color management** — persistent group colors and random color generation
  that keeps colors of custom rules intact.
- **One interface for popup and sidebar** — the popup and the Chrome side panel
  or Firefox sidebar render the same settings screen.
- **Four interface languages** — English, Deutsch, Español, Русский, plus a
  built-in help page.
- **Keyboard shortcuts** — eight commands that you can bind in the browser's
  shortcut settings; no keys are assigned by default.

The complete list of settings and their behaviour is in the built-in help page:
open **How to use** in the settings footer or click the question icon next to
**Group by**. Detailed feature documentation lives in
[docs/FEATURES.md](docs/FEATURES.md).

### Intelligent Tab Grouping

- Automatically groups tabs by their domain or subdomain, depending on the
  selected **Group by** mode: **Rules only**, **Domains**, or **Subdomains**.
- A minimum-tabs threshold controls when a group is created; groups below the
  threshold are disbanded. Each rule can override the global threshold.
- Empty tabs and browser/system pages can be collected in the `System` group
  when the corresponding setting is enabled.
- Pinned tabs are never moved into groups. Pinning an existing tab removes it
  from its group, and unpinning it lets automatic grouping pick it up again.
- Smart domain name display: group titles show a clean name (for example,
  "github" instead of "www.github.com").
- **Country code second-level domain (ccSLD) support** — properly handles
  domains such as `calendar-uk.co.uk`, `example.co.uk`, and `abc.net.au`.
- Special handling for IP addresses, localhost, and `.local` domains.
- Real-time group updates as you browse.

### Custom Rules System

- **Priority system**: custom rules take priority over automatic domain
  grouping.
- **Fallback**: domains not covered by custom rules still use the selected
  automatic grouping mode (unless the mode is **Rules only**).
- **Multiple domains per rule**: combine several sites under one named group.
- **URL patterns**: match by domain, subdomain wildcard, domain and path, TLD
  wildcard, path wildcard, query string, hash route, page title, or a catch-all
  rule. Exclusions start with `!`; query and regex captures can name a group.
- **Quick add from current tabs**: select domains from tabs that are already
  open instead of typing them manually.
- **Export/import**: back up, share, or migrate rules as a JSON file, choosing
  Replace or Merge when importing.
- **Real-time updates**: changes to rules immediately re-group existing tabs.

Example use cases:

- **Communication**: group `discord.com`, `teams.microsoft.com`, and
  `slack.com` under "Communication".
- **Development**: group `github.com`, `stackoverflow.com`, and
  `docs.google.com` under "Dev Tools".
- **Social media**: group `twitter.com`, `facebook.com`, and `instagram.com`
  under "Social".
- **Catch-all**: a rule with pattern `*` collects tabs that no other rule
  claimed, while `!` patterns can exclude specific sites.

### Protected Groups

The extension never touches a group whose title is on the protected list of its
window. Each window has its own list, and the popup or sidebar lists the
protected groups of the current window. The list is explicit: the extension
does not guess which groups were made by hand.

- Create a protected group from settings (**Create protected group**), or
  assign a shortcut to the **Create protected group** command: the extension
  creates the group and opens a new tab in it. Names are compared without
  regard to case. From the shortcut the form opens in the popup for the window
  that had focus when you pressed the keys; the popup closes after creating or
  cancelling.
- Protect an existing group from the tab's context menu: **Protect group from
  auto-grouping**. The entry goes to the list of that tab's window.
- Groups that already existed the first time the extension ran are protected
  automatically in their windows.
- Renaming a protected group moves the protection to the new name in the same
  window; a change that only changes case updates the stored spelling. Another
  window has its own list and keeps its own protection.
- Protected groups are skipped by automatic grouping, **Group tabs**, and
  **Ungroup all**. Remove an entry from the protected list to hand the group
  back to automatic grouping.
- Closing the last tab of the last group with a protected name, or ungrouping
  its tabs, removes the entry from that window without touching other tabs. An
  entry stays while another group in the same window still carries the name.
- Closing a window keeps its list as a saved snapshot. When the window comes
  back — undo close, session restore, or a new window holding a group with a
  protected name from the snapshot — the protection returns. The snapshot
  survives browser restarts and is kept until a window with a matching
  protected group appears; each matched name is consumed from it, and unmatched
  names wait for another window.
- Moving a group to another window does not move its protection; protect it in
  the new window again.

### Blacklist

Blacklist rules exclude matching domains from automatic grouping. They use
the same URL pattern syntax as normal rules and support exclusions.

### Group Management

- **Group tabs** and **Ungroup all** act on all applicable tabs in one click.
- **Collapse all** and **Expand all** control group visibility. In Firefox, the
  active tab's group stays expanded.
- **Collapse inactive groups** (Focus Mode): automatically collapse inactive
  groups when switching tabs, keeping the active tab's group expanded. A delay
  from 0 to 5000 ms can be configured.
- **Sort groups alphabetically**, in ascending or descending order.
- **Number group titles** with a sort-index prefix.
- **Consolidating groups across windows**: when the same group exists in more
  than one window, **Review** shows what would move, and confirming merges the
  group into the window that already holds most of it. This cannot be undone
  and skips protected groups, the `System` group, and pinned tabs.
- **Move tab to its group's window**: send a tab to the window where its group
  already lives. If several windows have that group, the largest one wins.

### New Tabs

- **Open new tabs next to current**: new tabs are placed immediately after the
  active tab instead of at the end of the group.
- **Wait until a tab is viewed** (deferred grouping): a tab opened in the
  background stays next to the tab it came from until you switch to it, then
  it is grouped as usual.
- **New tab in the active group** command: opens a new tab on the browser's
  new-tab page inside the group of the active tab, activates it, expands the
  group if collapsed, and follows the "open next to current" setting. If the
  active tab is outside a group or pinned, it opens a plain new tab.
- **New tabs in System**: empty tabs and browser/system pages are collected in
  the `System` group when enabled.

### Color Management

- Consistent colors for each domain group, persisted across browser sessions
  and restored after restarts.
- Group colors are saved by group title, so the same group gets its color again
  after the browser restarts.
- **New colors** randomly assigns colors to groups and saves the new mapping.
  Groups that belong to a custom rule with its own color are kept unchanged.
- Colors can also be changed from the browser's own tab group menu.

### Side Panel and Sidebar

- Chrome side panel and Firefox sidebar are supported alongside the popup.
- Both surfaces render one shared settings screen, so the popup and sidebar
  cannot drift apart.
- The sidebar/popup offers quick access to grouping, rules, protected groups,
  colors, and settings.

### Interface and Language

- Settings are grouped by what they change: **Grouping**, **New tabs**, and
  **Tab groups**; **Custom Rules** and **Blacklist** are visible from the first
  screen.
- Light and dark themes follow the browser/system colour scheme.
- Interface languages: Auto (follow the browser), English, Deutsch, Español,
  Русский.
- The built-in help page opens from the settings footer (**How to use**) or
  from the question icon next to **Group by**. It follows the selected
  interface language.

### Keyboard Shortcuts

The extension registers commands:

| Command                             | What it does                                                                |
| ----------------------------------- | --------------------------------------------------------------------------- |
| Turn auto-grouping on or off        | Same as the Auto-Group Mode toggle                                          |
| Group all tabs now                  | Same as the Group tabs button                                               |
| Ungroup all tabs                    | Same as the Ungroup all button                                              |
| Collapse or expand all groups       | Collapses all groups except the active one; if already collapsed, expands all |
| Move tab to its group's window      | Sends the current tab to the window where its group lives                   |
| Switch to previous tab              | Activates the last active tab in the current window; press again to return  |
| New tab in the active group         | Opens a new tab inside the group of the active tab                          |
| Create protected group              | Opens the popup with the protected group form for the focused window        |

**Create protected group** uses the browser's popup-opening API: it requires
Chrome 127+ or Firefox 149+. If the browser refuses to open the popup, the
command writes an error to the console and opens no second interface. If the
popup is already open, the form appears in it and the settings screen stays
open afterwards.

No keys are assigned by default. Installing the extension never takes a shortcut
you already use, and nothing fires until you assign keys yourself. Assign
shortcuts in the browser's own shortcut settings: the Add-ons Manager shortcut
view in Firefox or `chrome://extensions/shortcuts` in Chrome. The **Keyboard
shortcuts** row in Advanced opens that settings page.

## Settings and Help

All 15 settings are edited in the popup or sidebar. Their labels and most
controls explain the effect locally, and the built-in help page covers grouping
modes and protected groups in detail. For each setting's full description and
behaviour, open **How to use** in the settings footer or click the question
icon next to **Group by**.

The extension's own settings screen is intentionally the source of truth for
the UI; this README gives an overview of the capabilities and points to the
documents below.

## Documentation

- [Features](docs/FEATURES.md) — detailed description of each feature, URL
  patterns, import/export format, and shortcuts.
- [Testing](docs/TESTING.md) — automated tests, test suites, and the manual
  checklist.
- [Roadmap](docs/ROADMAP.md) — completed work and planned improvements.
- [Contributing](docs/CONTRIB.md) — development workflow, available scripts,
  testing commands, and project structure.
- [Install from a file](docs/INSTALL-FROM-FILE.md) — build, sign, and install
  the extension.
- [Architecture](docs/ARCHITECTURE.md) — how the extension is put together.
- [Glossary](glossary.md) — terms used in the code and documentation.

## Development

The extension is built with [WXT](https://wxt.dev/) and TypeScript from a
single codebase for Chrome and Firefox. Everything runs in Docker; nothing is
installed on the host.

See [docs/CONTRIB.md](docs/CONTRIB.md) for the development workflow, available
scripts, and testing commands. For building and signing the extension, see
[docs/INSTALL-FROM-FILE.md](docs/INSTALL-FROM-FILE.md).

## Testing

The project uses Vitest for unit tests and Playwright for end-to-end tests.
Unit tests run on Node in Docker, and end-to-end tests exercise the extension in
a real browser. See [docs/TESTING.md](docs/TESTING.md) for test commands, test
suites, and the manual testing checklist.

## Project Structure

```text
smarty-tabs/
├── entrypoints/              # Extension entry points (WXT)
│   ├── background.ts         # Service worker
│   ├── popup/                # Popup UI (shell + mount)
│   ├── sidebar/              # Sidebar UI (Chrome side panel / Firefox sidebar)
│   ├── rules-modal.unlisted/ # Custom rules editor
│   └── help*.unlisted/       # Help pages for the four interface languages
├── ui/                       # Shared popup/sidebar screen
│   ├── settingsView.ts       # Markup rendered into both frames
│   ├── settingsUi.ts         # Behaviour and dynamic lists
│   ├── helpPage.ts           # Help page selection by locale
│   ├── icons.ts              # Inline SVG icons
│   └── styles/               # Tokens, base, components, sections, help
├── services/                 # Business logic
│   ├── TabGroupService.ts    # Tab grouping logic
│   ├── RulesService.ts       # Custom rules management
│   ├── Settings.ts           # Settings schema, write path and read projection
│   ├── CommandService.ts     # Browser commands
│   ├── GroupRenameService.ts # Protected group names during renames
│   └── SettingsReactions.ts  # Reactions to settings changes
├── utils/                    # Utilities
│   ├── DomainUtils.ts        # Domain processing with ccSLD support
│   ├── UrlPatternMatcher.ts  # URL pattern matching
│   ├── Constants.ts          # Tab group colors
│   ├── RulesUtils.ts         # Rule validation helpers
│   ├── storage.ts            # WXT storage utilities
│   └── i18n.ts               # Interface language handling
├── types/                    # TypeScript type definitions
├── tests/                    # Unit tests and Playwright e2e tests
├── public/                   # Static assets, icons, locale catalogs
├── docs/                     # Documentation
├── scripts/                  # Docker build, test, dev, and signing scripts
├── wxt.config.ts             # WXT configuration
├── vitest.config.ts          # Vitest configuration
├── tsconfig.json             # TypeScript configuration
└── package.json
```

## Usage

The extension works automatically in the background, grouping tabs by domain
or custom rules. Click the extension icon in the browser toolbar or open the
side panel/sidebar to:

- toggle automatic grouping;
- choose the grouping mode and threshold;
- manually group or ungroup all tabs;
- collapse or expand groups;
- generate new random colors for groups;
- manage custom rules and the blacklist;
- manage protected groups;
- configure new-tab behaviour, sorting, numbering, auto-collapse, interface
  language, and other settings;
- open the built-in help page;
- assign keyboard shortcuts through the browser.

### Custom Rules

Create named tab groups that combine multiple domains under a single group:

1. Open the extension popup or sidebar.
2. Expand **Custom Rules**.
3. Add a new rule and enter a group name.
4. Add domains or URL patterns manually, or pick domains from currently open
   tabs.
5. Choose a color, optional minimum tabs, and save.

Rule patterns support domain only, subdomain wildcards, domain plus path, TLD
wildcards, path wildcards, query strings, hash routes, page titles, `!`
exclusions, and the `*` catch-all pattern. See
[docs/FEATURES.md](docs/FEATURES.md#url-patterns) for details and examples.

### Color Management

1. **Automatic colors**: each domain gets a consistent color by default.
2. **Manual customization**: change a group's color from the browser's group
   menu.
3. **Random generation**: click **New colors** to assign new random colors;
   colors of custom rules are preserved.

## How It Works

Smarty Tabs uses the browser's
[`tabs.group()`](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/tabs/group)
and Tab Groups APIs, and treats the browser's groups as the source of truth. The
background service worker keeps no complex in-memory state that cannot be
reloaded from browser storage.

### Tab Grouping Logic

- Extracts the domain from the tab URL and determines the expected group title
  from the selected grouping mode or a matching custom rule.
- Finds an existing group by title or creates one by moving tabs into it, then
  sets its title and color.
- Keeps group consistency during tab operations such as refresh, new tab, and
  navigation.
- **Smart domain extraction** with support for country code second-level
  domains (ccSLDs):
  - `abc.net.au` → groups as "abc" (recognizes `com.au`/`net.au` as a single
    TLD)
  - `shop.example.co.uk` → groups as "example" (recognizes `co.uk` as a single
    TLD)
  - `www.github.com` → groups as "github" (standard domain handling)
- Removes the TLD properly, drops a leading `www`, and handles IP addresses and
  local domains.

### Country Code Second-Level Domain (ccSLD) Support

Country-specific domains often use two-part top-level domains. Examples
include:

- **United Kingdom**: `.co.uk`, `.org.uk`, `.net.uk`, `.ac.uk`, `.gov.uk`
- **Australia**: `.com.au`, `.net.au`, `.org.au`, `.edu.au`, `.gov.au`
- **New Zealand**: `.co.nz`, `.net.nz`, `.org.nz`, `.ac.nz`, `.govt.nz`
- **South Africa**: `.co.za`, `.org.za`, `.net.za`, `.ac.za`, `.gov.za`
- **Japan**: `.co.jp`, `.or.jp`, `.ne.jp`, `.ac.jp`, `.go.jp`
- **South Korea**: `.co.kr`, `.or.kr`, `.ne.kr`, `.ac.kr`, `.go.kr`
- And many more.

Examples:

- `abc.net.au` → groups as "abc" (not "net" or "au")
- `shop.example.co.uk` → groups as "example" (not "co")
- `api.service.com.au` → groups as "service" (not "com")

### Group State Management

- Tracks collapse state of groups and provides unified controls for visibility.
- Uses exponential backoff for tab API retries when the browser temporarily
  refuses edits during tab transitions.
- Preserves group state during tab operations and keeps settings in browser
  storage across service-worker restarts.

## Resources

- [MDN WebExtensions API Docs](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions)
- [tabs.group() API](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/tabs/group)
- [WXT Framework](https://wxt.dev/)

## Distribution

The extension builds for both Chrome and Firefox. The Firefox build must be
signed by AMO as an unlisted add-on before it can be installed in release
Firefox; the Chrome build is loaded as an unpacked extension.

See [docs/INSTALL-FROM-FILE.md](docs/INSTALL-FROM-FILE.md) for the full
build, signing, and installation steps, and [docs/CONTRIB.md](docs/CONTRIB.md)
for the release workflow.

## Author

Built by [afi](https://github.com/solo-framework).

## License

See [LICENSE](LICENSE) for details.
