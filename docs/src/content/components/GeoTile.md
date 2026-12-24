---
description: Geographic component which renders map tiles in a grid supporting efficient zooming and panning for larger scale maps.
category: geo
layers: [svg, canvas]
related: []
components:
  - { name: GeoTile }
  - { name: webgl/GeoTile, label: GeoTile (WebGL) }
---

:::tip
See the [Geo guide](/docs/guides/geo) for a full walkthrough of projections, fitting, rendering components, tooltips, and pan/zoom on maps.
:::

## Usage

:example{ name="basic" }

## Zoomable

Tiles come from an XYZ tile service (`url`), picked for the chart's Web Mercator projection. A `projection` transform zooms the map, and sharper tiles load as it does. `zoomDelta` loads tiles a zoom level or more deeper for a crisper map.

:example{ name="zoomable" }

## WebGL

In a [`WebGL`](/docs/components/WebGL) layer, from [`@layerchart/webgl`](/docs/guides/webgl), tiles can rise into terrain from elevation tiles. See the [WebGL guide](/docs/guides/webgl) to get started.

### Terrain

`elevation` raises the tiles from a second tile service of elevation tiles (ex. AWS's open terrain tiles, or Mapterhorn): their `url`, `encoding` (`'terrarium'`, or Terrain-RGB as `'mapbox'`), and `maxZoom`, their meters through the chart's `z` scale. `maxZoom` and the elevation's `maxZoom` say how deep each service goes: deeper tiles show part of their ancestor, enlarged.

```svelte
<GeoTile
	url={(x, y, z) => `https://tiles.versatiles.org/tiles/satellite-raster/${z}/${x}/${y}`}
	maxZoom={12}
	elevation={{
		url: (x, y, z) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`,
		maxZoom: 15
	}}
/>
```

:example{ name="terrain-3d" }

### Detail that follows the camera

In a 3D view, tiles are picked for the camera: each is loaded at the depth that makes it about `tileSize` pixels across on screen, so tiles are sharp up close and coarse in the distance. While sharper tiles load, the coarser ones already loaded stand in, so moving the camera never opens a hole. This also works on the `globe`.

:example{ name="globe-3d" }
