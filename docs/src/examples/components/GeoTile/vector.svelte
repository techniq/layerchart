<script lang="ts">
	import { geoMercator } from 'd3-geo';
	import { SelectField } from 'svelte-ux';
	import { Chart, Layer } from 'layerchart';
	import { GeoTile } from 'layerchart/geo';
	import MapAttribution from '$lib/components/controls/MapAttribution.svelte';
	import TransformControls from '$lib/components/controls/TransformContextControls.svelte';

	// The contiguous United States, by its corners
	const unitedStates = {
		type: 'MultiPoint' as const,
		coordinates: [
			[-124.8, 24.5],
			[-66.9, 49.4]
		]
	};

	const openStreetMap = {
		label: '© OpenStreetMap contributors',
		href: 'https://www.openstreetmap.org/copyright'
	};

	// Free vector tile services (no key), each with the credits it asks for
	const services: {
		label: string;
		url: string;
		maxZoom?: number;
		credits: { label: string; href: string }[];
	}[] = [
		{
			// OpenMapTiles' layers, from its TileJSON
			label: 'OpenFreeMap',
			url: 'https://tiles.openfreemap.org/planet',
			credits: [
				{ label: 'OpenFreeMap', href: 'https://openfreemap.org' },
				{ label: '© OpenMapTiles', href: 'https://www.openmaptiles.org/' },
				openStreetMap
			]
		},
		{
			// OpenStreetMap's own, in Shortbread's layers
			label: 'OpenStreetMap',
			url: 'https://vector.openstreetmap.org/shortbread_v1/tilejson.json',
			credits: [openStreetMap]
		},
		{
			// Shortbread's layers too
			label: 'VersaTiles',
			url: 'https://tiles.versatiles.org/tiles/osm/tiles.json',
			credits: [{ label: 'VersaTiles', href: 'https://versatiles.org' }, openStreetMap]
		},
		{
			// A template (it has no TileJSON), so its deepest zoom is given
			label: 'CARTO',
			url: 'https://tiles.basemaps.cartocdn.com/vectortiles/carto.streets/v1/{z}/{x}/{y}.mvt',
			maxZoom: 14,
			credits: [{ label: '© CARTO', href: 'https://carto.com/attributions' }, openStreetMap]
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
	geo={{ projection: geoMercator, fitGeojson: unitedStates }}
	transform={{ mode: 'projection', scrollMode: 'scale' }}
	clip
	height={600}
>
	<TransformControls />
	<Layer>
		<GeoTile url={service.url} maxZoom={service.maxZoom} format="mvt" tileSize={512} />
	</Layer>
	<MapAttribution>
		{#each service.credits as { label, href }, i}
			{i ? ', ' : ''}<a {href}>{label}</a>
		{/each}
	</MapAttribution>
</Chart>
