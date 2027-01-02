---
description: Labels a GeoTile's vector tile points (ex. places, peaks) and lines (ex. streets), leaving out those that would overlap.
category: geo
layers: [svg, canvas]
related: [GeoTile, GeoTileLayer]
components:
  - { name: GeoTileLabels }
  - { name: webgl/GeoTileLabels, label: GeoTileLabels (WebGL) }
---

:::tip
See the [Geo guide](/docs/guides/geo) for a full walkthrough of projections, fitting, rendering components, tooltips, and pan/zoom on maps.
:::

Place `GeoTileLabels` inside a vector `GeoTile` (ex. `format="mvt"`), after its [`GeoTileLayer`](/docs/components/GeoTileLayer)s. It labels the features of the source `layer` with their `name` (or `value`): points are labeled at the point, lines along the line (ex. street names), repeated along long ones.

Labels keep their size as the map zooms. A label that would overlap one already placed is left out, and labels fade in and out as the map moves. Without children, `GeoTile` labels places and streets.

A point's name wraps to `width` pixels (10 times the text size by default), and a line's repeats every `spacing` pixels (250). Style the text with `class`, or with inline CSS as `style` (ex. `font-style: italic`).

## Usage

:example{ name="basic" }

## Priority

Where labels would overlap, the higher `priority` wins (a property name, or a function of the feature). By default, points come first (a lower `rank`, else a larger `population`), then streets, major roads first.

Labels also avoid those of other `GeoTileLabels` in the same `GeoTile`, and later ones are placed first, so declare the most important (ex. places) last. `occlude={false}` draws every label regardless, and `occlude={{ padding: 8 }}` keeps more room around each.

`occlude` also takes options for the `text` and the `icon`: `padding`, `optional` to leave one out where it doesn't fit and keep the other, or `overlap` to draw it over others anyway.

:example{ name="points-of-interest" }

## Icons

`icon` draws an image at each point: a function of the feature returning `{ href, width, height }` (or nothing). `placement` puts the text beside the point (ex. `"right"`), clear of the icon, or pass `dx` / `dy` for an exact distance from the point. Pass a list to try each side in turn (ex. `['right', 'left']`). Wrapped text lines up on the side nearest the point, or as `textAnchor` says. On a line, the icon repeats along it with the text on top (ex. a road shield). A `GeoTile` `style` draws its sprite icons this way.

:example{ name="icons" }

## WebGL

In a [`WebGL`](/docs/components/WebGL) layer, labels face the camera, sit on `elevation` terrain, and hide behind ridges or the far side of a `globe`.

:example{ component="GeoTile" name="vector-terrain-3d" }
