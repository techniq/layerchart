---
description: Marking component which applies data points connected by smooth, curved lines to show trends or patterns over a continuous range.
category: marks
layers: [svg, canvas]
related: [Path, Trail, LineChart]
components:
  - { name: Spline }
  - { name: webgl/Spline, label: Spline (WebGL) }
---

::tip
See also: [LineChart](/docs/components/LineChart) for simplified examples
::

## Usage

:example{ name="basic" showCode }

### Multiple lines (`g`)

Set `g` to draw a separate line per distinct value, all from one mark — one line per series, without a mark each.

```svelte
<Chart {data} x="date" y="value" c="fruit" {cRange}>
	<Spline stroke="fruit" />
</Chart>
```

Most of the time you don't set it at all: a `stroke` (or `fill`) that names a data property implies it, so the line above draws one line per fruit. `g` resolves in order — this mark's `g`, the Chart's `g`, then whatever `stroke` / `fill` names.

This replaces grouping the data yourself and rendering a `Spline` per group. Prefer it: every mark registers with the chart and rebuilds its domains, so a mark per line costs O(lines × rows) at mount — with a few hundred lines that's the difference between ~1.9s and under 100ms.

Set it explicitly when the grouping isn't the color — [parallel coordinates](#parallel-coordinates) groups by row (`g="id"`) while coloring by species.

### Colors

`stroke` and `fill` accept a CSS color, or the name of a data property — which resolves through the chart's [`c` scale](/docs/guides/scales), like every other mark. With `g`, the color resolves per line.

```svelte
<Spline stroke="fruit" />
```

### Per-segment styling

Pass a function to `stroke`, `fill`, `opacity`, or `class` to style each segment independently. Consecutive data points with the same resolved value are grouped into separate path segments. This composes with `g` — each line is split into its own segments, so a function is the way to style a grouped `Spline` per line:

```svelte
<Spline g="year" class={(d) => (d.year === 2024 ? 'stroke-primary' : 'stroke-surface-content')} />
```

:example{ name="stroke-grouping" }

A run keeps its line's color unless the function itself names one, so a `class` that only changes the dashes doesn't have to restate the `stroke`. And each run animates: `motion` tweens it to the next update's run of the same style, so a dashed stretch follows the dashed stretch rather than the solid one beside it.

### Bridging missing data

Days a source never reported are absent from the data, not zero — so the line spans them, and a `class` function is what marks that span as a bridge. Because a run takes its style from the point it _starts_ at, the flag belongs on the last point before the gap:

```svelte
<Spline
	motion="tween"
	class={(d) => (d.bridged ? 'stroke-2 [stroke-dasharray:4_4]' : 'stroke-2')}
/>
```

:example{ name="missing-data-dashed" }

This draws the bridge _in_ the line rather than under it, so fading or hiding the series takes the dashes with it.

### Line ends across runs

However many paths a style function splits a line into, `startContent`, `endContent`, `markerStart`, and `markerEnd` belong to the line — they render once, at its ends. The seams between runs are interior points, so they take `markerMid`.

:example{ name="missing-data-with-markers" }

### Geo mode

When inside a `GeoProjection` context, Spline automatically renders as a projected geographic path. The `x` and `y` accessors extract longitude/latitude from each data point, which are converted to a GeoJSON `LineString` and rendered via `geoPath(projection)` — providing geodesic interpolation (great circle arcs) and proper antimeridian wrapping.

:example{ name="geo-routes" }

### Parallel coordinates

One line per row across an axis per dimension, from a single `Spline` grouped by `g`. Each dimension keeps its own domain — `Axis` takes a `scale` override, so the ticks read in real units — while positions are normalized to a shared `0–1` domain so every dimension can share the chart's `y` scale. `Group` places each axis at its point on the categorical `x` scale.

:example{ name="parallel-coordinates" }

### Brushable parallel coordinates

A chart's `brush` prop owns one selection over the whole plot area. For several — one per axis here — place a [`Brush`](/docs/components/Brush) over each, a narrow strip of its own. Each owns its selection and takes only the drags that start inside its region: drag to select, drag the middle to move, drag an edge to resize, click to clear.

```svelte
<Brush bind:state={brushes[key]} axis="y" x={-12} width={24} />
```

`contains()` then filters the lines — a row is kept when every brushed dimension contains it, so brushing several intersects them.

:example{ name="parallel-coordinates-brush" }

### Mixed dimension types

A dimension doesn't have to be numeric. Give each one the scale its own data calls for — a point scale over the distinct values of a categorical column, a linear scale over the extent of a quantitative one — and they still share the chart's `y`, since each normalizes to `0–1`.

Here `species` is an axis in its own right as well as the color, so brushing it narrows to those species and intersects with the numeric dimensions like any other.

:example{name="parallel-coordinates-mixed" }

### Faceted parallel coordinates

A line crosses every dimension, so the dimensions can't be panels — but `fy` gives one plot per group, sharing the dimension scales so the panels stay comparable. The per-dimension axes repeat in each panel with `facetAll`, while the dimension names, being an axis over the shared `x`, draw above the top panel only.

:example{ name="parallel-coordinates-faceted" }

### Playground

:example{ name="playground" }

<!-- ## Playground

:example{ name="playground" }

## Examples

### draw

:example{ name="draw" }

### tweened

:example{ name="tweened" }

### markers / arrows

:example{ name="markers-arrows" }

### basic start and end snippets

:example{ name="basic-start-and-end-snippets" }

### label using start/end snippets

:example{ name="label-using-start-end-snippets" }

### end snippet with draw

:example{ name="end-snippet-with-draw" }

### end slot with draw with value

:example{ name="end-slot-with-draw-with-value" }

- Because the draw transition and tweened store use different timers, there is no guarantee they will start at the same time -->

## WebGL

In a [`WebGL`](/docs/components/WebGL) layer, from [`@layerchart/webgl`](/docs/guides/webgl), lines run through 3D, colored per point. See the [WebGL guide](/docs/guides/webgl) to get started.

A line through the rows, one per `g` (or `stroke` key, or `c`) value, at each row's `x`, `y`, and `z`. `stroke` colors it per point, so a line can change color along its length.

```svelte
<Chart {data} x="t" y="key" yScale={scaleBand()} z="value" c="key" view={perspective}>
	<WebGL>
		<Spline strokeWidth={3} tooltip />
	</WebGL>
</Chart>
```

:example{ name="series-3d" }

:example{ name="line-3d" }

:example{ name="temperatures-3d" }
