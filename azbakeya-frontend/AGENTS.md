<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Rules this repo enforces, and what enforces them

Each line below is a mistake that shipped here more than once. The check is the rule: if it is in
this table, something fails when you break it. Nothing belongs here that only a reviewer catches.

| Rule | What enforces it |
| --- | --- |
| A user-facing word comes from `src/lib/i18n/dictionary.ts`, in both tables | `scripts/check-dictionary-keys.mjs` (prebuild): a literal key missing from either table fails the build |
| A value the API sends gets its word from a map, never a template literal cast to `StringId` | `src/lib/i18n/words.ts` is `Record<Union, StringId>`, so a new value is a typecheck error; `check-dictionary-keys.mjs` fails on the interpolation shape itself |
| A status is never printed as its own fallback, so the database's spelling cannot reach a reader | `check-dictionary-keys.mjs`, rule `raw-fallback` |
| The admin console is English and left to right, so its lines are English only | `check-dictionary-keys.mjs` exempts the `adm.` namespace from the Arabic check and nothing else |
| A link keeps the reader's language: bare paths are Arabic, `/en` is English | `scripts/check-locale-links.mjs` (prebuild), with `locale-links-allowlist.json` for the lines that are still Eyad's |
| A change to a reader's or seller's surface is proven in Arabic and English, at 1440 and 390 | `.claude/skills/verify-azbakeya/control run <feature> --lang both --width both`; one exit code, and a run that recorded a console error or a failed request is a failure |

### Judgment calls with no check behind them

Copy voice (Arabic is the voice, simple MSA, never invented), and `store.directions` staying
Egyptian Arabic by Eyad's decision. Nothing fails if you get these wrong, so read
`docs/` and ask before rewriting a word.
