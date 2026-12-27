<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import { geoOrthographic } from 'd3-geo';
	import { Attribution, Chart, getSettings, Layer, perspective } from 'layerchart';
	import { GeoPath, GeoTile, globe, Graticule } from 'layerchart/geo';
	import { Button, Field, Switch, ToggleGroup, ToggleOption } from 'svelte-ux';
	import GeoTileControls from '$lib/components/controls/GeoTileControls.svelte';
	import GeoTileStyleControls from '$lib/components/controls/GeoTileStyleControls.svelte';

	const settings = getSettings();

	// A `perspective` camera takes a 3D layer (WebGL), where it's the view to begin with
	let view = $state<'flat' | 'perspective'>(settings.layer === 'webgl' ? 'perspective' : 'flat');
	let tiles = $state<'image' | 'vector'>('image');
	let showGraticule = $state(true);

	let serviceUrl = $state<ComponentProps<typeof GeoTile>['url']>();
	let attribution = $state<ComponentProps<typeof GeoTile>['attribution']>();
	let style = $state('https://tiles.openfreemap.org/styles/liberty');

	// Dragging turns the globe in either view
	const transform = {
		drag: 'rotate',
		scrollMode: 'scale',
		scrollActivationKey: 'shift',
		scaleExtent: [0.5, 40]
	} satisfies ComponentProps<typeof Chart>['transform'];

	// `tiltExtent` stops both at the poles, from the equator when flat, else from above
	const views = {
		flat: {
			geo: { projection: geoOrthographic, domain: { type: 'Sphere' } },
			transform: { ...transform, mode: 'projection', tiltExtent: [-90, 90] },
			clip: true
		},
		// The tiles wrapped around a sphere: sharper wherever the camera comes close
		perspective: {
			geo: { projection: globe, domain: { type: 'Sphere' } },
			// Seen from the front, facing where the flat globe does
			view: perspective({ rotate: 0, tilt: 90 }),
			transform: { ...transform, mode: 'canvas', tiltExtent: [0, 180] }
		}
	} satisfies Record<typeof view, Partial<ComponentProps<typeof Chart>>>;
</script>

<div class="grid grid-cols-[auto_auto_1fr_auto] gap-3 mb-2 screenshot-hidden">
	<Field label="View" dense>
		<ToggleGroup bind:value={view} variant="outline" size="sm" inset>
			<ToggleOption value="flat">Flat</ToggleOption>
			<ToggleOption value="perspective">Perspective</ToggleOption>
		</ToggleGroup>
	</Field>
	<Field label="Tiles" dense>
		<ToggleGroup bind:value={tiles} variant="outline" size="sm" inset>
			<ToggleOption value="image">Image</ToggleOption>
			<ToggleOption value="vector">Vector</ToggleOption>
		</ToggleGroup>
	</Field>
	{#if tiles === 'image'}
		<GeoTileControls bind:serviceUrl bind:attribution selected="ArcGIS:World Imagery" />
	{:else}
		<GeoTileStyleControls bind:style />
	{/if}
	<Field label="Graticule" dense let:id>
		<Switch {id} bind:checked={showGraticule} />
	</Field>
</div>

{#if view === 'perspective' && settings.layer !== 'webgl'}
	<div
		class="h-[600px] grid place-content-center justify-items-center gap-3 text-surface-content/70"
	>
		Perspective view requires WebGL (3D) layers
		<Button variant="fill-light" color="primary" onclick={() => (settings.layer = 'webgl')}>
			Switch to WebGL
		</Button>
	</div>
{:else}
	<!-- Anew with each view, as they pan and zoom in their own ways -->
	{#key view}
		<Chart {...views[view]} padding={24} height={600}>
			<Layer>
				{#if tiles === 'vector'}
					<GeoTile {style} debug={settings.debug} />
				{:else if serviceUrl}
					<GeoTile url={serviceUrl} {attribution} maxZoom={12} debug={settings.debug} />
				{/if}
				{#if showGraticule}
					<Graticule class="stroke-gray-400/25" />
				{/if}
				{#if view === 'flat'}
					<GeoPath geojson={{ type: 'Sphere' }} class="fill-none stroke-surface-content/40" />
				{/if}
			</Layer>
			<Attribution />
		</Chart>
	{/key}
{/if}
