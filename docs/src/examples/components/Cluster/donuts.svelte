<script lang="ts">
	import { geoMercator } from 'd3-geo';
	import { cubicInOut, cubicOut } from 'svelte/easing';
	import { Chart, Circle, Cluster, Group, Layer, Legend, Pie, Text, Tooltip } from 'layerchart';
	import { GeoTile, GeoTileLabels, GeoTileLayer } from 'layerchart/geo';
	import MapAttribution from '$lib/components/controls/MapAttribution.svelte';
	import TransformControls from '$lib/components/controls/TransformContextControls.svelte';
	import { getMonthEarthquakes } from '$lib/geo.remote';

	// Centered on what's in view (130° west), so the map runs on from Alaska to Russia and Japan
	const projection = () => geoMercator().rotate([130, 0]);

	const bands = [
		{ label: 'Under 3', from: -Infinity, color: '#fed976' },
		{ label: '3 to 4', from: 3, color: '#feb24c' },
		{ label: '4 to 5', from: 4, color: '#fc4e2a' },
		{ label: '5 and up', from: 5, color: '#b10026' }
	];
	type Earthquake = Awaited<ReturnType<typeof getMonthEarthquakes>>[number];

	/** How many of the earthquakes are in each band */
	const countsOf = (earthquakes: Earthquake[]) =>
		bands.map((band, i) => ({
			...band,
			count: earthquakes.filter(
				(d) => d.magnitude >= band.from && d.magnitude < (bands[i + 1]?.from ?? Infinity)
			).length
		}));

	// Last, as Svelte mounts what uses anything declared after an `await` later than the rest, and so
	// Canvas and WebGL would draw it over them
	const data = await getMonthEarthquakes();

	export { data };
</script>

<!-- Each cluster a chart of what's in it.  Click one to split it. -->
<Chart
	{data}
	x="longitude"
	y="latitude"
	rDomain={[2, data.length]}
	rRange={[17, 40]}
	c="label"
	cDomain={bands.map((d) => d.label)}
	cRange={bands.map((d) => d.color)}
	geo={{
		projection,
		domain: [
			[160, -5],
			[-55, 64]
		]
	}}
	transform={{
		mode: 'projection',
		scrollMode: 'scale',
		motion: { type: 'tween', duration: 600, easing: cubicInOut }
	}}
	clip
	height={600}
>
	{#snippet children({ context })}
		<Layer>
			<GeoTile url="https://tiles.openfreemap.org/planet" format="mvt" tileSize={512}>
				<GeoTileLayer layer="water" filter={(f) => f.type === 'Polygon'} class="fill-sky-400/40" />
				<GeoTileLayer layer="transportation" class="stroke-surface-content/15" />
				<GeoTileLayer
					layer="boundary"
					filter={(f) => Number(f.properties.admin_level) <= 4 && !f.properties.maritime}
					class="stroke-surface-content/30"
				/>
				<GeoTileLabels layer="place" />
			</GeoTile>
		</Layer>

		<!-- In a layer of its own, over the map's names (which WebGL draws over all of its layer) -->
		<Layer>
			<Cluster radius={60} motion={{ type: 'tween', duration: 300, easing: cubicOut }}>
				{#snippet children({ clusters, expand })}
					{#each clusters as cluster (cluster.key)}
						{@const { x, y, count, data } = cluster}
						{@const counts = countsOf(data)}
						{@const r = count > 1 ? context.rScale(count) : 6}
						<Group {x} {y}>
							<Circle
								{r}
								fill={count > 1 ? 'var(--color-surface-100)' : counts.find((d) => d.count)?.color}
								class={count > 1 ? 'cursor-pointer' : 'stroke-surface-100'}
								onclick={() => {
									expand(cluster);
									context.tooltip.hide();
								}}
								onpointermove={(e) => context.tooltip.show(e, cluster)}
								onpointerleave={() => context.tooltip.hide()}
							/>
							{#if count > 1}
								<!-- Leaving the pointer to the circle beneath -->
								<Group class="pointer-events-none">
									<Pie
										data={counts}
										value="count"
										sort={null}
										innerRadius={r - 7}
										outerRadius={r}
									/>
									<Text
										value={count}
										textAnchor="middle"
										verticalAnchor="middle"
										class="text-xs font-semibold"
									/>
								</Group>
							{/if}
						</Group>
					{/each}
				{/snippet}
			</Cluster>
		</Layer>

		<TransformControls />
		<MapAttribution>
			<a href="https://earthquake.usgs.gov">USGS</a>,
			<a href="https://openfreemap.org">OpenFreeMap</a>,
			<a href="https://www.openmaptiles.org/">© OpenMapTiles</a>,
			<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
		</MapAttribution>

		<Legend
			title="Magnitude, last 30 days"
			placement="bottom-left"
			orientation="vertical"
			variant="swatches"
			class="m-2 rounded-lg border bg-surface-100/90 px-3 py-2 backdrop-blur-sm"
		/>

		<Tooltip.Root>
			{#snippet children({ data: { count, data } })}
				<Tooltip.Header>{count > 1 ? `${count} earthquakes` : data[0].place}</Tooltip.Header>
				<Tooltip.List>
					{#if count > 1}
						{#each countsOf(data) as { label, color, count } (label)}
							<Tooltip.Item {label} {color} value={count} format="integer" />
						{/each}
					{:else}
						<Tooltip.Item label="Magnitude" value={data[0].magnitude} format="decimal" />
					{/if}
				</Tooltip.List>
			{/snippet}
		</Tooltip.Root>
	{/snippet}
</Chart>
