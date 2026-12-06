<script lang="ts">
	import { scaleBand, scaleThreshold } from 'd3-scale';
	import { range } from 'd3-array';
	import { timeWeek, timeYear } from 'd3-time';
	import { cubicInOut } from 'svelte/easing';
	import { Field, ToggleGroup, ToggleOption } from 'svelte-ux';
	import { format } from '@layerstack/utils';

	import {
		Axis,
		Bars,
		Chart,
		getSettings,
		Grid,
		isometric,
		Layer,
		perspective,
		Tooltip
	} from 'layerchart';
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

	const angles = $derived({
		// Seen from directly above when flat, the columns read as a heatmap
		rotate: view === 'flat' ? 0 : -45,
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

<!-- A column per day, up to its value along `z` -->
<Chart
	{data}
	x={(d) => timeWeek.count(timeYear(d.date), d.date)}
	xScale={scaleBand().padding(0.2)}
	y={(d) => d.date.getDay()}
	yScale={scaleBand().padding(0.2)}
	yDomain={range(7)}
	z="value"
	valueAxis="z"
	zDomain={[0, 100]}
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
	tooltipContext={{ mode: 'manual' }}
	padding={{ top: 24, bottom: 40, left: 40, right: 24 }}
	height={500}
	clip
>
	<TransformContextControls />

	<Layer>
		<Grid z />
		<Axis placement="bottom" format={(d) => 'W' + d} tickLabelProps={{ viewport: true }} />
		<Axis placement="left" format={(d) => daysOfWeek[d]} tickLabelProps={{ viewport: true }} />
		{#if view !== 'flat'}
			<Axis placement="back" />
		{/if}
		<!-- Each column is its own hit area, as the floor cell under the pointer may be another's -->
		<Bars tooltip strokeWidth={1} class="stroke-surface-100/40" />
	</Layer>

	<Tooltip.Root>
		{#snippet children({ data })}
			<Tooltip.Header>{format(data.date, 'day')}</Tooltip.Header>
			<Tooltip.List>
				<Tooltip.Item label="value" value={data.value} />
			</Tooltip.List>
		{/snippet}
	</Tooltip.Root>
</Chart>
