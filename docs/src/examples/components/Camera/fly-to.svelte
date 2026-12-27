<script lang="ts">
	import { tick } from 'svelte';
	import type { ChartState } from 'layerchart';
	import { Camera, Chart, GeoTile, Light, WebGL, perspective } from '@layerchart/webgl';
	import { geoMercator } from 'd3-geo';
	import { cubicOut } from 'svelte/easing';
	import { format } from '@layerstack/utils';
	import TransformContextControls from '$lib/components/controls/TransformContextControls.svelte';
	import MapAttribution from '$lib/components/controls/MapAttribution.svelte';
	import { pixelsPerMeter } from '$lib/utils/elevation.js';

	/**
	 * Peaks around Chamonix: where each is and its height, the way it's seen (clockwise from north),
	 * and how many meters across
	 */
	const peaks = [
		{ name: 'Mont Blanc', height: 4806, long: 6.8652, lat: 45.8326, facing: 170, across: 6000 },
		{
			name: 'Aiguille du Midi',
			height: 3842,
			long: 6.8873,
			lat: 45.8786,
			facing: 140,
			across: 3500
		},
		{ name: 'Les Drus', height: 3754, long: 6.9563, lat: 45.9327, facing: 80, across: 3500 }
	];
	/** The peak flown to, or `null` for the chart's own view */
	let selected = $state.raw<(typeof peaks)[number] | null>(null);

	const area = {
		type: 'MultiPoint' as const,
		coordinates: [
			[6.82, 45.81],
			[7.0, 45.96]
		]
	};

	// AWS's open terrain tiles (Terrarium encoded, the default)
	const elevation = {
		url: (x: number, y: number, z: number) =>
			`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`,
		maxZoom: 15
	};

	let context = $state<ChartState<any>>();
	const projection = $derived(context?.geo.projection);
	/** Pixels of the map a meter spans */
	const scale = $derived(projection ? pixelsPerMeter(projection, [6.9, 45.88]) : 0);
	// Heights (the tiles' elevations, in meters) at the map's own scale
	const zRange = $derived.by((): [number, number] => {
		const [low, high] = context?.zDomain ?? [0, 0];
		return scale && high > low ? [0, (Number(high) - Number(low)) * scale] : [0, 1];
	});

	const camera = $derived.by(() => {
		if (!selected) return null;
		const { long, lat, facing, across } = selected;
		const spot = projection?.([long, lat]);
		return spot && { x: spot[0], y: spot[1], rotate: -facing, tilt: 65, span: across * scale };
	});

	async function flyTo(peak: typeof selected) {
		// Picked again (ex. having looked around), the camera's taken away first, to fly back
		if (peak === selected) {
			selected = null;
			await tick();
		}
		selected = peak;
		if (!peak) context?.transform.reset();
	}
</script>

<Chart
	bind:context
	padding={24}
	view={perspective({ rotate: -20, tilt: 55, fov: 40 })}
	transform={{
		mode: 'canvas',
		drag: 'rotate',
		tiltExtent: [0, 75],
		motion: { type: 'tween', duration: 800, easing: cubicOut },
		scrollMode: 'scale',
		scrollActivationKey: 'shift'
	}}
	geo={{ projection: geoMercator, fitGeojson: area }}
	{zRange}
	height={600}
	class="rounded-sm bg-surface-200"
>
	<WebGL>
		<Light azimuth={300} altitude={35} intensity={1.2} />
		<Light type="ambient" intensity={0.6} />
		<GeoTile
			url={(x, y, z) => `https://tiles.versatiles.org/tiles/satellite-raster/${z}/${x}/${y}`}
			maxZoom={16}
			{elevation}
		/>
		{#if camera}
			<Camera {...camera} duration={2000} />
		{/if}
	</WebGL>
	<div
		class="absolute top-1 left-1 z-10 grid gap-0.5 rounded-lg border border-surface-content/20 bg-surface-100/80 p-1 text-sm text-surface-content backdrop-blur-sm"
	>
		{#each [null, ...peaks] as peak (peak)}
			<button
				type="button"
				class={[
					'flex items-baseline justify-between gap-4 rounded-md px-2 py-1 text-left',
					peak === selected ? 'bg-primary text-primary-content' : 'hover:bg-surface-content/10'
				]}
				aria-pressed={peak === selected}
				onclick={() => flyTo(peak)}
			>
				{peak?.name ?? 'Overview'}
				{#if peak}
					<span class="text-xs tabular-nums opacity-70">{format(peak.height, 'integer')} m</span>
				{/if}
			</button>
		{/each}
	</div>
	<TransformContextControls />
	<MapAttribution>
		Elevation: <a href="https://registry.opendata.aws/terrain-tiles/">AWS Terrain Tiles</a> ·
		Imagery: <a href="https://versatiles.org/sources/">VersaTiles sources</a>
	</MapAttribution>
</Chart>
