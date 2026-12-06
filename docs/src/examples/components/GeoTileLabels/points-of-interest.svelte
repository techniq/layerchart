<script lang="ts">
	import { geoMercator } from 'd3-geo';
	import { Chart, Layer } from 'layerchart';
	import { GeoTile, GeoTileLabels, GeoTileLayer, type VectorTileFeature } from 'layerchart/geo';
	import TransformControls from '$lib/components/controls/TransformContextControls.svelte';
	import MapAttribution from '$lib/components/controls/MapAttribution.svelte';

	// Golden Gate Park's east end, near enough for the tiles' points of interest
	const goldenGatePark = {
		type: 'MultiPoint' as const,
		coordinates: [
			[-122.478, 37.765],
			[-122.452, 37.775]
		]
	};

	// OpenMapTiles' points of interest of these classes, by how each is shown
	const looks: Record<string, { icon: string; fill: string }> = {
		park: { icon: '🌳', fill: '#15803d' },
		garden: { icon: '🌷', fill: '#15803d' },
		museum: { icon: '🏛️', fill: '#7c3aed' },
		attraction: { icon: '⭐', fill: '#c2410c' },
		stadium: { icon: '🏟️', fill: '#c2410c' }
	};
	const lookOf = (f: VectorTileFeature) => looks[f.properties.class as string];
</script>

<!-- OpenFreeMap's vector tiles (free, no key), from its TileJSON -->
<Chart
	geo={{ projection: geoMercator, fitGeojson: goldenGatePark }}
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
			<GeoTileLayer layer="transportation" class="stroke-surface-content/20" />
			<!-- Places over the points of interest: a lower `rank` first in each -->
			<GeoTileLabels
				layer={['place', 'poi']}
				filter={(f) => !!f.properties.name && (f.layer === 'place' || !!lookOf(f))}
				value={(f) => `${f.layer === 'poi' ? `${lookOf(f).icon} ` : ''}${f.properties.name}`}
				priority={(f) => (f.layer === 'place' ? 1000 : 0) - Number(f.properties.rank ?? 0)}
				fill={(f) => (f.layer === 'poi' ? lookOf(f).fill : undefined)}
				fontSize={11}
			/>
		</GeoTile>
	</Layer>
</Chart>
