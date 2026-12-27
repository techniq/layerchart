<script lang="ts">
	import { max } from 'd3-array';
	import { geoMercator } from 'd3-geo';
	import { scaleThreshold } from 'd3-scale';
	import { cubicInOut, cubicOut } from 'svelte/easing';
	import { Chart, Circle, Cluster, Layer, Text, Tooltip } from 'layerchart';
	import { GeoTile, GeoTileLabels, GeoTileLayer } from 'layerchart/geo';
	import MapAttribution from '$lib/components/controls/MapAttribution.svelte';
	import TransformControls from '$lib/components/controls/TransformContextControls.svelte';
	import { getMonthEarthquakes } from '$lib/geo.remote';

	// Centered on what's in view (130° west), so the map runs on from Alaska to Russia and Japan
	const projection = () => geoMercator().rotate([130, 0]);

	// Last, as Svelte mounts what uses anything declared after an `await` later than the rest, and so
	// Canvas and WebGL would draw it over them
	const data = await getMonthEarthquakes();

	export { data };
</script>

<!-- A month's earthquakes, how many there are where they'd overlap.  Click a cluster to split it. -->
<Chart
	{data}
	x="longitude"
	y="latitude"
	rDomain={[2, data.length]}
	rRange={[12, 36]}
	cScale={scaleThreshold()}
	cDomain={[10, 100]}
	cRange={['var(--color-info)', 'var(--color-warning)', 'var(--color-danger)']}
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
						{@const { x, y, count } = cluster}
						{#if count > 1}
							{@const color = context.cScale?.(count)}
							<Circle
								cx={x}
								cy={y}
								r={context.rScale(count)}
								fill={color}
								stroke={color}
								strokeWidth={6}
								strokeOpacity={0.3}
								class="cursor-pointer"
								onclick={() => {
									expand(cluster);
									context.tooltip.hide();
								}}
								onpointermove={(e) => context.tooltip.show(e, cluster)}
								onpointerleave={() => context.tooltip.hide()}
							/>
							<Text
								{x}
								{y}
								value={count}
								textAnchor="middle"
								verticalAnchor="middle"
								class="fill-black text-xs font-semibold pointer-events-none"
							/>
						{:else}
							<Circle
								cx={x}
								cy={y}
								r={5}
								class="fill-info stroke-surface-100"
								onpointermove={(e) => context.tooltip.show(e, cluster)}
								onpointerleave={() => context.tooltip.hide()}
							/>
						{/if}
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

		<Tooltip.Root>
			{#snippet children({ data: { count, data } })}
				<Tooltip.Header>{count > 1 ? `${count} earthquakes` : data[0].place}</Tooltip.Header>
				<Tooltip.List>
					<Tooltip.Item
						label={count > 1 ? 'Strongest' : 'Magnitude'}
						value={max(data as { magnitude: number }[], (d) => d.magnitude)}
						format="decimal"
					/>
				</Tooltip.List>
			{/snippet}
		</Tooltip.Root>
	{/snippet}
</Chart>
