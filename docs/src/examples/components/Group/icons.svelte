<script lang="ts">
	import { geoAlbersUsa } from 'd3-geo';
	import { feature } from 'topojson-client';

	import { Chart, Circle, Group, Layer, Text, Tooltip } from 'layerchart';
	import { GeoPath } from 'layerchart/geo';
	import { getUsStatesTopology, getUsCapitals } from '$lib/geo.remote';

	import LucideStar from '~icons/lucide/star';

	const [usData, capitalsData] = $derived(
		await Promise.all([getUsStatesTopology(), getUsCapitals()])
	);
	const data = $state({ us: { geojson: usData, capitals: capitalsData } });

	const states = feature(data.us.geojson, data.us.geojson.objects.states);

	export { data };
</script>

<Chart
	geo={{
		projection: geoAlbersUsa,
		fitGeojson: states
	}}
	height={600}
>
	{#snippet children({ context })}
		<Layer>
			{#each states.features as feature}
				<GeoPath
					geojson={feature}
					class="fill-surface-content/10 stroke-surface-100 hover:fill-surface-content/20"
				/>
			{/each}

			<Group data={data.us.capitals} x="longitude" y="latitude">
				{#snippet children({ data: capital })}
					<!-- TODO: How best to support canvas? -->
					<LucideStar class="text-danger text-[8px]" x={-5} y={-5} />
					<Text
						y={-6}
						value={capital.description}
						textAnchor="middle"
						class="text-[8px] stroke-surface-100 stroke-[2px]"
					/>
					<Circle
						r={10}
						class="fill-transparent"
						onpointerenter={(e) => context.tooltip.show(e, capital)}
						onpointermove={(e) => context.tooltip.show(e, capital)}
						onpointerleave={(e) => context.tooltip.hide(e)}
					/>
				{/snippet}
			</Group>
		</Layer>

		<Tooltip.Root {context}>
			{#snippet children({ data })}
				{data.description}
			{/snippet}
		</Tooltip.Root>
	{/snippet}
</Chart>
