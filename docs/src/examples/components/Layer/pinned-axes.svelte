<script module lang="ts">
	import { getPenguins } from '$lib/data.remote';
	const data = (await getPenguins()).filter(
		(d) => d.flipper_length_mm !== 'NA' && d.bill_length_mm !== 'NA'
	);
</script>

<script lang="ts">
	import { Axis, Chart, Layer, Points } from 'layerchart';
	import TransformContextControls from '$lib/components/controls/TransformContextControls.svelte';
	export { data };
</script>

<Chart
	{data}
	x="flipper_length_mm"
	y="bill_length_mm"
	c="species"
	padding={{ left: 32, bottom: 24 }}
	height={400}
	transform={{ mode: 'canvas', scrollMode: 'scale' }}
>
	<TransformContextControls />

	<Layer>
		<Points r={3} fillOpacity={0.6} />
	</Layer>

	<!-- Pinned to the bottom, following pans and zooms across -->
	<Layer type="svg" ignoreTransform="y">
		<Axis placement="bottom" rule />
	</Layer>

	<!-- Pinned to the left, following pans and zooms up and down -->
	<Layer type="svg" ignoreTransform="x">
		<Axis placement="left" rule />
	</Layer>
</Chart>
