<script lang="ts">
	import type { ChartState } from 'layerchart';
	import { Camera, Chart, GeoTile, Light, WebGL, perspective } from '@layerchart/webgl';
	import { geoMercator } from 'd3-geo';
	import { cubicOut } from 'svelte/easing';
	import { Field, ToggleGroup, ToggleOption } from 'svelte-ux';
	import TransformContextControls from '$lib/components/controls/TransformContextControls.svelte';
	import MapAttribution from '$lib/components/controls/MapAttribution.svelte';
	import { pixelsPerMeter } from '$lib/utils/elevation.js';

	/** Peaks around Chamonix: where each is, the way it's seen (clockwise from north), and how wide */
	const places = {
		'Mont Blanc': { long: 6.8652, lat: 45.8326, facing: 170, meters: 6000 },
		'Aiguille du Midi': { long: 6.8873, lat: 45.8786, facing: 140, meters: 3500 },
		'Les Drus': { long: 6.9563, lat: 45.9327, facing: 80, meters: 3500 }
	};
	let selected = $state<keyof typeof places | 'Overview'>('Overview');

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
		if (selected === 'Overview') return null;
		const { long, lat, facing, meters } = places[selected];
		const spot = projection?.([long, lat]);
		return spot && { x: spot[0], y: spot[1], rotate: -facing, tilt: 65, span: meters * scale };
	});

	// Back to the chart's own view
	function select(value: typeof selected) {
		selected = value;
		if (value === 'Overview') context?.transform.reset();
	}
</script>

<Field label="Fly to" labelPlacement="left" class="mb-2">
	<ToggleGroup
		value={selected}
		on:change={(e) => select(e.detail.value)}
		variant="outline"
		size="sm"
		inset
	>
		{#each ['Overview', ...Object.keys(places)] as place (place)}
			<ToggleOption value={place}>{place}</ToggleOption>
		{/each}
	</ToggleGroup>
</Field>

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
	<TransformContextControls />
	<MapAttribution>
		Elevation: <a href="https://registry.opendata.aws/terrain-tiles/">AWS Terrain Tiles</a> ·
		Imagery: <a href="https://versatiles.org/sources/">VersaTiles sources</a>
	</MapAttribution>
</Chart>
