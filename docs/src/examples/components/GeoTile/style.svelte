<script lang="ts">
	import { geoMercator } from 'd3-geo';
	import { SelectField } from 'svelte-ux';
	import { Attribution, Chart, Layer } from 'layerchart';
	import { GeoTile } from 'layerchart/geo';
	import TransformControls from '$lib/components/controls/TransformContextControls.svelte';

	// Free styles (no key).  Each's tiles say who to credit, which `Attribution` shows
	const styles = [
		{ label: 'Liberty', url: 'https://tiles.openfreemap.org/styles/liberty' },
		{ label: 'Positron', url: 'https://tiles.openfreemap.org/styles/positron' },
		{ label: 'Dark', url: 'https://tiles.openfreemap.org/styles/dark' },
		{
			label: 'Colorful',
			url: 'https://tiles.versatiles.org/assets/styles/colorful/style.json'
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
		<GeoTile style={style.url} />
	</Layer>
	<Attribution />
</Chart>
