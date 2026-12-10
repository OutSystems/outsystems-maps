/**
 * Generates machine-readable context for agents and tools from the TypeScript
 * sources, so it cannot drift from the code:
 *
 *   schemas/outsystems-maps.config.schema.json  JSON Schema of the configuration
 *       classes (map, marker, shape, drawing tools, layers, search places) of
 *       every provider. The library copies every JSON key onto the config
 *       object (AbstractConfiguration), so the public fields of these classes
 *       are the accepted keys.
 *   schemas/outsystems-maps.api.json            Public API functions (exported
 *       from the OutSystems.Maps namespaces), enums and response constants.
 *
 *   node scripts/generate-schemas.js          write the files
 *   node scripts/generate-schemas.js --check  exit 1 if they are stale
 *
 * Output is deterministic: sorted keys, repo-relative paths, no line numbers,
 * no dates and no package version (the release task bumps the version in a
 * [skip ci] commit without regenerating, which would break --check).
 */
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'schemas');
const CONFIG_SCHEMA_FILE = path.join(OUT_DIR, 'outsystems-maps.config.schema.json');
const API_FILE = path.join(OUT_DIR, 'outsystems-maps.api.json');

const MAX_OBJECT_DEPTH = 3;
const TYPE_FORMAT = ts.TypeFormatFlags.UseFullyQualifiedType | ts.TypeFormatFlags.NoTruncation;

// ---------------------------------------------------------------------------
// Program and AST helpers
// ---------------------------------------------------------------------------

const createProgram = () => {
	const configPath = path.join(ROOT, 'tsconfig.json');
	const { config, error } = ts.readConfigFile(configPath, ts.sys.readFile);
	if (error) {
		throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'));
	}
	const parsed = ts.parseJsonConfigFileContent(config, ts.sys, ROOT);
	const options = { ...parsed.options, noEmit: true, outFile: undefined };
	return ts.createProgram(parsed.fileNames, options);
};

const relativeFile = (node) => path.relative(ROOT, node.getSourceFile().fileName).replaceAll('\\', '/');

/** Dotted namespace path of a node, e.g. OSFramework.Maps.Enum */
const namespaceOf = (node) => {
	const names = [];
	for (let current = node.parent; current; current = current.parent) {
		if (ts.isModuleDeclaration(current)) {
			names.unshift(current.name.text);
		}
	}
	// `namespace A.B.C {}` is a single declaration whose name is already dotted
	return names.join('.');
};

const hasModifier = (node, kind) => !!node.modifiers?.some((modifier) => modifier.kind === kind);

const isPublicInstanceMember = (declaration) =>
	!hasModifier(declaration, ts.SyntaxKind.PrivateKeyword) &&
	!hasModifier(declaration, ts.SyntaxKind.ProtectedKeyword) &&
	!hasModifier(declaration, ts.SyntaxKind.StaticKeyword);

const walk = (program, visit) => {
	for (const sourceFile of program.getSourceFiles()) {
		if (sourceFile.isDeclarationFile || !sourceFile.fileName.startsWith(ROOT.replaceAll('\\', '/'))) {
			continue;
		}
		const recurse = (node) => {
			visit(node);
			ts.forEachChild(node, recurse);
		};
		recurse(sourceFile);
	}
};

// Normalize line endings: sources may be checked out with CRLF, and the escaped
// "\r\n" inside JSON strings would differ between machines and fail --check.
const docOf = (checker, symbol) =>
	ts.displayPartsToString(symbol.getDocumentationComment(checker)).replace(/\r\n?/g, '\n').trim();

const compareStrings = (a, b) => {
	if (a < b) {
		return -1;
	}
	return a > b ? 1 : 0;
};

const byKey = (entries) => Object.fromEntries(entries.sort(([a], [b]) => compareStrings(a, b)));

// ---------------------------------------------------------------------------
// Type -> JSON Schema
// ---------------------------------------------------------------------------

const typeName = (checker, type) => checker.typeToString(type, undefined, TYPE_FORMAT);

