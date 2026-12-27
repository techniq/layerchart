<script module lang="ts">
	import { getCountriesTopology } from '$lib/geo.remote.js';
	const topology = await getCountriesTopology();
</script>

<script lang="ts">
	import { geoOrthographic } from 'd3-geo';
	import { curveCatmullRomClosed } from 'd3-shape';
	import { feature } from 'topojson-client';
	import {
		filter,
		filterWeight,
		presimplify,
		simplify,
		sphericalRingArea
	} from 'topojson-simplify';

	import { Chart, Layer, type ChartState } from 'layerchart';
	import { GeoPath, Graticule } from 'layerchart/geo';
	import GeoPathGlobeControls2 from '$lib/components/controls/GeoPathGlobeControls2.svelte';
	import { TimerState } from '@layerstack/svelte-state';

	let curve = $state(curveCatmullRomClosed);
	let minArea = $state(2);
	let context = $state<ChartState>(null!);
	let velocity = $state(1);

	const land = $derived.by(() => {
		const simplified = simplify(presimplify(topology), Math.pow(10, 2 - minArea));
		// Without the islands simplified away to a line or a point, which can fill the whole globe
		// (measured on the globe, as one along the 180° line looks as wide as the world on a flat map)
		const area = (ring: [number, number][]) => sphericalRingArea(ring, false);
		const cleaned = filter(simplified, filterWeight(simplified, 1e-9, area));
		return feature(cleaned, cleaned.objects.land);
	});

	const timer = new TimerState({
		delay: 1,
		tick: () => {
			if (!context) return;
			const curr = context.transform.translate;

			context.transform.translate = {
				x: (curr.x += velocity),
				y: curr.y
			};
		},
		disabled: true
	});

	const data = { topology, land };
	export { data };
</script>

<GeoPathGlobeControls2 {timer} bind:curve bind:minArea bind:velocity />

<Chart
	geo={{
		projection: geoOrthographic,
		domain: land
	}}
	transform={{ mode: 'projection' }}
	ondragstart={timer.stop}
	bind:context
	padding={{ top: 5, bottom: 5, left: 5, right: 5 }}
	height={600}
>
	<Layer>
		<GeoPath geojson={{ type: 'Sphere' }} class="fill-blue-400/50" />
		<Graticule class="stroke-surface-content/20" />
		<GeoPath geojson={land} {curve} class="stroke-surface-content/50 fill-white" />
	</Layer>
</Chart>
