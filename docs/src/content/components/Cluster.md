---
description: Layout transform that merges points too near one another to tell apart, splitting them as the chart zooms in.
category: layout
layers: [svg, canvas, html]
related: [Dodge, GeoTile, Bin, Density, TransformContext]
---

The **Cluster** component merges points that would overlap into one, with how many there are, and splits them as the chart zooms in to make room. It works on maps and ordinary scatter charts alike.

It's a non-rendering composition component, as [`Dodge`](/docs/components/Dodge) is: it takes the chart's `data`, `x`, and `y` (or its own), and hands your snippet the `clusters` in view to draw however you want.

```svelte
<Cluster>
	{#snippet children({ clusters, expand })}
		{#each clusters as cluster (cluster.key)}
			<Circle
				cx={cluster.x}
				cy={cluster.y}
				r={cluster.count > 1 ? 16 : 4}
				onclick={() => expand(cluster)}
			/>
		{/each}
	{/snippet}
</Cluster>
```

Each cluster has its pixel `x` and `y` (the middle of its points), its `count`, and its points' `data` to sum up, average, or list. A point on its own is a cluster with a `count` of `1`.

:example{ name="earthquakes" showCode }

## Splitting a cluster

`expand(cluster)` zooms in on a cluster until it splits, eased by the transform's `motion`. It does nothing for a single point, for points all in one place, or on a chart without a `projection` or `domain` [transform](/docs/guides/transform).

## Transitions

With `motion`, clusters ease out of the one they split from, and back into it when zooming out, with the largest drawn over the rest.

```svelte
<Cluster motion={{ type: 'tween', duration: 300, easing: cubicOut }}>
```

They keep to the chart as it's panned and zoomed meanwhile. (`motion` on the marks you draw would ease those moves too, and have them trail behind the map.) Only a `tween` is supported.

## What's in a cluster

A cluster can be drawn as a chart of its own `data`, such as a [Pie](/docs/components/Pie) of what it's made of. In an [Html](/docs/components/Html) layer, it can be any markup.

:example{ name="donuts" showCode }

## Scatter charts

With a `domain` transform, clusters split as the domain zooms in. (With `canvas`, everything is enlarged alike, so points stay as near one another as they were.) Without a transform, points are merged where they are.

:example{ name="scatter" showCode }

## How near is too near

`radius` is how near points are merged, in pixels, and `minPoints` how many it takes. Clusters change only as the zoom passes a whole level (each twice the size of the last), and only split when zooming in, so they hold still as the chart is panned and zoomed between them.

Past `maxZoom` every point is on its own. A map's zoom is its tiles' (`0` the whole world, `16` a few streets), while an ordinary chart starts from `0` with its whole domain in view.

`Cluster` doesn't support globes, where points come and go over the horizon.
