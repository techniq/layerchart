<script lang="ts">
	import { Chart, GeoTile, Light, WebGL, perspective } from '@layerchart/webgl';
	import { geoMercator } from 'd3-geo';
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
</script>

<!-- OpenFreeMap's Liberty style: its areas, lines, and names, and its buildings standing up -->
<Chart
	view={perspective({ rotate: -30, tilt: 55 })}
	transform={{
		mode: 'canvas',
		drag: 'rotate',
		tiltExtent: [0, 60],
		scrollMode: 'scale',
		scrollActivationKey: 'shift'
	}}
	geo={{ projection: geoMercator, fitGeojson: lowerManhattan }}
	zDomain={[0, 500]}
	zRange={({ width, height }) => [
		0,
		// Meters to pixels at the map's scale, so towers stand as tall as they are wide
		500 * pixelsPerMeter(geoMercator().fitSize([width, height], lowerManhattan), [-74.005, 40.71])
	]}
	height={600}
	class="rounded-sm"
>
	<WebGL>
		<Light azimuth={220} altitude={35} intensity={1.1} shadow />
		<Light type="ambient" intensity={0.5} />
		<GeoTile style="https://tiles.openfreemap.org/styles/liberty" />
	</WebGL>
	<TransformContextControls />
	<MapAttribution>
		Map: <a href="https://openfreemap.org">OpenFreeMap</a>,
		<a href="https://www.openmaptiles.org/">© OpenMapTiles</a>,
		<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
	</MapAttribution>
</Chart>
