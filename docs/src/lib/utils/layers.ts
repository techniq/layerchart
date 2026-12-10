import { allComponents } from 'content-collections';
import type { ComponentUsageInExample } from '@layerstack/docs/catalog';

/**
 * Map of component name -> supported layers, derived from markdown frontmatter.
 * Components with an empty `layers` array (e.g. Chart, Svg, Canvas, Html) are
 * treated as layer-agnostic and are skipped during intersection.
 */
export const componentLayers: Record<string, string[]> = Object.fromEntries(
	allComponents.map((c) => [c.name, c.layers])
);

/**
 * Components that render outside any `<Svg|Canvas|Html>` layer (e.g. Legend,
 * CircleLegend, GeoLegend) and therefore don't constrain layer choice for the
 * rest of the chart. Marked via `withinLayer: false` in markdown frontmatter.
 */
const outsideLayerComponents = new Set(
	allComponents.filter((c) => c.withinLayer === false).map((c) => c.name)
);

/**
 * The layers every component an example uses (and the page's own, unless it's drawn outside a
 * layer) supports, or `null` if none constrains them.
 */
function usedLayers(
	usages: Pick<ComponentUsageInExample, 'component'>[],
	pageComponentLayers: string[],
	pageComponent?: string
): string[] | null {
	const sources: string[][] = [];
	if (
		pageComponentLayers.length > 0 &&
		!(pageComponent && outsideLayerComponents.has(pageComponent))
	)
		sources.push(pageComponentLayers);
	for (const { component } of usages) {
		if (outsideLayerComponents.has(component)) continue;
		const layers = componentLayers[component];
		if (!layers || layers.length === 0) continue;
		sources.push(layers);
	}
	if (sources.length === 0) return null;
	return sources.reduce((acc, next) => acc.filter((l) => next.includes(l)));
}

/**
 * Compute the supported layers for an example by intersecting the layers
 * of the page component and every component it uses.
 *
 * The page component participates because catalogs don't always list it
 * (e.g. `<Marker>` is supplied via props on a child, not used as an element),
 * unless it's drawn outside any layer (`pageComponent`, ex. `GeoLegend`): then
 * the example's chart decides (ex. its `GeoPath`'s `[svg, canvas]`).
 *
 * - Components not in the registry are skipped (assumed layer-agnostic).
 * - Components whose frontmatter `layers` is empty are skipped.
 * - Returns `pageComponentLayers` if no component constrains the set, or if
 *   the intersection is empty (which would leave the toggle with no options).
 */
export function intersectExampleLayers(
	usages: Pick<ComponentUsageInExample, 'component'>[],
	pageComponentLayers: string[],
	pageComponent?: string
): string[] {
	const layers = usedLayers(usages, pageComponentLayers, pageComponent);
	return layers?.length ? layers : pageComponentLayers;
}

/** The layers LayerChart draws in itself (WebGL is offered where Canvas is) */
const coreLayers = ['svg', 'canvas', 'html'];

/**
 * A component page's layers: its own, or for one drawn outside any layer (ex. `GeoLegend`), those
 * every one of its examples' charts can draw in, where any narrows them (ex. a `GeoPath`'s); else
 * its own (ex. `Legend`'s examples, legends alone or in a bare `Chart`)
 */
export function componentPageLayers(
	component: string,
	pageComponentLayers: string[],
	examples: { components?: Pick<ComponentUsageInExample, 'component'>[] }[]
): string[] {
	if (!outsideLayerComponents.has(component)) return pageComponentLayers;
	const constrained = examples
		.map((example) => usedLayers(example.components ?? [], pageComponentLayers, component))
		.filter(
			(layers): layers is string[] =>
				layers != null && layers.length > 0 && !coreLayers.every((l) => layers.includes(l))
		);
	if (constrained.length === 0) return pageComponentLayers;
	const layers = constrained.reduce((acc, next) => acc.filter((l) => next.includes(l)));
	return layers.length > 0 ? layers : pageComponentLayers;
}
