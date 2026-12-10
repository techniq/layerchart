/**
 * Resolve what the docs' Vite config does: `$lib`, `$static`, `$examples`, `$app/*`, `~icons/*`,
 * extensionless imports, JSON without import attributes, and CSS.
 */
import { readFileSync, statSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DOCS = new URL('../../', import.meta.url);
const SHIMS = new URL('./shims/', import.meta.url);

const ALIASES: [prefix: string, target: URL][] = [
	['$lib/', new URL('src/lib/', DOCS)],
	['$static/', new URL('static/', DOCS)],
	['$examples/', new URL('src/examples/', DOCS)]
];
const MODULES: Record<string, URL> = {
	'$app/server': new URL('app-server.ts', SHIMS),
	'$app/state': new URL('app-state.ts', SHIMS),
	'$app/environment': new URL('app-environment.ts', SHIMS)
};
const EXTENSIONS = ['', '.ts', '.js', '.svelte.ts', '.svelte.js', '/index.ts', '/index.js'];

const isFile = (url: URL) => {
	try {
		return statSync(url).isFile();
	} catch {
		return false;
	}
};

/** Vite resolves imports without extensions (and `.js` naming a `.ts` file); Node doesn't */
function withExtension(url: URL): URL | undefined {
	const base = url.href.replace(/\.js$/, '');
	for (const ext of [...EXTENSIONS, '.js'].map((e) => e)) {
		const candidate = new URL(base + ext);
		if (isFile(candidate)) return candidate;
	}
	if (isFile(url)) return url;
}

registerHooks({
	resolve(specifier, context, nextResolve) {
		if (MODULES[specifier]) return { url: MODULES[specifier].href, shortCircuit: true };
		if (specifier.startsWith('~icons/')) {
			return { url: new URL('Icon.svelte', SHIMS).href, shortCircuit: true };
		}
		for (const [prefix, target] of ALIASES) {
			if (specifier.startsWith(prefix)) {
				const url = withExtension(new URL(specifier.slice(prefix.length), target));
				if (url) return { url: url.href, shortCircuit: true };
			}
		}
		const fromDocs =
			context.parentURL?.startsWith(DOCS.href) && !context.parentURL.includes('/node_modules/');
		if (fromDocs && (specifier.startsWith('./') || specifier.startsWith('../'))) {
			const [path, query] = specifier.split('?');
			const url = withExtension(new URL(path, context.parentURL));
			if (url) return { url: url.href + (query ? `?${query}` : ''), shortCircuit: true };
		}
		return nextResolve(specifier, context);
	},

	load(url, context, nextLoad) {
		const [path, query] = url.split('?');
		if (query === 'raw') {
			return {
				format: 'module',
				shortCircuit: true,
				source: `export default ${JSON.stringify(readFileSync(new URL(path), 'utf8'))};`
			};
		}
		if (path.endsWith('.json') && url.startsWith('file:')) {
			return {
				format: 'module',
				shortCircuit: true,
				source: `export default ${readFileSync(new URL(path), 'utf8')};`
			};
		}
		if (/\.(css|pcss|scss)$/.test(path))
			return { format: 'module', shortCircuit: true, source: '' };
		return nextLoad(url, context);
	}
});

export { fileURLToPath, pathToFileURL };
