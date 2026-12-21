# Issue tracker: GitHub Issues in `solo-framework/smarty-tabs-tasks`

Issues, specs and findings for this repo live as GitHub issues in the private repository [`solo-framework/smarty-tabs-tasks`](https://github.com/solo-framework/smarty-tabs-tasks). Use `gh` to work with them; it must be authenticated with access to that repository (`gh auth status`).

## Conventions

- **One item per issue.** A problem, a finding or a review comment gets its own issue. Never merge several problems into one issue.
- **The code is the identity.** The issue title starts with a stable code: `CODE — short title`, for example `RL-04 — Dropdown closes early`. Codes are sequential inside a prefix group (`RL-04`, `GR-01`). An issue keeps its code for life; a dropped code is not reused.
- **Section order inside an issue body:**

  1. **Essence** — what the user or operator sees, in plain words.
  2. **Cause** — with `file:line`.
  3. **Solution** — including rejected options and what each of them costs.
  4. **Measurements** — every table starts with a sentence saying what the measurement is for; numbers taken earlier are re-measured on the current tree.
  5. **Test requirements** — numbered `RL-NN-TN`; test names refer to these codes.
  6. **Decisions log** — dated: what was decided, what was rejected, what stays open.
  7. **Links** — related issues, specs, ADRs, commits.

- **Service fields** sit near the top of the issue body:
  - `Status:` one of `new`, `ready`, `in progress`, `review`, `blocked`, `done`, `dropped`
  - `Blocked by:` codes of blocking issues; the issue is unblocked when every listed issue is `done` or `dropped`
  - `Spec:` issue reference of the spec the issue implements, when there is one
- **Triage labels** are GitHub labels on the issue, see [`triage-labels.md`](./triage-labels.md). They are not body fields and are not statuses.
- **Open and closed.** Issues with `Status: done` are closed as completed; issues with `Status: dropped` are closed as not planned. All other statuses stay open; the `Status:` field carries the detailed state.
- **Tests before the fix on simple cases.** When the defect sits in one function and the issue already states the expected behaviour, the tests are written first, named after the requirement codes, and handed over with the exact command to run. The owner runs them red, fixes the code, and runs the same command again. Harder issues are measured first and tested afterwards. A red gate (`bun run code:check`) is expected while such an issue is open, and the fix is committed together with its tests.
- **Specs** live as GitHub issues with the `spec` label; issues point at them with `Spec:`.
- **Index upkeep:** there is no local index. GitHub issue search and filters are the index; close issues so closed work leaves the open list.

## Card template

```markdown
**Status:** new
**Blocked by:** —
**Spec:** —

## Essence

What the user sees, in plain words.

## Cause

`entrypoints/rules-modal.unlisted/main.ts:120` — what actually happens there.

## Solution

What to change.

Rejected: ... — cost: ...

## Measurements

What this measurement is for.

| What | Value |
| ---- | ----- |

## Test requirements

- `RL-04-T1` — expected behaviour stated as an assertion.

## Decisions log

- 2026-12-10 — issue created.

## Links

- Spec: —
```

Apply the triage label separately on GitHub (for a new item, `needs-triage`).

## Commands

All commands take `-R solo-framework/smarty-tabs-tasks`.

```bash
gh issue list -R solo-framework/smarty-tabs-tasks
gh issue view <number> -R solo-framework/smarty-tabs-tasks
gh issue list -R solo-framework/smarty-tabs-tasks --state all --search "ST-15"
gh issue create -R solo-framework/smarty-tabs-tasks --title "ST-16 — Title" --label needs-triage --body-file -
gh issue edit <number> -R solo-framework/smarty-tabs-tasks --add-label ready-for-agent --remove-label needs-triage
gh issue close <number> -R solo-framework/smarty-tabs-tasks --reason completed
gh issue close <number> -R solo-framework/smarty-tabs-tasks --reason "not planned"
```

## When a skill says "publish to the issue tracker"

Create a new issue in `solo-framework/smarty-tabs-tasks`, take the next free code in the matching prefix group, put `CODE — Title` in the title, fill the body using the card template, and apply `needs-triage`.

## When a skill says "fetch the relevant ticket"

Read the issue with `gh issue view <number> -R solo-framework/smarty-tabs-tasks`, or find it by code with `gh issue list -R solo-framework/smarty-tabs-tasks --state all --search "<CODE>"`. The user normally passes the code or the issue number/URL.

## Wayfinding operations

Used by `/wayfinder`. The **map** is an issue with child issues.

- **Map**: an issue with child issues holding the Notes / Decisions-so-far / Fog body.
- **Child issue**: an issue with `Part of: <map code>` near the top and `Type:` one of `research`, `prototype`, `grilling`, `task`.
- **Blocking**: the `Blocked by:` line. An issue is startable when every issue it lists is `done` or `dropped`.
- **Frontier**: open issues of the map with no open blocker and `Status: new` or `ready`; lowest code first.
- **Claim**: set `Status: in progress` in the issue body before any work.
- **Resolve**: append the answer under `## Answer`, set `Status: done`, close the issue as completed, and add a pointer to the map's Decisions-so-far.
