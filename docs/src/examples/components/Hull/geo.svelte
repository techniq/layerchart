<script lang="ts">
	import { geoAlbersUsa } from 'd3-geo';
	import { curveLinearClosed } from 'd3-shape';
	import { feature } from 'topojson-client';
	import { Chart, Circle, Group, Hull, Layer, Text } from 'layerchart';
	import { GeoPath } from 'layerchart/geo';
	import CurveMenuField from '$lib/components/controls/fields/CurveMenuField.svelte';
	import { getUsStatesTopology, getUsCapitals } from '$lib/geo.remote';

	let topology = $state(await getUsStatesTopology());
	const states = feature(topology, topology.objects.states);

	let capitals = $state(await getUsCapitals());

	export { capitals as data };

	let curve = $state(curveLinearClosed);
</script>

<CurveMenuField bind:value={curve} showOpenClosed />

<Chart
	x="longitude"
	y="latitude"
	geo={{
		projection: geoAlbersUsa,
		fitGeojson: states
	}}
	padding={20}
	height={600}
>
	<Layer>
		<GeoPath geojson={states} class="fill-surface-content/10 stroke-surface-100" />
		<g class="points pointer-events-none">
			<Hull
				data={capitals.filter((d: any) => {
					return !['Alaska', 'Hawaii'].includes(d.name);
				})}
				{curve}
				classes={{
					path: 'pointer-events-none stroke-danger fill-danger/10'
				}}
			/>

			<Group data={capitals} x="longitude" y="latitude">
				{#snippet children({ data: capital })}
					<Circle r={2} class="fill-white stroke-danger" />
					<Text
						value={capital.description}
						textAnchor="middle"
						class="text-[8px] stroke-surface-100 [stroke-width:2px]"
					/>
				{/snippet}
			</Group>
		</g>
	</Layer>
</Chart>
