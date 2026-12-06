<script lang="ts">
	import { scaleThreshold } from 'd3-scale';
	import { timeYear } from 'd3-time';
	import { cubicInOut } from 'svelte/easing';
	import { Field, ToggleGroup, ToggleOption } from 'svelte-ux';

	import {
		Calendar,
		Chart,
		getSettings,
		isometric,
		Layer,
		perspective,
		Tooltip
	} from 'layerchart';
	import TransformContextControls from '$lib/components/controls/TransformContextControls.svelte';
	import { createDateSeries } from '$lib/utils/data.js';

	const end = new Date();
	const start = timeYear.offset(end, -1);

	const data = createDateSeries({ count: 365, min: 0, max: 20, value: 'integer' }).map((d) => ({
		...d,
		// Some days off
		value: Math.random() > 0.25 ? d.value : 0
	}));

	export { data };

	// A `perspective` camera takes a 3D layer (WebGL), where it's the view to begin with
	const settings = getSettings();
	let view = $state<'flat' | 'isometric' | 'perspective'>(
		settings.layer === 'webgl' ? 'perspective' : 'isometric'
	);

	const angles = $derived({
		// Seen from directly above when flat, a calendar heatmap
		rotate: view === 'flat' ? 0 : 45,
		tilt: view === 'flat' ? 0 : 60,
		// A floor a year of weeks wide and a week deep
		aspect: 53 / 7,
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

<!-- A year of days, each as tall as its count, with Sundays at the back -->
<Chart
	{data}
	x="date"
	c="value"
	cScale={scaleThreshold().unknown('var(--color-surface-200)')}
	cDomain={[1, 5, 10, 15]}
	cRange={['var(--color-surface-200)', '#9be9a8', '#40c463', '#30a14e', '#216e39']}
	z="value"
	zDomain={[0, 20]}
	zRange={[0, 60]}
	view={view === 'perspective' ? perspective(angles) : isometric(angles)}
	transform={{ mode: 'canvas', drag: 'rotate', scrollMode: 'scale', scrollActivationKey: 'shift' }}
	padding={16}
	height={400}
	clip
>
	<TransformContextControls />

	<Layer>
		<Calendar {start} {end} monthLabel={false} tooltip class="stroke-surface-100/30" />
	</Layer>

	<Tooltip.Root>
		{#snippet children({ data })}
			<Tooltip.Header value={data.date} format="day" />
			<Tooltip.List>
				<Tooltip.Item label="contributions" value={data.value ?? 0} format="integer" />
			</Tooltip.List>
		{/snippet}
	</Tooltip.Root>
</Chart>
