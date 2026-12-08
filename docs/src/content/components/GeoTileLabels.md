---
description: Labels a GeoTile's vector tile points (ex. places, peaks) and lines (ex. streets) on screen, those overlapping a more important one left out.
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

Use `GeoTileLabels` inside a `GeoTile` with a vector `format` (ex. `format="mvt"`), after its [`GeoTileLayer`](/docs/components/GeoTileLayer)s. It labels the points and lines of the source layers it names (`layer`) with their `name` (or `value`): places, peaks, and points of interest centered on their points, and streets and rivers along their lines (ex. OpenMapTiles' `transportation_name`, Shortbread's `street_labels`). A line's name lies along a stretch of it that bends little, reading left to right, at spots fixed along the line (so it stays put as the map moves), and repeats along a long one (no nearer than 250 pixels to another of the same name in a tile). Labels stay the same size as the map zooms. A label is left out where it would overlap one placed before it. As the map moves, which labels are placed is found again at most every 300 milliseconds (those shown moving along with it in between), and labels fade in and out as that changes. Labels reaching the chart's edge are cut off there, as the tiles are, until the map moves them wholly off it, and those just past it still keep others from overlapping them, so which of two is shown doesn't change as one crosses the edge. Without children, `GeoTile`'s default look labels places and streets.

## Usage

:example{ name="basic" }

## Priority

Which labels win where they'd overlap is up to `priority`, higher first: a property of the feature or a function of it. By default, points come before lines: a lower `rank` first ([OpenMapTiles](https://openmaptiles.org/schema/)' importance in its `place`, `poi`, and `mountain_peak` layers), else a larger `population` ([Shortbread](https://shortbread-tiles.org/schema/)'s `place_labels`), then streets by their road class, major roads first. Of labels with the same priority, those already shown are kept as the map moves, rather than trading places with those they overlap. Labels are kept apart from those of the other `GeoTileLabels` in the same `GeoTile` too: those declared later are placed first, as a map style's label layers on top are, so declare the most important (ex. places) last. Label several layers with one `GeoTileLabels` to weigh them by `priority` against one another, telling them apart by `fill` (a function of the feature), `value`, and `filter`. `occlude={false}` draws every label of a `GeoTileLabels`, keeping none of the others out, and `occlude={{ padding: 8 }}` keeps more room around its labels.

:example{ name="points-of-interest" }

## WebGL

In a [`WebGL`](/docs/components/WebGL) layer, from [`@layerchart/webgl`](/docs/guides/webgl), labels face the viewer at their points as the camera turns, sitting on `elevation` terrain. Those behind a ridge, or on the far side of a `globe`, are left out. A line's name follows the line as it runs on screen, letter by letter.

:example{ component="GeoTile" name="vector-terrain-3d" }
