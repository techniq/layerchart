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

Use `GeoTileLayer` inside a `GeoTile` with a vector `format` (ex. `format="mvt"`). Each one draws a source layer of the tiles (or several, or all of them) in the order declared. Pick features with `filter`, and style them with `fill`, `stroke`, and `class` as with other marks. `fill` colors areas, and `stroke` colors lines and area outlines. Stroke widths are in pixels at any zoom.

In a [`WebGL`](/docs/components/WebGL) layer, from [`@layerchart/webgl`](/docs/guides/webgl), the layers draw onto each tile's image, so they follow terrain and the globe as image tiles do.

The `GeoTile`'s `children` snippet gives the map's `zoom`, to style by it (ex. `strokeWidth={zoom > 13 ? 3 : 1.5}`) or to show a layer only at some zooms.

## Usage

:example{ name="basic" }

## Tooltips

`tooltip` shows the chart's tooltip for the feature under the pointer: an area it's in, or a line within a few pixels, the one drawn on top where several are. Its data is the vector tile feature (its `layer`, `type`, and `properties`). `onclick` is called with the feature clicked. Here, another `GeoTileLayer` highlights the hovered park or street (matched by name, as a feature crossing tiles is a piece in each). In a `WebGL` layer, the pointer picks features from the tiles it hits too.

:example{ name="tooltip" }

## 3D buildings

In a [`WebGL`](/docs/components/WebGL) layer, `z` stands a layer's areas up as tall as it says, as [`GeoPath`](/docs/components/GeoPath)'s `z` extrudes shapes: a property key (ex. `z="render_height"`, OpenMapTiles' building heights in meters) or function of the feature through the chart's `z` scale, or a number of pixels. They're lit, cast and take shadows from a [`Light`](/docs/components/Light), and are seen from the side as the camera turns, while the layers without `z` stay on the tiles beneath. Give the chart a `zDomain` in meters and a `zRange` at the map's scale, so towers stand as tall as they are wide. Areas stand from the ground up on flat maps (not over `elevation` terrain or on a `globe`, yet).

:example{ name="buildings-3d" }
