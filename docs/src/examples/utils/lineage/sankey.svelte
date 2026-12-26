<script module lang="ts">
	import { getSimpleGraph } from '$lib/graph.remote';
	const data = await getSimpleGraph();
</script>

<script lang="ts">
	import { cls } from '@layerstack/tailwind';
	import { Chart, Group, Link, Rect, Layer, Text, lineage } from 'layerchart';
	import { Sankey } from 'layerchart/graph';

	// Hovering a node lights up what flows into it and what it flows on to
	let hovered = $state.raw<any>(null);
	const lit = $derived(hovered ? lineage(hovered) : null);
</script>

<Chart {data} flatData={[]} height={400}>
	<Layer>
		<Sankey nodeId={(d) => d.id}>
			{#snippet children({ links, nodes })}
				{#each links as link ([link.value, link.source.id, link.target.id].join('-'))}
					<Link
						sankey
						data={link}
						strokeWidth={link.width}
						class={cls(
							'transition-[stroke]',
							lit?.hasLink(link.source, link.target)
								? 'stroke-primary/40'
								: 'stroke-surface-content/10'
						)}
					/>
				{/each}
				{#each nodes as node (node.id)}
					{const nodeWidth = $derived((node.x1 ?? 0) - (node.x0 ?? 0))}
					{const nodeHeight = $derived((node.y1 ?? 0) - (node.y0 ?? 0))}
					<Group
						x={node.x0}
						y={node.y0}
						onpointerenter={() => (hovered = node)}
						onpointerleave={() => (hovered = null)}
					>
						<Rect
							width={nodeWidth}
							height={nodeHeight}
							class={lit && !lit.has(node) ? 'fill-surface-content/20' : 'fill-primary'}
						/>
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
