<script lang="ts">
	import { curveStep } from 'd3-shape';
	import { cls } from '@layerstack/tailwind';
	import { Chart, Group, Layer, Link } from 'layerchart';
	import { Bracket } from 'layerchart/hierarchy';
	import { tournament } from '$lib/utils/bracket';

	// The 16 and 11 seeds are each decided by a play-in game first: round 0, a column of its own
	const data = tournament(16, { playIn: [16, 11] });
	export { data };

	const cardHeight = 44;
</script>

<Chart height={480}>
	<Bracket {data} round="round">
		{#snippet children({ nodes, links, columns, width })}
			{const cardWidth = $derived(Math.min(width / columns.length - 24, 180))}
			<Layer type="svg">
				{#each links as link (link.target.id)}
					<Link
						data={link}
						x="x"
						y="y"
						type="d3"
						curve={curveStep}
						orientation="horizontal"
						nodeWidth={cardWidth}
						class="stroke-surface-content/30"
					/>
				{/each}
			</Layer>

			<Layer type="html">
				{#each nodes as node (node.id)}
					<Group
						x={node.x - cardWidth / 2}
						y={node.y - cardHeight / 2}
						style="width: {cardWidth}px; height: {cardHeight}px"
						class="bg-surface-100 border-surface-content/20 divide-surface-content/10 grid grid-rows-2 divide-y rounded-sm border text-xs"
					>
						{#each node.data.teams as team}
							<div class="flex items-center gap-1.5 px-2">
								<span class="text-surface-content/50 w-4 text-right">{team?.seed ?? ''}</span>
								<span
									class={cls(
										'flex-1 truncate',
										team?.winner && 'font-semibold',
										team?.winner === false && 'text-surface-content/50',
										!team && 'text-surface-content/40'
									)}
								>
									{team?.name ?? 'TBA'}
								</span>
								<span
									class={cls(
										'tabular-nums',
										team?.winner && 'font-semibold',
										team?.winner === false && 'text-surface-content/50'
									)}
								>
									{team?.score ?? ''}
								</span>
							</div>
						{/each}
					</Group>
				{/each}
			</Layer>
		{/snippet}
	</Bracket>
</Chart>
