<!-- This is an ADR template, follow the same convention for future ADRs -->

# ADR-0008: Generate agent context from the source and enforce it in the build

## Status

Proposed

## Context

AI coding assistants working on or with this library have little to go on beyond `CLAUDE.md` and `ARCHITECTURE.md`. The public API is string-based and spread over many namespaces, and what a consumer may pass can only be found by reading the code:

-   Configs and options cross the API as JSON strings (`JSON.parse` in `CreateMap`, `AddMarker`, `CreateShape`, `SetDirections`, ...). `AbstractConfiguration` copies every JSON key onto the config object, so the accepted keys are the public fields of the provider's config class.
-   Failures are reported in three ways: look-ups of unknown ids throw, some functions return a JSON `{ isSuccess, message, code }` response, and configuration or provider problems are raised through the `OnError` event with a `MAPS-*` code.
-   Several features exist for Google Maps only (static map, file layer, heatmap layer, marker clustering, search places, `SetClusterRenderer`, `CreateMarker`); on Leaflet they warn, return `undefined`, or throw.
-   The public functions are the exported functions of the `OutSystems.Maps` namespaces. The top-level `MapAPI.*` and `PlacesAPI.*` namespaces are deprecated forwarders that only log a warning.

Hand-written descriptions of this go stale, and nothing today checks them against the code.

The JavaScript API is only half of the surface. An OutSystems app uses Maps mainly through the low-code elements of the OutSystemsMaps module: the Map, LeafletMap, StaticMap and SearchPlaces blocks, the marker, shape, drawing tool, layer and event blocks placed in their placeholders, their parameters and `Optional...Configs` structures, and the public client and server actions. Agents that only see the JavaScript API write JavaScript nodes for things a block parameter or client action already does. These elements live only in the module, not in `src/`: only Service Studio can read them (its MCP server exposes read tools), CI cannot.

Constraints:

-   CI (`template-ts-build-project`, pre-release and release workflows, `azure-pipelines.yml`) runs `npm run build`. The release task (`gulp updateVersion`, `gta-update-version`) bumps the version in `Constants.ts`, `package.json`, `README.md` and `DefaultSpecs.js` and regenerates nothing.
-   There are no unit tests, so a mismatch between documentation and code is not caught by anything today.
-   The repository is public; its files must not link to internal tools.
-   `package-lock.json` is gitignored.

## Decision Drivers

-   Agent-facing context must match the code at every commit.
-   Contributors should not have to remember to update it.
-   No new runtime or build dependency.
-   The check must not break on release automation.
-   Keep the files reviewable in a pull request.

## Considered Options

-   **Option 1: Hand-written skill and documentation only.**

    -   Pros:
        -   No tooling to maintain.
    -   Cons:
        -   Drifts silently.
        -   Nothing tells a contributor that an API, enum or config change needs a documentation change.

-   **Option 2: Hand-written schemas and `llms-full.txt`.**

    -   Pros:
        -   Full control over wording and over allowed values the source does not encode.
    -   Cons:
        -   Same drift problem, with more files to keep in step.

-   **Option 3: Generate from the source, commit the output, fail the build when it is stale.**

    -   Pros:
        -   Output follows the code; a stale file is a build failure rather than a surprise.
        -   Agents and tools read the files straight from a checkout.
        -   Uses TypeScript, already a devDependency; no new dependency.
    -   Cons:
        -   Contributors must regenerate and commit.
        -   Generated files add diff noise to pull requests.
        -   The schema cannot express allowed values that the source does not encode.

-   **Option 4: Generate in CI only and publish as a build artifact; do not commit.**

    -   Pros:
        -   No generated files in diffs, no regenerate step for contributors.
    -   Cons:
        -   Not available in a plain checkout, which is where an agent reads it.
        -   Needs a publishing destination, which does not exist today.

