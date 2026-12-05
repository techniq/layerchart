<script module lang="ts">
	import { getVolcano } from '$lib/data.remote.js';
	const volcano = await getVolcano();

	export const title = 'Volcano 3D';
</script>

<script lang="ts">
	import { extent } from 'd3-array';
	import { scaleSequential } from 'd3-scale';
	import { interpolateViridis } from 'd3-scale-chromatic';
	import { cubicInOut } from 'svelte/easing';
	import { Field, ToggleGroup, ToggleOption } from 'svelte-ux';

	import { Chart, Contour, getSettings, isometric, Layer, perspective } from 'layerchart';
	import TransformContextControls from '$lib/components/controls/TransformContextControls.svelte';

	// A `perspective` camera takes a 3D layer (WebGL), where it's the view to begin with
	const settings = getSettings();
	let view = $state<'flat' | 'isometric' | 'perspective'>(
		settings.layer === 'webgl' ? 'perspective' : 'isometric'
	);
	let style = $state<'lines' | 'filled'>('lines');

	const angles = $derived({
		// Seen from directly above when flat
		rotate: view === 'flat' ? 0 : -25,
		tilt: view === 'flat' ? 0 : 55,
		motion: { type: 'tween', duration: 800, easing: cubicInOut } as const
	});
</script>

<div class="flex flex-wrap gap-2">
	<Field label="View">
		<ToggleGroup bind:value={view} variant="outline">
			<ToggleOption value="flat">Flat</ToggleOption>
			<ToggleOption value="isometric">Isometric</ToggleOption>
			{#if settings.layer === 'webgl'}
				<ToggleOption value="perspective">Perspective</ToggleOption>
			{/if}
		</ToggleGroup>
	</Field>
	<Field label="Style">
		<ToggleGroup bind:value={style} variant="outline">
			<ToggleOption value="lines">Lines</ToggleOption>
			<ToggleOption value="filled">Filled</ToggleOption>
		</ToggleGroup>
	</Field>
</div>

<!-- Maungawhau's elevation: each band raised to its height, measured by `zScale` -->
<Chart
	cScale={scaleSequential(interpolateViridis)}
	zDomain={extent(volcano.values)}
	zRange={({ height }) => [0, height * 0.35]}
	view={view === 'perspective' ? perspective(angles) : isometric(angles)}
	transform={{ mode: 'canvas', drag: 'rotate', scrollMode: 'scale', scrollActivationKey: 'shift' }}
	padding={24}
	height={500}
	clip
>
	{#snippet children({ context })}
		<TransformContextControls />

		<Layer>
			<!-- Filled, each band stands on the one below as a terrace; unfilled, they float as lines
			     in their band's color, kept the same width however far it's zoomed -->
			<Contour
				data={volcano.values}
				width={volcano.width}
				height={volcano.height}
				thresholds={20}
				z="value"
				fill={style === 'lines' ? 'none' : undefined}
				strokeWidth={style === 'lines' ? 1.5 / context.transform.scale : undefined}
			/>
		</Layer>
	{/snippet}
</Chart>
