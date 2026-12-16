---
name: updating-bundled-libraries
description: >-
  Checklist for bumping a third-party library that OutSystems Maps bundles or
  type-checks against: @googlemaps/markerclusterer, terra-draw and its Google
  adapter, deck.gl, loaders.gl, Leaflet and its plugins, @types/google.maps.
  Use when asked to update, upgrade or bump one of these libraries, review a
  Dependabot PR for them, or work out which files a library bump must touch.
---

# Updating bundled libraries

OutSystems loads JavaScript as static files, so some libraries are copied or pre-bundled into the repo and others exist only as type-only `devDependencies`. The files a bump must touch differ per library. Based on the bump PRs #279, #280 and #281 and on `external_libs/README.md` (ADR-0005 has the rationale).

## When to Use

- Bumping, upgrading or reviewing a bump of any library in the table below.
- Asking which files a library version change touches.

## When NOT to Use

- Adding a new library: follow "Adding a new library" in `external_libs/README.md`.
- Changing map behavior or provider code: see `using-outsystems-maps` and `CLAUDE.md`.

## Which files each bump touches

| Library | Files to change |
|---|---|
| `@googlemaps/markerclusterer` | Root `package.json`; replace `src/Files/Google/Google.MarkerClusterer.min.js` with the new `dist` build from unpkg; update the Version, Date and Source lines for it in `src/Files/Google/README.MD` |
| `terra-draw`, `terra-draw-google-maps-adapter` | Root `package.json` only (#281 changed nothing else) |
| `@deck.gl/*` | Root `package.json` types: keep all `@deck.gl/*` packages on the same version (#280 moved all four to 9.4.1). Also the bundle in `external_libs/deck.gl/`: its `package.json` (`deck.gl` version and the overrides) and `package-lock.json`, rebuilt `dist/deckgl_bundle.js`, and its `README.md` version table |
| `@loaders.gl/*` | The bundle in `external_libs/loaders.gl/`: its `package.json` and `package-lock.json`, rebuilt `dist/loaders.gl.js`, and its `README.md` version table; also the root `package.json` types, kept on the same version as the bundle |
| Leaflet and plugins (`Leaflet.Draw`, `Leaflet.Editable`, `Leaflet.Path.Drag`, `Leaflet.Routing.Machine`) | Replace the files in `src/Files/Leaflet/` and update that library's Version and Date in `src/Files/Leaflet/README.MD` |
| `@types/leaflet`, `@types/google.maps` | Root `package.json` (type-only). A `@types/leaflet` bump was rolled back once, so run `npm run build` before opening the PR |

## Steps

1. Find the row above for the library. If it is not there, stop and read `external_libs/README.md` and the README in `src/Files/`.
2. Make the changes in that row. Do not hand-edit generated or minified files except to replace them with the upstream build.
3. For `@loaders.gl/*` or `@deck.gl/*`, rebuild inside the subfolder (`external_libs/loaders.gl` or `external_libs/deck.gl`):
   ```bash
   cd external_libs/loaders.gl   # or external_libs/deck.gl
   npm install
   npm run build
   ```
   The subfolder pins Node and npm with Volta (see `external_libs/README.md`). Commit the rebuilt `dist/`. The `@xmldom/xmldom` override is a security fix: keep it on the latest patch when updating the bundle. For deck.gl, follow `external_libs/deck.gl/README.md`: pin the overrides to the new deck.gl's lockfile, keep `fast-xml-parser` at 5.7.0 or later, and replace the OutSystems `deckgl_bundle` script with `dist/deckgl_bundle.js`.
4. Look for stale version mentions: search the repo for the old version string. `CLAUDE.md` points to `package.json` and the `src/Files` READMEs instead of repeating versions; `ARCHITECTURE.md` still lists some versions.
5. Run `npm run build`. It also runs `llms:check` and `schemas:check`, which fail if the public API or docs the generators read have changed; run the command the error names and commit the result.
6. Smoke-test affected features on both providers when the library is used at runtime (clusters, drawing, file layers, directions).
7. Open the PR following `CONTRIBUTING.md` (title `<JIRA-ID> description`, labels, test steps).

## Dependabot settings

`.github/dependabot.yml` uses weekly runs, a 7-day cooldown and ignores major updates. `.npmrc` sets `min-release-age=7`. A library that must move to a new major is a manual bump.

## Common mistakes

- Bumping `package.json` for `@googlemaps/markerclusterer` without replacing the `.min.js`: the runtime uses the copied file, not the npm package.
- Bumping `@loaders.gl/*` in the root only: the runtime uses `external_libs/loaders.gl/dist/loaders.gl.js`.
- Bumping `@deck.gl/*` in the root only, or pasting the upstream `deck.gl/dist.min.js` into the `deckgl_bundle` script: the runtime uses `external_libs/deck.gl/dist/deckgl_bundle.js`, and the upstream file brings back the flagged fast-xml-parser code (RPM-7557).
- Forgetting the README Version and Date lines in `src/Files/*/README.MD`.
- Moving deck.gl packages to different versions from each other.
