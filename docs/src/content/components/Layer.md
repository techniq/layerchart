---
description: Convientent wrapper to use Svg, Canvas, or Html layer
category: common
layers: [svg, canvas, html]
related: [Canvas, Html, Svg]
---

## Usage

### All 3 types

:example{name="all-3-layers" showCode }

## Pinned along one axis

`ignoreTransform="x"` or `"y"` pins a layer along that axis while it follows the chart's `canvas` pan and zoom along the other, ex. axes that stay at the chart's edges, or column headers along the top. What's drawn stretches along the followed axis with the zoom, while `Text` keeps its size.

:example{ name="pinned-axes" }
