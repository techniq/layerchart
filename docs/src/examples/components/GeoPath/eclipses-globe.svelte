<script module lang="ts">
	import { getCountriesTopology, getEclipses } from '$lib/geo.remote.js';
	const topology = await getCountriesTopology();
	const eclipsesData = await getEclipses();
</script>

<script lang="ts">
	// 'https://www.visionscarto.net/empreintes-d-eclipses',
	// 'http://xjubier.free.fr/en/site_pages/Solar_Eclipses.html',
	// 'https://stanke.co/creating-orthographic-maps-in-tableau/',
	// 'https://www.washingtonpost.com/graphics/national/eclipse/'

	import { geoOrthographic } from 'd3-geo';
	import { extent } from 'd3-array';
	import { scaleDiverging } from 'd3-scale';
	import { interpolateGreens, interpolatePurples } from 'd3-scale-chromatic';
	import { feature } from 'topojson-client';

	import { Chart, Legend, Layer, Tooltip, type ChartState } from 'layerchart';
	import { GeoPath, Graticule } from 'layerchart/geo';

	import GeoPathEclipsesControls from '$lib/components/controls/GeoPathGlobeControls2.svelte';
	import { format } from '@layerstack/utils';
	import { cls } from '@layerstack/tailwind';
	import { TimerState } from '@layerstack/svelte-state';

	const countries = feature(topology, topology.objects.countries);
	const eclipses = feature(eclipsesData, eclipsesData.objects.eclipses);

	let context = $state<ChartState>(null!);

	let velocity = $state(3);
	const timer = new TimerState({
		delay: 1,
		tick: () => {
			const value = context.transform.translate;

			context.transform.translate = {
				x: (value.x += velocity),
				y: value.y
			};
		},
		disabled: true
	});

	const dateExtents = $derived(extent(eclipses.features.map((f) => f.properties.Date)));
	const colorScale = $derived(
		scaleDiverging<string>([dateExtents[0] ?? 0, new Date(), dateExtents[1] ?? 0], (t) =>
			t < 0.5 ? interpolatePurples(1 - t) : interpolateGreens(t)
		)
	);

	const data = { countries, eclipses };

	export { data };
</script>

<GeoPathEclipsesControls {timer} bind:velocity />

<Chart
	geo={{
		projection: geoOrthographic,
		fitGeojson: countries
	}}
	transform={{ mode: 'projection' }}
	ondragstart={timer.stop}
	bind:context
	padding={{ top: 60 }}
	height={600}
>
	{#snippet children({ context })}
		<Legend scale={colorScale} title="Eclipse date" tickFormat="year" />

		<Layer>
			<GeoPath geojson={{ type: 'Sphere' }} class="fill-surface-200 stroke-surface-content/20" />
			<Graticule class="stroke-surface-content/20" />
			<GeoPath geojson={countries} class="stroke-surface-100/30 fill-surface-content" />

			{#each eclipses.features as feature}
				{const hasColor = $derived(
					context.tooltip.data == null || context.tooltip.data.ID === feature.properties.ID
				)}

				<GeoPath
					geojson={feature}
					fill={hasColor ? colorScale(feature.properties.Date) : undefined}
					stroke="none"
					class={cls('transition-colors', !hasColor && 'fill-surface-content/10')}
					onpointermove={(e) => context.tooltip.show(e, feature.properties)}
					onpointerleave={(e) => context.tooltip.hide()}
				/>
			{/each}
		</Layer>

		<Tooltip.Root>
			{#snippet children({ data })}
				{format(data.Date, 'day', { variant: 'long' })}
			{/snippet}
		</Tooltip.Root>
	{/snippet}
</Chart>
