<script lang="ts">
	import { geoMercator } from 'd3-geo';
	import { Attribution, Chart, Layer } from 'layerchart';
	import { GeoTile } from 'layerchart/geo';
	import TransformControls from '$lib/components/controls/TransformContextControls.svelte';
</script>

<!-- Who to credit comes with the tiles -->
<Chart
	geo={{ projection: geoMercator, domain: { center: [2.34, 48.86], radius: 0.05 } }}
	transform={{ mode: 'projection', scrollMode: 'scale' }}
	clip
	height={500}
>
	<TransformControls />
	<Layer type="svg">
		<GeoTile style="https://tiles.openfreemap.org/styles/liberty" />
	</Layer>
	<Attribution />
</Chart>
