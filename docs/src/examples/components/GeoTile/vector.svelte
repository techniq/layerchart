<script lang="ts">
	import { geoMercator } from 'd3-geo';
	import { SelectField } from 'svelte-ux';
	import { Attribution, Chart, Layer } from 'layerchart';
	import { GeoTile } from 'layerchart/geo';
	import TransformControls from '$lib/components/controls/TransformContextControls.svelte';

	// Free vector tile services (no key).  Each TileJSON says who to credit, which `Attribution` shows
	const services = [
		{
			// OpenMapTiles' layers, from its TileJSON
			label: 'OpenFreeMap',
			url: 'https://tiles.openfreemap.org/planet'
		},
		{
			// OpenStreetMap's own, in Shortbread's layers
			label: 'OpenStreetMap',
			url: 'https://vector.openstreetmap.org/shortbread_v1/tilejson.json'
		},
		{
			// Shortbread's layers too
			label: 'VersaTiles',
			url: 'https://tiles.versatiles.org/tiles/osm/tiles.json'
		},
		{
			// A template, so its deepest zoom and who to credit are given
			label: 'CARTO',
			url: 'https://tiles.basemaps.cartocdn.com/vectortiles/carto.streets/v1/{z}/{x}/{y}.mvt',
			maxZoom: 14,
			attribution: [
				{ label: '© CARTO', href: 'https://carto.com/attributions' },
				{ label: '© OpenStreetMap contributors', href: 'https://www.openstreetmap.org/copyright' }
			]
		}
	];

	let serviceLabel = $state('OpenFreeMap');
	const service = $derived(services.find((s) => s.label === serviceLabel)!);
</script>

<SelectField
	label="Service"
	options={services.map(({ label }) => ({ label, value: label }))}
	bind:value={serviceLabel}
	clearable={false}
	toggleIcon={null}
	stepper
	class="mb-2"
/>

<Chart
	geo={{
		projection: geoMercator,
		domain: [
			[-124.8, 24.5],
			[-66.9, 49.4]
		]
	}}
	transform={{ mode: 'projection', scrollMode: 'scale' }}
	clip
	height={600}
>
	<TransformControls />
	<Layer>
		<GeoTile
			url={service.url}
			maxZoom={service.maxZoom}
			attribution={service.attribution}
			format="mvt"
			tileSize={512}
		/>
	</Layer>
	<Attribution />
</Chart>