const isEnumUnion = (type) =>
	type.isUnion() && type.types.length > 0 && type.types.every((member) => member.flags & ts.TypeFlags.EnumLiteral);

const isMethodLike = (declaration) => ts.isMethodSignature(declaration) || ts.isMethodDeclaration(declaration);

const isExternalType = (type) => {
	const declarations = type.getSymbol()?.declarations ?? [];
	return (
		declarations.length > 0 && declarations.every((declaration) => declaration.getSourceFile().isDeclarationFile)
	);
};

const isEnumType = (type) => isEnumUnion(type) || (type.flags & ts.TypeFlags.EnumLiteral && type.isLiteral());

const enumToSchema = (checker, type) => {
	const members = type.isUnion() ? type.types : [type];
	const values = members.map((member) => member.value);
	return {
		type: typeof values[0] === 'number' ? 'number' : 'string',
		enum: values,
		'x-ts-type': typeName(checker, type),
	};
};

/** Schema for string, number and boolean types, or undefined when `type` is none of them. */
const primitiveToSchema = (type) => {
	const { flags } = type;
	if (flags & ts.TypeFlags.StringLike) {
		return type.isStringLiteral() ? { const: type.value } : { type: 'string' };
	}
	if (flags & ts.TypeFlags.NumberLike) {
		return { type: 'number' };
	}
	if (flags & ts.TypeFlags.BooleanLike) {
		return { type: 'boolean' };
	}
	return undefined;
};

const unionToSchema = (checker, type, depth, seen) => {
	const members = type.types.filter(
		(member) =>
			!(member.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)) &&
			// Callable alternatives (e.g. `number | (() => number)`) are not JSON values.
			!(member.flags & ts.TypeFlags.Object && member.getCallSignatures().length > 0)
	);
	if (members.every((member) => member.flags & ts.TypeFlags.BooleanLike)) {
		return { type: 'boolean' };
	}
	const schemas = members.map((member) => typeToSchema(checker, member, depth, seen));
	return schemas.length === 1 ? schemas[0] : { anyOf: schemas };
};

const objectToSchema = (checker, type, depth, seen) => {
	if (type.getCallSignatures().length > 0) {
		return {};
	}
	// Types from third-party typings (google.maps, leaflet, ...) are huge and not part of this library.
	if (isExternalType(type) || depth >= MAX_OBJECT_DEPTH || seen.has(type)) {
		return { type: 'object', 'x-ts-type': typeName(checker, type) };
	}
	const nextSeen = new Set(seen).add(type);
	return {
		type: 'object',
		'x-ts-type': typeName(checker, type),
		properties: propertiesToSchema(checker, type, depth + 1, nextSeen, (declaration) => !isMethodLike(declaration)),
	};
};

const typeToSchema = (checker, type, depth, seen) => {
	if (isEnumType(type)) {
		return enumToSchema(checker, type);
	}
	const primitive = primitiveToSchema(type);
	if (primitive) {
		return primitive;
	}
	if (type.isUnion()) {
		return unionToSchema(checker, type, depth, seen);
	}
	if (checker.isArrayType(type)) {
		const [element] = checker.getTypeArguments(type);
		return { type: 'array', items: element ? typeToSchema(checker, element, depth, seen) : {} };
	}
	if (type.flags & ts.TypeFlags.Object) {
		return objectToSchema(checker, type, depth, seen);
	}
	return {};
};

/** Properties of `type` as a schema `properties` map. No `required`: configs are partial. */
const propertiesToSchema = (checker, type, depth, seen, accept) => {
	const entries = [];
	for (const property of checker.getPropertiesOfType(type)) {
		const declaration = property.valueDeclaration ?? property.declarations?.[0];
		if (!declaration || property.name.startsWith('__@') || !accept(declaration, property)) {
			continue;
		}
		const propertyType = checker.getTypeOfSymbolAtLocation(property, declaration);
		const schema = typeToSchema(checker, propertyType, depth, seen);
		const description = docOf(checker, property);
		if (description) {
			schema.description = description;
		}
		entries.push([property.name, schema]);
	}
	return byKey(entries);
};

