---
description: Geographic component which renders map tiles in a grid supporting efficient zooming and panning for larger scale maps.
category: geo
layers: [svg, canvas]
related: [GeoTileLayer, GeoTileLabels, Attribution, Group]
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

Tiles come from an XYZ tile service (`url`), and sharper ones load as a `projection` transform zooms the map. `zoomDelta` loads deeper tiles for a crisper map.

:example{ name="zoomable" }

## Attribution

Most services ask to be credited on the map. Add an [Attribution](/docs/components/Attribution) to the chart, which reads who from a TileJSON `url` or a `style`. For other tiles, say who with `attribution`:

```svelte
<Chart geo={{ projection: geoMercator, domain }}>
	<Layer>
		<GeoTile
			url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
			attribution={[
				{ label: '© OpenStreetMap contributors', href: 'https://www.openstreetmap.org/copyright' }
			]}
		/>
	</Layer>
	<Attribution />
</Chart>
```

## Across the Pacific

Tiles follow the projection's center. Rotate it to `180°` and the map runs on from Alaska to Russia and Japan, rather than ending there, along with every mark on it.

```svelte
<Chart geo={{ projection: () => geoMercator().rotate([180, 0]), domain }}>
```

The map ends half a world either side of its center, so rotate it to the middle of what's in view (ex. `[130, 0]` for the Americas, as the [heatmap](#heatmap) example does).

## Globes and other projections

