<script lang="ts">
	import { geoMercator } from 'd3-geo';
	import { Chart, Layer } from 'layerchart';
	import { GeoTile, GeoTileLabels, GeoTileLayer, type VectorTileFeature } from 'layerchart/geo';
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
			<GeoTileLayer layer={['landcover', 'park']} class="fill-green-500/15" />
			<GeoTileLayer layer="water" filter={(f) => f.type === 'Polygon'} class="fill-sky-400/40" />
			<GeoTileLayer layer="building" class="fill-surface-content/10" />
			<GeoTileLayer
				layer="transportation"
				filter={(f) => !isMajorRoad(f)}
				class="stroke-surface-content/20"
			/>
			<GeoTileLayer layer="transportation" filter={isMajorRoad} stroke="#f59e0b" />
			<!-- Places and streets, and water's names in blue -->
			<GeoTileLabels
				layer={['place', 'transportation_name', 'water_name']}
				fill={(f) => (f.layer === 'water_name' ? '#0284c7' : undefined)}
				class="font-medium"
			/>
		</GeoTile>
	</Layer>
</Chart>
