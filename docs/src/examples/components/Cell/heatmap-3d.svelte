<script lang="ts">
	import { scaleBand, scaleThreshold } from 'd3-scale';
	import { range } from 'd3-array';
	import { timeWeek, timeYear } from 'd3-time';
	import { cubicInOut } from 'svelte/easing';
	import { Field, ToggleGroup, ToggleOption } from 'svelte-ux';

	import { Axis, Cell, Chart, getSettings, Grid, isometric, Layer, perspective } from 'layerchart';
	import TransformContextControls from '$lib/components/controls/TransformContextControls.svelte';
	import { createDateSeries } from '$lib/utils/data.js';

	const data = createDateSeries({ count: 140, min: 0, max: 100, value: 'integer' });
	const daysOfWeek = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

	export { data };

	// A `perspective` camera takes a 3D layer (WebGL), where it's the view to begin with
	const settings = getSettings();
	let view = $state<'flat' | 'isometric' | 'perspective'>(
		settings.layer === 'webgl' ? 'perspective' : 'isometric'
	);
	// Tiles on the floor, or each cell stood up to its value along `z`
	let height = $state<'tiles' | 'columns'>('tiles');

	const angles = $derived({
		// Seen from directly above when flat
		rotate: view === 'flat' ? 0 : -45,
		tilt: view === 'flat' ? 0 : 55,
		motion: { type: 'tween', duration: 800, easing: cubicInOut } as const
	});
</script>

<div class="flex flex-wrap gap-2 mb-2">
	<Field label="View">
		<ToggleGroup bind:value={view} variant="outline">
			<ToggleOption value="flat">Flat</ToggleOption>
			<ToggleOption value="isometric">Isometric</ToggleOption>
			{#if settings.layer === 'webgl'}
				<ToggleOption value="perspective">Perspective</ToggleOption>
			{/if}
		</ToggleGroup>
	</Field>
	<Field label="Height">
		<ToggleGroup bind:value={height} variant="outline">
			<ToggleOption value="tiles">Tiles</ToggleOption>
			<ToggleOption value="columns">Columns</ToggleOption>
		</ToggleGroup>
	</Field>
</div>

<Chart
	{data}
	x={(d) => timeWeek.count(timeYear(d.date), d.date)}
	xScale={scaleBand()}
	y={(d) => d.date.getDay()}
	yScale={scaleBand()}
	yDomain={range(7)}
	z={height === 'columns' ? 'value' : undefined}
	c="value"
	cScale={scaleThreshold()}
	cDomain={[25, 50, 75]}
	cRange={[
		'var(--color-primary-100)',
		'var(--color-primary-300)',
		'var(--color-primary-500)',
		'var(--color-primary-700)'
	]}
	view={view === 'perspective' ? perspective(angles) : isometric(angles)}
	transform={{ mode: 'canvas', drag: 'rotate', scrollMode: 'scale', scrollActivationKey: 'shift' }}
	padding={{ left: 32, bottom: 20, top: 8, right: 8 }}
	height={400}
	clip
>
	<TransformContextControls />

	<Layer>
		<Grid x y bandAlign="between" />
		<Axis placement="bottom" format={(d) => 'W' + d} tickLabelProps={{ viewport: true }} />
		<Axis placement="left" format={(d) => daysOfWeek[d]} tickLabelProps={{ viewport: true }} />
		<Cell
			x={(d) => timeWeek.count(timeYear(d.date), d.date)}
			y={(d) => d.date.getDay()}
			fill="value"
			insets={{ all: 1 }}
		/>
	</Layer>
</Chart>