-   **Option 5: Build the API reference from the existing TypeDoc setup.**
    -   Pros:
        -   Already in the repository (`npm run docs`).
    -   Cons:
        -   Its output is generated and gitignored. It was not evaluated as a source of the config key list or of a JSON Schema, so it is not known to cover that need.

For the low-code surface:

-   **Option 6: Parse the module's OML files.**

    -   Pros:
        -   CI could regenerate the file.
    -   Cons:
        -   OML is a proprietary binary format with no supported reader outside Service Studio, and the files would have to be committed.

-   **Option 7: Export from Service Studio, generate, commit the generated file, validate it offline.**
    -   Pros:
        -   Reads the real model (types, defaults, placeholders, the JavaScript each action calls) through the supported read tools.
        -   The committed file is reviewable, and the offline check catches a file that no longer matches the API file.
    -   Cons:
        -   Only someone with the module open in Service Studio can regenerate it; CI cannot tell when the module changed.

## Decision Outcome

Chosen option: **"Generate from the source, commit the output, fail the build when it is stale" (Option 3)**, because it is the only option that keeps agent context tied to the code without relying on contributors remembering, and it works from a plain checkout.

What is generated, all from files in this repository:

-   `schemas/outsystems-maps.api.json` and `schemas/outsystems-maps.config.schema.json`, by `scripts/generate-schemas.js` using the TypeScript compiler API. The API file lists the exported functions of each `OutSystems.Maps` namespace with parameter types, the `OSFramework.Maps` and `Provider` enums with values (including `ErrorCodes` and the Leaflet Directions providers) and the `Success` and `Unsupported` response constants. The schema file has one definition per class that extends `AbstractConfiguration` (map, marker, shape, drawing tools, layers and search places configs, per provider).
-   `llms-full.txt`, by `scripts/generate-llms-full.js`, from `llms.txt` plus `guides/using-outsystems-maps.md`, `CLAUDE.md`, `ARCHITECTURE.md`, `.github/CONTRIBUTING.md` and `ErrorCodes.ts`.
-   `llms.txt` and the guide `guides/using-outsystems-maps.md` stay hand-written. They hold judgement the source cannot (what to avoid, where to look). The guide is plain library documentation, linked from `llms.txt` and bundled in `llms-full.txt`, so any tool or reader can use it; the `using-outsystems-maps` skill only points to it, so Claude Code still loads it for contributors. It is in `guides/` because `docs/` is ignored by git (TypeDoc writes there).

How it is enforced:

-   `npm run build` is now `build:local && llms:check && schemas:check && lowcode:validate` (`lowcode:validate`: see Option 7). `build:local` is the previous build (`gulp createProduction --target`, `lintfix`, `lint`). CI already runs `npm run build`, so a stale generated file fails CI.
-   The checks run after `build:local`, because `lintfix` can rewrite source files that feed the generated output.
-   Regenerate with `npm run schemas:generate` and `npm run llms:generate`.

Rules the generators follow:

-   Output is deterministic: sorted keys, repository-relative paths, no line numbers, no dates and no package version. The version is excluded because the release task bumps it without regenerating, which would fail the next build.
-   Line endings in documentation text are normalised.
-   Generation fails if an internal tool host appears in the output.
-   Links in `llms.txt` are absolute GitHub URLs on the `dev` branch because the repository is public and the file is read outside a checkout.

For the low-code surface, chosen option: **"Export from Service Studio, generate, commit the generated file, validate it offline" (Option 7)**, because the elements exist only in the module and Service Studio is the only supported reader.

