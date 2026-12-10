<script module lang="ts">
	import { getTdfStage } from '$lib/data.remote';
	const data = await getTdfStage();
</script>

<script lang="ts">
	import type { ChartState } from 'layerchart';
	import {
		Area,
		Axis,
		Chart,
		GeoPoint,
		GeoTile,
		Highlight,
		Layer,
		Light,
		Spline,
		Tooltip,
		WebGL,
		perspective
	} from '@layerchart/webgl';
	import { geoDistance, geoMercator } from 'd3-geo';
	import { cubicOut } from 'svelte/easing';
	import { Field, ToggleGroup, ToggleOption } from 'svelte-ux';
	import TransformContextControls from '$lib/components/controls/TransformContextControls.svelte';
	import MapAttribution from '$lib/components/controls/MapAttribution.svelte';
	import { pixelsPerMeter } from '$lib/utils/elevation.js';

	let tiles = $state<'map' | 'satellite'>('map');
	let view = $state<'2d' | '3d'>('3d');

	// Each point's distance along the stage (km), for its elevation profile
	const profile = data.reduce<((typeof data)[number] & { km: number })[]>((rows, d, i) => {
		const previous = rows[i - 1];
		const step = previous ? geoDistance([previous.long, previous.lat], [d.long, d.lat]) * 6371 : 0;
		rows.push({ ...d, km: (previous?.km ?? 0) + step });
		return rows;
	}, []);
	/** The profile's hovered point, marked on the map */
	let profileContext = $state<ChartState<(typeof profile)[number]>>();
	const hovered = $derived(profileContext?.tooltip.data ?? null);

	const route = {
		type: 'LineString' as const,
		coordinates: data.map((d) => [d.long, d.lat])
	};

	// AWS's open terrain tiles (Terrarium encoded, the default)
	const elevation = {
		url: (x: number, y: number, z: number) =>
			`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`,
		maxZoom: 15
	};

	// Heights in meters (the terrain's) through the `z` scale, at the map's own scale so they're
	// true
	let context = $state<ChartState<any>>();
	const zRange = $derived.by((): [number, number] => {
		const projection = context?.geo.projection;
		const [low, high] = context?.zDomain ?? [0, 0];
		if (!projection || !(high > low)) return [0, 1];
		const middle = data[Math.floor(data.length / 2)];
		return [
			0,
			(Number(high) - Number(low)) * pixelsPerMeter(projection, [middle.long, middle.lat])
		];
	});

	export { data };
</script>

<div class="flex gap-2 mb-2">
	<Field label="Tiles" labelPlacement="left">
		<ToggleGroup bind:value={tiles} variant="outline" size="sm" inset>
			<ToggleOption value="map">Map</ToggleOption>
			<ToggleOption value="satellite">Satellite</ToggleOption>
		</ToggleGroup>
	</Field>
	<Field label="View" labelPlacement="left">
		<ToggleGroup bind:value={view} variant="outline" size="sm" inset>
			<ToggleOption value="2d">2D</ToggleOption>
			<ToggleOption value="3d">3D</ToggleOption>
		</ToggleGroup>
	</Field>
</div>

<!-- A Tour de France stage over the Alps: flat, or on the terrain at the heights it rode -->
<Chart
	bind:context
	padding={24}
	view={view === '3d' ? perspective({ rotate: -20, tilt: 55, fov: 40 }) : undefined}
	transform={{
		mode: 'canvas',
		drag: view === '3d' ? 'rotate' : undefined,
		tiltExtent: [0, 60],
		motion: { type: 'tween', duration: 800, easing: cubicOut },
		scrollMode: 'scale',
		scrollActivationKey: 'shift'
	}}
	geo={{ projection: geoMercator, fitGeojson: route }}
	{zRange}
	height={600}
	class="rounded-sm bg-surface-200"
>
	<WebGL>
		<!-- Flat ground lit to its own colors (0.55 + 0.8 × sin 35°), slopes lighter or darker -->
		<Light azimuth={300} altitude={35} intensity={0.8} />
		<Light type="ambient" intensity={0.55} />
		{#if tiles === 'map'}
			<GeoTile
				style="https://tiles.openfreemap.org/styles/liberty"
				elevation={view === '3d' ? elevation : undefined}
			/>
		{:else}
			<GeoTile
				url={(x, y, z) => `https://tiles.versatiles.org/tiles/satellite-raster/${z}/${x}/${y}`}
				maxZoom={17}
				elevation={view === '3d' ? elevation : undefined}
			/>
		{/if}
		<!-- Without heights, laid onto the terrain -->
		<Spline {data} x="long" y="lat" stroke="#ef4444" strokeWidth={4} />
		<!-- Without heights, standing on the terrain (kept its size on screen as the map zooms) -->
		{#if hovered}
			<GeoPoint
				lat={hovered.lat}
				long={hovered.long}
				r={5 / (context?.transform.scale ?? 1)}
				class="fill-danger stroke-white"
				strokeWidth={1.5}
			/>
		{/if}
	</WebGL>
	<TransformContextControls />
	<MapAttribution>
		{#if view === '3d'}
			Elevation: <a href="https://registry.opendata.aws/terrain-tiles/">AWS Terrain Tiles</a> ·
		{/if}
		{#if tiles === 'map'}
			Map: <a href="https://openfreemap.org">OpenFreeMap</a>,
			<a href="https://www.openmaptiles.org/">© OpenMapTiles</a>,
		{:else}
			Imagery: <a href="https://versatiles.org/sources/">VersaTiles sources</a>,
		{/if}
		<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
	</MapAttribution>
</Chart>

<!-- The stage's elevation: hovering it marks where that is on the map -->
<Chart
	data={profile}
	x="km"
	y="elev"
	yNice
	padding={{ top: 8, left: 40, bottom: 24, right: 8 }}
	tooltipContext={{ mode: 'quadtree-x' }}
	bind:context={profileContext}
	height={140}
	class="mt-2"
>
	<Layer>
		<Axis placement="left" grid rule ticks={4} format={(v) => `${v} m`} />
		<Axis placement="bottom" rule format={(v) => `${v} km`} />
		<Area class="fill-danger/20" line={{ class: 'stroke-danger stroke-2' }} />
		<Highlight points={{ class: 'fill-danger' }} lines />
	</Layer>
	<Tooltip.Root>
		{#snippet children({ data })}
			<Tooltip.List>
				<Tooltip.Item label="Distance" value={`${data.km.toFixed(1)} km`} />
				<Tooltip.Item label="Elevation" value={`${Math.round(data.elev)} m`} />
			</Tooltip.List>
		{/snippet}
	</Tooltip.Root>
</Chart>
