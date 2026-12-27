<script lang="ts">
	import { range } from 'd3-array';
	import { geoMercator } from 'd3-geo';
	import { scaleLinear, scaleSequential, scaleSqrt } from 'd3-scale';
	import { Chart, Circle, Density, Layer, Legend, Tooltip } from 'layerchart';
	import { GeoTile, GeoTileLabels, GeoTileLayer } from 'layerchart/geo';
	import MapAttribution from '$lib/components/controls/MapAttribution.svelte';
	import TransformControls from '$lib/components/controls/TransformContextControls.svelte';
	import { getMonthEarthquakes } from '$lib/geo.remote';

	// Centered on what's in view (130° west), so the map and the heatmap run on from Alaska to Russia
	// and Japan rather than ending at 180°
	const projection = () => geoMercator().rotate([130, 0]);

	// Clear, to yellow, to red
	const color = scaleLinear<string>()
		.domain([0, 0.15, 0.35, 0.55, 0.75, 1])
		.range(['#fff7bc00', '#fff7bc', '#fee391', '#fec44f', '#fe9929', '#d7301f'])
		.clamp(true);

	// By the map's zoom: how far each earthquake spreads (pixels), and the heatmap giving way to them
	const bandwidth = scaleLinear([1, 6], [5, 18]).clamp(true);
	const fade = scaleLinear([4, 5.5], [0, 1]).clamp(true);

	/**
	 * The heatmap's bands, up to the density fifteen earthquakes on one spot have.  Given (not worked
	 * out from what's in view), a color means the same wherever the map is.
	 */
	const levels = (bandwidth: number) =>
		range(0.05, 1.01, 0.05).map((level) => (level * 15) / (2 * Math.PI * bandwidth ** 2));

	// Last, as Svelte mounts what uses anything declared after an `await` later than the rest, and so
	// Canvas and WebGL would draw it over them
	const data = await getMonthEarthquakes();

	export { data };
</script>

<!-- A month's earthquakes: where they're dense, and zoomed in, each one -->
<Chart
	{data}
	x="longitude"
	y="latitude"
	r="magnitude"
	rScale={scaleSqrt()}
	rDomain={[2.5, 8]}
	rRange={[3, 24]}
	c="magnitude"
	cScale={scaleSequential(color)}
	cDomain={[1, 6]}
	geo={{
		projection,
		domain: [
			[160, -5],
			[-55, 64]
		]
	}}
	transform={{ mode: 'projection', scrollMode: 'scale' }}
	tooltipContext={{ mode: 'quadtree', radius: 24 }}
	clip
	height={600}
>
	{#snippet children({ context })}
		<!-- The map's zoom, as its tiles' (for a `tileSize` of 512) -->
		{@const zoom = Math.log2(((context.geo.projection?.scale() ?? 1) * 2 * Math.PI) / 512)}
		{@const shown = fade(zoom)}
		{@const spread = bandwidth(zoom)}
		<Layer>
			<GeoTile url="https://tiles.openfreemap.org/planet" format="mvt" tileSize={512}>
				<GeoTileLayer layer="water" filter={(f) => f.type === 'Polygon'} class="fill-sky-400/40" />
				<GeoTileLayer layer="transportation" class="stroke-surface-content/15" />
				<GeoTileLayer
					layer="boundary"
					filter={(f) => Number(f.properties.admin_level) <= 4 && !f.properties.maritime}
					class="stroke-surface-content/30"
				/>
				<!-- Over the map but beneath its names.  A stronger earthquake counts for more. -->
				{#if shown < 1}
					<Density
						weight={(d) => d.magnitude / 4}
						bandwidth={spread}
						thresholds={levels(spread)}
						opacity={0.75 * (1 - shown)}
					/>
				{/if}
				<GeoTileLabels layer="place" />
			</GeoTile>
			{#if shown > 0}
				<Circle
					cx="longitude"
					cy="latitude"
					r="magnitude"
					fill="magnitude"
					fillOpacity={0.7}
					opacity={shown}
				/>
			{/if}
		</Layer>

		<TransformControls />
		<MapAttribution>
			<a href="https://earthquake.usgs.gov">USGS</a>,
			<a href="https://openfreemap.org">OpenFreeMap</a>,
			<a href="https://www.openmaptiles.org/">© OpenMapTiles</a>,
			<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
		</MapAttribution>

		<!-- The heatmap's colors, then the earthquakes' (with where the one hovered is) -->
		<Legend
			title={shown > 0.5 ? 'Magnitude' : 'Earthquakes, last 30 days'}
			placement="bottom-left"
			width={180}
			tickValues={shown > 0.5 ? undefined : [1, 6]}
			tickFormat={shown > 0.5 ? undefined : (d) => (d === 1 ? 'Fewer' : 'More')}
			classes={{ tick: 'stroke-none' }}
			class={[
				'm-2 rounded-lg border bg-surface-100/90 px-5 py-2 backdrop-blur-sm pointer-events-none',
				shown <= 0.5 && '[&_.lc-legend-indicator]:hidden'
			]}
		/>

		{#if shown > 0}
			<Tooltip.Root>
				{#snippet children({ data })}
					<Tooltip.Header>{data.place}</Tooltip.Header>
					<Tooltip.List>
						<Tooltip.Item label="Magnitude" value={data.magnitude} format="decimal" />
					</Tooltip.List>
				{/snippet}
			</Tooltip.Root>
		{/if}
	{/snippet}
</Chart>
