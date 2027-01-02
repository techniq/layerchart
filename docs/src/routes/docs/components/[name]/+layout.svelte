<script lang="ts">
	import { LoadingPlaceholder } from '@layerstack/docs/components';
	import { examples } from '@layerstack/docs/context';
	import PageHeader from '$lib/components/PageHeader.svelte';
	import PageLayers from '$lib/components/PageLayers.svelte';
	import { extractExampleReferences } from '@layerstack/docs/content';
	import { componentPageLayers, intersectExampleLayers } from '$lib/utils/layers.js';
	import { nativeWebGLExamples, webglExamples } from 'virtual:webgl-examples';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import { getSettings, type SettingsOptions } from 'layerchart';

	import LucideBlocks from '~icons/lucide/blocks';

	let { data, children } = $props();

	const { metadata } = $derived(data);

	// Derive examples reactively so changes propagate to child components
	const currentExamples = $derived.by(() => {
		const base = data.examples ?? {};

		// If there's an example from page data (for individual example pages), merge it in
		if (page.data.example && page.params.example) {
			const componentName = data.componentName;
			const exampleName = page.params.example;
			return {
				...base,
				[componentName]: {
					...base[componentName],
					[exampleName]: page.data.example
				}
			};
		}

		// If there are examples from page data (for /examples page), merge them in
		if (page.data.examples) {
			const pageExamples = page.data.examples as typeof base;
			// Deep merge the examples
			const merged = { ...base };
			for (const [comp, exs] of Object.entries(pageExamples)) {
				merged[comp] = { ...merged[comp], ...exs };
			}
			return merged;
		}

		return base;
	});

	// Add examples to context for Example component to use
	// Use getter to ensure child components get reactive access
	const examplesContext = {
		get current() {
			return currentExamples;
		}
	};
	examples.set(examplesContext);

	// Determine available layers from per-example (<script module>) or component metadata (markdown frontmatter)
	const pageExample = $derived.by(() => {
		const { example } = page.params;
		return example ? currentExamples[data.componentName]?.[example] : null;
	});
	// For example pages, intersect the supported layers of every component used.
	// A Spline in an otherwise Html-capable example narrows the toggle to [svg, canvas].
	const computedExampleLayers = $derived.by(() => {
		const exampleInfo = page.params.example
			? data.catalog?.examples.find((e) => e.name === page.params.example)
			: undefined;
		return exampleInfo
			? intersectExampleLayers(exampleInfo.components, metadata.layers ?? [], data.componentName)
			: null;
	});
	// A component drawn outside any layer (ex. `GeoLegend`): the charts of the examples its page shows
	// decide
	const pageLayers = $derived.by(() => {
		const shown = new Set(
			extractExampleReferences(metadata.content ?? '').flatMap((ref) =>
				ref.kind === 'component' && (ref.component ?? data.componentName) === data.componentName
					? [ref.name]
					: []
			)
		);
		const examples = (data.catalog?.examples ?? []).filter((e) => shown.has(e.name));
		return componentPageLayers(data.componentName, metadata.layers ?? [], examples);
	});
	// Whether this page has examples drawn with WebGL (see `vite-plugin-webgl-examples.ts`): the
	// example's own, or any of the component's, either a WebGL version of one of LayerChart's or one
	// written with `@layerchart/webgl`
	const withWebGL = (key: string) => key in webglExamples || nativeWebGLExamples.has(key);
	const hasWebGLExamples = $derived(
		page.params.example
			? withWebGL(`${data.componentName}/${page.params.example}`)
			: [...Object.keys(webglExamples), ...nativeWebGLExamples].some((key) =>
					key.startsWith(`${data.componentName}/`)
				)
	);
	const baseLayers = $derived<string[]>(
		pageExample?.module?.layers ?? computedExampleLayers ?? pageLayers
	);
	// An example written with `@layerchart/webgl` draws in a `WebGL` layer only, shown (selected) on
	// its own.  Otherwise WebGL is offered where Canvas is, since it draws what Canvas does — not on
	// a component that draws in HTML or SVG only (ex. `Legend`, `Marker`), even when some of its
	// examples have a chart that could
	let layers = $derived(
		page.params.example && nativeWebGLExamples.has(`${data.componentName}/${page.params.example}`)
			? ['webgl']
			: [
					...new Set([
						...baseLayers,
						...(hasWebGLExamples && baseLayers.includes('canvas') ? ['webgl'] : [])
					])
				]
	);

	// A link's `?layer=` (ex. from the examples page filtered to WebGL) opens the page in that layer,
	// when it has it.  Once per visit, so the layer toggle changes it from there.
	const settings = getSettings();
	$effect(() => {
		const requested = page.url.searchParams.get('layer');
		untrack(() => {
			if (requested && layers.includes(requested)) {
				settings.layer = requested as NonNullable<SettingsOptions['layer']>;
			}
		});
	});

	// Component names as-is (ex. `ArcChart`), example names in sentence case (ex. `Axis labels inside`)
	const exampleTitle = $derived(page.params.example?.replaceAll('-', ' '));
	const title = $derived(
		pageExample?.module?.title ??
			(exampleTitle ? exampleTitle[0].toUpperCase() + exampleTitle.slice(1) : metadata.name)
	);

	const breadcrumbs = $derived([
		{ label: metadata.category },
		...(page.params.example
			? [{ label: metadata.name, href: `/docs/components/${data.componentName}` }]
			: [])
	]);
</script>

<PageHeader
	{title}
	icon={LucideBlocks}
	{breadcrumbs}
	{layers}
	{metadata}
	description={pageExample?.module?.description ??
		(page.params.example == null ? metadata.description : undefined)}
/>

<PageLayers {layers}>
	<svelte:boundary>
		{#snippet pending()}
			<LoadingPlaceholder />
		{/snippet}

		{@render children()}
	</svelte:boundary>
</PageLayers>
