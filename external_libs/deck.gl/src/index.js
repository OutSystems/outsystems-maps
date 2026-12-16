// Same entry as the upstream deck.gl 9.4.1 standalone bundle (dist.min.js):
// modules/main/bundle.ts, with modules/core/bundle/index.ts inlined.
// Keep the exports identical so window.deck keeps the same API.

import * as LumaGL from '@deck.gl/core/scripting/lumagl';
import * as LoadersGL from '@deck.gl/core/scripting/loadersgl';
import { H3HexagonLayer } from '@deck.gl/geo-layers';
import * as h3 from 'h3-js';

globalThis.luma = globalThis.luma || {};
globalThis.loaders = globalThis.loaders || {};

Object.assign(globalThis.luma, LumaGL);
Object.assign(globalThis.loaders, LoadersGL);

export * from '@deck.gl/core';
export { register as _registerLoggers } from '@deck.gl/core/debug';
export { default as DeckGL } from '@deck.gl/core/scripting/deckgl';

export * from '@deck.gl/layers';
export * from '@deck.gl/aggregation-layers';
export * from '@deck.gl/extensions';
export * from '@deck.gl/geo-layers';
export * from '@deck.gl/google-maps';
export * from '@deck.gl/mesh-layers';
export * from '@deck.gl/mapbox';
export * from '@deck.gl/maplibre';
export * from '@deck.gl/widgets';

// h3-js is not bundled (same as upstream). build.mjs resolves it to `globalThis.h3 || {}` once, when this
// bundle loads, so h3-js must be loaded before it; loading h3-js later has no effect. Same check as upstream.
H3HexagonLayer._checkH3Lib = () => {
	const installHelp =
		'include the <script src="https://unpkg.com/h3-js@^4.0.0"></script> tag before the deck.gl script tag. https://deck.gl/docs/api-reference/geo-layers/h3-hexagon-layer';
	if (!h3) {
		throw new Error(`To use H3 functionality, ${installHelp}`);
	} else if (h3.polyfill && !h3.polygonToCells) {
		throw new Error(`Incompatible h3-js version. ${installHelp}`);
	}
};