// ---------------------------------------------------------------------------
// Config schema
// ---------------------------------------------------------------------------

/** True when `type` is, or inherits from, OSFramework.Maps.Configuration.AbstractConfiguration. */
const inheritsAbstractConfiguration = (checker, type, seen = new Set()) => {
	if (seen.has(type)) {
		return false;
	}
	seen.add(type);
	return (checker.getBaseTypes(type) ?? []).some(
		(base) =>
			base.getSymbol()?.name === 'AbstractConfiguration' || inheritsAbstractConfiguration(checker, base, seen)
	);
};

const buildConfigSchema = (program, checker) => {
	const defs = [];
	walk(program, (node) => {
		if (!ts.isClassDeclaration(node) || !node.name) {
			return;
		}
		const type = checker.getTypeAtLocation(node);
		if (!inheritsAbstractConfiguration(checker, type)) {
			return;
		}
		const properties = propertiesToSchema(
			checker,
			type,
			0,
			new Set(),
			(declaration) =>
				ts.isPropertyDeclaration(declaration) &&
				isPublicInstanceMember(declaration) &&
				!declaration.name.getText().startsWith('_')
		);
		const symbol = checker.getSymbolAtLocation(node.name);
		defs.push([
			`${namespaceOf(node)}.${node.name.text}`,
			{
				type: 'object',
				description: (symbol && docOf(checker, symbol)) || undefined,
				'x-source': relativeFile(node),
				'x-abstract': hasModifier(node, ts.SyntaxKind.AbstractKeyword) || undefined,
				properties,
			},
		]);
	});
	if (defs.length === 0) {
		throw new Error('No configuration classes found; the generator needs updating.');
	}
	return {
		$schema: 'https://json-schema.org/draft/2020-12/schema',
		title: 'OutSystems Maps configuration objects',
		description:
			'Generated by scripts/generate-schemas.js from every class that extends ' +
			'OSFramework.Maps.Configuration.AbstractConfiguration (map, marker, shape, drawing tools, layers and ' +
			'search places configs, per provider). The library copies every JSON key onto the config object, so ' +
			'the public fields are the accepted keys. All keys are optional. Fields typed as plain strings in the ' +
			'source may accept only certain values; this schema cannot know which. Config classes are provider ' +
			'specific: pick the one for the provider in use (Google, Leaflet, TerraDraw, deckgl).',
		$defs: byKey(defs),
	};
};

// ---------------------------------------------------------------------------
// API metadata
// ---------------------------------------------------------------------------

const API_NAMESPACE_PREFIX = 'OutSystems.Maps';

/**
 * Exported functions of the OutSystems.Maps namespaces. The legacy top-level
 * namespaces (MapAPI.*, PlacesAPI.*) only forward to these and log a warning,
 * so they are not listed.
 */
const buildApi = (program, checker) => {
	const apis = new Map();
	walk(program, (node) => {
		if (
			!ts.isFunctionDeclaration(node) ||
			!node.name ||
			!node.body ||
			!hasModifier(node, ts.SyntaxKind.ExportKeyword) ||
			!ts.isModuleBlock(node.parent)
		) {
			return;
		}
		const namespace = namespaceOf(node);
		if (namespace !== API_NAMESPACE_PREFIX && !namespace.startsWith(`${API_NAMESPACE_PREFIX}.`)) {
			return;
		}
		const symbol = checker.getSymbolAtLocation(node.name);
		const signature = checker.getSignatureFromDeclaration(node);
		const entry = apis.get(namespace) ?? { sources: new Set(), functions: [] };
		entry.sources.add(relativeFile(node));
		entry.functions.push([
			node.name.text,
			{
				description: (symbol && docOf(checker, symbol)) || undefined,
				parameters: node.parameters.map((parameter) => ({
					name: parameter.name.getText(),
					type: typeName(checker, checker.getTypeAtLocation(parameter)),
					optional: !!(parameter.questionToken || parameter.initializer) || undefined,
				})),
				returns: typeName(checker, signature.getReturnType()),
			},
		]);
		apis.set(namespace, entry);
	});
	return byKey(
		[...apis].map(([namespace, { sources, functions }]) => [
			namespace,
			{ 'x-source': [...sources].sort(compareStrings), functions: byKey(functions) },
		])
	);
};

