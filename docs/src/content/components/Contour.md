---
description: Composite mark drawing isolines to delineate regions above and below a particular continuous value. Supports grid data, scattered data with spatial interpolation, and continuous functions.
category: marks
layers: [svg, canvas]
related: [Density, Hull, Raster, GeoPath]
components:
  - { name: Contour }
  - { name: webgl/Contour, label: Contour (WebGL) }
---

::tip
To produce a heatmap instead of contours, see the [Raster](/docs/components/Raster) mark. For contours of estimated point density, see the [Density](/docs/components/Density) mark.
::

The **contour** mark draws isolines computed by applying the [marching squares](https://en.wikipedia.org/wiki/Marching_squares) algorithm to a discrete grid. The grid can be constructed from a flat array of values, by interpolating spatial samples, or by sampling a continuous function _f_(_x_,_y_).

## Contour lines

Contour lines of [Maungawhau (Mt. Eden)](https://en.wikipedia.org/wiki/Maungawhau_/_Mount_Eden) in Auckland, NZ, derived from an 87×61 dense elevation grid.

:example{ name="volcano-lines" showCode }

## Filled contours

Filled contour bands of the same Maungawhau elevation data, colored by threshold level using a sequential color scale.

:example{ name="volcano-filled" showCode }

## Isometric terrain

On an [isometric](/docs/guides/isometric) chart, `z` raises each band. With `z="value"`, each band stands at its threshold, measured by `zScale`. Filled bands stack into terraces, and unfilled ones float as lines in the bands' colors. Drag to turn it.

```svelte
<Chart zDomain={extent(volcano.values)} zRange={[0, 100]} view={isometric}>
	<Layer>
		<Contour data={volcano.values} width={volcano.width} height={volcano.height} z="value" />
	</Layer>
</Chart>
```

:example{ name="volcano-3d" }

## Interactive controls

Adjust the number of **thresholds** and **blur** radius interactively.

:example{ name="volcano-filled-interactive" showCode }

## Sampled function

When no data is provided, the contour mark evaluates a continuous function _f_(_x_,_y_) at each pixel in the grid. Here, `sin(x) * cos(y)` is colored with a diverging scale.

:example{ name="sampled" showCode }

## Interactive sampled

Adjust thresholds and blur on a sampled function.

:example{ name="sampled-interactive" showCode }

## WebGL

In a [`WebGL`](/docs/components/WebGL) layer, from [`@layerchart/webgl`](/docs/guides/webgl), its lines lie flat or rise to their heights. See the [WebGL guide](/docs/guides/webgl) to get started.

Filled, it's LayerChart's own `Contour` (bands through the color scale, outlined with a `stroke`, and stacked into terraces when raised), drawn with WebGL marks. Unfilled (`fill="none"`), its lines lie at `z` pixels (ex. over a `Raster`), or each rises to its threshold's height with `z="value"`, in the bands' colors unless given a `stroke`. It takes values the same ways as [Surface](/docs/components/Surface).

The [3D volcano](/docs/components/Contour/volcano-3d) above draws with WebGL marks when the layer toggle is on WebGL, where its View also offers a `perspective` camera.
