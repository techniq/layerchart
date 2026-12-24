<script lang="ts">
	import { randomLcg, randomUniform } from 'd3-random';
	import { scaleQuantize } from 'd3-scale';
	import { cubicInOut } from 'svelte/easing';
	import { Field, ToggleGroup, ToggleOption } from 'svelte-ux';

	import {
		Axis,
		Chart,
		Frame,
		getSettings,
		Grid,
		Highlight,
		isometric,
		Layer,
		perspective,
		Points,
		Tooltip
	} from 'layerchart';
	import TransformContextControls from '$lib/components/controls/TransformContextControls.svelte';

	// Seeded, so the points are the same on every load
	const random = randomUniform.source(randomLcg(0.7))(0, 10);

	const data = Array.from({ length: 200 }, () => ({
		x: random(),
		y: random(),
		z: random()
	}));

	export { data };

	// A `perspective` camera takes a 3D layer (WebGL), where it's the view to begin with
	const settings = getSettings();
	let view = $state<'flat' | 'isometric' | 'perspective'>(
		settings.layer === 'webgl' ? 'perspective' : 'isometric'
	);
	// On the plot box's walls and floor, turning with it, or facing the viewer
	let labels = $state<'default' | 'viewport'>('default');
	const labelProps = $derived({ viewport: labels === 'viewport' });

	const angles = $derived({
		// Seen from directly above when flat, an x/y scatter colored by `z`
		rotate: view === 'flat' ? 0 : -30,
		tilt: view === 'flat' ? 0 : 65,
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
	<Field label="Labels">
		<ToggleGroup bind:value={labels} variant="outline">
			<ToggleOption value="default">Default</ToggleOption>
			<ToggleOption value="viewport">Viewport</ToggleOption>
		</ToggleGroup>
	</Field>
</div>

<Chart
	{data}
	x="x"
	y="y"
	z="z"
	xDomain={[0, 10]}
	yDomain={[0, 10]}
	zDomain={[0, 10]}
	zRange={({ height }) => [0, height]}
	c="z"
	cScale={scaleQuantize()}
	cDomain={[0, 10]}
	cRange={[
		'var(--color-primary-300)',
		'var(--color-primary-500)',
		'var(--color-primary-700)',
		'var(--color-primary-900)'
	]}
	view={view === 'perspective' ? perspective(angles) : isometric(angles)}
	transform={{ mode: 'canvas', drag: 'rotate', scrollMode: 'scale', scrollActivationKey: 'shift' }}
	tooltipContext={{ mode: 'quadtree', radius: 20 }}
	padding={40}
	height={500}
>
	<TransformContextControls />

	<Layer>
		<Frame class="fill-surface-content/3 stroke-surface-content/20" />
		<Grid x y z />
		<Axis placement="bottom" label="x" tickLabelProps={labelProps} {labelProps} />
		<Axis placement="left" label="y" tickLabelProps={labelProps} {labelProps} />
		{#if view !== 'flat'}
			<Axis placement="back" label="z" tickLabelProps={labelProps} {labelProps} />
		{/if}

		<!-- The hovered point traced on the floor and both back walls, with its spot on each -->
		<Highlight lines={{ strokeWidth: 1 }} shadows axis="both" />

		<!-- Turned to face the viewer, rather than lying on the floor -->
		<Points r={6} viewport class="stroke-surface-100" />

		<!-- A ring around the hovered point -->
		<Highlight
			points={{
				r: 8,
				fill: 'none',
				stroke: 'var(--color-surface-content)',
				strokeWidth: 1.5,
				class: 'drop-shadow-none'
			}}
		/>
	</Layer>

	<Tooltip.Root>
		{#snippet children({ data })}
			<Tooltip.List>
				<Tooltip.Item label="x" value={data.x} format="decimal" />
				<Tooltip.Item label="y" value={data.y} format="decimal" />
				<Tooltip.Item label="z" value={data.z} format="decimal" />
			</Tooltip.List>
		{/snippet}
	</Tooltip.Root>
</Chart>
