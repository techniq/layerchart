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
	import { bisector } from 'd3-array';
	import { geoDistance, geoMercator } from 'd3-geo';
	import { interpolateObject } from 'd3-interpolate';
	import { untrack } from 'svelte';
	import { cubicOut } from 'svelte/easing';
	import { Button, Field, ToggleGroup, ToggleOption } from 'svelte-ux';
	import type { PerspectiveCamera } from 'three';
	import LucidePause from '~icons/lucide/pause';
	import LucidePlay from '~icons/lucide/play';
	import LucideRotateCcw from '~icons/lucide/rotate-ccw';
	import FollowCamera from '$lib/components/controls/FollowCamera.svelte';
	import TransformContextControls from '$lib/components/controls/TransformContextControls.svelte';
	import MapAttribution from '$lib/components/controls/MapAttribution.svelte';
	import MapPin from '$lib/components/controls/MapPin.svelte';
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

	const length = profile[profile.length - 1].km;
	const bisectKm = bisector((d: (typeof profile)[number]) => d.km).right;
	/** The stage `km` along it, between its points */
	function at(km: number) {
		const i = Math.min(profile.length - 1, Math.max(1, bisectKm(profile, km)));
		const [a, b] = [profile[i - 1], profile[i]];
		const { long, lat, elev } = interpolateObject(a, b)((km - a.km) / (b.km - a.km || 1));
		return { long, lat, elev, km };
	}
	/** As `at`, with the way it's heading (degrees clockwise from north) over the next stretch */
	function heading(km: number) {
		const to = Math.min(km, length - 0.01);
		const [a, b] = [at(to), at(Math.min(length, to + 0.8))];
		const east = (b.long - a.long) * Math.cos((a.lat * Math.PI) / 180);
		return { ...at(km), heading: (Math.atan2(east, b.lat - a.lat) * 180) / Math.PI };
	}

	// Ridden start to finish in two minutes
	const kmPerSecond = length / 120;
	let playing = $state(false);
	/** How far along the stage it's been ridden to (km), or `null` before it starts */
	let ridden = $state<number | null>(null);
	const rider = $derived(ridden == null ? null : heading(ridden));
	/** Where the rider's about to be (in 1 and 2.5 seconds), to load the map's tiles there */
	const upcoming = $derived(
		ridden == null ? [] : [1, 2.5].map((s) => heading(Math.min(length, ridden! + s * kmPerSecond)))
	);

	$effect(() => {
		if (!playing) return;
		untrack(() => (ridden ??= 0));
		let last = performance.now();
		let frame = requestAnimationFrame(function step(now) {
			// (A frame held up slows it a moment, rather than jumping it ahead)
			ridden = (ridden ?? 0) + Math.min(0.05, Math.max(0, now - last) / 1000) * kmPerSecond;
			last = now;
			if (ridden >= length) {
				reset();
				return;
			}
			frame = requestAnimationFrame(step);
		});
		return () => cancelAnimationFrame(frame);
	});

	function reset() {
		playing = false;
		ridden = null;
	}

	/** The cameras for `upcoming` */
	let ahead = $state.raw<PerspectiveCamera[] | null>(null);
	/** The rider (larger, and standing out from the route) and the hovered point, marked on the map */
	const marked = $derived([
		...(rider ? [{ ...rider, r: 8, fill: tiles === 'map' ? '#1e293b' : 'white' }] : []),
		...(hovered ? [{ ...hovered, r: 6, fill: '#ef4444' }] : [])
	]);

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
	<!-- (Made again for its icon to change) -->
	{#key playing}
		<Button
			icon={playing ? LucidePause : LucidePlay}
			variant="fill-light"
			color="primary"
			onclick={() => (playing = !playing)}
		>
			{playing ? 'Pause' : 'Play'}
		</Button>
	{/key}
	{#if ridden != null}
		<Button icon={LucideRotateCcw} title="Back to the start" aria-label="Reset" onclick={reset} />
	{/if}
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
				{ahead}
			/>
		{:else}
			<GeoTile
				url={(x, y, z) => `https://tiles.versatiles.org/tiles/satellite-raster/${z}/${x}/${y}`}
				maxZoom={17}
				elevation={view === '3d' ? elevation : undefined}
				{ahead}
			/>
		{/if}
		<!-- Without heights, laid onto the terrain -->
		<Spline {data} x="long" y="lat" stroke="#ef4444" strokeWidth={4} />
		{#each marked as { lat, long, r, fill } (r)}
			{#if view === '3d'}
				<MapPin {lat} {long} {r} {fill} height={r * 4} />
			{:else}
				<!-- (Kept its size on screen as the map zooms) -->
				<GeoPoint
					{lat}
					{long}
					r={r / (context?.transform.scale ?? 1)}
					{fill}
					class="stroke-white"
					strokeWidth={1.5}
				/>
			{/if}
		{/each}
		{#if view === '3d'}
			<FollowCamera target={rider} {upcoming} {playing} bind:ahead />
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

<!-- The stage's elevation: hovering it marks where that is on the map, and clicking rides from there -->
<Chart
	data={profile}
	x="km"
	y="elev"
	yNice
	padding={{ top: 8, left: 40, bottom: 24, right: 8 }}
	tooltipContext={{ mode: 'quadtree-x', onclick: (_, { data }) => (ridden = data.km) }}
	bind:context={profileContext}
	height={140}
	class="mt-2"
>
	<Layer>
		<Axis placement="left" grid rule ticks={4} format={(v) => `${v} m`} />
		<Axis placement="bottom" rule format={(v) => `${v} km`} />
		<Area class="fill-danger/20" line={{ class: 'stroke-danger stroke-2' }} />
		{#if rider}
			<Highlight data={rider} points={{ class: 'fill-danger' }} lines />
		{/if}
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
