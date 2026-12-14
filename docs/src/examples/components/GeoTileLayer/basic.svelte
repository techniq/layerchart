<script lang="ts">
	import { geoMercator } from 'd3-geo';
	import { Chart, Layer } from 'layerchart';
	import { GeoTile, GeoTileLayer, type VectorTileFeature } from 'layerchart/geo';
	import TransformControls from '$lib/components/controls/TransformContextControls.svelte';
	import MapAttribution from '$lib/components/controls/MapAttribution.svelte';

	const sanFrancisco = {
		type: 'MultiPoint' as const,
		coordinates: [
			[-122.52, 37.7],
			[-122.36, 37.82]
		]
	};

	// OpenMapTiles' road classes
	const majorRoads = ['motorway', 'trunk', 'primary'];
	const isMajorRoad = (f: VectorTileFeature) => majorRoads.includes(f.properties.class as string);
</script>

<!-- OpenFreeMap's vector tiles (free, no key), from its TileJSON -->
<Chart
	geo={{ projection: geoMercator, fitGeojson: sanFrancisco }}
	transform={{ mode: 'projection', scrollMode: 'scale' }}
	clip
	height={600}
>
	<TransformControls />
	<MapAttribution>
		<a href="https://openfreemap.org">OpenFreeMap</a>,
		<a href="https://www.openmaptiles.org/">© OpenMapTiles</a>,
		<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
	</MapAttribution>
	<Layer>
		<GeoTile url="https://tiles.openfreemap.org/planet" format="mvt" tileSize={512}>
			{#snippet children({ zoom })}
				<GeoTileLayer layer={['landcover', 'park']} class="fill-green-500/15" />
				<GeoTileLayer layer="water" filter={(f) => f.type === 'Polygon'} class="fill-sky-400/40" />
				<GeoTileLayer layer="waterway" class="stroke-sky-400/60" />
				<GeoTileLayer layer="building" class="fill-surface-content/10" />
				<GeoTileLayer
					layer="transportation"
					filter={(f) => !isMajorRoad(f)}
					class="stroke-surface-content/20"
				/>
				<GeoTileLayer
					layer="transportation"
					filter={isMajorRoad}
					stroke="#f59e0b"
					strokeWidth={zoom > 13 ? 3 : 1.5}
				/>
				<GeoTileLayer
					layer="boundary"
					filter={(f) => (f.properties.admin_level as number) <= 4}
					class="stroke-surface-content/50 [stroke-dasharray:4_3]"
				/>
			{/snippet}
		</GeoTile>
	</Layer>
</Chart>
