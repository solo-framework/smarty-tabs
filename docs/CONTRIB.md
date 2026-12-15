# Contributing Guide

This document covers development workflow, available scripts, and testing procedures for Smarty Tabs.

## Prerequisites

- Docker (Bun, tests and builds run in containers; nothing is installed on the host)
- Chrome or Firefox for testing
- WebGPU-capable GPU for AI feature testing (optional)

## Getting Started

```bash
# Install dependencies inside Docker
./scripts/docker-install.sh

# Build both browsers
./scripts/docker-build.sh

# Run the Firefox dev server in Docker with auto-reload
./scripts/docker-dev-firefox.sh
```

## Available Scripts

| Script | Description |
| ------ | ----------- |
| `./scripts/docker-install.sh` | Install dependencies in a Bun container |
| `./scripts/docker-build.sh` | Build Chrome and Firefox in a container |
| `./scripts/docker-dev-firefox.sh` | Run the Firefox dev server in a Bun container (hot reload); `--profile NAME` also opens Firefox and loads the build |
| `./scripts/docker-test.sh` | Run unit tests in a Node container |
| `./scripts/sign-unlisted.sh` | Build and sign the Firefox add-on (unlisted channel) |
| `bun run dev` | Start WXT development server (default browser) |
| `bun run dev:chrome` | Start development server for Chrome |
| `bun run dev:firefox` | Start development server for Firefox |
| `bun run build` | Build production extension for Chrome |
| `bun run build:chrome` | Build production extension for Chrome |
| `bun run build:firefox` | Build production extension for Firefox |
| `bun run zip` | Build and create zip package for Chrome |
| `bun run zip:chrome` | Build and create zip package for Chrome |
| `bun run zip:firefox` | Build and create zip/xpi package for Firefox |
| `bun run typecheck` | Run TypeScript type checking |
| `./scripts/docker-test.sh` | Run unit tests with Vitest on Node |
| `bun run test:e2e` | Run end-to-end tests with Playwright |
| `bun run lint` | Run Biome linter |
| `bun run lint:fix` | Run Biome linter with auto-fix |
| `bun run format` | Format code with Biome |
| `bun run format:check` | Check code formatting |
| `bun run code:check` | Run Biome check and typecheck |
| `bun run code:fix` | Fix lint and formatting issues |

## Releasing

1. Bump `version` in `package.json` (WXT reads it for both manifests).
2. Add an entry to `CHANGELOG.md` under the new version — what changed for
   users, not what changed in the code.
3. `bun run zip && bun run zip:firefox` produces the store packages in
   `.output/`, including the sources zip AMO requires.

## Continuous Integration

Every push to `master` and every pull request runs `.github/workflows/ci.yml`:

- **check** — `bun install --frozen-lockfile`, `bun run code:check`,
  `bun run test`, then a Chrome and a Firefox build
- **e2e** — builds the Chrome extension and runs Playwright under `xvfb`,
  since an extension cannot be loaded headlessly. The HTML report is uploaded
  as an artifact when the job fails.

## Popup and Sidebar

They are one screen in two frames. `ui/settingsView.ts` renders the markup,
`ui/settingsUi.ts` wires it up, and `entrypoints/popup/main.ts` and
`entrypoints/sidebar/main.ts` only mount it — the two surfaces cannot drift
apart because there is nothing to keep in step.

Adding a setting takes three edits and no more:

1. `utils/settingsSchema.ts` — default, validation and the reaction name.
2. `ui/settingsView.ts` — a `setting-row` carrying `data-settings-path`.
3. `ui/settingsUi.ts` — one entry in `SETTINGS_CONTROLS`.

The controller looks its elements up at module scope, so `main.ts` renders the
markup first and imports `ui/settingsUi` dynamically afterwards. A missing id
shows up as a red `tests/SettingsView.test.ts`, which re-reads the controller's
`getElementById` calls and checks every one against the template.

Styles are layered: `ui/styles/tokens.css` holds every colour, radius and
spacing value with `light-dark()` for the theme, `base.css` the frames and
state classes, `components.css` rows, switches, segmented bars and buttons,
`sections.css` rules, AI and the footer. The order lives in
`ui/styles/index.ts`; nothing declares a colour outside `tokens.css`.

