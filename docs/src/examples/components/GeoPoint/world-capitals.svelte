<script lang="ts">
	import { geoNaturalEarth1 } from 'd3-geo';
	import { feature } from 'topojson-client';
	import GeoPointControls from '$lib/components/controls/GeoPointControls.svelte';

	import { Chart, Circle, getSettings, Group, Layer, Text, Tooltip } from 'layerchart';
	import { GeoPath } from 'layerchart/geo';
	import { getCountriesTopology, getWorldCapitals } from '$lib/geo.remote';

	const [worldData, capitalsData] = $derived(
		await Promise.all([getCountriesTopology(), getWorldCapitals()])
	);
	const data = $state({ world: { topology: worldData, capitals: capitalsData } });

	const countries = feature(data.world.topology, data.world.topology.objects.countries);

	let tooltipMode = $state<'quadtree' | 'voronoi'>('quadtree');
	let tooltipRadius = $state(30);

	let settings = getSettings();

	export { data };
</script>

<GeoPointControls bind:tooltipMode bind:tooltipRadius />

<Chart
	data={data.world.capitals}
	x="longitude"
	y="latitude"
	geo={{
		projection: geoNaturalEarth1,
		fitGeojson: countries
	}}
	tooltipContext={{ mode: tooltipMode, debug: settings.debug, radius: tooltipRadius }}
	height={600}
>
	{#snippet children({ context })}
		<Layer>
			{#each countries.features as feature}
				<GeoPath
					geojson={feature}
					class="fill-surface-content/10 stroke-surface-100 hover:fill-surface-content/20"
				/>
			{/each}

			<Circle
				cx="longitude"
				cy="latitude"
				r={2}
				class="fill-white stroke-danger pointer-events-none"
			/>
		</Layer>

		<!-- Show tooltip as marks (Svg/Canvas) instead of Tooltip.Root (Html) -->
		<!-- Render tooltip on separate layer to avoid performance issues (canvas) -->
		<Layer>
			{#if context.tooltip.data}
				<Group
					data={[context.tooltip.data]}
					x="longitude"
					y="latitude"
					motion="spring"
					class="pointer-events-none"
				>
					{#snippet children({ data: capital })}
						<Circle r={4} class="stroke-primary/50 fill-none" />
						<Text
							y={-6}
							value={capital.label}
							textAnchor="middle"
							class="text-[8px] stroke-surface-100 stroke-[2px]"
						/>
					{/snippet}
				</Group>
			{/if}
		</Layer>
	{/snippet}
</Chart>
