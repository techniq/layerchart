<script lang="ts">
	import { geoMercator } from 'd3-geo';
	import { Checkbox, Field } from 'svelte-ux';
	import { Chart, Layer } from 'layerchart';
	import { GeoTile, GeoTileLabels, GeoTileLayer, type VectorTileFeature } from 'layerchart/geo';
	import MapAttribution from '$lib/components/controls/MapAttribution.svelte';
	import TransformControls from '$lib/components/controls/TransformContextControls.svelte';

	const shown = $state({
		Parks: true,
		Water: true,
		Buildings: true,
		Roads: true,
		Rail: true,
		'Points of interest': false,
		'Street names': true,
		Places: true
	});
	const names = Object.keys(shown) as (keyof typeof shown)[];

	// OpenMapTiles' classes of its `transportation` layer
	const majorRoads = ['motorway', 'trunk', 'primary'];
	const isMajorRoad = (f: VectorTileFeature) => majorRoads.includes(f.properties.class as string);
	const isRail = (f: VectorTileFeature) =>
		['rail', 'transit'].includes(f.properties.class as string);
</script>

<!-- (Its label lies over the first of them) -->
<Field
	label="Layers"
	class="mb-2"
	classes={{ label: 'pointer-events-none', input: 'flex-wrap gap-x-4 gap-y-1' }}
>
	{#each names as name (name)}
		<Checkbox bind:checked={shown[name]} size="sm">{name}</Checkbox>
	{/each}
</Field>

<!-- OpenFreeMap's vector tiles (free, no key), from its TileJSON -->
<Chart
	geo={{
		projection: geoMercator,
		domain: [
			[-122.425, 37.776],
			[-122.385, 37.808]
		]
	}}
	transform={{ mode: 'projection', scrollMode: 'scale' }}
	clip
	height={600}
>
	<Layer>
		<!-- Drawn in this order, whichever are turned off and on again -->
		<GeoTile url="https://tiles.openfreemap.org/planet" format="mvt" tileSize={512}>
			{#if shown.Parks}
				<GeoTileLayer layer={['landcover', 'park']} class="fill-green-500/15" />
			{/if}
			{#if shown.Water}
				<GeoTileLayer layer="water" filter={(f) => f.type === 'Polygon'} class="fill-sky-400/40" />
				<GeoTileLayer layer="waterway" class="stroke-sky-400/60" />
			{/if}
			{#if shown.Buildings}
				<GeoTileLayer layer="building" class="fill-surface-content/10" />
			{/if}
			{#if shown.Roads}
				<GeoTileLayer
					layer="transportation"
					filter={(f) => !isMajorRoad(f) && !isRail(f)}
					class="stroke-surface-content/20"
				/>
				<GeoTileLayer
					layer="transportation"
					filter={isMajorRoad}
					stroke="#f59e0b"
					strokeWidth={2}
				/>
			{/if}
			{#if shown.Rail}
				<GeoTileLayer
					layer="transportation"
					filter={isRail}
					class="stroke-violet-500"
					strokeWidth={1.5}
					strokeDasharray="4 3"
				/>
			{/if}

			<!-- Names make room for those of the layers after them -->
			{#if shown['Points of interest']}
				<GeoTileLabels layer="poi" class="fill-emerald-600" fontSize={10} />
			{/if}
			{#if shown['Street names']}
				<GeoTileLabels layer="transportation_name" />
			{/if}
			{#if shown.Places}
				<GeoTileLabels layer="place" class="font-semibold" />
			{/if}
		</GeoTile>
	</Layer>

	<TransformControls />
	<MapAttribution>
		<a href="https://openfreemap.org">OpenFreeMap</a>,
		<a href="https://www.openmaptiles.org/">© OpenMapTiles</a>,
		<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
	</MapAttribution>
</Chart>
