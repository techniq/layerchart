<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import { Attribution, Chart, GeoTile, WebGL, globe, perspective } from '@layerchart/webgl';
	import { getSettings } from 'layerchart';
	import GeoTileControls from '$lib/components/controls/GeoTileControls.svelte';

	const settings = getSettings();

	let serviceUrl = $state<ComponentProps<typeof GeoTile>['url']>();
	let attribution = $state<ComponentProps<typeof GeoTile>['attribution']>();
</script>

<GeoTileControls
	bind:serviceUrl
	bind:attribution
	selected="ArcGIS:World Imagery"
	class="mb-4 screenshot-hidden"
/>

<!-- The same tiles wrapped around the globe: sharper wherever the camera comes close.  Drag to
     turn it, and shift-scroll to zoom in -->
<Chart
	padding={24}
	view={perspective({ rotate: -20, tilt: 60 })}
	transform={{
		mode: 'canvas',
		drag: 'rotate',
		scrollMode: 'scale',
		scrollActivationKey: 'shift',
		// Zoom in close, but never inside the globe
		scaleExtent: [0.5, 40],
		// Tip on round to the south pole, rather than stopping edge on
		tiltExtent: [0, 180]
	}}
	geo={{ projection: globe, domain: { type: 'Sphere' } }}
	height={600}
>
	<WebGL>
		{#if serviceUrl}
			<GeoTile url={serviceUrl} {attribution} maxZoom={12} debug={settings.debug} />
		{/if}
	</WebGL>
	<Attribution />
</Chart>
