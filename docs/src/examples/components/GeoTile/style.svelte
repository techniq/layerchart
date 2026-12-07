<script lang="ts">
	import { geoMercator } from 'd3-geo';
	import { SelectField } from 'svelte-ux';
	import { Chart, Layer } from 'layerchart';
	import { GeoTile } from 'layerchart/geo';
	import MapAttribution from '$lib/components/controls/MapAttribution.svelte';
	import TransformControls from '$lib/components/controls/TransformContextControls.svelte';

	const sanFrancisco = {
		type: 'MultiPoint' as const,
		coordinates: [
			[-122.52, 37.7],
			[-122.36, 37.82]
		]
	};

	const openStreetMap = {
		label: '© OpenStreetMap contributors',
		href: 'https://www.openstreetmap.org/copyright'
	};
	const openFreeMap = [
		{ label: 'OpenFreeMap', href: 'https://openfreemap.org' },
		{ label: '© OpenMapTiles', href: 'https://www.openmaptiles.org/' },
		openStreetMap
	];

	// Free styles (no key), each with the credits it asks for
	const styles: { label: string; url: string; credits: { label: string; href: string }[] }[] = [
		{ label: 'Liberty', url: 'https://tiles.openfreemap.org/styles/liberty', credits: openFreeMap },
		{
			label: 'Positron',
			url: 'https://tiles.openfreemap.org/styles/positron',
			credits: openFreeMap
		},
		{ label: 'Dark', url: 'https://tiles.openfreemap.org/styles/dark', credits: openFreeMap },
		{
			label: 'Colorful',
			url: 'https://tiles.versatiles.org/assets/styles/colorful/style.json',
			credits: [{ label: 'VersaTiles', href: 'https://versatiles.org' }, openStreetMap]
		}
	];

	let styleLabel = $state('Liberty');
	const style = $derived(styles.find((s) => s.label === styleLabel)!);
</script>

<SelectField
	label="Style"
	options={styles.map(({ label }) => ({ label, value: label }))}
	bind:value={styleLabel}
	clearable={false}
	toggleIcon={null}
	stepper
	class="mb-2"
/>

<Chart
	geo={{ projection: geoMercator, fitGeojson: sanFrancisco }}
	transform={{ mode: 'projection', scrollMode: 'scale' }}
	clip
	height={600}
>
	<TransformControls />
	<Layer>
		<GeoTile style={style.url} />
	</Layer>
	<MapAttribution>
		{#each style.credits as { label, href }, i}
			{i ? ', ' : ''}<a {href}>{label}</a>
		{/each}
	</MapAttribution>
</Chart>