## Writing E2E tests

Two rules keep the suite deterministic:

- **Launch through `launchExtensionContext()`** rather than calling
  `chromium.launchPersistentContext` directly. It loads the built extension and
  installs the fixture routes described below.
- **Never sleep before an assertion.** The extension applies changes
  asynchronously, so a fixed `waitForTimeout` either flakes on a slow machine or
  wastes time on a fast one. Use `waitForGroup`, `waitForGroups`,
  `waitForTabInGroup` and friends, which poll until the condition holds. A fixed
  wait is only acceptable before asserting that something did *not* happen.

### Fixtures

`serveFixtures()` fulfils every http(s) request from memory. Grouping is keyed
on the hostname, so tests need several distinct domains — but none of them need
to be real, and depending on third-party uptime inside a timing-sensitive suite
was the main source of flakiness. `TEST_URLS` hostnames stay as they are; only
the network round trip disappears.

## Development Workflow

### 1. Start Development Server

```bash
./scripts/docker-dev-firefox.sh                  # Firefox dev server, port 3000
./scripts/docker-dev-firefox.sh --profile dev    # ... and load it in Firefox
PORT=4000 ./scripts/docker-dev-firefox.sh --profile dev  # another port
bun run dev:chrome                               # Chrome, needs Bun on the host
```

The Docker script keeps the browser on the host and watches the mounted
sources inside the container. This will:

- Build the extension in development mode
- Watch for file changes and auto-rebuild
- Push the changes to the loaded extension over a WebSocket
- Output to `.output/chrome-mv3-dev/` (Chrome) or `.output/firefox-mv2-dev/`
  (Firefox)

With `--profile NAME` the script starts Firefox with that profile, opens
`about:debugging#/runtime/this-firefox` and installs the build as a temporary
add-on over Firefox's remote debugging protocol. Two things to know:

- Firefox must not already be running with that profile.
- Temporary add-ons require remote debugging, so the script adds
  `devtools.debugger.remote-enabled`, `devtools.debugger.prompt-connection` and
  `devtools.chrome.enabled` to the profile's `user.js`. Use a separate
  development profile rather than your everyday one.

The automatic launch needs a Linux host (the remote debugging client runs in a
container with `--network host`). Without `--profile` everything, including
Firefox on macOS and Windows, keeps working with the manual load below.

Firefox is built as MV2 during development: WXT does not support Firefox MV3 in
dev mode. After restarting the dev server, press `Alt+R` on any page to
reconnect the extension to the new WebSocket.

### 2. Load Extension in Browser

Only needed without `--profile`, or for Chrome.

**Chrome:**

1. Go to `chrome://extensions/`
2. Enable "Developer mode"
3. Click "Load unpacked"
4. Select `.output/chrome-mv3-dev/`

**Firefox:**

1. Go to `about:debugging#/runtime/this-firefox`
2. Click "Load Temporary Add-on"
3. Select any file in `.output/firefox-mv2-dev/`

### 3. Make Changes

The development server watches for changes, rebuilds and reloads the extension
over the WebSocket, so most edits show up without touching the browser. Reload
the extension once after starting or restarting the dev server.

### 4. Run Tests

```bash
# Unit tests in Docker
./scripts/docker-test.sh

# One file, or one test by name
./scripts/docker-test.sh tests/CloseFocus.test.ts
./scripts/docker-test.sh tests/CloseFocus.test.ts -t "ATG-04-T1"

# The same container command by hand
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD":/app -w /app node:22-bookworm-slim \
  node node_modules/vitest/vitest.mjs run

# Type checking
bun run typecheck

# Linting + typecheck
bun run code:check
```

**Note:** unit tests run on Node, not on Bun. Bun's built-in test runner does
not apply `vi.mock`, so the imported modules stay real and tests fail for
reasons unrelated to the code. `bun run test` therefore only works on a host
that has Node installed.

## Project Structure

