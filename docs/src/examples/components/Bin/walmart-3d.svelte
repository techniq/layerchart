<script module lang="ts">
	import { getUsStatesTopology, getWalmarts } from '$lib/geo.remote.js';
	const walmarts = await getWalmarts();
	const topology = await getUsStatesTopology();
</script>

<script lang="ts">
	import { geoAlbersUsa } from 'd3-geo';
	import { feature, mesh } from 'topojson-client';
	import { cubicInOut } from 'svelte/easing';
	import { Field, ToggleGroup, ToggleOption } from 'svelte-ux';

	import { Bin, Chart, getSettings, isometric, Layer, perspective } from 'layerchart';
	import { GeoPath } from 'layerchart/geo';

	const states = feature(topology, topology.objects.states);
	const nation = feature(topology, topology.objects.nation);
	const statemesh = mesh(topology, topology.objects.states, (a, b) => a !== b);

	export { walmarts as data };

	// A `perspective` camera takes a 3D layer (WebGL), where it's the view to begin with
	const settings = getSettings();
	let view = $state<'flat' | 'isometric' | 'perspective'>(
		settings.layer === 'webgl' ? 'perspective' : 'isometric'
	);

	const angles = $derived({
		// Seen from directly above when flat, a hexbin map
		rotate: view === 'flat' ? 0 : 25,
		tilt: view === 'flat' ? 0 : 50,
		aspect: 975 / 610,
		motion: { type: 'tween', duration: 800, easing: cubicInOut } as const
	});
</script>

<Field label="View" class="mb-2 w-fit">
	<ToggleGroup bind:value={view} variant="outline">
		<ToggleOption value="flat">Flat</ToggleOption>
		<ToggleOption value="isometric">Isometric</ToggleOption>
		{#if settings.layer === 'webgl'}
			<ToggleOption value="perspective">Perspective</ToggleOption>
		{/if}
	</ToggleGroup>
</Field>

<!-- Each hexagon raised by its number of stores.  The floor takes the map's shape (Albers USA's 975 × 610), rather than a square it would sit small in. -->
<Chart
	data={walmarts}
	x="longitude"
	y="latitude"
	geo={{ projection: geoAlbersUsa, fitGeojson: states }}
	zRange={({ height }) => [0, height * 0.3]}
	view={view === 'perspective' ? perspective(angles) : isometric(angles)}
	transform={{ mode: 'canvas', drag: 'rotate', scrollMode: 'scale', scrollActivationKey: 'shift' }}
	height={550}
>
	<Layer>
		<GeoPath geojson={nation} class="fill-surface-content/5 stroke-surface-content/30" />
		<GeoPath geojson={statemesh} class="fill-none stroke-surface-content/20" />
		<Bin size={8} z="count" />
	</Layer>
</Chart>
