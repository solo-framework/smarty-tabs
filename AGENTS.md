# AGENTS.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Smarty Tabs is a cross-browser extension (Chrome & Firefox) that automatically groups browser tabs by domain with custom rules support. Built with WXT framework and TypeScript, targeting Manifest V3 for both browsers.

Source: `git@github.com:solo-framework/smarty-tabs.git`. Add-on identifier (Firefox):
`{ec50db30-eb0e-499d-8c93-012e6e0d938f}`.

## Essential Commands

### Development Setup

```bash
./scripts/docker-install.sh   # bun install inside a Bun container
```

Bun, Node and the tools are never installed on the host: every command below is
run through Docker, see `scripts/_docker.sh`.

### Build Commands

```bash
./scripts/docker-build.sh           # Build both browsers in Docker
./scripts/docker-build.sh chrome    # Chrome only (.output/chrome-mv3/)
./scripts/docker-build.sh firefox   # Firefox only (.output/firefox-mv3/)
./scripts/sign-unlisted.sh          # Build and sign the Firefox add-on (AMO, unlisted)
```

The bare `bun run build:chrome` / `bun run build:firefox` / `bun run zip:firefox`
forms still work when a Bun container is run by hand.

### Development Mode

```bash
./scripts/docker-dev-firefox.sh  # Firefox dev server in Docker + hot reload
bun run dev             # Start WXT dev server (default browser)
bun run dev:chrome      # Start Chrome dev with hot reload
bun run dev:firefox     # Start Firefox dev with hot reload (uses MV2)
```

`./scripts/docker-dev-firefox.sh` runs the dev server in a container. Without
arguments the browser stays on the host: load `.output/firefox-mv2-dev/` once
from `about:debugging#/runtime/this-firefox`, and the extension reconnects to
the dev server over the published port (3000 by default, `PORT=...` to change).
With `--profile NAME` the script also starts Firefox with that profile, opens
`about:debugging#/runtime/this-firefox` and installs the build as a temporary
add-on; the profile must not be in use, and loading a temporary add-on needs
remote debugging, so the script stores those prefs in the profile's `user.js`.

### Code Quality

```bash
./scripts/docker-check.sh   # biome check + tsc --noEmit in a Bun container
./scripts/docker-check.sh --fix  # same as `bun run code:fix`
bun run lint            # Run Biome linter
bun run lint:fix        # Auto-fix Biome linting issues
bun run format          # Format with Biome
bun run format:check    # Check Biome formatting
bun run typecheck       # Run TypeScript type checking
bun run code:check      # Run Biome check and typecheck
bun run code:fix        # Fix lint and formatting issues with Biome
```

### Testing

```bash
./scripts/docker-test.sh    # Run Vitest unit tests in a Node container
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD":/app -w /app node:22-bookworm-slim \
  node node_modules/vitest/vitest.mjs run   # the same, by hand
bun run test:e2e            # Build and run Playwright E2E tests (needs a display)
```

Unit tests must run on Node: Bun's test runner ignores `vi.mock`, so the
imported modules stay real. Bun is fine for building and linting only.

## Architecture Overview

### Core Principle: Browser as Single Source of Truth (SSOT)

The extension uses a stateless architecture where the browser's tab groups API is the authoritative source. Service workers can restart at any time, so all state is persisted to browser storage and reloaded on startup.

### Project Structure (WXT)

```tree
/
├── wxt.config.ts           # WXT configuration with browser-specific manifests
├── entrypoints/            # Extension entry points
│   ├── background.ts       # Service worker
│   ├── popup/              # Popup UI
│   ├── sidebar/            # Sidebar UI (Chrome side panel, Firefox sidebar)
│   └── rules-modal.unlisted/  # Rules editor modal
├── services/               # Business logic
│   ├── TabGroupService.ts  # Core tab grouping logic
│   ├── RulesService.ts     # Custom rules management
│   └── Settings.ts         # Settings schema, write path and read projection
├── ui/                     # Shared popup/sidebar screen
│   ├── settingsView.ts     # Markup rendered into both frames
│   ├── settingsUi.ts       # Behaviour, settings table, dynamic lists
│   ├── icons.ts            # Inline SVG icons
│   └── styles/             # tokens.css, base.css, components.css, sections.css
├── utils/                  # Utilities
│   ├── DomainUtils.ts      # Domain extraction with ccSLD support
│   ├── UrlPatternMatcher.ts # URL pattern matching
│   ├── RulesUtils.ts       # Rule validation helpers
│   ├── Constants.ts        # Tab group colors
│   └── storage.ts          # WXT storage utilities
├── types/                  # TypeScript types
│   ├── rules.ts            # CustomRule, TabGroupColor types
│   ├── storage.ts          # Storage schema types
│   └── messages.ts         # Message types for background communication
├── public/                 # Static assets (icons)
└── tests/                  # Tests
    ├── *.test.ts           # Vitest unit tests
    └── e2e/                # Playwright E2E tests
```