```text
smarty-tabs/
├── entrypoints/           # Extension entry points
│   ├── background.ts      # Service worker
│   ├── popup/             # Popup UI
│   ├── sidebar/           # Sidebar UI
│   └── rules-modal.unlisted/  # Rule editing modal
├── services/              # Business logic
│   ├── TabGroupService.ts
│   ├── RulesService.ts
│   ├── Settings.ts
│   └── ai/               # AI layer
│       ├── AiService.ts   # AI orchestrator
│       └── WebLlmProvider.ts  # WebLLM backend
├── utils/                 # Utilities
│   ├── DomainUtils.ts
│   ├── UrlPatternMatcher.ts
│   ├── AiResponseParser.ts
│   ├── PromptTemplates.ts
│   ├── Constants.ts
│   └── storage.ts
├── types/                 # TypeScript type definitions
├── tests/                 # Unit tests (990+ tests)
├── public/                # Static assets (icons)
├── wxt.config.ts          # WXT configuration
└── package.json
```

## AI Development

### Architecture

The AI layer uses a provider pattern:

- **AiService** orchestrates model lifecycle and delegates to providers
- **WebLlmProvider** handles on-device inference via `@mlc-ai/web-llm`
- WebLLM is loaded via dynamic `import()` — never bundled unless activated

### Adding a New Model

1. Find the model ID in the [WebLLM model catalog](https://github.com/mlc-ai/web-llm)
2. Add to `AVAILABLE_MODELS` in `services/ai/WebLlmProvider.ts`
3. Update tests in `tests/WebLlmProvider.test.ts`

### Modifying Prompts

Prompts are in `utils/PromptTemplates.ts`. Key considerations:

- Small models (0.5B-3B) need explicit, structured instructions
- Use few-shot examples showing the exact expected JSON output
- Keep system messages concise (small context windows)
- Test with both Qwen and Llama models as they behave differently

### Testing AI Code

```bash
# Run all AI tests
./scripts/docker-test.sh tests/AiService.test.ts tests/WebLlmProvider.test.ts tests/AiResponseParser.test.ts tests/PromptTemplates.test.ts

# Run with coverage
./scripts/docker-test.sh --coverage
```

AI tests mock the WebLLM module entirely — no GPU required for unit tests.

## Testing

### Unit Tests

Unit tests are located in `tests/` and use Vitest. They run in Docker on Node:

```bash
./scripts/docker-test.sh                        # Run all tests
./scripts/docker-test.sh tests/RulesUtils.test.ts   # Run one file
./scripts/docker-test.sh --coverage             # Coverage report
```

### End-to-End Tests

E2E tests use Playwright and require headed browser mode:

```bash
bun run test:e2e
```

## Code Quality

### Before Committing

1. Run code checks: `bun run code:check`
2. Run tests: `./scripts/docker-test.sh`
3. Fix issues: `bun run code:fix`

### Coding Standards

- Use TypeScript for all new code
- Follow existing code patterns
- Add unit tests for new utilities
- Keep files focused (< 800 lines)
- Use immutable patterns (no mutation)
- Format with Biome (auto-applied via hooks)

## Building for Release

Local build:

```bash
# Build and zip for both browsers
bun run zip:chrome
bun run zip:firefox
```

Output files:

- `.output/smarty-tabs-{version}-chrome.zip`
- `.output/smarty-tabs-{version}-firefox.zip`

### Publishing a GitHub Release

The `Release` workflow (`.github/workflows/release.yml`) runs on every `v*`
tag. It builds the Chrome zip, signs the Firefox build through AMO on the
`unlisted` channel, and creates a GitHub Release with:

- `smarty-tabs-{version}-chrome.zip`
- `smarty-tabs-{version}.xpi` (signed, installable in release Firefox)

One-time setup in the repository: add `AMO_JWT_ISSUER` and `AMO_JWT_SECRET`
(AMO API keys for the add-on owner) under Settings → Secrets and variables →
Actions.

Release steps:

1. Bump `version` in `package.json`.
2. Update `CHANGELOG.md` and commit.
3. Tag and push:

   ```bash
   git tag v1.0.0
   git push origin v1.0.0
   ```

The workflow rejects a tag that does not match the `package.json` version.
AMO refuses to sign the same version twice, so bump the version for every new
release.
