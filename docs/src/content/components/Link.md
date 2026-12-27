---
description: Marking component which draws a line or curve between two points to highlight or connect data. Supports pixel coords (`x1/y1/x2/y2`) and data-driven coords (hierarchy/sankey/force).
category: primitives
layers: [svg, canvas]
related: [Spline, Tree, Sankey, ForceSimulation, AnnotationPoint]
components:
  - { name: Link }
  - { name: webgl/Link, label: Link (WebGL) }
---

### Playground

:example{ name="playground" }

### Types

:example{ name="types" }

### Curves

:example{ name="curves" }

### Rows

With `x1` / `y1` and `x2` / `y2` as data properties or functions, a link is drawn per row of `data` (or the chart's), each end through the chart's scales, or, on a map, its longitude and latitude through the projection. Numbers are pixels.

:example{ name="bended-arrows" }

Without `x2` / `y2`, a link ends over its start. On an [isometric](/docs/guides/isometric) chart, `z1` / `z2` raise its ends, through the chart's `z` scale or in pixels, so a link with only `z2` stands straight up: ex. a pin's stem from the floor up to its head.

```svelte
<Link data={pins} x1="lon" y1="lat" z2="population" />
```

Without `x1` / `y1`, `data` is one link from its `source` node to its `target`, at their `x` / `y` in pixels, or an array of them: ex. a hierarchy's `links()`. Only a single link tweens with `motion`.

:example{ component="Tree" name="tree-3d" }

### Between node edges

A node's `x` / `y` is its middle. With `nodeWidth` (a number, or a function of the node), a horizontal link runs between the edges of its `source` and `target` facing each other instead, whichever way across it goes; `nodeHeight` does the same for a vertical one.

```svelte
<Link data={link} orientation="horizontal" nodeWidth={cardWidth} type="d3" curve={curveStep} />
```

:example{ component="Bracket" name="direction" }

## WebGL

In a [`WebGL`](/docs/components/WebGL) layer, from [`@layerchart/webgl`](/docs/guides/webgl), links are placed as above, and can also arch (`arc`) between their ends. See the [WebGL guide](/docs/guides/webgl) to get started. With WebGL, the tree above's View also offers a `perspective` camera.