Tile services draw their tiles for Web Mercator. On any other projection, `GeoTile` bends them to it: ex. around a `geoOrthographic` globe, or onto `geoNaturalEarth1` or `geoAlbersUsa`. Image and [vector](#vector-tiles) tiles both do, along with their names, tooltips, and clicks. Tiles are coarser towards the poles, where Web Mercator is enlarged.

:example{ name="globe" }

In a [`WebGL`](/docs/components/WebGL) layer, choose Perspective for a globe to orbit in 3D: the `globe` projection with a `perspective` view.

## Vector tiles

With `format="mvt"`, `GeoTile` draws Mapbox Vector Tiles, styled by [GeoTileLayer](/docs/components/GeoTileLayer)s (or a default look without children). They stay sharp at any zoom, including past the service's `maxZoom` (read from its TileJSON when `url` is one). Most vector services expect `tileSize={512}`.

:example{ name="vector" }

Source layer names depend on the service's schema (ex. [OpenMapTiles](https://openmaptiles.org/schema/)' `water` and `transportation`, or [Shortbread](https://shortbread-tiles.org/schema/)'s `water_polygons` and `streets`). The default look works with either.

`background` fills each tile beneath its layers (ex. `background="var(--color-surface-100)"`).

### Map styles

`style` takes a [MapLibre style](https://maplibre.org/maplibre-style-spec/) (or its URL) and draws its vector source as the style does: its `fill`, `line`, and `symbol` layers (text and sprite icons, via [GeoTileLabels](/docs/components/GeoTileLabels)), with their expressions and filters. `url`, `format`, and `tileSize` come from the style. Names use the chart's font, in the style's weight, slant, and spacing. Names beside an icon are kept clear of it, and line up on its side unless the style sets `text-justify`. Patterns, and raster or hillshade layers aren't supported. Children draw on top.

:example{ name="style" }

### PMTiles and other sources

`load` fetches each tile's bytes yourself, in place of `url`. For example, read a [PMTiles](https://docs.protomaps.com/pmtiles/) archive (a whole tileset in one file) with the [`pmtiles`](https://www.npmjs.com/package/pmtiles) library, giving `maxZoom` since there's no TileJSON. `load` works for image tiles too, or any other source (ex. an offline cache).

```svelte
<script>
	import { PMTiles } from 'pmtiles';

	const archive = new PMTiles('https://example.com/my-tiles.pmtiles');
	const load = (x, y, z, { signal }) => archive.getZxy(z, x, y, signal).then((tile) => tile?.data);
</script>

<GeoTile {load} format="mvt" tileSize={512} maxZoom={15} />
```

For production, serve the archive as Z/X/Y tiles instead, with [Protomaps' Cloudflare Worker](https://docs.protomaps.com/deploy/cloudflare) or [AWS Lambda](https://docs.protomaps.com/deploy/aws), and pass its TileJSON as `url`:

```svelte
<GeoTile url="https://tiles.example.com/my-tiles.json" format="mvt" tileSize={512} />
```

Locally, `pmtiles serve` (from the [`pmtiles` CLI](https://docs.protomaps.com/pmtiles/cli)) does the same, with `--public-url` for its TileJSON and `--cors` for your dev server.

## When it's ready

`onIdle` is called once everything in view is loaded and drawn: its tiles, and with a `style`, its names and icons. It's called again each time the view or its size changes, once it settles. Use it to swap a placeholder for the map, or to export it with [`getChartImageBlob`](/docs/utils/download#getchartimageblob).

```svelte
<script>
	let ref = $state();
	let ready = $state(false);

	async function onIdle({ errors }) {
		ready = true;
		if (!errors.length) thumbnail = await getChartImageBlob(ref);
	}
</script>

<Chart bind:ref ...>
	<Layer type="canvas">
		<GeoTile style="https://tiles.openfreemap.org/styles/positron" {onIdle} />
	</Layer>
</Chart>

{#if !ready}<Placeholder />{/if}
```

What couldn't be loaded doesn't hold it up: `errors` says why, and is empty when everything was.

## Markers

Marks draw over the tiles at their longitude and latitude, with any of the map's looks beneath them. Use tiles without names (your own [GeoTileLayer](/docs/components/GeoTileLayer)s, leaving out [GeoTileLabels](/docs/components/GeoTileLabels)) where the marks have names of their own.

### Icons and labels

[Group](/docs/components/Group) in an [Html](/docs/components/Html) layer places any markup at each row's longitude and latitude, so a marker can be a button with an icon, styled with classes and focusable. [Labels](/docs/components/Labels) names each one, above it or in the open space beside it, hiding names that would overlap until there's room.

:example{ name="markers" }

### Store locator

A list and a map kept in sync: picking a store in either flies to it ([`transform.zoomTo()`](/docs/guides/transform#zoomto-for-feature-zoom)) and opens its details above its marker, and picking it again goes back to them all.

:example{ name="store-locator" }

### Delivery tracker

A route as two [GeoPath](/docs/components/GeoPath) lines (driven, and what's left), with a marker moving along it.

:example{ name="delivery-tracker" }

### Clusters

[Cluster](/docs/components/Cluster) merges markers too near one another to tell apart, splitting them as the map zooms in.

:example{ component="Cluster" name="earthquakes" }

Or count them by area. [GeoPath](/docs/components/GeoPath)'s `children` place a count at each state's centroid. Zoomed in, they give way to the stores, drawn with a single [Circle](/docs/components/Circle) from the chart's data ([geo mode](/docs/guides/geo#primitives-in-geo-mode)).

:example{ name="clusters" }

### Heatmap

[Density](/docs/components/Density) placed between the tiles' layers and their names. Its `thresholds` are given as densities, so colors mean the same wherever the map is, and it fades into the individual points as the map zooms in.

:example{ name="heatmap" }

## WebGL

In a [`WebGL`](/docs/components/WebGL) layer, tiles can rise into terrain. See the [WebGL guide](/docs/guides/webgl) to get started.

### Terrain

`elevation` raises the tiles from an elevation tile service (ex. AWS's open terrain tiles, or Mapterhorn): its `url` (or `load`), `encoding` (`'terrarium'` or `'mapbox'`), and `maxZoom`. Heights in meters go through the chart's `z` scale.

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

Vector tiles drape over `elevation` terrain (and the `globe`) like image tiles, and stay sharp past the service's `maxZoom`. Over terrain, `background` defaults to a `style`'s background, else `var(--color-surface-100)`. Tilted, a `style`'s names are taken from tiles no deeper than the map's zoom and coarser in the distance (each style layer's `minzoom` / `maxzoom` read against its tile), drawn smaller farther off, and left out near the horizon. See also [3D buildings](/docs/components/GeoTileLayer#3d-buildings).

:example{ name="vector-terrain-3d" }

### Routes over the map

Marks draw over the tiles: ex. a ride's or run's track as a [`Spline`](/docs/components/Spline), its `x` / `y` the longitude / latitude. Over `elevation` terrain in a 3D view, a `Spline` (or `GeoPath`) without `z` is draped: drawn into the terrain's own tiles, so it follows the ground and is never hidden by it, however coarse the terrain is drawn. `Points`, `Circle`, and `Text` without `z` stand on the ground, ex. a `Circle` marking the spot hovered on an elevation profile. Given a `z`, marks are drawn at those heights (above sea level) instead. Without a `view`, the same chart is a flat map.

:example{ name="route" }

### Map styles in 3D

A `style` works in `WebGL` too. In a 3D `view` of a flat map, its `fill-extrusion` layers stand up as [3D buildings](/docs/components/GeoTileLayer#3d-buildings).

:example{ name="style-3d" }

### Detail that follows the camera

In a 3D view, nearby tiles load sharper and distant ones coarser, with coarser tiles standing in while sharper ones load. This also works on the `globe`, with image or vector tiles: zoom in on the [example above](#globes-and-other-projections) in its Perspective view.