-   `scripts/export-lowcode-source.js` reads the OutSystemsMaps module and the OutSystemsMapsSample module through the Service Studio MCP server (read tools only; Service Studio asks the user to approve access) into a folder that is not committed. `scripts/generate-lowcode.js` turns it into `schemas/outsystems-maps.lowcode.json`: every public block (parameters with types, defaults and mandatory flags, placeholders, events), client action (with the `OutSystems.Maps` function it calls), server action, structure and static entity, plus usage examples from the sample module.
-   Only public elements are documented. Elements that are not public are left out even when the sample uses them.
-   Type names come from the module's own Model API code: structure attributes from the structures export, and parameter types from the code of each block and action. A type key that resolves to two different names fails the run. A key the Model API cannot name is mapped by hand in the generator (`TYPE_OVERRIDES`), with its evidence repeated in the file's `typeNotes`: today only `Object`, which the Model API prints as NOT_IMPLEMENTED.
-   Wrong event descriptions in the module are corrected in the generated file through an override list in the generator, removed once the module is fixed.
-   A partial export is never used: the exporter writes only to a new or empty folder and fails when it could not read an element (other than an action of another module), and writes `export.json` last, only when every element was read, with the sample flows it read. The generator refuses a folder without `export.json`, one that lacks the code of a public block or action, and one that lacks a sample screen or block of those flows.
-   As for the other generators, generation fails if an internal tool host appears in the output; `lowcode:validate` checks it too, because module descriptions and sample texts are free text.
-   The two scripts are shared with the OutSystems Charts and Data Grid repositories: only a "Product settings" block at the top of each differs.
-   `npm run lowcode:validate` checks the file offline: every type resolves to a built-in type or a public structure or static entity, every `jsApi` function exists in `outsystems-maps.api.json`, and every example uses documented elements and parameters. It needs no Service Studio, so `npm run build` runs it, and with it CI, without a new job.
-   The guide and `llms.txt` are low-code first: block parameters, optional configs, additional blocks and client actions before the JavaScript API, which is presented as the way to extend what they do not offer.
-   OML files and the exported folder are not committed.

Positive consequences:

-   The API surface, enum values, error codes and config keys shown to agents match the code at each commit.
-   Contributors get a build failure that names the command to run.
-   No new dependency.

Negative consequences:

-   Changing a public function, enum, config class, error code, or one of the embedded documents now requires regenerating and committing the output.
-   Generated files appear in pull request diffs.
-   The config schema marks every key optional, and string fields whose allowed values are not encoded in the source are plain strings.
-   Config classes are provider specific, so a consumer must pick the definition for the provider in use.
-   Only the `OutSystems.Maps` namespaces are listed; the deprecated forwarders are not. Structures such as the Directions `Options` are not in the schemas.
-   Because `package-lock.json` is gitignored, a different TypeScript patch version on another machine could in theory print a type differently and fail `schemas:check`. This has not been tested.
-   The guide's effect on agent answers is not measured.
-   `llms.txt` links point at `dev`, so they resolve only once the files are on that branch.
-   The low-code file is only as current as the last export. After changing a public block, parameter, placeholder or action in the module, export and regenerate it; nothing fails when this is forgotten, except `lowcode:validate` when the change breaks a reference.
-   Exporting is slow (the MCP server answers in about 30 s per element; the module and the sample take tens of minutes) and needs Service Studio and an approval.
-   The file records the module version it was read from (`module.moduleVersion`), which can lag the library version in `package.json` (the module is bumped at release).
-   CI does not run the export: only `lowcode:validate` runs in the build, so renaming or removing a public `OutSystems.Maps` function that a `jsApi` entry points at fails the build, but a change in the module is only seen after the next export.
-   A change to the shared scripts has to be copied to the Charts and Data Grid repositories.
-   Exports made before `export.json` existed are refused: export again before regenerating.
-   The low-code file is about 130 KB. It is meant to be looked up, not loaded whole.

## Links

-   `scripts/generate-schemas.js`, `scripts/generate-llms-full.js`
-   `scripts/export-lowcode-source.js`, `scripts/generate-lowcode.js`
-   Sample module: https://outsystemsui.outsystems.com/OutSystemsMapsSample/

## Date

2026-12-09 (low-code surface added 2026-12-10; guide moved to `guides/`, `lowcode:validate` added to the build and `export.json` added 2026-12-15)
