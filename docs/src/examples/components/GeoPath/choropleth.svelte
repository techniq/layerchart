<script module lang="ts">
	import { getUsCountiesAlbersTopology, getUsCountyPopulation } from '$lib/geo.remote.js';
	const geojson = await getUsCountiesAlbersTopology();
	const populationData = await getUsCountyPopulation();
</script>

<script lang="ts">
	import { index } from 'd3-array';
	import { scaleQuantile } from 'd3-scale';
	import { schemeBlues } from 'd3-scale-chromatic';
	import { geoIdentity, type GeoProjection } from 'd3-geo';
	import { feature } from 'topojson-client';

	import { Chart, Legend, Layer, Tooltip, getSettings } from 'layerchart';
	import { GeoPath } from 'layerchart/geo';
	import TransformContextControls from '$lib/components/controls/TransformContextControls.svelte';

	const states = feature(geojson, geojson.objects.states);
	const counties = feature(geojson, geojson.objects.counties);

	const projection = geoIdentity as unknown as () => GeoProjection;

	const statesById = index(states.features, (d) => d.id);

	const population = populationData.map((d) => {
		return {
			id: d.state + d.county,
			state: statesById.get(d.state)?.properties.name,
			population: +d.DP05_0001E,
			populationUnder18: +d.DP05_0019E,
			percentUnder18: +d.DP05_0019PE
		};
	});

	const populationByFips = index(population, (d) => d.id);

	const enrichedCountiesFeatures = $derived(
		counties.features.map((feature) => {
			return {
				...feature,
				properties: {
					...feature.properties,
					data: populationByFips.get(feature.id as string)
				}
			};
		})
	);

	const colorDomain = $derived(population.map((d) => d.population));

	const data = { geojson, populationData, states, counties, population, enrichedCountiesFeatures };

	export { data };
</script>

<Chart
	data={enrichedCountiesFeatures}
	c={(d) => d.properties.data?.population ?? 0}
	cScale={scaleQuantile()}
	cDomain={colorDomain}
	cRange={schemeBlues[9]}
	geo={{
		projection,
		fitGeojson: states
	}}
	transform={{
		mode: 'canvas',
		scrollMode: 'scale'
	}}
	padding={{ top: 60 }}
	tooltipContext={{ raiseTarget: getSettings().layer === 'svg' }}
	height={600}
	clip
>
	{#snippet children({ context })}
		{const strokeWidth = $derived(1 / context.transform.scale)}
		<TransformContextControls />

		<Layer>
			{#each enrichedCountiesFeatures as feature}
				<GeoPath
					geojson={feature}
					fill={context.cScale?.(feature.properties.data?.population ?? 0)}
					class="stroke-none hover:stroke-white"
					{strokeWidth}
					tooltip
				/>
			{/each}

			<GeoPath
				geojson={states}
				class="fill-none stroke-black/30 pointer-events-none"
				{strokeWidth}
			/>
		</Layer>

		<!-- Add extra path to mimic hover stroke on canvas -->
		<Layer pointerEvents={false}>
			{#if context.tooltip.data && getSettings().layer === 'canvas'}
				<GeoPath geojson={context.tooltip.data} class="stroke-white" {strokeWidth} />
			{/if}
		</Layer>

		<Legend
			title="Population"
			tickFormat={{ type: 'metric', options: { maximumSignificantDigits: 2 } }}
			class="absolute bg-surface-100/80 px-2 py-1 backdrop-blur-xs rounded-sm m-1"
		/>

		<Tooltip.Root>
			{#snippet children({ data })}
				{const d = $derived(populationByFips.get(data.id))}
				<Tooltip.Header>
					{data.properties.name + ' - ' + data.properties.data?.state}
				</Tooltip.Header>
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
						value={d ? d.percentUnder18 / 100 : 0}
						format="percentRound"
						valueAlign="right"
					/>
				</Tooltip.List>
			{/snippet}
		</Tooltip.Root>
	{/snippet}
</Chart>
