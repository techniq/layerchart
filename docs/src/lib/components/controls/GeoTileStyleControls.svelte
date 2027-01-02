<script lang="ts">
	import { SelectField } from 'svelte-ux';

	let {
		/** URL of the map style chosen, for `GeoTile`'s `style` */
		style = $bindable(),
		...restProps
	}: { style: string; class?: string } = $props();

	// Free styles (no key).  Each's tiles say who to credit, which `Attribution` shows
	const options = [
		...['Liberty', 'Bright', 'Positron', 'Dark', 'Fiord'].map((label) => ({
			label,
			group: 'OpenFreeMap',
			value: `https://tiles.openfreemap.org/styles/${label.toLowerCase()}`
		})),
		...['Colorful', 'Colorful dark', 'Gray', 'Gray dark'].map((label) => ({
			label,
			group: 'VersaTiles',
			value: `https://tiles.versatiles.org/assets/styles/${label.toLowerCase().replace(' ', '-')}/style.json`
		}))
	];
</script>

<div class="screenshot-hidden" {...restProps}>
	<SelectField
		label="Style"
		{options}
		bind:value={style}
		clearable={false}
		toggleIcon={null}
		stepper
	/>
</div>
