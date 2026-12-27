<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import { geoMercator } from 'd3-geo';
	import { Attribution, Chart, Layer } from 'layerchart';
	import { GeoTile } from 'layerchart/geo';
	import { Field, ToggleGroup, ToggleOption } from 'svelte-ux';

	let placement: ComponentProps<typeof Attribution>['placement'] = $state('bottom-left');
</script>

<Field label="Placement" class="mb-2 w-fit">
	<ToggleGroup bind:value={placement} variant="outline" size="sm" inset>
		<ToggleOption value="top-left">Top left</ToggleOption>
		<ToggleOption value="top-right">Top right</ToggleOption>
		<ToggleOption value="bottom-left">Bottom left</ToggleOption>
		<ToggleOption value="bottom-right">Bottom right</ToggleOption>
	</ToggleGroup>
</Field>

<Chart
	geo={{ projection: geoMercator, domain: { center: [2.34, 48.86], radius: 0.05 } }}
	transform={{ mode: 'projection', scrollMode: 'scale' }}
	clip
	height={400}
>
	<Layer type="svg">
		<GeoTile style="https://tiles.openfreemap.org/styles/liberty" />
	</Layer>
	<Attribution {placement} />
</Chart>
