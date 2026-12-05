<script module lang="ts">
	import { getOlympians } from '$lib/data.remote.js';
	const olympians = await getOlympians();
</script>

<script lang="ts">
	import { cubicInOut } from 'svelte/easing';
	import { Field, ToggleGroup, ToggleOption } from 'svelte-ux';

	import { Axis, Bin, Chart, getSettings, Grid, isometric, Layer, perspective } from 'layerchart';

	const data = olympians.filter((d) => d.weight != null && d.height != null);
	export { data };

	// A `perspective` camera takes a 3D layer (WebGL), where it's the view to begin with
	const settings = getSettings();
	let view = $state<'flat' | 'isometric' | 'perspective'>(
		settings.layer === 'webgl' ? 'perspective' : 'isometric'
	);

	const angles = $derived({
		// Seen from directly above when flat, a hexbin heatmap
		rotate: view === 'flat' ? 0 : 25,
		tilt: view === 'flat' ? 0 : 60,
		motion: { type: 'tween', duration: 800, easing: cubicInOut } as const
	});
</script>

<Field label="View" class="mb-2 w-fit">
	<ToggleGroup bind:value={view} variant="outline">
		<ToggleOption value="flat">Flat</ToggleOption>
		<ToggleOption value="isometric">Isometric</ToggleOption>
		{#if settings.layer === 'webgl'}
			<ToggleOption value="perspective">Perspective</ToggleOption>
		{/if}
	</ToggleGroup>
</Field>

<!-- Each hexagon raised by its count, measured by `zScale`, and padded by a cell so none reaches
     the axes.  Drag to rotate, and hold shift to zoom, so scrolling the page passes over it. -->
<Chart
	{data}
	x="weight"
	y="height"
	xNice
	yNice
	xPadding={[24, 24]}
	yPadding={[24, 24]}
	zRange={({ height }) => [0, height * 0.4]}
	view={view === 'perspective' ? perspective(angles) : isometric(angles)}
	transform={{ mode: 'canvas', drag: 'rotate', scrollMode: 'scale', scrollActivationKey: 'shift' }}
	padding={{ left: 48, bottom: 40, top: 8, right: 8 }}
	height={500}
>
	<Layer>
		<Grid x y />
		<Axis placement="left" label="height (m)" rule tickLabelProps={{ viewport: true }} />
		<Axis placement="bottom" label="weight (kg)" rule tickLabelProps={{ viewport: true }} />
		<Bin size={24} z="count" />
	</Layer>
</Chart>
