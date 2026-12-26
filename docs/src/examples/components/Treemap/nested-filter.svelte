<script module lang="ts">
	import { getCars } from '$lib/data.remote';
	let data = await getCars();
</script>

<script lang="ts">
	import { untrack, type ComponentProps } from 'svelte';
	import { fade } from 'svelte/transition';
	import { hierarchy, type HierarchyNode, type HierarchyRectangularNode } from 'd3-hierarchy';
	import { scaleSequential, scaleOrdinal } from 'd3-scale';
	import * as chromatic from 'd3-scale-chromatic';
	import { hsl } from 'd3-color';
	import { rollup } from 'd3-array';
	import TreemapControls from '$lib/components/controls/TreemapControls.svelte';
	import { Button, Breadcrumb } from 'svelte-ux';
	import { format } from '@layerstack/utils';
	import { cls } from '@layerstack/tailwind';
	import { Chart, Group, Rect, RectClipPath, Layer, Text, findAncestor } from 'layerchart';
	import { Treemap } from 'layerchart/hierarchy';

	let config = $state({
		tile: 'squarify' as ComponentProps<typeof Treemap>['tile'],
		colorBy: 'children' as 'children' | 'depth' | 'parent',
		maintainAspectRatio: false,
		paddingOuter: 4,
		paddingInner: 4,
		paddingTop: 20,
		paddingBottom: 0,
		paddingLeft: 0,
		paddingRight: 0,
		isFiltered: false
	});

	let selectedCarNode = $state<HierarchyNode<any>>();

	const groupedCars = $derived(
		rollup(
			data
				// Limit dataset
				.filter((d) =>
					['BMW', 'Chevrolet', 'Dodge', 'Ford', 'Honda', 'Toyota', 'Volkswagen'].includes(d.make)
				)
				// Hide some models in each group to show transitions
				.filter((d) => (config.isFiltered ? d.year > 2010 : true))
				// Apply `make` selection
				.filter((d) => {
					if (selectedCarNode?.depth === 1) {
						return d.make === selectedCarNode.data[0];
					} else {
						return true;
					}
				}),
			(items) => items[0], //.slice(0, 3),
			(d) => d.make,
			(d) => d.model
			// d => d.year,
		)
	);
	let groupedHierarchy = $state<HierarchyNode<any>>();
	$effect.pre(() => {
		untrack(() => {
			selectedCarNode = groupedHierarchy;
		});
	});

	$effect.pre(() => {
		groupedHierarchy = hierarchy(groupedCars).count() as HierarchyNode<any>;
	});

	const node = $state(selectedCarNode ?? groupedHierarchy ?? null);
	const items = $state(node ? node.ancestors().reverse() : []);

	const sequentialColor = scaleSequential([4, -1], chromatic.interpolateGnBu);
	const ordinalColor = scaleOrdinal(
		chromatic.schemeSpectral[9].filter((c) => hsl(c).h < 60 || hsl(c).h > 90) // filter out hard to see yellow and green
	);
	// const ordinalColor = scaleOrdinal(chromatic.schemeCategory10)

	function getNodeColor(node: HierarchyNode<any>, colorBy: string) {
		switch (colorBy) {
			case 'children':
				return node.children ? 'var(--color-primary-500)' : 'var(--color-primary-400)';
			case 'depth':
				return sequentialColor(node.depth).toString();
			case 'parent':
				const colorParent = findAncestor(node, (n) => n.depth === 1);
				return colorParent
					? hsl(ordinalColor(colorParent.data.name))
							.brighter(node.depth * 0.3)
							.toString()
					: '#ddd';
		}
		return '';
	}

	export { data };
</script>

<TreemapControls bind:config />

<Breadcrumb {items} class="my-2">
	<Button
		slot="item"
		let:item
		on:click={() => (selectedCarNode = item)}
		base
		class="px-2 py-1 rounded-sm"
	>
		<div class="text-left">
			<div class="text-sm">{item.data[0] ?? 'Overall'}</div>
			<div class="text-xs text-surface-content/50">{format(item.value ?? 0, 'integer')}</div>
		</div>
	</Button>
</Breadcrumb>
<Chart height={800}>
	<Layer>
		<Treemap
			hierarchy={groupedHierarchy!}
			tile={config.tile}
			paddingOuter={config.paddingOuter}
			paddingInner={config.paddingInner}
			paddingTop={config.paddingTop}
			paddingBottom={config.paddingBottom}
			paddingLeft={config.paddingLeft}
			paddingRight={config.paddingRight}
			maintainAspectRatio={config.maintainAspectRatio}
		>
			{#snippet children({ nodes })}
				{#each nodes as node (node
					.ancestors()
					.map((n) => n.data[0])
					.join('_'))}
					<g in:fade={{ duration: 600, delay: 1200 }} out:fade={{ duration: 600 }}>
						<Group
							x={node.x0}
							y={node.y0}
							onclick={() => {
								console.log('click');
								node.children ? (selectedCarNode = node) : null;
							}}
							motion={{ type: 'tween', delay: 600 }}
						>
							{const nodeWidth = $derived(node.x1 - node.x0)}
							{const nodeHeight = $derived(node.y1 - node.y0)}
							{const nodeColor = $derived(getNodeColor(node, config.colorBy))}
							<Rect
								width={nodeWidth}
								height={nodeHeight}
								stroke={config.colorBy === 'children'
									? 'var(--color-primary-content)'
									: hsl(nodeColor).darker(1).toString()}
								strokeOpacity={config.colorBy === 'children' ? 0.2 : 1}
								fill={nodeColor}
								fillOpacity={node.children ? 0.5 : 1}
								rx={5}
								motion={{ type: 'tween', delay: 600 }}
							/>
							<RectClipPath
								width={nodeWidth}
								height={nodeHeight}
								motion={{ type: 'tween', delay: 600 }}
							>
								<Text
									segments={[
										{
											value: node.data[0] ?? 'Overall',
											class: cls(
												'text-[10px] font-medium',
												config.colorBy === 'children' ? 'fill-primary-content' : 'fill-black'
											)
										},
										...(node.children
											? [
													{
														value: ` ${format(node.value ?? 0, 'integer')}`,
														class: cls(
															'text-[8px] font-extralight',
															config.colorBy === 'children' ? 'fill-primary-content' : 'fill-black'
														)
													}
												]
											: [])
									]}
									verticalAnchor="start"
									lineHeight="10px"
									x={4}
									y={3.6}
								/>

								{#if !node.children}
									<Text
										value={format(node.value ?? 0, 'integer')}
										class={cls(
											'text-[8px] font-extralight',
											config.colorBy === 'children' ? 'fill-primary-content' : 'fill-black'
										)}
										verticalAnchor="start"
										lineHeight="8px"
										x={4}
										y={16}
									/>
								{/if}
							</RectClipPath>
						</Group>
					</g>
				{/each}
			{/snippet}
		</Treemap>
	</Layer>
</Chart>
