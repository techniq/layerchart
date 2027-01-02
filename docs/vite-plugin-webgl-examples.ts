import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

/**
 * LayerChart's examples drawn with WebGL, for the layer toggle's `WebGL`.
 *
 * An example can be when it draws in a `<Layer>` with no `type` (so in the chart's
 * `settings.layer`) and every component it imports from `layerchart` (or `layerchart/geo`, `layerchart/graph`) is
 * one `@layerchart/webgl` exports too.  Its WebGL version (`<example>.svelte?webgl`) imports those
 * from `@layerchart/webgl` instead, whose `Layer` draws a `<WebGL>` scene for `settings.layer`
 * `webgl`, and whose marks draw their WebGL versions in it.
 *
 * `virtual:webgl-examples` lists them, as `<component>/<name>` (ex. `Points/basic`) to a loader
 * of the version's component and source, and `nativeWebGLExamples` those written with
 * `@layerchart/webgl` (ex. `Points/galaxy`), which draw with WebGL whatever the layer toggle.
 */
export function webglExamples({
	examplesDir = 'src/examples/components',
	webglIndex = '../packages/webgl/src/lib/index.ts'
}: {
	examplesDir?: string;
	webglIndex?: string;
} = {}): Plugin {
	const VIRTUAL = 'virtual:webgl-examples';
	const RESOLVED = '\0' + VIRTUAL;
	let root = process.cwd();
	/**
	 * What `@layerchart/webgl` exports, read as it's needed (not once at the start, so a component
	 * given a WebGL version while the dev server runs is found)
	 */
	const indexFile = () => path.resolve(root, webglIndex);
	const webglNames = () => webglExports(fs.readFileSync(indexFile(), 'utf-8'));

	return {
		name: 'webgl-examples',
		enforce: 'pre',
		configResolved(config) {
			root = config.root;
		},
		resolveId(id) {
			if (id === VIRTUAL) return RESOLVED;
		},
		load(id) {
			if (id === RESOLVED) {
				const dir = path.resolve(root, examplesDir);
				const names = webglNames();
				const entries: string[] = [];
				const native: string[] = [];
				for (const component of fs.readdirSync(dir).sort()) {
					const componentDir = path.join(dir, component);
					if (!fs.statSync(componentDir).isDirectory()) continue;
					for (const file of fs.readdirSync(componentDir).sort()) {
						if (!file.endsWith('.svelte')) continue;
						const key = `${component}/${file.slice(0, -'.svelte'.length)}`;
						const source = fs.readFileSync(path.join(componentDir, file), 'utf-8');
						if (isNativeWebGL(source)) {
							native.push(key);
							continue;
						}
						if (!toWebGL(source, names)) continue;
						const url = `/${examplesDir}/${component}/${file}`;
						entries.push(
							`${JSON.stringify(key)}: () => Promise.all([import(${JSON.stringify(`${url}?webgl`)}), import(${JSON.stringify(`${url}?webgl&raw`)})]).then(([module, raw]) => ({ component: module.default, source: cleanExampleSource(raw.default) }))`
						);
					}
				}
				return (
					// Its source cleaned as the core examples' are (ex. without `export { data }`)
					`import { cleanExampleSource } from '@layerstack/docs/examples';\n` +
					`export const webglExamples = {\n${entries.join(',\n')}\n};\n` +
					`export const nativeWebGLExamples = new Set(${JSON.stringify(native)});\n`
				);
			}

			const [file, query] = id.split('?');
			if (!query || !file.endsWith('.svelte')) return;
			const params = new URLSearchParams(query);
			if (!params.has('webgl')) return;
			this.addWatchFile(file);
			this.addWatchFile(indexFile());
			const source = toWebGL(fs.readFileSync(file, 'utf-8'), webglNames());
			if (source == null) throw new Error(`${file} has no WebGL version`);
			return params.has('raw') ? `export default ${JSON.stringify(source)};` : source;
		},
		// Whether an example qualifies can change with its source (or a new one), or with what
		// `@layerchart/webgl` exports
		configureServer(server) {
			server.watcher.add(indexFile());
			server.watcher.on('all', (_event, file) => {
				if (!file.includes(examplesDir) && path.resolve(file) !== indexFile()) return;
				for (const environment of Object.values(server.environments)) {
					const module = environment.moduleGraph.getModuleById(RESOLVED);
					if (module) environment.moduleGraph.invalidateModule(module);
				}
			});
		}
	};
}

/**
 * The names `@layerchart/webgl` exports by name: its own marks, and LayerChart's components that draw
 * in a WebGL scene as they are (its `export *` of LayerChart covers the rest, which draw in
 * LayerChart's own layers only)
 */
