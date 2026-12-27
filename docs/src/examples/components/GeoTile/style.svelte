<script lang="ts">
	import { geoMercator } from 'd3-geo';
	import { Attribution, Chart, Layer } from 'layerchart';
	import { GeoTile } from 'layerchart/geo';
	import GeoTileStyleControls from '$lib/components/controls/GeoTileStyleControls.svelte';
	import TransformControls from '$lib/components/controls/TransformContextControls.svelte';

	let style = $state('https://tiles.openfreemap.org/styles/liberty');
</script>

<GeoTileStyleControls bind:style class="mb-2" />

<Chart
	geo={{
		projection: geoMercator,
		domain: [
			[-122.52, 37.7],
			[-122.36, 37.82]
		]
	}}
	transform={{ mode: 'projection', scrollMode: 'scale' }}
	clip
	height={600}
>
	<TransformControls />
	<Layer>
		<GeoTile {style} />
	</Layer>
	<Attribution />
</Chart>
