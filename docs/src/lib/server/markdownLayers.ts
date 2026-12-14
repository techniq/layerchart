import type { ComponentCatalog } from '@layerstack/docs/catalog';
import { extractExampleReferences } from '@layerstack/docs/content';
import { componentLayers, intersectExampleLayers } from '$lib/utils/layers.js';
import { nativeWebGLExamples, webglExamples } from 'virtual:webgl-examples';

const allCatalogs = import.meta.glob<ComponentCatalog>('/src/examples/catalog/*.json', {
	import: 'default'
});

/**
 * Layers supported by every example referenced in a markdown page, so the page-wide layer toggle
 * only offers layers that all of its examples can render.  WebGL is offered as on a component's page:
 * where Canvas is, when any of the page's examples has a WebGL version.
 *
 * Computed on the server so pages don't download example catalogs just to build the toggle.
 */
export async function getMarkdownLayers(
	markdown: string,
	defaultComponent?: string
): Promise<string[]> {
	const refs = extractExampleReferences(markdown);
	const exampleLayers = await Promise.all(
		refs.map(async (ref) => {
			if (ref.kind !== 'component') return [];
			const component = ref.component ?? defaultComponent;
			if (!component) return [];

			const catalogPath = `/src/examples/catalog/${component}.json`;
			const catalog = catalogPath in allCatalogs ? await allCatalogs[catalogPath]() : null;
			const usages = catalog?.examples.find((e) => e.name === ref.name)?.components ?? [];
			return intersectExampleLayers(usages, componentLayers[component] ?? [], component);
		})
	);

	const constrained = exampleLayers.filter((layers) => layers.length > 0);
	if (constrained.length === 0) return [];
	const layers = constrained.reduce((acc, next) => acc.filter((l) => next.includes(l)));

	const hasWebGL = refs.some((ref) => {
		if (ref.kind !== 'component') return false;
		const key = `${ref.component ?? defaultComponent}/${ref.name}`;
		return key in webglExamples || nativeWebGLExamples.has(key);
	});
	return hasWebGL && layers.includes('canvas') ? [...layers, 'webgl'] : layers;
}
