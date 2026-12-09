# AGENTS.md

Vendor-neutral entry point for coding agents working on or with OutSystems Maps. `CLAUDE.md` holds the detailed
conventions; this file is the short path to the right context.

## Read first

1. `llms.txt`: what the library is, the key facts and where each document lives. `llms-full.txt` is the same index plus the full text of the documents below, for a single load.
2. Using the library: `.claude/skills/using-outsystems-maps/SKILL.md` (public `OutSystems.Maps` API, map lifecycle, provider differences, error styles, common mistakes), then the generated `schemas/outsystems-maps.api.json` (every public function, enum value and error code) and `schemas/outsystems-maps.config.schema.json` (config keys per provider).
3. Changing the library: `CLAUDE.md`, `ARCHITECTURE.md` (layers and tenets T1 to T5), `.github/CONTRIBUTING.md`, and `docs-internal/adr/Readme.md`.

## Commands

| Command                    | Purpose                                                                                |
| -------------------------- | -------------------------------------------------------------------------------------- |
| `npm install`              | Install dependencies                                                                   |
| `npm run dev`              | Dev server with hot reload at `http://localhost:3000`                                  |
| `npm run build`            | `build:local`, then `llms:check` and `schemas:check` (what CI runs)                    |
| `npm run build:local`      | Production build: clean, transpile, `lintfix` and `lint`                               |
| `npm run schemas:generate` | Regenerate `schemas/*.json` from `src/`; `schemas:check` fails when they are stale     |
| `npm run llms:generate`    | Regenerate `llms-full.txt`; `llms:check` fails when it is stale                        |

## Rules that matter

- `schemas/*.json` and `llms-full.txt` are generated and committed. Never edit them by hand: change the source or the documents, run the generate commands, and commit the result.
- Keep provider types (`google.maps.*`, `L.*`) out of `OSFramework/` and `OutSystems/`, and keep public signatures on framework interfaces. `Provider.*` references outside `Providers/` are allowed only in the factories and the Google-only managers listed in `CLAUDE.md` and `ARCHITECTURE.md` (T2).
- Several features exist for Google Maps only; on Leaflet they warn, return `undefined` or throw. Check the skill before assuming parity.
- There are no automated tests here. They live in the separate private `outsystems-maps-tests` repository.
- Do not put internal-tool links (Jira, Confluence, Slack, Figma, Azure DevOps) in files, commits or PRs; use the ticket key as plain text.
