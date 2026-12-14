<script lang="ts">
	import { geoMercator } from 'd3-geo';
	import { Chart, Layer, Tooltip } from 'layerchart';
	import { GeoTile, GeoTileLayer, type VectorTileFeature } from 'layerchart/geo';
	import TransformControls from '$lib/components/controls/TransformContextControls.svelte';
	import MapAttribution from '$lib/components/controls/MapAttribution.svelte';

	const goldenGatePark = {
		type: 'MultiPoint' as const,
		coordinates: [
			[-122.51, 37.76],
			[-122.45, 37.775]
		]
	};

	/** The same park or street as the one under the pointer (in any tile), by its name */
	const same = (hovered: VectorTileFeature) => (f: VectorTileFeature) =>
		f.layer === hovered.layer &&
		(hovered.properties.name == null
			? f === hovered
			: f.properties.name === hovered.properties.name);
</script>

<!-- OpenFreeMap's vector tiles (free, no key): hover a park or a street for its name -->
<Chart
	geo={{ projection: geoMercator, fitGeojson: goldenGatePark }}
	transform={{ mode: 'projection', scrollMode: 'scale' }}
	clip
	height={500}
>
	{#snippet children({ context })}
		{@const hovered = context.tooltip.data as VectorTileFeature | null}
		<TransformControls />
		<MapAttribution>
			<a href="https://openfreemap.org">OpenFreeMap</a>,
			<a href="https://www.openmaptiles.org/">© OpenMapTiles</a>,
			<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
		</MapAttribution>
		<Layer>
			<GeoTile url="https://tiles.openfreemap.org/planet" format="mvt" tileSize={512}>
				<GeoTileLayer layer={['landcover', 'park']} class="fill-green-500/15" tooltip />
				<GeoTileLayer layer="water" filter={(f) => f.type === 'Polygon'} class="fill-sky-400/40" />
				<GeoTileLayer layer="building" class="fill-surface-content/10" />
				<!-- Streets with their names -->
				<GeoTileLayer
					layer="transportation_name"
					class="stroke-surface-content/25"
					strokeWidth={2}
					tooltip
				/>
				{#if hovered}
					<GeoTileLayer
						layer={hovered.layer}
						filter={same(hovered)}
						class="fill-primary/20 stroke-primary pointer-events-none"
						strokeWidth={3}
					/>
				{/if}
			</GeoTile>
		</Layer>

		<Tooltip.Root>
			{#snippet children({ data })}
				{@const feature = data as VectorTileFeature}
				<Tooltip.Header>{feature.properties.name ?? feature.properties.class}</Tooltip.Header>
				<Tooltip.List>
					<Tooltip.Item label="layer" value={feature.layer} />
					<Tooltip.Item label="class" value={feature.properties.class} />
					{#if feature.properties.subclass}
						<Tooltip.Item label="subclass" value={feature.properties.subclass} />
					{/if}
				</Tooltip.List>
			{/snippet}
		</Tooltip.Root>
	{/snippet}
</Chart>
