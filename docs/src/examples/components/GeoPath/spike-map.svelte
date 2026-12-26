<script module lang="ts">
	import { getUsCountiesAlbersTopology, getUsCountyPopulation } from '$lib/geo.remote.js';
	const topology = await getUsCountiesAlbersTopology();
	const populationData = await getUsCountyPopulation();
</script>

<script lang="ts">
	import { index, max, descending } from 'd3-array';
	import { geoIdentity, type GeoProjection } from 'd3-geo';
	import { scaleLinear } from 'd3-scale';
	import { feature } from 'topojson-client';

	import { Chart, getSettings, Layer, Vector, Tooltip } from 'layerchart';
	import { GeoPath } from 'layerchart/geo';
	import TransformContextControls from '$lib/components/controls/TransformContextControls.svelte';

	let settings = getSettings();

	const projection = geoIdentity as unknown as () => GeoProjection;

	const states = feature(topology, topology.objects.states);
	const counties = feature(topology, topology.objects.counties);

	const statesById = index(states.features, (d) => d.id);

	const population = populationData.map((d) => {
		return {
			fips: d.state + d.county,
			state: statesById.get(d.state)?.properties.name,
			population: +d.DP05_0001E,
			populationUnder18: +d.DP05_0019E,
			percentUnder18: +d.DP05_0019PE
		};
	});
	const populationByFips = index(population, (d) => d.fips);

	const spikeWidth = 7;
	const maxHeight = 200;
	const heightScale = scaleLinear()
		.domain([0, max(population, (d) => d.population) ?? 0])
		.range([0, maxHeight]);

	const enrichedCountiesFeatures = counties.features
		.map((feature) => {
			return {
				...feature,
				properties: {
					...feature.properties,
					data: populationByFips.get(feature.id as string)
				}
			};
		})
		.sort((a, b) => descending(a.properties.data?.population, b.properties.data?.population));

	const data = { topology, populationData, states, counties, population, enrichedCountiesFeatures };

	export { data };
</script>

<Chart
	geo={{
		projection,
		fitGeojson: states
	}}
	transform={{
		mode: 'canvas',
		scrollMode: 'scale'
	}}
	height={600}
	clip
>
	{#snippet children({ context })}
		{const strokeWidth = $derived(1 / context.transform.scale)}
		<TransformContextControls />

		<Layer>
			<GeoPath geojson={states} class="fill-surface-content/10 stroke-surface-100" {strokeWidth} />

			{#each enrichedCountiesFeatures as feature}
				<GeoPath geojson={feature} {strokeWidth}>
					{#snippet children({ geoPath })}
						{const [x, y] = $derived(geoPath?.centroid(feature) ?? [0, 0])}
						{const d = $derived(feature.properties.data)}
						{const height = $derived(heightScale(d?.population ?? 0))}
						<Vector
							{x}
							{y}
							length={height}
							shape="spike"
							width={spikeWidth}
							class="stroke-danger fill-danger/25"
							{strokeWidth}
						/>
					{/snippet}
				</GeoPath>
			{/each}

			{#each enrichedCountiesFeatures as feature}
				<GeoPath
					geojson={feature}
					tooltip
					class="stroke-none hover:fill-surface-content/10"
					{strokeWidth}
				/>
			{/each}
		</Layer>

		<!-- Add extra path to mimic hover stroke on canvas -->
		<Layer pointerEvents={false}>
			{#if context.tooltip.data && settings.layer === 'canvas'}
				<GeoPath
					geojson={context.tooltip.data}
					class="stroke-none fill-surface-content/10"
					{strokeWidth}
				/>
			{/if}
		</Layer>

		<Tooltip.Root>
			{#snippet children({ data })}
				{const d = $derived(data.properties.data)}
				<Tooltip.Header>{data.properties.name + ' - ' + data.properties.data?.state}</Tooltip.Header
				>
				<Tooltip.List>
					<Tooltip.Item
						label="Total Population"
						value={d?.population}
						format="integer"
						valueAlign="right"
					/>
					<Tooltip.Item
						label="Est. Population under 18"
						value={d?.populationUnder18}
						format="integer"
						valueAlign="right"
					/>
					<Tooltip.Item
						label="Est. Percent under 18"
						value={d?.percentUnder18 / 100}
						format="percentRound"
						valueAlign="right"
					/>
				</Tooltip.List>
			{/snippet}
		</Tooltip.Root>
	{/snippet}
</Chart>