const buildEnums = (program, checker) => {
	const enums = [];
	walk(program, (node) => {
		if (!ts.isEnumDeclaration(node) || !/^(OSFramework\.Maps|Provider)(\.|$)/.test(namespaceOf(node))) {
			return;
		}
		const values = node.members.map((member) => [member.name.getText(), checker.getConstantValue(member)]);
		const symbol = checker.getSymbolAtLocation(node.name);
		enums.push([
			`${namespaceOf(node)}.${node.name.text}`,
			{
				description: (symbol && docOf(checker, symbol)) || undefined,
				'x-source': relativeFile(node),
				values: Object.fromEntries(values),
			},
		]);
	});
	return byKey(enums);
};

const literalValue = (expression) => {
	if (ts.isStringLiteralLike(expression)) {
		return expression.text;
	}
	if (ts.isObjectLiteralExpression(expression)) {
		return byKey(
			expression.properties
				.filter(ts.isPropertyAssignment)
				.map((property) => [
					property.name.getText().replace(/^['"]|['"]$/g, ''),
					literalValue(property.initializer),
				])
		);
	}
	return undefined;
};

/** Response objects such as Success and Unsupported, declared next to the ErrorCodes enum. */
const buildResponseConstants = (program) => {
	const constants = [];
	walk(program, (node) => {
		if (
			ts.isVariableDeclaration(node) &&
			node.initializer &&
			ts.isObjectLiteralExpression(node.initializer) &&
			namespaceOf(node) === 'OSFramework.Maps.Enum'
		) {
			constants.push([node.name.getText(), literalValue(node.initializer)]);
		}
	});
	return byKey(constants);
};

const buildApiFile = (program, checker) => {
	const api = buildApi(program, checker);
	if (Object.keys(api).length === 0) {
		throw new Error('No public API functions found; the generator needs updating.');
	}
	return {
		description:
			'Generated by scripts/generate-schemas.js from the TypeScript sources. `api` lists the exported functions ' +
			'of each OutSystems.Maps namespace (the legacy top-level MapAPI.* and PlacesAPI.* forwarders are not ' +
			'listed). `enums` are the enums under OSFramework.Maps (including ErrorCodes) and Provider (provider constants such as the Leaflet Directions providers and travel modes); commented-out members are ' +
			'already excluded by the compiler. `responseConstants` are the Success and Unsupported response objects.',
		api,
		enums: buildEnums(program, checker),
		responseConstants: buildResponseConstants(program),
	};
};

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

const INTERNAL_HOSTS = ['atlassian.net', 'slack.com', 'figma.com', 'dev.azure.com'];

const serialize = (value) => {
	const text = JSON.stringify(value, null, '\t') + '\n';
	for (const host of INTERNAL_HOSTS) {
		if (text.includes(host)) {
			throw new Error(`Internal host "${host}" found in generated schema; remove it from the source comments.`);
		}
	}
	return text;
};

const main = () => {
	const program = createProgram();
	const checker = program.getTypeChecker();
	const outputs = [
		[CONFIG_SCHEMA_FILE, serialize(buildConfigSchema(program, checker))],
		[API_FILE, serialize(buildApiFile(program, checker))],
	];

	if (process.argv.includes('--check')) {
		const stale = outputs.filter(([file, text]) => {
			const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n') : '';
			return current !== text;
		});
		if (stale.length > 0) {
			console.error(`Out of date: ${stale.map(([file]) => path.relative(ROOT, file)).join(', ')}`);
			console.error('Run: npm run schemas:generate');
			process.exit(1);
		}
		console.log('schemas/ is up to date.');
		return;
	}

	fs.mkdirSync(OUT_DIR, { recursive: true });
	for (const [file, text] of outputs) {
		fs.writeFileSync(file, text);
		console.log(`Wrote ${path.relative(ROOT, file)} (${text.split('\n').length} lines).`);
	}
};

main();
