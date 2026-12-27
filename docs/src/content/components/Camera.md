---
description: "Moves a WebGL layer's view: to look at a spot, to follow something as it moves, or to fly from one to the next."
category: other
related: [WebGL, Light, GeoTile, TransformContext, guides/webgl]
layers: [webgl]
components:
  - { name: webgl/Camera, label: Camera }
---

::tip
Part of [`@layerchart/webgl`](/docs/guides/webgl), drawn in a `WebGL` layer. See the [WebGL guide](/docs/guides/webgl) to get started.
::

## Usage

A chart's `view` says how it's seen to begin with. Inside its `WebGL` layer, a `Camera` moves the view on from there: to look at a spot of the plot (`x` and `y`, in pixels, on the ground there unless `z` says how high), turned and tipped by `rotate` and `tilt` as `perspective`'s are, and near enough to see `span` pixels of the plot across. What you leave out stays as the view has it.

It moves the view through the chart's `transform`, which has to be in `canvas` mode. A chart without a `view`, seen from directly above, is only panned and zoomed: `rotate` and `tilt` do nothing there. Globes aren't moved.

```svelte
<Chart view={perspective} transform={{ mode: 'canvas', drag: 'rotate' }} ...>
	<WebGL>
		...
		{#if selected}
			<Camera x={selected.x} y={selected.y} span={100} duration={1000} />
		{/if}
	</WebGL>
</Chart>
```

With a `duration`, it flies there from wherever the view is, and on to the next when given somewhere new to be. Between spots far apart, it draws back on the way to see both, then comes in again. A [`GeoTile`](/docs/components/GeoTile) loads the tiles for where it lands as it sets off. Without the `Camera`, the view stays where it was left; the transform's `reset()` goes back to the chart's own.

:example{ name="fly-to" }

## Following

Moving its props a little (less than half of what it sees across) moves the view at once, whatever the `duration`, so following something is a matter of passing where it is. Dragged or zoomed by hand meanwhile, the view is left alone until the props next change, then flown back over the `duration`. So a ride can be paused, looked around from, and ridden on.

Map tiles take a moment to load. Tell it where it's about to be with `ahead`, and a `GeoTile` loads the tiles for there too.

:example{ component="GeoTile" name="route" }
