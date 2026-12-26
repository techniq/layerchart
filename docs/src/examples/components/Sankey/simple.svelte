<script module lang="ts">
	import { getSimpleGraph } from '$lib/graph.remote';
	const data = await getSimpleGraph();
</script>

<script lang="ts">
	import { Chart, Group, Link, Rect, Layer, Text } from 'layerchart';
	import { Sankey } from 'layerchart/graph';
</script>

<Chart {data} flatData={[]} height={400}>
	<Layer>
		<Sankey nodeId={(d) => d.id}>
			{#snippet children({ links, nodes })}
				{#each links as link ([link.value, link.source.id, link.target.id].join('-'))}
					<Link sankey data={link} strokeWidth={link.width} class="stroke-surface-content/10" />
				{/each}
				{#each nodes as node (node.id)}
					{const nodeWidth = $derived((node.x1 ?? 0) - (node.x0 ?? 0))}
					{const nodeHeight = $derived((node.y1 ?? 0) - (node.y0 ?? 0))}
					<Group x={node.x0} y={node.y0}>
						<Rect width={nodeWidth} height={nodeHeight} class="fill-primary" />
						<Text
							value={node.id}
							x={node.height === 0 ? -4 : nodeWidth + 4}
							y={nodeHeight / 2}
							textAnchor={node.height === 0 ? 'end' : 'start'}
							verticalAnchor="middle"
						/>
					</Group>
				{/each}
			{/snippet}
		</Sankey>
	</Layer>
</Chart>
