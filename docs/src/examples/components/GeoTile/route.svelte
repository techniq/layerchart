<script module lang="ts">
	import { getTdfStage } from '$lib/data.remote';
	const data = await getTdfStage();
</script>

<script lang="ts">
	import type { ChartState } from 'layerchart';
	import {
		Area,
		Axis,
		Camera,
		Chart,
		GeoPoint,
		GeoTile,
		GeoTileLabels,
		GeoTileLayer,
		Highlight,
		Layer,
		Light,
		Spline,
		Tooltip,
		WebGL,
		perspective,
		type VectorTileFeature
	} from '@layerchart/webgl';
	import { bisector } from 'd3-array';
	import { geoDistance, geoMercator } from 'd3-geo';
	import { interpolateObject } from 'd3-interpolate';
	import { untrack } from 'svelte';
	import { cubicOut } from 'svelte/easing';
	import { Tween } from 'svelte/motion';
	import { Button, Field, RangeField, SelectField, ToggleGroup, ToggleOption } from 'svelte-ux';
	import LucidePause from '~icons/lucide/pause';
	import LucidePlay from '~icons/lucide/play';
	import LucideRotateCcw from '~icons/lucide/rotate-ccw';
	import TransformContextControls from '$lib/components/controls/TransformContextControls.svelte';
	import MapAttribution from '$lib/components/controls/MapAttribution.svelte';
	import MapPin from '$lib/components/controls/MapPin.svelte';
	import { pixelsPerMeter } from '$lib/utils/elevation.js';

	type Credit = { label: string; href: string };
	const openStreetMap: Credit = {
		label: '© OpenStreetMap contributors',
		href: 'https://www.openstreetmap.org/copyright'
	};
	const openFreeMap: Credit[] = [
		{ label: 'OpenFreeMap', href: 'https://openfreemap.org' },
		{ label: '© OpenMapTiles', href: 'https://www.openmaptiles.org/' },
		openStreetMap
	];
	const versaTiles: Credit[] = [
		{ label: 'VersaTiles', href: 'https://versatiles.org/sources/' },
		openStreetMap
	];

	// Free maps (no key), each with the credits it asks for: a style of vector tiles, or images
	const maps: {
		label: string;
		group: string;
		/** Its `GeoTile` props, or none for vector tiles drawn in the page's own colors (below) */
		tiles?: { style: string } | { url: string; maxZoom: number };
		credits: Credit[];
	}[] = [
		{ label: 'Theme', group: 'OpenFreeMap', credits: openFreeMap },
		...['Liberty', 'Bright', 'Positron', 'Dark', 'Fiord'].map((label) => ({
			label,
			group: 'OpenFreeMap',
			tiles: { style: `https://tiles.openfreemap.org/styles/${label.toLowerCase()}` },
			credits: openFreeMap
		})),
		...['Colorful', 'Colorful dark', 'Gray', 'Gray dark'].map((label) => ({
			label,
			group: 'VersaTiles',
			tiles: {
				style: `https://tiles.versatiles.org/assets/styles/${label.toLowerCase().replace(' ', '-')}/style.json`
			},
			credits: versaTiles
		})),
		{
			label: 'Satellite',
			group: 'Images',
			tiles: {
				url: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
				maxZoom: 18
			},
			credits: [
				{
					label: 'Esri, Maxar, Earthstar Geographics, and the GIS User Community',
					href: 'https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9'
				}
			]
		},
		{
			label: 'Topographic',
			group: 'Images',
			tiles: { url: 'https://a.tile.opentopomap.org/{z}/{x}/{y}.png', maxZoom: 17 },
			credits: [
				{ label: '© OpenTopoMap (CC-BY-SA)', href: 'https://opentopomap.org/about' },
				openStreetMap,
				{ label: 'SRTM', href: 'https://www.earthdata.nasa.gov/data/instruments/srtm' }
			]
		}
	];
	let mapLabel = $state('Liberty');
	const map = $derived(maps.find((m) => m.label === mapLabel)!);

	// OpenMapTiles' classes
	const ofClass =
		(...classes: string[]) =>
		(f: VectorTileFeature) =>
			classes.includes(f.properties.class as string);
	const isTrail = ofClass('path', 'track', 'bridleway');
	const isMajorRoad = ofClass('motorway', 'trunk', 'primary', 'secondary');

	let view = $state<'2d' | '3d'>('3d');

	// Each point's distance along the stage (km), for its elevation profile
	const profile = data.reduce<((typeof data)[number] & { km: number })[]>((rows, d, i) => {
		const previous = rows[i - 1];
		const step = previous ? geoDistance([previous.long, previous.lat], [d.long, d.lat]) * 6371 : 0;
		rows.push({ ...d, km: (previous?.km ?? 0) + step });
		return rows;
	}, []);
	let context = $state<ChartState<any>>();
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
	/** How closely the 3D view turns with the road: from hardly (0) to round every bend (1) */
	const turning = new Tween(0.5, { duration: 400, easing: cubicOut });
	/**
	 * The way the stage is heading every tenth of a km (degrees clockwise from north, on past 360
	 * rather than back round to 0): towards the road farther on, each evened out with those before it
	 * to turn gently.  Turning closely looks less far on, and evens them out less.
	 */
	const headings = $derived.by(() => {
		const closely = 4 ** (2 * turning.current - 1);
		const list: number[] = [];
		for (let km = 0; km < length; km += 0.1) {
			const [a, b] = [at(km), at(Math.min(length, km + 2 / closely))];
			const east = (b.long - a.long) * Math.cos((a.lat * Math.PI) / 180);
			const heading = (Math.atan2(east, b.lat - a.lat) * 180) / Math.PI;
			const previous = list.at(-1) ?? heading;
			const turn = ((((heading - previous + 180) % 360) + 360) % 360) - 180;
			list.push(previous + turn * 0.06 * closely);
		}
		return list;
	});
	/** The view `km` along it: from behind, 3 km of ground across, or in 2D from above, 8 km across */
	function following(km: number) {
		const projection = context?.geo.projection;
		const { long, lat } = at(km);
		const spot = projection?.([long, lat]);
		if (!projection || !spot) return null;
		const [x, y] = spot;
		const kilometer = 1000 * pixelsPerMeter(projection, [long, lat]);
		if (view === '2d') return { x, y, span: 8 * kilometer };
		const i = Math.min(headings.length - 1, km * 10);
		const [from, to] = [headings[Math.floor(i)], headings[Math.ceil(i)]];
		const heading = from + (to - from) * (i % 1);
		return { x, y, rotate: -heading, tilt: 60, span: 3 * kilometer };
	}

	// Ridden start to finish in two minutes
	const kmPerSecond = length / 120;
	let playing = $state(false);
	/** How far along the stage it's been ridden to (km), or `null` before it starts */
	let ridden = $state<number | null>(null);
	const rider = $derived(ridden == null ? null : at(ridden));
	const camera = $derived(ridden == null ? null : following(ridden));
	/** Where it's about to be (in 1 and 2.5 seconds), to load the map's tiles there */
	const ahead = $derived(
		ridden == null || !playing
			? []
			: [1, 2.5].flatMap((s) => following(Math.min(length, ridden! + s * kmPerSecond)) ?? [])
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
		context?.transform.reset();
	}

	/** The rider (larger) and the hovered point, marked on the map */
	const marked = $derived([
		...(rider ? [{ ...rider, r: 8 }] : []),
		...(hovered ? [{ ...hovered, r: 6 }] : [])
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

<div class="flex flex-wrap gap-2 mb-2">
	<SelectField
		label="Map"
		labelPlacement="left"
		options={maps.map(({ label, group }) => ({ label, value: label, group }))}
		bind:value={mapLabel}
		clearable={false}
		toggleIcon={null}
		stepper
		class="w-72"
	/>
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
	{#if view === '3d'}
		<RangeField
			label="Turning"
			labelPlacement="left"
			bind:value={turning.target}
			max={1}
			step={0.1}
			format="percentRound"
		/>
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
		{#if map.tiles}
			<GeoTile {...map.tiles} elevation={view === '3d' ? elevation : undefined} />
		{:else}
			<GeoTile
				url="https://tiles.openfreemap.org/planet"
				format="mvt"
				tileSize={512}
				elevation={view === '3d' ? elevation : undefined}
				background="var(--color-surface-100)"
			>
				<GeoTileLayer
					layer="landcover"
					filter={ofClass('wood', 'forest')}
					class="fill-green-600/25"
				/>
				<GeoTileLayer
					layer="landcover"
					filter={ofClass('grass', 'farmland', 'wetland')}
					class="fill-lime-600/14"
				/>
				<GeoTileLayer
					layer="landcover"
					filter={ofClass('rock', 'sand')}
					class="fill-stone-500/25"
				/>
				<GeoTileLayer layer="landcover" filter={ofClass('ice')} class="fill-sky-100/80" />
				<GeoTileLayer layer="park" class="fill-green-600/12" />
				<GeoTileLayer layer="water" filter={(f) => f.type === 'Polygon'} class="fill-sky-500/50" />
				<GeoTileLayer layer="waterway" class="stroke-sky-500/50" />
				<GeoTileLayer layer="building" class="fill-surface-content/15" />
				<GeoTileLayer
					layer="transportation"
					filter={isTrail}
					class="stroke-surface-content/45 [stroke-dasharray:3_2]"
				/>
				<GeoTileLayer
					layer="transportation"
					filter={(f) => !isTrail(f) && !isMajorRoad(f)}
					class="stroke-surface-content/30"
				/>
				<GeoTileLayer
					layer="transportation"
					filter={isMajorRoad}
					class="stroke-surface-content/50"
					strokeWidth={1.5}
				/>
				<GeoTileLabels
					layer="place"
					filter={ofClass('city', 'town', 'village')}
					occlude={{ padding: 16 }}
					class="fill-surface-content/80 stroke-surface-100"
				/>
			</GeoTile>
		{/if}
		<!-- Without heights, laid onto the terrain -->
		<Spline {data} x="long" y="lat" stroke="#ef4444" strokeWidth={4} />
		{#each marked as { lat, long, r } (r)}
			{#if view === '3d'}
				<MapPin {lat} {long} {r} height={r * 4} />
			{:else}
				<!-- (It and its outline kept their size on screen as the map zooms) -->
				{@const scale = context?.transform.scale ?? 1}
				<GeoPoint
					{lat}
					{long}
					r={r / scale}
					fill="#ef4444"
					class="stroke-white"
					strokeWidth={1 / scale}
				/>
			{/if}
		{/each}
		<!-- Paused, the map can be moved by hand until it plays on -->
		{#if camera}
			<Camera {...camera} {ahead} duration={1600} />
		{/if}
	</WebGL>
	<TransformContextControls />
	<MapAttribution
		credits={view === '3d'
			? [
					{ label: 'AWS Terrain Tiles', href: 'https://registry.opendata.aws/terrain-tiles/' },
					...map.credits
				]
			: map.credits}
	/>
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
