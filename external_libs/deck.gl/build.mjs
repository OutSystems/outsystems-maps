// Builds dist/deckgl_bundle.js: the deck.gl standalone UMD bundle (global `deck`), rebuilt with the
// settings upstream uses for dist.min.js (ocular-bundle: esbuild, UMD, h3-js external) so we can
// pin its transitive dependencies (see package.json "overrides").
import { build, transform } from 'esbuild';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const pkg = require('./package.json');

// Installed version of a package, resolved from `from` (packages don't all export ./package.json).
const version = (name, from = import.meta.dirname) => {
	let dir = dirname(require.resolve(name, { paths: [from] }));
	while (
		!existsSync(join(dir, 'package.json')) ||
		JSON.parse(readFileSync(join(dir, 'package.json'))).name !== name
	) {
		if (dirname(dir) === dir) throw new Error(`package.json of ${name} not found`);
		dir = dirname(dir);
	}
	return { dir, version: JSON.parse(readFileSync(join(dir, 'package.json'))).version };
};

const coreDist = join(version('@deck.gl/core').dir, 'dist');
const xmlDir = version('@loaders.gl/xml', version('@deck.gl/geo-layers').dir).dir;
const fxpVersion = version('fast-xml-parser', xmlDir).version;

const banner = `/*!
 * deck.gl UMD bundle v${pkg.version}
 * Packages: deck.gl@${version('deck.gl').version}, fast-xml-parser@${fxpVersion}
 */
(function webpackUniversalModuleDefinition(root, factory) {
  if (typeof exports === 'object' && typeof module === 'object')
    module.exports = factory();
  else if (typeof define === 'function' && define.amd) define([], factory);
        else if (typeof exports === 'object') exports['deck'] = factory();
  else root['deck'] = factory();})(globalThis, function () {`;

const outfile = 'dist/deckgl_bundle.js';

const footer = `
      return __exports__;
      });`;

// @deck.gl/core only exports "."; the upstream bundle entry imports its scripting and debug files directly.
const deckCoreInternals = {
	name: 'deck-core-internals',
	setup(b) {
		b.onResolve({ filter: /^@deck\.gl\/core\/(scripting|debug)(\/.*)?$/ }, (args) => {
			const sub = args.path.replace('@deck.gl/core/', '');
			const file = sub === 'debug' ? 'debug/index.js' : `${sub}.js`;
			return { path: join(coreDist, file) };
		});
	},
};

// Same as upstream: h3-js is not bundled and resolves to globalThis.h3.
const h3Global = {
	name: 'h3-global',
	setup(b) {
		b.onResolve({ filter: /^h3-js$/ }, () => ({ path: 'h3-js', namespace: 'h3-global' }));
		b.onLoad({ filter: /.*/, namespace: 'h3-global' }, () => ({
			contents: 'module.exports = globalThis.h3 || {};',
			loader: 'js',
		}));
	},
};

await build({
	entryPoints: ['src/index.js'],
	outfile,
	bundle: true,
	minify: true,
	format: 'iife',
	globalName: '__exports__',
	platform: 'browser',
	target: ['chrome110', 'firefox110', 'safari15'],
	legalComments: 'eof',
	banner: { js: banner },
	footer: { js: footer },
	plugins: [deckCoreInternals, h3Global],
	logLevel: 'info',
});

// esbuild writes "\t" in string literals as a raw tab, and OutSystems Script elements turn raw tabs
// into four spaces, which changes those strings. Write each tab as the escape "\t" instead, then
// check the code is the same: minifying both versions must give the same output.
const code = readFileSync(outfile, 'utf8');
const escaped = code.replaceAll('\t', '\\t');
const [before, after] = await Promise.all([code, escaped].map((c) => transform(c, { minify: true })));
if (before.code !== after.code) throw new Error('Escaping the tabs in the bundle changed its code');
writeFileSync(outfile, escaped);
console.log(`Escaped ${escaped.length - code.length} tab(s) in ${outfile}`);
