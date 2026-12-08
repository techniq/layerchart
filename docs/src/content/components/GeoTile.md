---
description: Geographic component which renders map tiles in a grid supporting efficient zooming and panning for larger scale maps.
category: geo
layers: [svg, canvas]
related: [GeoTileLayer, GeoTileLabels]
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

## Vector tiles

With `format="mvt"`, `GeoTile` draws Mapbox Vector Tiles: a default look without children, or [GeoTileLayer](/docs/components/GeoTileLayer)s styling each source layer. Paths stay sharp at any zoom, and past the service's deepest zoom (`maxZoom`, or its TileJSON's `maxzoom` when `url` is a TileJSON URL) its deepest tiles are enlarged. Vector tile services usually expect `tileSize={512}`. In a `WebGL` layer, they drape over terrain too (see [Vector tiles over terrain](#vector-tiles-over-terrain)).

:example{ name="vector" }

Services name their source layers by a schema (ex. [OpenMapTiles](https://openmaptiles.org/schema/)' `water` and `transportation`, or [Shortbread](https://shortbread-tiles.org/schema/)'s `ocean`, `water_polygons`, and `streets`), so `GeoTileLayer`s name the layers of the service they draw. The default look draws any of them: every area, water over them (in either schema), then every line, and places' and streets' names over all (see [GeoTileLabels](/docs/components/GeoTileLabels)). Most services ask to be credited on the map, as their attribution (or their TileJSON's `attribution`) says.

`background` fills each tile beneath its layers (ex. `background="var(--color-surface-100)"`), where the chart would otherwise show through.

### Map styles

`style` draws the tiles as a [MapLibre style](https://maplibre.org/maplibre-style-spec/) does: given its URL (or the style itself), `GeoTile` reads its vector source's tiles (`url` not needed) and draws its layers in order, in its colors: areas (`fill`), lines (`line`, dashed or not), and names (`symbol` layers' text, as [GeoTileLabels](/docs/components/GeoTileLabels)), with their expressions and filters, and its `background`. With a style, `format` is `"mvt"` and `tileSize` 512 unless given. Icons, patterns, fonts, and raster or hillshade layers aren't drawn. Children draw over the style's layers.

:example{ name="style" }

### PMTiles and other sources

A [PMTiles](https://docs.protomaps.com/pmtiles/) archive is a single file holding a whole tileset, read a tile at a time with HTTP range requests. `load` reads each tile's bytes yourself, in place of fetching `url`: here with the [`pmtiles`](https://www.npmjs.com/package/pmtiles) library, straight from the archive (give `maxZoom` too, as there's no TileJSON to state it; the archive's header has it). `load` works the same for image tiles, or any other source of tiles' bytes (ex. an IndexedDB cache for offline maps).

```svelte
<script>
	import { PMTiles } from 'pmtiles';

	const archive = new PMTiles('https://example.com/my-tiles.pmtiles');
	const load = (x, y, z, { signal }) => archive.getZxy(z, x, y, signal).then((tile) => tile?.data);
</script>

<GeoTile {load} format="mvt" tileSize={512} maxZoom={15} />
```

Or serve the archive as Z/X/Y tiles: [Protomaps' Cloudflare Worker](https://docs.protomaps.com/deploy/cloudflare) or [AWS Lambda](https://docs.protomaps.com/deploy/aws) decode it at the edge, cache the tiles there, and keep the archive in a private bucket. Each serves the tiles at `/{name}/{z}/{x}/{y}.mvt` (or `.png` for raster archives), and their TileJSON at `/{name}.json`, which `url` takes as is:

```svelte
<GeoTile url="https://tiles.example.com/my-tiles.json" format="mvt" tileSize={512} />
```

As Protomaps notes, a Z/X/Y API works with more map clients, can respond faster, and caches at the edge, so it suits production. While developing, `pmtiles serve` (from the [`pmtiles` CLI](https://docs.protomaps.com/pmtiles/cli)) serves a local archive the same way (`http://localhost:8080/{name}/{z}/{x}/{y}.mvt`, its TileJSON with `--public-url`, and `--cors` to allow your dev server's origin).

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

### Vector tiles over terrain

Vector tiles (`format="mvt"`) are drawn onto each tile's image, so they drape over `elevation` terrain (and wrap the `globe`) as image tiles do, styled by [GeoTileLayer](/docs/components/GeoTileLayer)s. (On a flat Web Mercator map, with no areas standing up, `WebGL` draws their lines over the images as lines instead, so they keep their width on screen as the map zooms, as `Svg` and `Canvas` draw them.) Up close, tiles past the service's `maxZoom` are drawn again from its deepest tiles' data rather than enlarged, so roads and shorelines stay sharp. Over terrain, `background` defaults to `var(--color-surface-100)`, so the ground is solid where no layer draws. To stand buildings up from the tiles instead, see [3D buildings](/docs/components/GeoTileLayer#3d-buildings).

:example{ name="vector-terrain-3d" }

### Map styles in 3D

A `style` draws in a `WebGL` layer too: its areas and lines onto each tile's image (at that tile's zoom, so distant tiles show what the style shows zoomed out), and its names as [GeoTileLabels](/docs/components/GeoTileLabels). In a 3D `view` of a flat map, its `fill-extrusion` layers stand up (as a [GeoTileLayer](/docs/components/GeoTileLayer#3d-buildings)'s `z` does), their meters through the chart's `z` scale; elsewhere their tops are drawn onto the tiles.

:example{ name="style-3d" }

### Detail that follows the camera

In a 3D view, tiles are picked for the camera: each is loaded at the depth that makes it about `tileSize` pixels across on screen, so tiles are sharp up close and coarse in the distance. While sharper tiles load, the coarser ones already loaded stand in, so moving the camera never opens a hole. This also works on the `globe`.

:example{ name="globe-3d" }
