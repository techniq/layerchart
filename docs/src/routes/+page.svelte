<script lang="ts">
	import { Button, MenuButton, ThemeSelect, Tooltip } from 'svelte-ux';
	import Stats from '$lib/components/Stats.svelte';
	import { cls } from '@layerstack/tailwind';

	import { ExampleLink, Search } from '@layerstack/docs/components';
	import { quickLinks } from '$lib/searchQuickLinks';

	import LucideArrowUpRight from '~icons/lucide/arrow-up-right';
	import LucideEllipsisVertical from '~icons/lucide/ellipsis-vertical';
	import LucideGithub from '~icons/lucide/github';
	import CustomBluesky from '~icons/custom-brands/bluesky';
	import CustomDiscord from '~icons/custom-brands/discord';

	import Logo from '$lib/components/Logo.svelte';

	const links = [
		{ label: 'Home', href: '/' },
		{ label: 'Docs', href: '/docs' }
	];

	const examples = [
		// Charts
		{ component: 'ArcChart', example: 'gradient-with-text' },
		{ component: 'ArcChart', example: 'basic' },
		{ component: 'ArcChart', example: 'series-labels' },
		{ component: 'ArcChart', example: 'series-track-color' },
		{ component: 'AreaChart', example: 'brush' },
		{ component: 'AreaChart', example: 'curve' },
		{ component: 'AreaChart', example: 'funnel' },
		{ component: 'AreaChart', example: 'range-annotation' },
		{ component: 'AreaChart', example: 'radial' },
		{ component: 'Area', example: 'ridgeline-kde' },
		{ component: 'Labels', example: 'shape-area-chart' },
		{ component: 'AreaChart', example: 'series-stack-gradient' },
		{ component: 'AreaChart', example: 'sparkline' },
		{ component: 'AreaChart', example: 'threshold' },
		{ component: 'AreaChart', example: 'threshold-gradient' },
		{ component: 'BarChart', example: 'duration' },
		{ component: 'BarChart', example: 'duration-civilization-timeline' },
		{ component: 'BarChart', example: 'gradient' },
		{ component: 'BarChart', example: 'group-series-labels' },
		{ component: 'BarChart', example: 'labels' },
		{ component: 'BarChart', example: 'waterfall' },
		{ component: 'BarChart', example: 'oscilloscope-frequency' },
		{ component: 'BarChart', example: 'radial-horizontal-duration' },
		{ component: 'BarChart', example: 'radial-horizontal-grid-between' },
		{ component: 'BarChart', example: 'radial-vertical-arcpadding' },
		{ component: 'BarChart', example: 'radial-weather' },
		{ component: 'BarChart', example: 'series-diverging' },
		{ component: 'BarChart', example: 'series-horizontal-diverging' },
		{ component: 'BarChart', example: 'stack-series' },
		{ component: 'BarChart', example: 'series' },
		{ component: 'BarChart', example: 'series-horizontal' },
		{ component: 'BarChart', example: 'single-dimension' },
		{ component: 'BarChart', example: 'single-stack-with-indicator' },
		{ component: 'BarChart', example: 'sparkbar' },
		{ component: 'BarChart', example: 'time-scale-interval' },
		{
			component: 'Chart',
			example: 'compound-separate-scales-with-stacked-charts-and-overridden-marks'
		},
		{ component: 'Chart', example: 'facet-lines' },
		{ component: 'Treemap', example: 'treemap-3d' },
		{ component: 'Bars', example: 'stacked-columns-3d' },
		{ component: 'Area', example: 'areas-3d' },
		{ component: 'Points', example: 'scatter-3d' },
		{ component: 'LineChart', example: 'gradient-encoding' },
		{ component: 'Trail', example: 'tdf-stage' },
		{ component: 'Spline', example: 'stroke-grouping' },
		{ component: 'Spline', example: 'parallel-coordinates' },
		{ component: 'Spline', example: 'parallel-coordinates-mixed' },
		{ component: 'Spline', example: 'parallel-coordinates-faceted' },
		{ component: 'LineChart', example: 'bump-state-population-ranks' },
		{ component: 'LineChart', example: 'large-radial-series' },
		{ component: 'LineChart', example: 'large-series' },
		{ component: 'Density', example: 'weighted' },
		{ component: 'Contour', example: 'volcano-filled-interactive' },
		{ component: 'Contour', example: 'volcano-3d' },
		{ component: 'Vector', example: 'wind-map' },
		{ component: 'LineChart', example: 'radar' },
		{ component: 'LineChart', example: 'radar-series' },
		{ component: 'PieChart', example: 'arc' },
		{ component: 'PieChart', example: 'donut-with-text' },
		{ component: 'PieChart', example: 'series-props' },
		{ component: 'PieChart', example: 'segments' },
		{ component: 'ScatterChart', example: 'punchcard' },
		{ component: 'ScatterChart', example: 'series' },
		// Common
		{ component: 'Axis', example: 'axis-label-placement-top-bottom' },
		{ component: 'Rule', example: 'candlestick-with-brushing' },
		// Primitives
		{ component: 'Arc', example: 'gauge-gradient' },
		{ component: 'Arc', example: 'clock' },
		{ component: 'Arc', example: 'color-wheel' },
		{ component: 'Arc', example: 'label-direction' },
		{ component: 'Link', example: 'playground' },
		{ component: 'Marker', example: 'styling' },
		{ component: 'Polygon', example: 'hexagon' },
		{ component: 'Image', example: 'us-presidents' },
		// Marks
		{ component: 'Calendar', example: 'rounded-cells' },
		{ component: 'Calendar', example: 'contributions-3d' },
		// Statistics
		{ component: 'BoxPlot', example: 'with-tooltip' },
		{ component: 'Violin', example: 'with-box-median' },
		{ component: 'Waffle', example: 'penguins' },
		{ component: 'Dodge', example: 'image-beeswarm' },
		{ component: 'Dodge', example: 'variable-radius' },
		{ component: 'Dodge', example: 'text-beeswarm' },
		{ component: 'Bin', example: 'image-render' },
		{ component: 'Bin', example: 'images' },
		{ component: 'Bin', example: 'images-isometric' },
		// Interations
		{ component: 'TransformContext', example: 'pan-zoom-svg-image' },
		{ component: 'TransformContext', example: 'planet-distances' },
		{ component: 'BrushContext', example: 'synced-brushes' },
		{ component: 'Voronoi', example: 'radius' },
		// Fill
		{ component: 'LinearGradient', example: 'tailwind-colors' },
		{ component: 'Pattern', example: 'circles' },
		{ component: 'Pattern', example: 'with-lineargradient' },
		// Geo
		{ component: 'GeoPath', example: 'animated-globe' },
		{ component: 'GeoCircle', example: 'earthquake-globe' },
		{ component: 'GeoCircle', example: 'playground' },
		{ component: 'GeoPath', example: 'bubble-map' },
		{ component: 'GeoPath', example: 'choropleth' },
		{ component: 'GeoPath', example: 'election-3d' },
		{ component: 'GeoPath', example: 'pin-map-3d' },
		{ component: 'GeoPath', example: 'spike-map' },
		{ component: 'Density', example: 'walmart' },
		{ component: 'Bin', example: 'walmart' },
		{ component: 'GeoBin', example: 'dot-globe' },
		{ component: 'GeoBin', example: 'us-population' },
		{ component: 'GeoBin', example: 'world-population' },
		{ component: 'Raster', example: 'us-water-vapor' },
		{ component: 'GeoRaster', example: 'globe' },
		{ component: 'GeoRaster', example: 'planets' },
		{ component: 'GeoRaster', example: 'projections' },
		{ component: 'GeoRaster', example: 'tiles-globe' },
		{ component: 'Vector', example: 'election-wind-map' },
		{ component: 'Image', example: 'college-football-map' },
		{ component: 'Image', example: 'sports-territories' },
		{ component: 'Hull', example: 'geo' },
		{ component: 'GeoPath', example: 'eclipses-globe' },
		{ component: 'GeoPath', example: 'submarine-cables-globe' },
		{ component: 'GeoPath', example: 'timezones' },
		{ component: 'GeoPath', example: 'transform-projection' },
		{ component: 'GeoPath', example: 'translucent-globe' },
		{ component: 'GeoPath', example: 'us-state-with-counties' },
		{ component: 'GeoPoint', example: 'icons' },
		{ component: 'GeoPoint', example: 'us-airports' },
		{ component: 'GeoPoint', example: 'world-airports' },
		{ component: 'Labels', example: 'voronoi-geo' },
		{ component: 'Labels', example: 'shape-geo' },
		{ component: 'GeoSpline', example: 'draggable-globe' },
		{ component: 'GeoSpline', example: 'world-map' },
		{ component: 'GeoTile', example: 'clipped' },
		{ component: 'GeoTile', example: 'zoomable-seamless-layers' },
		{ component: 'Graticule', example: 'basic' },
		// Layout
		{ component: 'Chord', example: 'gradient' },
		{ component: 'Dagre', example: 'playground' },
		{ component: 'Dagre', example: 'tcp-state-diagram' },
		{ component: 'ForceSimulation', example: 'beeswarm' },
		{ component: 'ForceSimulation', example: 'collision-detection' },
		{ component: 'ForceSimulation', example: 'disjoint-graph' },
		{ component: 'ForceSimulation', example: 'lattice' },
		{ component: 'ForceSimulation', example: 'text' },
		{ component: 'ForceSimulation', example: 'tree' },
		{ component: 'Pack', example: 'basic' },
		{ component: 'Partition', example: 'vertical' },
		{ component: 'Partition', example: 'sunburst' },
		{ component: 'Partition', example: 'flame-graph' },
		{ component: 'Sankey', example: 'hierarchy' },
		{ component: 'Tree', example: 'basic' },
		{ component: 'Tree', example: 'tree-3d' },
		{ component: 'Treemap', example: 'nested-zoom' },
		// Annotation
		{ component: 'AnnotationLine', example: 'horizontal-with-range' },
		{ component: 'AnnotationPoint', example: 'line-to-point' },
		{ component: 'AnnotationRange', example: 'horizontal-with-fill-multiple' },
		{ component: 'AnnotationRange', example: 'vertical-with-gradient-range' },
		// Other
		{ component: 'MotionPath', example: 'sync-with-draw' },
		// 3D (WebGL)
		{ component: 'Surface', example: 'math-functions' },
		{ component: 'Surface', example: 'basic' },
		{ component: 'Surface', example: 'volcano' },
		{ component: 'Surface', example: 'terrain' },
		{ component: 'GeoTile', example: 'globe-3d' },
		{ component: 'GeoTile', example: 'terrain-3d' },
		{ component: 'Points', example: 'galaxy-3d' },
		{ component: 'Spline', example: 'line-3d' },
		{ component: 'Spline', example: 'series-3d' },
		{ component: 'Bars', example: 'columns-3d' },
		{ component: 'Bin', example: 'hexbin-3d' },
		{ component: 'Bin', example: 'state-population-3d' },
		{ component: 'Bin', example: 'walmart-3d' },
		{ component: 'Pie', example: 'pie-3d' },
		{ component: 'Vector', example: 'field-3d' }
	];
