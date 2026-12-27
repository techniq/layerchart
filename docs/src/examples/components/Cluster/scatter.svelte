<script lang="ts">
	import { flatGroup } from 'd3-array';
	import { cubicInOut, cubicOut } from 'svelte/easing';
	import { Circle, Cluster, defaultChartPadding, ScatterChart, Text, Tooltip } from 'layerchart';
	import { getCountries2020 } from '$lib/data.remote';

	const continentColors: Record<string, string> = {
		Asia: '#eea638',
		Europe: '#d8854f',
		Africa: '#de4c4f',
		'South America': '#86a965',
		'North America': '#a7a737',
		Oceania: '#8aabb0'
	};

	type Country = Awaited<ReturnType<typeof getCountries2020>>[number];

	/** Its countries' continent, or `undefined` when there's more than one */
	const continentOf = (countries: Country[]) =>
		countries.every((d) => d.continent === countries[0].continent)
			? countries[0].continent
			: undefined;

	const data = await getCountries2020();

	export { data };
</script>

<!-- Scroll to zoom in, or click a cluster.  Those of more than one continent are gray. -->
<ScatterChart
	x="gdpPerCapita"
	y="lifeExpectancy"
	rDomain={[2, data.length]}
	rRange={[10, 40]}
	xPadding={[15, 15]}
	yPadding={[15, 15]}
	series={flatGroup(data, (d) => d.continent).map(([continent, items]) => ({
		key: continent,
		data: items,
		color: continentColors[continent]
	}))}
	transform={{
		mode: 'domain',
		scaleExtent: [1, 50],
		domainExtent: { x: { min: 'data', max: 'data' }, y: { min: 'data', max: 'data' } },
		motion: { type: 'tween', duration: 600, easing: cubicInOut }
	}}
	tooltipContext={{ mode: 'manual' }}
	highlight={false}
	rule={false}
	props={{ xAxis: { format: 'currencyRound' } }}
	padding={defaultChartPadding({ top: 20, bottom: 48, left: 20, right: 20 })}
	legend={{ placement: 'bottom', variant: 'swatches' }}
	height={500}
>
	{#snippet marks({ context })}
		<!-- Without the continents hidden in the legend -->
		<Cluster
			data={context.series.visibleSeries.flatMap((s) => s.data ?? [])}
			radius={40}
			motion={{ type: 'tween', duration: 300, easing: cubicOut }}
		>
			{#snippet children({ clusters, expand })}
				{#each clusters as cluster (cluster.key)}
					{@const { x, y, count, data } = cluster}
					{@const continent = continentOf(data)}
					<Circle
						cx={x}
						cy={y}
						r={count > 1 ? context.rScale(count) : 5}
						fill={continent ? continentColors[continent] : 'var(--color-surface-content)'}
						fillOpacity={continent ? 0.8 : 0.5}
						class="stroke-surface-100 {count > 1 ? 'cursor-pointer' : ''}"
						onclick={() => {
							expand(cluster);
							context.tooltip.hide();
						}}
						onpointermove={(e) => context.tooltip.show(e, cluster)}
						onpointerleave={() => context.tooltip.hide()}
					/>
					{#if count > 1}
						<Text
							{x}
							{y}
							value={count}
							textAnchor="middle"
							verticalAnchor="middle"
							class="fill-surface-100 text-[11px] font-semibold pointer-events-none"
						/>
					{/if}
				{/each}
			{/snippet}
		</Cluster>
	{/snippet}

	{#snippet tooltip()}
		<Tooltip.Root>
			{#snippet children({ data: { count, data } })}
				{#if count > 1}
					<Tooltip.Header>{count} countries</Tooltip.Header>
					<div class="max-w-48">
						{data
							.slice(0, 6)
							.map((d: Country) => d.name)
							.join(', ')}{count > 6 ? ', …' : ''}
					</div>
				{:else}
					<Tooltip.Header>{data[0].name}</Tooltip.Header>
					<Tooltip.List>
						<Tooltip.Item label="GDP per capita" value={data[0].gdpPerCapita} format="currency" />
						<Tooltip.Item label="Life expectancy" value={data[0].lifeExpectancy} format="decimal" />
					</Tooltip.List>
				{/if}
			{/snippet}
		</Tooltip.Root>
	{/snippet}
</ScatterChart>
