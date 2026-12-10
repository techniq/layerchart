<script lang="ts">
	import type { ChartState } from 'layerchart';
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
	import { RangeField, SelectField } from 'svelte-ux';
	import TransformContextControls from '$lib/components/controls/TransformContextControls.svelte';
	import { pixelsPerMeter } from '$lib/utils/elevation.js';
	import MapAttribution from '$lib/components/controls/MapAttribution.svelte';

	type Bounds = [[west: number, south: number], [east: number, north: number]];

	const places: { label: string; bounds: Bounds }[] = [
		{
			label: 'Mt. Rainier',
			bounds: [
				[-121.92, 46.76],
				[-121.6, 46.94]
			]
		},
		{
			label: 'Yosemite Valley',
			bounds: [
				[-119.68, 37.69],
				[-119.5, 37.78]
			]
		},
		{
			label: 'Matterhorn',
			bounds: [
				[7.58, 45.93],
				[7.8, 46.05]
			]
		},
		{
			label: 'Lake Tahoe',
			bounds: [
				[-120.2, 38.9],
				[-119.9, 39.1]
			]
		}
	];

	// AWS's open terrain tiles (Terrarium encoded, the default)
	const elevation = {
		url: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
		maxZoom: 15
	};

	// OpenMapTiles' classes
	const landcover =
		(...classes: string[]) =>
		(f: VectorTileFeature) =>
			classes.includes(f.properties.class as string);
	const majorRoads = ['motorway', 'trunk', 'primary', 'secondary'];
	const isMajorRoad = (f: VectorTileFeature) => majorRoads.includes(f.properties.class as string);
	const isTrail = (f: VectorTileFeature) =>
		['path', 'track'].includes(f.properties.class as string);
	// Only the most prominent: each tile's top peak (ranked from 1) and towns, not every hamlet
	const isTopPeak = (f: VectorTileFeature) =>
		['peak', 'volcano'].includes(f.properties.class as string) && Number(f.properties.rank) === 1;
	const isTown = (f: VectorTileFeature) =>
		['city', 'town', 'village'].includes(f.properties.class as string);

	let placeLabel = $state('Mt. Rainier');
	let exaggeration = $state(1.5);

	const place = $derived(places.find((p) => p.label === placeLabel)!);
	/** The area as a polygon (its ring clockwise, as d3-geo reads an outside ring) */
	const area = $derived.by(() => {
		const [[west, south], [east, north]] = place.bounds;
		return {
			type: 'Feature' as const,
			properties: {},
			geometry: {
				type: 'Polygon' as const,
				coordinates: [
					[
						[west, south],
						[west, north],
						[east, north],
						[east, south],
						[west, south]
					]
				]
			}
		};
	});

	// The tiles' elevations set the `z` domain; the range turns that span into pixels at the map's
	// own scale, so heights are true (times the exaggeration)
	let context = $state<ChartState<any>>();
	const zRange = $derived.by((): [number, number] => {
		const projection = context?.geo.projection;
		const [low, high] = context?.zDomain ?? [0, 0];
		if (!projection || !(high > low)) return [0, 1];
		const [[west, south], [east, north]] = place.bounds;
		const ground = pixelsPerMeter(projection, [(west + east) / 2, (south + north) / 2]);
		return [0, (Number(high) - Number(low)) * ground * exaggeration];
	});
</script>

<div class="grid grid-cols-[1fr_1fr] gap-2 mb-2">
	<SelectField
		label="Location"
		options={places.map(({ label }) => ({ label, value: label }))}
		bind:value={placeLabel}
		clearable={false}
		toggleIcon={null}
		stepper
	/>
	<RangeField
		label="Exaggeration"
		bind:value={exaggeration}
		min={1}
		max={4}
		step={0.5}
		format="decimal"
	/>
</div>

<!-- OpenFreeMap's vector tiles drawn onto each tile, draped over AWS's elevation tiles -->
<Chart
	bind:context
	padding={24}
	view={perspective({ rotate: -20, tilt: 60, fov: 40 })}
	transform={{
		mode: 'canvas',
		drag: 'rotate',
		tiltExtent: [0, 60],
		scrollMode: 'scale',
		scrollActivationKey: 'shift'
	}}
	geo={{ projection: geoMercator, fitGeojson: area }}
	{zRange}
	height={600}
	class="rounded-sm bg-surface-200"
>
	<WebGL>
		<Light azimuth={300} altitude={35} intensity={1.2} />
		<Light type="ambient" intensity={0.6} />
		<GeoTile
			url="https://tiles.openfreemap.org/planet"
			format="mvt"
			tileSize={512}
			{elevation}
			background="var(--color-surface-100)"
		>
			<GeoTileLayer layer="landcover" filter={landcover('wood')} class="fill-green-700/35" />
			<GeoTileLayer
				layer="landcover"
				filter={landcover('grass', 'farmland', 'wetland')}
				class="fill-lime-600/20"
			/>
			<GeoTileLayer
				layer="landcover"
				filter={landcover('rock', 'sand')}
				class="fill-stone-500/25"
			/>
			<GeoTileLayer layer="landcover" filter={landcover('ice')} class="fill-sky-100" />
			<GeoTileLayer layer="water" filter={(f) => f.type === 'Polygon'} class="fill-sky-500/70" />
			<GeoTileLayer layer="waterway" class="stroke-sky-500/70" />
			<GeoTileLayer layer="building" class="fill-surface-content/30" />
			<GeoTileLayer
				layer="transportation"
				filter={isTrail}
				class="stroke-surface-content/50 [stroke-dasharray:3_2]"
			/>
			<GeoTileLayer
				layer="transportation"
				filter={(f) => !isTrail(f) && !isMajorRoad(f)}
				class="stroke-surface-content/40"
			/>
			<GeoTileLayer layer="transportation" filter={isMajorRoad} stroke="#f59e0b" strokeWidth={2} />
			<!-- Towns and peaks, the highest first, on the terrain and spaced apart -->
			<GeoTileLabels layer="place" filter={isTown} occlude={{ padding: 24 }} />
			<GeoTileLabels
				layer="mountain_peak"
				filter={isTopPeak}
				priority="ele"
				occlude={{ padding: 24 }}
			/>
		</GeoTile>
	</WebGL>
	<TransformContextControls />
	<MapAttribution>
		Elevation: <a href="https://registry.opendata.aws/terrain-tiles/">AWS Terrain Tiles</a>
		· Map: <a href="https://openfreemap.org">OpenFreeMap</a>,
		<a href="https://www.openmaptiles.org/">© OpenMapTiles</a>,
		<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
	</MapAttribution>
</Chart>