</script>

<header class="flex h-16 items-center px-4 py-2">
	<a href="/" class="hidden xs:flex invisible md:visible items-center gap-3 w-60 text-xl font-bold">
		<Logo class="w-7" />
		LayerChart
	</a>

	<div class="flex gap-2 grow justify-center items-center">
		{#each links as { label, href }}
			<a
				{href}
				class={cls(
					'text-sm px-3 py-1 rounded-full text-surface-content hover:bg-primary/10 ',
					href === '/' && 'bg-primary-500/10 text-initial'
				)}
				target={href.startsWith('http') ? '_blank' : '_self'}
			>
				{label}
			</a>
		{/each}
		<Search hideInput showExampleScreenshots defaultOptions={quickLinks} />
	</div>

	<div class="flex items-center justify-end gap-2 w-60">
		<div class="flex items-center border-r pr-2">
			<ThemeSelect keyboardShortcuts />
		</div>

		<div class="hidden md:flex">
			<Tooltip title="Discord" placement="left" offset={2}>
				<Button
					icon={CustomDiscord}
					href="https://discord.gg/697JhMPD3t"
					class="p-2"
					target="_blank"
				/>
			</Tooltip>

			<Tooltip title="Bluesky" placement="left" offset={2}>
				<Button
					icon={CustomBluesky}
					href="https://bsky.app/profile/techniq.dev"
					class="p-2"
					target="_blank"
				/>
			</Tooltip>

			<Tooltip title="View repository" placement="left" offset={2}>
				<Button
					icon={LucideGithub}
					href="https://github.com/techniq/layerchart"
					class="p-2"
					target="_blank"
				/>
			</Tooltip>
		</div>
		<MenuButton
			icon={LucideEllipsisVertical}
			menuIcon={null}
			iconOnly={true}
			options={[
				{
					label: 'Svelte UX',
					value: 'https://svelte-ux.techniq.dev',
					icon: LucideArrowUpRight
				},
				{
					label: 'Github',
					value: 'https://github.com/techniq/layerchart',
					icon: LucideGithub
				},
				{
					label: 'Discord',
					value: 'https://discord.gg/697JhMPD3t',
					icon: CustomDiscord
				},
				{
					label: 'Bluesky',
					value: 'https://bsky.app/profile/techniq.dev',
					icon: CustomBluesky
				}
			]}
			on:change={(e) => {
				window.open(e.detail.value, '_blank');
			}}
			class="inline-block md:hidden"
		>
			<span slot="selection" class="hidden"></span>
		</MenuButton>
	</div>
</header>

<div class="absolute top-0 w-full h-256 background-gradient pointer-events-none"></div>

<div
	class="flex flex-col gap-2 items-center pt-8 relative h-120 lg:h-140 perspective-[1000px] overflow-clip"
>
	<Logo class="w-14 lg:w-20" />

	<h1
		class="text-6xl lg:text-8xl text-center mb-2 pb-2 font-extrabold text-transparent bg-clip-text bg-linear-to-br from-primary to-secondary tracking-wide"
	>
		LayerChart
	</h1>
	<div class="lg:text-lg text-center font-light max-w-100 px-4 mx-auto">
		Composable Svelte chart components to build a large variety of visualizations
	</div>

	<div class="flex justify-center gap-3 mt-8">
		<Button href="/docs/getting-started" variant="fill" rounded="full">Get Started</Button>
		<Button href="/docs/examples" variant="fill-outline" rounded="full">Examples</Button>
	</div>

	<div
		class="pointer-events-none absolute inset-0 overflow-hidden opacity-30 dark:opacity-20 perspective-[1000px] perspective-origin-bottom mask-y-from-50%"
	>
		<div class="absolute inset-0 transform-3d">
			<div
				class="background-grid absolute left-[-200%] bottom-0 h-[300vh] w-[600vw] origin-bottom"
			></div>
		</div>
	</div>
</div>

<div class="grid grid-cols-3 sm:grid-cols-xs gap-2 sm:gap-4 px-4 mb-4">
	{#each examples as { component, example }}
		<ExampleLink {component} {example} variant="hover-label" aspect="video" />
	{/each}
</div>

<Stats />

<footer class="flex justify-between px-4 py-8 border-t text-surface-content/50 text-sm">
	<div>
		Made by <a href="https://github.com/techniq" target="_blank" class="text-surface-content">
			Sean Lynch
		</a>
		and
		<a
			href="https://github.com/techniq/layerchart/graphs/contributors"
			target="_blank"
			class="text-surface-content"
		>
			contributors
		</a>
	</div>

	<div class="flex gap-5">
		<a href="/docs/guides/LLMs" target="_blank">LLMs</a>
		<a href="https://github.com/techniq/layerchart" target="_blank">Github</a>
		<a href="/docs/releases">Releases</a>
	</div>
</footer>

<style>
	.background-grid {
		--size: 100px;
		--line: color-mix(in srgb, var(--color-surface-content) 30%, transparent);
		--line-major: color-mix(in srgb, var(--color-surface-content) 40%, transparent);

		background-image:
			/* Major vertical lines */
			repeating-linear-gradient(
				to right,
				var(--line-major) 0,
				var(--line-major) 2px,
				transparent 2px,
				transparent var(--size)
			),
			/* Minor vertical lines */
			repeating-linear-gradient(
					to right,
					var(--line) 0,
					var(--line) 0.5px,
					transparent 0.5px,
					transparent calc(var(--size) / 5)
				),
			/* Major horizontal lines */
			repeating-linear-gradient(
					to bottom,
					var(--line-major) 0,
					var(--line-major) 2px,
					transparent 2px,
					transparent var(--size)
				),
			/* Minor horizontal lines */
			repeating-linear-gradient(
					to bottom,
					var(--line) 0,
					var(--line) 0.5px,
					transparent 0.5px,
					transparent calc(var(--size) / 5)
				);
		animation: grid-scroll 2s linear infinite;
	}

	@keyframes grid-scroll {
		0% {
			transform: rotateX(45deg) translateY(0);
		}
		100% {
			transform: rotateX(45deg) translateY(var(--size));
		}
	}
</style>
