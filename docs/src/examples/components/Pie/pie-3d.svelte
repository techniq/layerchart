<script lang="ts">
	import { scaleOrdinal } from 'd3-scale';
	import { schemeTableau10 } from 'd3-scale-chromatic';
	import { cubicInOut } from 'svelte/easing';
	import { Field, ToggleGroup, ToggleOption } from 'svelte-ux';

	import {
		Arc,
		ArcLabel,
		Chart,
		getSettings,
		isometric,
		Layer,
		perspective,
		Pie,
		Tooltip
	} from 'layerchart';

	const data = [
		{ fruit: 'Bananas', count: 8 },
		{ fruit: 'Kiwi', count: 3 },
		{ fruit: 'Mixed nuts', count: 1 },
		{ fruit: 'Oranges', count: 6 },
		{ fruit: 'Apples', count: 8 },
		{ fruit: 'Pears', count: 4 },
		{ fruit: 'Clementines', count: 4 },
		{ fruit: 'Reddish (bag)', count: 1 },
		{ fruit: 'Grapes (bunch)', count: 1 }
	];
	export { data };

	let shape = $state<'pie' | 'donut'>('pie');
	// A `perspective` camera takes a 3D layer (WebGL), where it's the view to begin with
	const settings = getSettings();
	let view = $state<'flat' | 'isometric' | 'perspective'>(
		settings.layer === 'webgl' ? 'perspective' : 'isometric'
	);

	const angles = $derived({
		rotate: 10, // improves label position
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
	<Field label="Shape">
		<ToggleGroup bind:value={shape} variant="outline">
			<ToggleOption value="pie">Pie</ToggleOption>
			<ToggleOption value="donut">Donut</ToggleOption>
		</ToggleGroup>
	</Field>
</div>

<!-- Each slice stands 40px tall, and `zRange` leaves room above the floor for them.  Drag to
     turn it -->
<Chart
	{data}
	x="count"
	c="fruit"
	cScale={scaleOrdinal()}
	cRange={schemeTableau10}
	zRange={[0, 40]}
	view={view === 'perspective' ? perspective(angles) : isometric(angles)}
	transform={{ mode: 'canvas', drag: 'rotate', scrollMode: 'scale', scrollActivationKey: 'shift' }}
	padding={{ top: 24, bottom: 24, left: 120, right: 120 }}
	height={400}
>
	{#snippet children({ context })}
		<Layer center>
			<Pie z={40} sort={null}>
				{#snippet children({ arcs })}
					<!-- Back to front, each slice with its callout -->
					{#each arcs as arc}
						<Arc
							startAngle={arc.startAngle}
							endAngle={arc.endAngle}
							padAngle={arc.padAngle}
							innerRadius={shape === 'donut' ? 0.5 : 0}
							z={40}
							fill={context.cScale?.(arc.data.fruit)}
							data={arc.data}
							tooltip
						>
							{#snippet children({
								centroid,
								startAngle,
								endAngle,
								innerRadius,
								outerRadius,
								getArcTextProps
							})}
								<!-- Callouts clear of the slices' sides, facing the viewer -->
								<ArcLabel
									{centroid}
									{startAngle}
									{endAngle}
									{innerRadius}
									{outerRadius}
									{getArcTextProps}
									placement="callout"
									value={arc.data.fruit}
									z={40}
									viewport
									line={{ class: 'stroke-surface-content/50' }}
									class="fill-surface-content text-xs"
								/>
							{/snippet}
						</Arc>
					{/each}
				{/snippet}
			</Pie>
		</Layer>

		<Tooltip.Root>
			{#snippet children({ data })}
				<Tooltip.Header>{data.fruit}</Tooltip.Header>
				<Tooltip.List>
					<Tooltip.Item label="count" value={data.count} />
				</Tooltip.List>
			{/snippet}
		</Tooltip.Root>
	{/snippet}
</Chart>
