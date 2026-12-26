<script lang="ts">
	import { geoMercator } from 'd3-geo';
	import { Chart, Layer } from 'layerchart';
	import { GeoTile, GeoTileLabels, GeoTileLayer, type VectorTileFeature } from 'layerchart/geo';
	import TransformControls from '$lib/components/controls/TransformContextControls.svelte';
	import MapAttribution from '$lib/components/controls/MapAttribution.svelte';

	// Le Marais, Paris
	const marais = {
		type: 'MultiPoint' as const,
		coordinates: [
			[2.35, 48.853],
			[2.366, 48.862]
		]
	};

	// Lucide icons' paths (24 × 24)
	const paths = {
		coffee:
			'M10 2v2m4-2v2m2 4a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1M6 2v2',
		utensils:
			'M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20m14-7V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2zm0 0v7',
		landmark:
			'M10 18v-7m1.119-8.795a2 2 0 0 1 1.762 0l7.84 3.846A.5.5 0 0 1 20.5 7h-17a.5.5 0 0 1-.22-.949zM14 18v-7m4 7v-7M3 22h18M6 18v-7',
		trees:
			'M10 10v.2A3 3 0 0 1 8.9 16H5a3 3 0 0 1-1-5.8V10a3 3 0 0 1 6 0m-3 6v6m6-3v3M12 19h8.3a1 1 0 0 0 .7-1.7L18 14h.3a1 1 0 0 0 .7-1.7L16 9h.2a1 1 0 0 0 .8-1.7L13 3l-1.4 1.5',
		beer: 'M17 11h1a3 3 0 0 1 0 6h-1m-8-5v6m4-6v6m1-10.5c-1 0-1.44.5-3 .5s-2-.5-3-.5s-1.72.5-2.5.5a2.5 2.5 0 0 1 0-5c.78 0 1.57.5 2.5.5S9.44 2 11 2s2 1.5 3 1.5s1.72-.5 2.5-.5a2.5 2.5 0 0 1 0 5c-.78 0-1.5-.5-2.5-.5M5 8v12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8'
	};

	// A white icon on a colored circle, as an image URL
	function marker(path: string, color: string) {
		const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24"><circle cx="12" cy="12" r="12" fill="${color}"/><path d="${path}" transform="translate(5.5 5.5) scale(0.54)" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
		return `data:image/svg+xml,${encodeURIComponent(svg)}`;
	}

	// OpenMapTiles' points of interest of these classes, by how each is shown
	const looks: Record<string, { href: string; fill: string }> = {
		cafe: { href: marker(paths.coffee, '#b45309'), fill: '#b45309' },
		restaurant: { href: marker(paths.utensils, '#c2410c'), fill: '#c2410c' },
		museum: { href: marker(paths.landmark, '#7c3aed'), fill: '#7c3aed' },
		park: { href: marker(paths.trees, '#15803d'), fill: '#15803d' },
		bar: { href: marker(paths.beer, '#0369a1'), fill: '#0369a1' }
	};
	const lookOf = (f: VectorTileFeature) => looks[f.properties.class as string];
</script>

<!-- OpenFreeMap's vector tiles (free, no key), from its TileJSON -->
<Chart
	geo={{ projection: geoMercator, fitGeojson: marais }}
	transform={{ mode: 'projection', scrollMode: 'scale', scaleExtent: [0.5, 16] }}
	clip
	height={600}
>
	<TransformControls />
	<MapAttribution>
		<a href="https://openfreemap.org">OpenFreeMap</a>,
		<a href="https://www.openmaptiles.org/">© OpenMapTiles</a>,
		<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>,
		<a href="https://lucide.dev">Lucide</a>
	</MapAttribution>
	<Layer>
		<GeoTile url="https://tiles.openfreemap.org/planet" format="mvt" tileSize={512}>
			<GeoTileLayer layer={['landcover', 'park']} class="fill-green-500/15" />
			<GeoTileLayer layer="water" filter={(f) => f.type === 'Polygon'} class="fill-sky-400/40" />
			<GeoTileLayer layer="building" class="fill-surface-content/5" />
			<GeoTileLayer layer="transportation" class="stroke-surface-content/20" />
			<!-- Each icon at its point, its name beside it where there's room, else left out -->
			<GeoTileLabels
				layer="poi"
				filter={(f) => !!f.properties.name && !!lookOf(f)}
				icon={(f) => ({ href: lookOf(f).href, width: 20, height: 20 })}
				placement={['right', 'left', 'bottom', 'top']}
				occlude={{ text: { optional: true } }}
				priority={(f) => -Number(f.properties.rank ?? 0)}
				fill={(f) => lookOf(f).fill}
				fontSize={11}
			/>
		</GeoTile>
	</Layer>
</Chart>
