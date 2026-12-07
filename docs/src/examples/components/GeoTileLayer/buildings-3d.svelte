<script lang="ts">
	import {
		Chart,
		GeoTile,
		GeoTileLabels,
		GeoTileLayer,
		Light,
		WebGL,
		perspective,
		type VectorTileFeature
	} from '@layerchart/webgl';
	import { geoMercator } from 'd3-geo';
	import { Field, RangeField, Switch } from 'svelte-ux';
	import TransformContextControls from '$lib/components/controls/TransformContextControls.svelte';
	import { pixelsPerMeter } from '$lib/utils/elevation.js';
	import MapAttribution from '$lib/components/controls/MapAttribution.svelte';

	const lowerManhattan = {
		type: 'MultiPoint' as const,
		coordinates: [
			[-74.02, 40.7],
			[-73.99, 40.72]
		]
	};

	let azimuth = $state(220);
	let altitude = $state(35);
	let shadow = $state(true);

	// OpenMapTiles' road classes
	const majorRoads = ['motorway', 'trunk', 'primary'];
	const isMajorRoad = (f: VectorTileFeature) => majorRoads.includes(f.properties.class as string);
</script>

<div class="grid grid-cols-[1fr_1fr_auto] gap-2 mb-2">
	<RangeField label="Sun azimuth" bind:value={azimuth} min={0} max={360} step={5} />
	<RangeField label="Sun altitude" bind:value={altitude} min={5} max={90} step={1} />
	<Field label="Shadows">
		<Switch bind:checked={shadow} />
	</Field>
</div>

<!-- OpenFreeMap's vector tiles: the streets drawn onto the tiles, the buildings standing as tall
     as their `render_height` -->
<Chart
	view={perspective({ rotate: -30, tilt: 55 })}
	transform={{ mode: 'canvas', drag: 'rotate', scrollMode: 'scale', scrollActivationKey: 'shift' }}
	geo={{ projection: geoMercator, fitGeojson: lowerManhattan }}
	zDomain={[0, 500]}
	zRange={({ width, height }) => [
		0,
		// Meters to pixels at the map's scale, so towers stand as tall as they are wide
		500 * pixelsPerMeter(geoMercator().fitSize([width, height], lowerManhattan), [-74.005, 40.71])
	]}
	height={600}
	class="rounded-sm bg-surface-200"
>
	<WebGL>
		<Light {azimuth} {altitude} intensity={1.1} {shadow} />
		<Light type="ambient" intensity={0.5} />
		<GeoTile
			url="https://tiles.openfreemap.org/planet"
			format="mvt"
			tileSize={512}
			background="var(--color-surface-100)"
		>
			<GeoTileLayer layer="park" class="fill-green-500/20" />
			<GeoTileLayer layer="water" filter={(f) => f.type === 'Polygon'} class="fill-sky-400/40" />
			<GeoTileLayer
				layer="transportation"
				filter={(f) => !isMajorRoad(f)}
				class="stroke-surface-content/20"
			/>
			<GeoTileLayer layer="transportation" filter={isMajorRoad} stroke="#f59e0b" strokeWidth={2} />
			<GeoTileLayer
				layer="building"
				z="render_height"
				fill="color-mix(in oklab, var(--color-surface-content) 12%, var(--color-surface-100))"
			/>
			<!-- Places' and streets' names, over the buildings -->
			<GeoTileLabels layer={['place', 'transportation_name']} />
		</GeoTile>
	</WebGL>
	<TransformContextControls />
	<MapAttribution>
		Map: <a href="https://openfreemap.org">OpenFreeMap</a>,
		<a href="https://www.openmaptiles.org/">© OpenMapTiles</a>,
		<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
	</MapAttribution>
</Chart>
