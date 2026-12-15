# Issue tracker: Local markdown cards in `tasks/`

Issues, specs and findings for this repo live as one markdown card per item in `tasks/`. The index and the full card rules live in [`tasks/README.md`](../../tasks/README.md).

## Conventions

- **One item per card.** A problem, a finding or a review comment gets its own file: `tasks/<CODE>-<short-name>.md`, for example `tasks/RL-04-dropdown-closes-early.md`. Never merge several problems into one card.
- **The code is the identity.** Codes are stable and sequential inside a prefix group (`RL-04`, `GR-01`). A code is never reused after the card is dropped.
- **Section order is fixed:** essence (what the user or operator sees, in plain words) → cause (with `file:line`) → solution (including rejected options and their cost) → measurements (every table starts with a sentence saying what the measurement is for; numbers taken earlier are re-measured on the current tree) → test requirements (`RL-NN-TN`) → dated decisions log → links.
- **Service fields** sit near the top:
  - `Status:` one of `new`, `ready`, `in progress`, `review`, `blocked`, `done`, `dropped`
  - `Labels:` triage labels, see [`triage-labels.md`](./triage-labels.md)
  - `Blocked by:` codes of blocking cards; the card is unblocked when every listed card is `done` or `dropped`
  - `Spec:` path to the spec the card implements, when there is one
- **Specs** live at `tasks/specs/<slug>.md`. Cards point at them with `Spec:`.
- **Index upkeep:** add a row to the index in `tasks/README.md` when a card is created, and update its status when the status changes.

## When a skill says "publish to the issue tracker"

Create a new card under `tasks/`, take the next free code in the matching prefix group, and add it to the index.

## When a skill says "fetch the relevant ticket"

Read the card at `tasks/<CODE>-<short-name>.md`. The user normally passes the code or the path.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a card with child cards.

- **Map**: `tasks/<CODE>-<effort>-map.md`, holding the Notes / Decisions-so-far / Fog body.
- **Child card**: `tasks/<CODE>-<slug>.md` with `Part of: <map code>` near the top and `Type:` one of `research`, `prototype`, `grilling`, `task`.
- **Blocking**: the `Blocked by:` line. A card is startable when every code it lists is `done` or `dropped`.
- **Frontier**: open cards of the map with no open blocker and `Status: new` or `ready`; lowest code first.
- **Claim**: set `Status: in progress` before any work.
- **Resolve**: append the answer under `## Answer`, set `Status: done`, and add a pointer to the map's Decisions-so-far.
