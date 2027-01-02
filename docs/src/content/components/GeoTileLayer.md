---
description: Draws a source layer of a GeoTile's vector tiles (ex. water, roads, buildings), styled like other marks.
category: geo
layers: [svg, canvas]
related: [GeoTile, GeoTileLabels]
components:
  - { name: GeoTileLayer }
  - { name: webgl/GeoTileLayer, label: GeoTileLayer (WebGL) }
---

:::tip
See the [Geo guide](/docs/guides/geo) for a full walkthrough of projections, fitting, rendering components, tooltips, and pan/zoom on maps.
:::

Place `GeoTileLayer`s inside a vector `GeoTile` (ex. `format="mvt"`). Each draws one or more source `layer`s, in the order declared. Pick features with `filter`, and style them with `fill`, `stroke`, and `class` like other marks. Stroke widths stay constant in pixels as the map zooms, and `strokeGapWidth` leaves a gap down a line's middle (ex. a tunnel's casing). Lines end rounded, so a road's pieces meet without notches; `strokeLinecap="butt"` ends them flat.

`GeoTile`'s `children` snippet provides the map's `zoom`, to style by it (ex. `strokeWidth={zoom > 13 ? 3 : 1.5}`).

## Usage

:example{ name="basic" }

## Turning layers on and off

Wrap a `GeoTileLayer` or [GeoTileLabels](/docs/components/GeoTileLabels) in an `{#if}` to turn it on and off. The tiles already loaded are drawn again without being fetched, each layer keeps its place in the order, and names move into the room others leave.

:example{ name="toggle" }

## Tooltips

`tooltip` shows the chart's tooltip for the topmost feature under the pointer, with the feature (`layer`, `type`, `properties`) as its data. `onclick` receives the clicked feature. Here, a second `GeoTileLayer` highlights the hovered park or street by name.

:example{ name="tooltip" }

## 3D buildings

In a [`WebGL`](/docs/components/WebGL) layer, `z` extrudes a layer's areas, like [`GeoPath`](/docs/components/GeoPath)'s `z`: a property (ex. `z="render_height"`, building heights in meters) or function through the chart's `z` scale. They're lit and cast shadows from a [`Light`](/docs/components/Light). Set the chart's `zDomain` in meters and `zRange` to the map's scale so buildings are proportional. Extrusion works on flat maps only (not over `elevation` terrain or the `globe`, yet).

:example{ name="buildings-3d" }
