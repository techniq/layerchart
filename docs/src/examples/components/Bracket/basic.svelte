<script lang="ts">
	import { curveStep } from 'd3-shape';
	import { Chart, Group, Layer, Link, Rect, Text } from 'layerchart';
	import { Bracket } from 'layerchart/hierarchy';
	import { tournament } from '$lib/utils/bracket';

	const data = tournament(8);
	export { data };

	const cardHeight = 44;
</script>

<Chart height={360}>
	<Layer>
		<Bracket {data}>
			{#snippet children({ nodes, links, columns, width })}
				{const cardWidth = $derived(Math.min(width / columns.length - 24, 180))}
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

				{#each nodes as node (node.id)}
					<Group x={node.x - cardWidth / 2} y={node.y - cardHeight / 2}>
						<Rect
							width={cardWidth}
							height={cardHeight}
							rx={4}
							class="fill-surface-100 stroke-surface-content/20"
						/>
						{#each node.data.teams as team, i}
							<Text
								value={team ? `${team.seed} ${team.name}` : 'TBA'}
								x={8}
								y={(i + 0.5) * (cardHeight / 2)}
								verticalAnchor="middle"
								width={cardWidth - 36}
								truncate
								class="text-xs {team?.winner ? 'font-semibold' : ''} {team?.winner === false
									? 'fill-surface-content/50'
									: ''}"
							/>
							<Text
								value={team?.score ?? ''}
								x={cardWidth - 8}
								y={(i + 0.5) * (cardHeight / 2)}
								textAnchor="end"
								verticalAnchor="middle"
								class="text-xs tabular-nums {team?.winner ? 'font-semibold' : ''} {team?.winner ===
								false
									? 'fill-surface-content/50'
									: ''}"
							/>
						{/each}
					</Group>
				{/each}
			{/snippet}
		</Bracket>
	</Layer>
</Chart>
