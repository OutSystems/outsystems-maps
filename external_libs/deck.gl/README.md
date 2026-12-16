# deck.gl external bundle

This sub-project rebuilds the deck.gl standalone UMD bundle (global `deck`) that the OutSystems Maps module loads as the `deckgl_bundle.js` script. It replaces the prebuilt `dist.min.js` from the `deck.gl` npm package (see [ADR-0005](../../docs-internal/adr/ADR-0005-Self-Contained-Bundling-of-NPM-Only-Runtime-Libraries.md)).

## Why it is rebuilt

The prebuilt `deck.gl@9.4.1/dist.min.js` contains `fast-xml-parser@5.5.11` (through `@deck.gl/geo-layers` → `@loaders.gl/wms` → `@loaders.gl/xml`). Its `addExternalEntities` builds a `RegExp` from an entity name escaped with `/[.\-+*:]/g`, which SAST tools such as CodeQL flag as `js/incomplete-sanitization` (RPM-7557). Maps never calls `addEntity()` and doesn't use the WMS path, so this isn't exploitable, but the code is still shipped. `fast-xml-parser@5.7.0` and later no longer contain that code.

`src/index.js` and `build.mjs` follow the upstream bundle entry (`modules/main/bundle.ts`) and its `ocular-bundle` settings (esbuild, UMD wrapper, `h3-js` external), so `window.deck`, `window.luma` and `window.loaders` expose the same members as the upstream bundle.

## Versions

| Package | Version | Why |
|---|---|---|
| `deck.gl` | 9.4.1 | Same as the root `@deck.gl/*` `devDependencies` |
| `fast-xml-parser` (override) | 5.12.1 | No `addExternalEntities` regex |
| `fflate`, `image-size` (override) | 0.7.5, 2.3.0 | Fix npm audit advisories (GHSA-px8p-9vwx-vf98, GHSA-w3rx-r6r6-pgpr). Neither is in the bundle: `image-size` comes with the Node-only `texture-compressor`, and the bundle has no `fflate` code |
| `@luma.gl/*` (override) | 9.4.2 | Same as the upstream bundle |
| `@loaders.gl/*` (override) | 4.4.3, and 4.4.5 under `@luma.gl/gltf` | Same as the upstream bundle |
| `@math.gl/*` (override) | 4.1.0 | Same as the upstream bundle |
| `@probe.gl/*` (override) | 4.1.1 | Same as the upstream bundle |

The overrides pin every library in the bundle to the version in deck.gl 9.4.1's `yarn.lock`, so `fast-xml-parser` is the only one in the bundle that changes. Without them, npm resolves newer patch versions than the upstream bundle.

`fast-xml-parser` 5.7.0 replaced its entity handling. Only `window.deck._WMSLayer` (WMS `GetCapabilities`) reaches the XML parser; Maps doesn't use it. With the options `@loaders.gl/xml` passes, 5.5.11 and 5.12.1 return the same result for WMS capabilities XML with predefined, numeric and DOCTYPE entities, attributes, namespaces and CDATA.

Keep `deck.gl` on the same version as the root `@deck.gl/*` packages. When you update deck.gl, check whether its own `dist.min.js` still contains `replace(/[.\-+*:]/g`; if it doesn't, this sub-project can go.

## Build

```
cd external_libs/deck.gl
npm ci --ignore-scripts
npm run build
```

The build is reproducible: the same `package-lock.json` gives a byte-identical `dist/deckgl_bundle.js`.

esbuild writes `"\t"` inside string literals as a raw tab, and Service Studio turns raw tabs in a script into four spaces, which changes those strings. So after bundling, `build.mjs` writes each tab as the escape `\t`, and stops with an error if that changes the code (it compares both versions minified). The served script also gets a UTF-8 BOM, which is harmless.

Then, in the OutSystems Maps module:

1. Replace the content of the `deckgl_bundle` script with `dist/deckgl_bundle.js`.
2. Update the script's Description, which still names the unpkg `deck.gl@9.4.1/dist.min.js`, to: `deck.gl 9.4.1 UMD bundle, rebuilt from external_libs/deck.gl (fast-xml-parser 5.12.1). Don't replace it with the upstream dist.min.js.`
3. Publish it, then republish the modules that use Maps: the script is served from the consumer module's path.
4. To check what's live, fetch `/<ConsumerModule>/scripts/<MapsModule>.deckgl_bundle.js`, drop its first 3 bytes (the BOM) and compare it with `dist/deckgl_bundle.js`: they must be identical.