### Key Architecture Points

1. **WXT Framework**: Modern extension framework with TypeScript, hot reload, and unified manifest
2. **Browser Compatibility**: WXT handles browser-specific manifest generation automatically
3. **Stateless Operations**: No complex in-memory state - always query browser for current groups
4. **Title-Based Matching**: Groups are identified by their title (domain name or custom rule name)

### Service Worker Lifecycle

Background service (`entrypoints/background.ts`) handles:

- Loading state from storage on startup via `ensureStateLoaded()`
- Message-based communication with popup/sidebar
- Tab event listeners for automatic grouping
- State must be reloaded after service worker restarts

### Tab Grouping Flow

1. Tab URL changes → Extract domain
2. Check custom rules first (priority over domain grouping)
3. Determine expected group title
4. Find existing group by title or create new one
5. Move tab to appropriate group if needed

### Key Services

- **TabGroupService**: Core grouping logic, handles tab operations
- **RulesService**: Manages custom grouping rules (multiple domains → single group)
- **Settings**: Owns the 15 settings keys — defaults, validation, the only write path, and the read projection `tabGroupState`
- **DomainUtils**: Domain extraction with ccSLD support (e.g., .co.uk, .com.au)
- **UrlPatternMatcher**: URL pattern matching for rules

### Custom Rules System

Rules allow grouping multiple domains under a single named group:

- Stored in browser local storage
- Priority over automatic domain grouping
- Support for minimum tabs threshold (per-rule and global)
- Import/export functionality for backup/sharing

### Important Files

- `entrypoints/background.ts` - Main service worker
- `services/TabGroupService.ts` - Tab grouping logic
- `services/RulesService.ts` - Custom rules management
- `utils/DomainUtils.ts` - Domain processing with ccSLD support
- `utils/UrlPatternMatcher.ts` - URL pattern matching
- `entrypoints/popup/main.ts` - Extension popup UI
- `entrypoints/rules-modal.unlisted/main.ts` - Custom rules UI
- `wxt.config.ts` - WXT and manifest configuration
- `scripts/` - Docker install/build and AMO unlisted signing
- `docs/INSTALL-FROM-FILE.md` - How to build, sign and install the extension

## Development Notes

- Always test in both Chrome and Firefox after changes
- Service workers restart frequently - ensure state persistence works
- Use `browser` global (provided by WXT) for cross-browser API calls
- Group titles must be unique - handle conflicts appropriately
- Minimum tabs threshold: Groups auto-create when threshold met, auto-disband when below
- Always run `bun run code:check` after making changes
- Firefox dev mode uses MV2 for hot reload support; production builds use MV3
- Commits can do only repository owner. Don't commit and don't push. Commit message in text format.
- Do not install Node.js or other tools on the host machine. Use a Docker container for development, running code, and executing tests.


## Firefox MV3 Dev Mode Limitation

Firefox MV3 dev mode doesn't support hot reload due to a [Mozilla bug](https://bugzilla.mozilla.org/show_bug.cgi?id=1864284). The `dev:firefox` script uses `--mv2` flag for hot reload. Production builds (`build:firefox`) use MV3.

## Agent skills

### Issue tracker

Issues, specs and findings live as GitHub issues in the private repository `solo-framework/smarty-tabs-tasks`; work with them through `gh`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five canonical triage labels, applied as GitHub labels to issues. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `glossary.md` at the repo root and ADRs under `docs/adr/`. See `docs/agents/domain.md`.
