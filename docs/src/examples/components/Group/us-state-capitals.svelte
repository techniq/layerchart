<script lang="ts">
	import { geoAlbersUsa } from 'd3-geo';
	import { feature } from 'topojson-client';

	import { Chart, Circle, Group, Layer, Text } from 'layerchart';
	import { GeoPath } from 'layerchart/geo';
	import { getUsStatesTopology, getUsCapitals } from '$lib/geo.remote';

	const [usData, capitalsData] = await Promise.all([getUsStatesTopology(), getUsCapitals()]);
	const data = $state({ us: { topology: usData, capitals: capitalsData } });

	const states = feature(data.us.topology, data.us.topology.objects.states);

	export { data };
</script>

<Chart
	geo={{
		projection: geoAlbersUsa,
		fitGeojson: states
	}}
	height={600}
>
	<Layer>
		{#each states.features as feature}
			<GeoPath
				geojson={feature}
				class="fill-surface-content/10 stroke-surface-100 hover:fill-surface-content/20"
			/>
		{/each}

		<Group data={data.us.capitals} x="longitude" y="latitude" class="pointer-events-none">
			{#snippet children({ data: capital })}
				<Circle r={2} class="fill-white stroke-danger" />
				<Text
					y={-6}
					value={capital.description}
					textAnchor="middle"
					class="text-[8px] stroke-surface-100 [stroke-width:2px]"
				/>
			{/snippet}
		</Group>
	</Layer>
</Chart>
