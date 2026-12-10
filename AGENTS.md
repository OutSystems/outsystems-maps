# AGENTS.md

Vendor-neutral entry point for coding agents working on or with OutSystems Maps. `CLAUDE.md` holds the detailed
conventions; this file is the short path to the right context.

## Read first

1. `llms.txt`: what the library is, the key facts and where each document lives. `llms-full.txt` is the same index plus the full text of the documents below, for a single load.
2. Using the library, low-code first: `.claude/skills/using-outsystems-maps/SKILL.md` (how to build a map with blocks, parameters, placeholders and actions, the sample screens, then the public `OutSystems.Maps` API for what low-code does not offer), and `schemas/outsystems-maps.lowcode.json` (every public block, parameter, placeholder, client and server action, structure and static entity, with usage examples). For the JavaScript API: the generated `schemas/outsystems-maps.api.json` (every public function, enum value and error code) and `schemas/outsystems-maps.config.schema.json` (config keys per provider).
3. Changing the library: `CLAUDE.md`, `ARCHITECTURE.md` (layers and tenets T1 to T5), `.github/CONTRIBUTING.md`, and `docs-internal/adr/Readme.md`.

## Commands

| Command                    | Purpose                                                                                |
| -------------------------- | -------------------------------------------------------------------------------------- |
| `npm install`              | Install dependencies                                                                   |
| `npm run dev`              | Dev server with hot reload at `http://localhost:3000`                                  |
| `npm run build`            | `build:local`, then `llms:check` and `schemas:check` (what CI runs)                    |
| `npm run build:lowcode`    | `build`, then `lowcode:validate` (the build plus the low-code check)                   |
| `npm run build:local`      | Production build: clean, transpile, `lintfix` and `lint`                               |
| `npm run schemas:generate` | Regenerate `schemas/*.json` from `src/`; `schemas:check` fails when they are stale     |
| `npm run llms:generate`    | Regenerate `llms-full.txt`; `llms:check` fails when it is stale                        |
| `npm run lowcode:export`   | Export the low-code source from Service Studio (needs the module open; see the script) |
| `npm run lowcode:generate` | Regenerate `schemas/outsystems-maps.lowcode.json` from an export                       |
| `npm run lowcode:validate` | Offline check of the low-code file against the API file (run by `build:lowcode`)       |

## Rules that matter

- Prefer low-code elements over the JavaScript API when advising or writing app logic; use the JavaScript API only for behaviour the blocks and actions do not offer. Document public elements only.
- `schemas/outsystems-maps.lowcode.json` comes from the module in Service Studio, not from `src/`: re-export and regenerate it when a block, parameter, placeholder or action changes. Do not commit OML files or the exported source folder.
- `schemas/*.json` and `llms-full.txt` are generated and committed. Never edit them by hand: change the source or the documents, run the generate commands, and commit the result.
- Keep provider types (`google.maps.*`, `L.*`) out of `OSFramework/` and `OutSystems/`, and keep public signatures on framework interfaces. `Provider.*` references outside `Providers/` are allowed only in the factories and the Google-only managers listed in `CLAUDE.md` and `ARCHITECTURE.md` (T2).
- Several features exist for Google Maps only; on Leaflet they warn, return `undefined` or throw. Check the skill before assuming parity.
- There are no automated tests here. They live in the separate private `outsystems-maps-tests` repository.
- Do not put internal-tool links (Jira, Confluence, Slack, Figma, Azure DevOps) in files, commits or PRs; use the ticket key as plain text.
