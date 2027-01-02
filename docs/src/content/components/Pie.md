---
description: Marking component which represents data as proportional slices of a circle, showing the relative contribution of each category to the whole.
category: marks
layers: [svg, canvas]
related: [Arc, PieChart]
---

::tip
See also: [PieChart](/docs/components/PieChart) for simplified examples
::

## Usage

:example{ name="basic" showCode }

Each slice's size comes from the chart's `x`, or its own `value`, such as for small pies placed on a map:

:example{ component="Cluster" name="donuts" }

## Isometric

On an [isometric](/docs/guides/isometric) chart, `z` stands every slice up, for a 3D pie or donut. Give an `ArcLabel` the same `z` and its callouts keep clear of the slices' sides. Drag to turn it.

:example{ name="pie-3d" }
