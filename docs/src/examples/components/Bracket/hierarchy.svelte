<script lang="ts">
	import { hierarchy } from 'd3-hierarchy';
	import { curveStep } from 'd3-shape';
	import { Chart, Group, Layer, Link } from 'layerchart';
	import { Bracket } from 'layerchart/hierarchy';

	// Rooted at the final, each game's children the games that fed it
	const data = hierarchy({
		name: 'Final',
		children: [
			{
				name: 'Semifinal 1',
				children: [{ name: 'Quarterfinal 1' }, { name: 'Quarterfinal 2' }]
			},
			{
				name: 'Semifinal 2',
				// A bye: only one quarterfinal feeds it
				children: [{ name: 'Quarterfinal 3' }]
			}
		]
	});
	export { data };

	const cardWidth = 120;
	const cardHeight = 32;
</script>

<Chart height={240}>
	<Bracket hierarchy={data} direction="mirrored">
		{#snippet children({ nodes, links })}
			<Layer type="svg">
				{#each links as link}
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
				{#each nodes as node}
					<Group
						x={node.x - cardWidth / 2}
						y={node.y - cardHeight / 2}
						style="width: {cardWidth}px; height: {cardHeight}px"
						class="bg-surface-100 border-surface-content/20 grid place-items-center rounded-sm border text-xs"
					>
						{node.data.name}
					</Group>
				{/each}
			</Layer>
		{/snippet}
	</Bracket>
</Chart>
