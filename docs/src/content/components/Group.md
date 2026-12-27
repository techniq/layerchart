---
description: Primitive component which clusters multiple chart elements together, allowing them to be managed, styled, or transformed as a single unit.
category: primitives
layers: [svg, canvas, html]
related: [Circle, GeoTile]
---

## Usage

### Pixel mode

Pass numeric pixel values for `x` and `y` to translate the group to an exact position, or `center` to center within the chart.

:example{ name="basic" showCode }

### Data mode

Pass string property names or accessor functions to `x` and `y` to position groups from data. The component renders one group per data item, useful for placing compound elements (e.g. circle + label) at each data point. The `children` snippet is given each group's row as `data`.

:example{ name="data-mode" showCode }

### On a map

In a [geo chart](/docs/guides/geo#primitives-in-geo-mode), `x` and `y` are each row's longitude and latitude, placing a marker made of any marks at each location. See also [markers over tiles](/docs/components/GeoTile/markers).

:example{ name="us-state-capitals" showCode }

### Series state

Pass `seriesKey` to follow a [series](/docs/guides/series). The group fades while another series is highlighted, and is removed while the legend has that series hidden — so hand-composed content stays in step with the marks it belongs to.

:example{ name="series-state" }
