# Domain Docs

How the engineering skills consume this repo's domain documentation before exploring the codebase.

## Before exploring, read these

- **`glossary.md`** at the repo root — the project vocabulary. Each entry gives the Russian term first, then the English original in parentheses.
- **`docs/adr/`** — the ADRs that touch the area you are about to work in.

If any of these files do not exist, **proceed silently**. Don't flag their absence and don't suggest creating them upfront. The `/domain-modeling` skill (reached through `/grill-with-docs` and `/improve-codebase-architecture`) creates them lazily, when a term or a decision is actually settled.

## File structure

This repo is **single-context**:

```text
/
├── glossary.md        ← lowercase on purpose: the owner's convention
├── docs/
│   ├── adr/           ← created on the first settled decision
│   └── agents/        ← this configuration
├── entrypoints/
├── services/
└── utils/
```

The glossary file is `glossary.md`, not `GLOSSARY.md`, and there is no `GLOSSARY-MAP.md`. Don't create a second, uppercase glossary: two files would split the vocabulary in two.

## Use the glossary's vocabulary

When your output names a domain concept — an issue title, a refactor proposal, a hypothesis, a test name — use the term as defined in `glossary.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0007 (event-sourced orders), but worth reopening because…_