function webglExports(index: string) {
	const names = new Set<string>();
	for (const [, list] of index.matchAll(/^export \{([^}]*)\}/gm)) {
		for (const specifier of list.split(',')) {
			const name = specifier
				.trim()
				.split(/\s+as\s+/)
				.pop();
			if (name) names.add(name);
		}
	}
	return names;
}

/** Written with `@layerchart/webgl` (ex. a 3D chart in a `<WebGL>` layer) */
export function isNativeWebGL(source: string) {
	return /from '@layerchart\/webgl(\/webgl)?'/.test(source);
}

const IMPORT =
	/^([ \t]*)import \{([^}]*)\} from '(layerchart|layerchart\/geo|layerchart\/graph|layerchart\/hierarchy|layerchart\/force)';?$/gm;

/**
 * A canvas layer that is one only because LayerChart's `GeoRaster` draws in no other, so the
 * example can't leave its type out.  WebGL's draws in the chart's layer as other marks do.
 */
const CANVAS_ONLY_LAYER = /<Layer type="canvas">(?=(?:(?!<\/Layer>)[\s\S])*<GeoRaster\b)/g;

/** Layers, which draw in their own way whatever the toggle (ex. an `Html` layer of labels) */
const LAYERS = new Set(['Svg', 'Canvas', 'Html']);

/**
 * An example's source with its components imported from `@layerchart/webgl`, or `null` if it
 * can't draw with WebGL
 */
export function toWebGL(original: string, webglNames: Set<string>): string | null {
	const source = original.replace(CANVAS_ONLY_LAYER, '<Layer>');
	// Something drawn in the chart's layer (`settings.layer`): a `<Layer>` with no `type`, a
	// simplified chart, or a `Chart` drawing its `marks` in its own.  Layers of a given type (ex.
	// `<Layer type="html">` labels) draw as they do whatever the toggle, so they're kept.
	const simplified = /<(ArcChart|AreaChart|BarChart|LineChart|PieChart|ScatterChart)[\s>/]/.test(
		source
	);
	const layers = [...source.matchAll(/<Layer\b([^>]*)>/g)].map((m) => m[1]);
	const untyped = layers.some((attrs) => !/\btype\s*=|\{type\}/.test(attrs));
	// A type decided as it runs (ex. `type={layer}`) can't be told apart
	if (layers.some((attrs) => /\btype=\{|\{type\}/.test(attrs))) return null;
	const explicit = /<(Svg|Canvas|Html)[\s>]/.test(source);
	const chartOnly = /<Chart[\s>]/.test(source) && !layers.length && !explicit;
	if (/<WebGL[\s>]/.test(source)) return null;
	if (!simplified && !untyped && !chartOnly) return null;
	// Per-layer imports draw in their layer only
	if (/from 'layerchart\/(svg|canvas|html)'/.test(source)) return null;
	// Its own components could draw LayerChart's marks, which a WebGL scene doesn't
	if (/from '\.{1,2}\/[^']*\.svelte'/.test(source)) return null;

	let qualifies = true;
	const rewritten = source.replace(IMPORT, (_whole, indent: string, list: string, from: string) => {
		const kept: string[] = [];
		const moved: string[] = [];
		for (const raw of list.split(',')) {
			const specifier = raw.trim();
			if (!specifier) continue;
			const name = specifier.replace(/^type\s+/, '').split(/\s+as\s+/)[0];
			const isType = specifier.startsWith('type ');
			const alias = specifier.split(/\s+as\s+/).pop()!;
			const component =
				!isType && /^[A-Z]/.test(name) && new RegExp(`<${alias}[\\s.>/]`).test(source);
			if (!component || webglNames.has(name)) {
				// `@layerchart/webgl` exports all of LayerChart, its own marks in place of LayerChart's
				moved.push(specifier);
			} else {
				// A component `@layerchart/webgl` doesn't draw in its scene would draw nothing there
				// (LayerChart's own layers draw as they do whatever the toggle)
				if (!LAYERS.has(name)) qualifies = false;
				kept.push(specifier);
			}
		}
		// One name per line where the example lists them so
		const multiline = list.includes('\n');
		const names = (list: string[]) =>
			multiline
				? `{\n${list.map((name) => `${indent}\t${name}`).join(',\n')}\n${indent}}`
				: `{ ${list.join(', ')} }`;
		return [
			moved.length ? `${indent}import ${names(moved)} from '@layerchart/webgl';` : null,
			kept.length ? `${indent}import ${names(kept)} from '${from}';` : null
		]
			.filter(Boolean)
			.join('\n');
	});
	return qualifies && rewritten !== source ? rewritten : null;
}
