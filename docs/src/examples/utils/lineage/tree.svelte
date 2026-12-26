<script lang="ts">
	import { hierarchy } from 'd3-hierarchy';
	import { cls } from '@layerstack/tailwind';
	import { Chart, Group, Layer, Link, Rect, Text, lineage } from 'layerchart';
	import { Tree } from 'layerchart/hierarchy';

	const data = hierarchy({
		name: 'Root',
		children: [
			{ name: 'A', children: [{ name: 'A1' }, { name: 'A2', children: [{ name: 'A2a' }] }] },
			{ name: 'B', children: [{ name: 'B1' }, { name: 'B2' }] },
			{ name: 'C' }
		]
	});

	const nodeWidth = 60;
	const nodeHeight = 20;

	// Hovering a node lights up its way to the root and its subtree
	let hovered = $state.raw<any>(null);
	const lit = $derived(hovered ? lineage(hovered) : null);
</script>

<Chart padding={{ top: 16, left: nodeWidth / 2, right: nodeWidth / 2 }} height={300}>
	<Layer>
		<Tree hierarchy={data} orientation="horizontal">
			{#snippet children({ nodes, links })}
				{#each links as link}
					<Link
						data={link}
						orientation="horizontal"
						class={lit?.hasLink(link.source, link.target)
							? 'stroke-primary stroke-2'
							: 'stroke-surface-content/20'}
					/>
				{/each}

				{#each nodes as node}
					{const relation = $derived(lit?.relation(node))}
					<Group
						x={node.y - nodeWidth / 2}
						y={node.x - nodeHeight / 2}
						onpointerenter={() => (hovered = node)}
						onpointerleave={() => (hovered = null)}
					>
						<Rect
							width={nodeWidth}
							height={nodeHeight}
							rx={10}
							class={cls(
								'fill-surface-100',
								relation === 'node'
									? 'stroke-primary stroke-2'
									: relation
										? 'stroke-primary'
										: 'stroke-surface-content/30',
								lit && !relation && 'opacity-40'
							)}
						/>
						<Text
							value={node.data.name}
							x={nodeWidth / 2}
							y={nodeHeight / 2}
							textAnchor="middle"
							verticalAnchor="middle"
							class="pointer-events-none text-xs"
						/>
					</Group>
				{/each}
			{/snippet}
		</Tree>
	</Layer>
</Chart>
