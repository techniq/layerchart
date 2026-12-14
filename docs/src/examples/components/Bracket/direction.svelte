<script module lang="ts">
	import { tournament } from '$lib/utils/bracket';
	const data = tournament(16, { played: 3 });
</script>

<script lang="ts">
	import { curveStep } from 'd3-shape';
	import { cubicOut } from 'svelte/easing';
	import { Field, ToggleGroup, ToggleOption } from 'svelte-ux';
	import { cls } from '@layerstack/tailwind';

	import { Chart, Group, Layer, Link, Text, type BracketNode } from 'layerchart';
	import { Bracket } from 'layerchart/hierarchy';
	import TransformContextControls from '$lib/components/controls/TransformContextControls.svelte';
	import { bracketHighlight, type BracketGame, type BracketSlot } from '$lib/utils/bracket';

	export { data };

	type Game = BracketNode<BracketGame>;

	let direction = $state<'ltr' | 'rtl' | 'mirrored'>('mirrored');

	const roundNames: Record<number, string> = {
		1: 'Round of 16',
		2: 'Quarterfinals',
		3: 'Semifinals',
		4: 'Final'
	};

	const cardHeight = 48;
	/** Room along the top for the round names */
	const headerHeight = 28;

	/** What's hovered: a game, or a team's row in one (`$state.raw`, as `lineage` matches nodes) */
	let hovered = $state.raw<{ game: Game; team?: string } | null>(null);

	/** A team's run, or an undecided slot's feeders and way to the final, with `lineage` */
	const lit = $derived(bracketHighlight(hovered));
</script>

{#snippet slot(team: BracketSlot | undefined, game: Game)}
	{@const followed = !!team && lit?.team === team.name}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class={cls(
			'flex min-w-0 items-center gap-1.5 px-2 transition-colors',
			followed && 'bg-primary/15'
		)}
		onpointerenter={() => team && (hovered = { game, team: team.name })}
		onpointerleave={() => (hovered = { game })}
	>
		<span class="text-surface-content/50 w-4 shrink-0 text-right text-[0.65rem]">
			{team?.seed ?? ''}
		</span>
		<span
			class={cls(
				'min-w-0 flex-1 truncate',
				team?.winner && 'font-semibold',
				team?.winner === false && !followed && 'text-surface-content/50',
				!team && 'text-surface-content/40'
			)}
		>
			{team?.name ?? 'TBA'}
		</span>
		<span
			class={cls(
				'shrink-0 tabular-nums',
				team?.winner && 'font-semibold',
				team?.winner === false && !followed && 'text-surface-content/50'
			)}
		>
			{team?.score ?? ''}
		</span>
	</div>
{/snippet}

<Field label="Direction" class="mb-2 w-fit">
	<ToggleGroup bind:value={direction} variant="outline" size="sm" inset>
		<ToggleOption value="ltr">ltr</ToggleOption>
		<ToggleOption value="rtl">rtl</ToggleOption>
		<ToggleOption value="mirrored">mirrored</ToggleOption>
	</ToggleGroup>
</Field>

<Chart
	height={420}
	padding={{ top: headerHeight }}
	transform={{
		mode: 'canvas',
		scrollMode: 'scale',
		motion: { type: 'tween', duration: 400, easing: cubicOut }
	}}
>
	<TransformContextControls />

	<Bracket {data} round="round" {direction}>
		{#snippet children({ nodes, links, columns, width })}
			{@const cardWidth = Math.min(width / columns.length - 16, 180)}

			<Layer type="svg" pointerEvents={false}>
				{#each links as link (link.target.id)}
					{@const on = lit?.hasLink(link.source, link.target)}
					<Link
						data={link}
						x="x"
						y="y"
						type="d3"
						curve={curveStep}
						orientation="horizontal"
						nodeWidth={cardWidth}
						class={cls(
							'transition-opacity',
							on ? 'stroke-primary stroke-2' : 'stroke-surface-content/30',
							lit && !on && 'opacity-30'
						)}
					/>
				{/each}
			</Layer>

			<Layer type="html">
				{#each nodes as node (node.id)}
					{@const relation = lit?.relation(node)}
					<Group
						x={node.x - cardWidth / 2}
						y={node.y - cardHeight / 2}
						style="width: {cardWidth}px; height: {cardHeight}px"
						class={cls(
							'bg-surface-100 divide-surface-content/10 grid grid-rows-2 divide-y overflow-hidden rounded-sm border text-xs transition-[opacity,border-color]',
							relation === 'node'
								? 'border-primary ring-primary/30 ring-2'
								: relation
									? 'border-primary/60'
									: 'border-surface-content/20',
							lit && !relation && 'opacity-25'
						)}
						onpointerenter={() => (hovered = { game: node })}
						onpointerleave={() => (hovered = null)}
					>
						{#each node.data.teams as team}
							{@render slot(team, node)}
						{/each}
					</Group>
				{/each}
			</Layer>

			<!-- Round names: pinned along the top, following the bracket across as it pans and zooms -->
			<Layer type="svg" ignoreTransform="y" pointerEvents={false}>
				{#each columns as column (column.index)}
					<Text
						value={roundNames[column.round]}
						x={column.x}
						y={-headerHeight / 2}
						width={cardWidth}
						truncate
						textAnchor="middle"
						verticalAnchor="middle"
						class="fill-surface-content/70 stroke-surface-100 text-xs font-semibold [stroke-width:4px]"
					/>
				{/each}
			</Layer>
		{/snippet}
	</Bracket>
</Chart>
