---
title: Geo (Maps & Projections)
category: state
---

LayerChart provides a geographic system for rendering maps, globes, and spatial data. The `GeoState` manages a d3 projection and fits it to the chart dimensions, a `GeoContext` makes the projection available to descendant components, and a set of geo primitives (`GeoPath`, `GeoTile`, `GeoCircle`, `GeoSpline`) render geographic features using that projection.

## Quick start

Add `geo` to any `Chart` to enable geographic rendering:

```svelte
<script lang="ts">
	import { Chart, Layer } from 'layerchart';
	import { GeoPath } from 'layerchart/geo';
	import { geoAlbersUsa } from 'd3-geo';
	import { feature } from 'topojson-client';
</script>

<Chart geo={{ projection: geoAlbersUsa, domain: geojson }}>
	<Layer>
		{#each geojson.features as feature}
			<GeoPath geojson={feature} class="fill-surface-content/10 stroke-surface-content" />
		{/each}
	</Layer>
</Chart>
```

The `geo` prop creates a `GeoState` internally, configures the projection, fits it to the chart dimensions, and provides it via context to all geo components.

:example{ component="GeoPath" name="us-country-map" }

## Projections

The `projection` prop accepts an uncalled [d3 projection](https://d3js.org/d3-geo/projection). LayerChart calls it internally and configures scale, translate, rotation, and clipping based on the other geo props and the chart dimensions.

```svelte
<Chart geo={{ projection: geoMercator, domain: countries }}>
```

### Common projections

| Projection         | Type     | Use case                            |
| ------------------ | -------- | ----------------------------------- |
| `geoAlbersUsa`     | Flat map | US-focused maps (includes AK/HI)    |
| `geoMercator`      | Flat map | Web maps, tile layers               |
| `geoEqualEarth`    | Flat map | World maps with equal-area accuracy |
| `geoOrthographic`  | Globe    | Interactive globes                  |
| `geoNaturalEarth1` | Flat map | World maps with natural appearance  |

Globe projections (those with a default `clipAngle`, like `geoOrthographic`) are auto-detected for transform mode selection — see the [Transform guide](/docs/guides/transform#projection-mode) for details.

### Projection playground

Explore all available projections and their parameters interactively:

:example{ component="GeoProjection" name="projection-playground" }

## Fitting to data

`domain` is the part of the world to show, as `xDomain` is the part of the data. The projection is scaled and translated to fit it within the chart. Pass GeoJSON to show all of it:

```svelte
<Chart geo={{ projection: geoAlbersUsa, domain: states }}>
```

Or an area, by its corners (`[[west, south], [east, north]]`) or around a point (with a `radius` in degrees, about 111 km each):

```svelte
<!-- The contiguous United States -->
<Chart geo={{ projection: geoMercator, domain: [[-124.8, 24.5], [-66.9, 49.4]] }}>

<!-- San Francisco -->
<Chart geo={{ projection: geoMercator, domain: { center: [-122.44, 37.76], radius: 0.06 } }}>
```

Corners can cross the antimeridian, with `east` less than `west`. Rotate the projection to the middle of them, so the map doesn't end there:

```svelte
<!-- Kamchatka to the Americas -->
<Chart
	geo={{
		projection: () => geoMercator().rotate([130, 0]),
		domain: [[160, -5], [-55, 64]]
	}}
>
```

`transform.zoomTo()` takes the same to [zoom there](/docs/guides/transform#zoomto-for-feature-zoom). Without a `domain`, configure `scale` and `translate` yourself.

(It's unrelated to the transform's `domain` mode, which zooms a chart by its `x` and `y` domains. A map zooms with the `projection` mode.)

`fitGeojson` is the earlier name for this, and only takes GeoJSON.

<!-- ### Fixed aspect ratio

For server-side rendering or fixed-size maps, set `fixedAspectRatio` to use a constant size instead of the chart's responsive dimensions:

```svelte
<Chart geo={{ projection: geoMercator, domain: countries, fixedAspectRatio: 2 }}>
``` -->

## Rendering components

LayerChart provides dedicated geo components for common geographic elements, as well as [geo-enabled primitives](/docs/guides/primitives#geo-mode) for flexible positioning using projections.

### Primitives in geo mode

When a primitive (`Circle`, `Rect`, `Line`, `Text`, etc.) is placed inside a geo projection context, positional x/y props automatically resolve through the projection instead of chart scales. This lets you plot geographic data directly without wrapper components:

```svelte
<Chart data={cities} r="population" rRange={[2, 20]}>
	<GeoProjection projection={geoNaturalEarth1} domain={geojson}>
		<Layer>
			<GeoPath {geojson} class="fill-surface-200 stroke-surface-content/20" />
			<Circle cx="longitude" cy="latitude" r="population" class="fill-primary" />
		</Layer>
	</GeoProjection>
</Chart>
```

Props like `cx`/`cy` are projected as `[longitude, latitude]` pairs, while non-positional props (`r`, `fill`, `stroke`) continue to resolve through their chart scales. See the [Primitives guide — Geo Mode](/docs/guides/primitives#geo-mode) for full details.

### `GeoPath` — boundaries and shapes

Renders GeoJSON features as SVG `<path>` elements (or canvas paths). This is the primary component for country borders, state outlines, and any geographic shape.

```svelte
{#each geojson.features as feature}
	<GeoPath geojson={feature} class="fill-surface-content/10 stroke-surface-content" />
{/each}
```

:example{ component="GeoPath" name="choropleth" }

`GeoPath` also supports:

- **Tooltips** — set `tooltip` to wire up pointer events automatically
- **Click handlers** — `onclick` receives the event and the `geoPath` instance for computing bounds
- **Custom curves** — pass a d3 `curve` factory for non-standard path rendering
- **Geo transforms** — apply `geoTransform` for straight lines on projected maps

#### Simplified shapes

Simplifying a map (ex. with `topojson-simplify`) can squash small islands to a line or a point. They are kept as polygons with no area, and now and then one at the edge of a globe fills the rest of it. Drop them with `filterWeight` (`filter` alone keeps them), measuring with `sphericalRingArea`: by default it measures a flat map, where one squashed along the 180° line looks as wide as the world.

```ts
import { feature } from 'topojson-client';
import { filter, filterWeight, presimplify, simplify, sphericalRingArea } from 'topojson-simplify';

const simplified = simplify(presimplify(topology), minWeight);
const area = (ring) => sphericalRingArea(ring, false);
const cleaned = filter(simplified, filterWeight(simplified, 1e-9, area));
const land = feature(cleaned, cleaned.objects.land);
```

:example{ component="GeoPath" name="sketchy-globe" }

### `Circle` and `Group` — locations

Plot points with a [Circle](/docs/components/Circle), its `cx` and `cy` each row's longitude and latitude ([geo mode](#primitives-in-geo-mode)):

```svelte
<Circle data={cities} cx="longitude" cy="latitude" r={4} class="fill-primary" />
```

For custom markers, a [Group](/docs/components/Group) places its `children` at each location, given its row:

```svelte
<Group data={cities} x="longitude" y="latitude">
	{#snippet children({ data: city })}
		<Circle r={4} class="fill-primary" />
		<Text value={city.name} dy={-8} textAnchor="middle" />
	{/snippet}
</Group>
```

In an [Html](/docs/components/Html) layer, a marker can be any markup (icons, buttons, popups):

:example{ component="GeoTile" name="markers" }

[GeoPoint](/docs/components/GeoPoint) also places a point or marker by its `lat` and `long`, but is deprecated.

### `GeoTile` — map tiles

Renders raster map tiles (OpenStreetMap, etc.) that sync with the projection's scale and translate:

```svelte
<GeoTile url={(x, y, z) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`} />
```

:example{ component="GeoTile" name="basic" }

Add an [Attribution](/docs/components/Attribution) to credit the tiles' service.

Tiles are drawn for Web Mercator (`geoMercator`), and bent to any other projection, ex. around a [globe](/docs/components/GeoTile/globe).

Tiles integrate with transform for zoomable maps:

:example{ component="GeoTile" name="zoomable-seamless-layers" }

### `GeoCircle` — circular regions

Draws a circle on the globe defined by a center coordinate and radius in degrees:

```svelte
<GeoCircle center={[-122.4, 37.8]} radius={5} class="fill-primary/20 stroke-primary" />
```

:example{ component="GeoCircle" name="earthquake-globe" }

### `GeoSpline` — curved connections

Renders a smooth arc between two geographic points, useful for flight paths and connection maps:

```svelte
<GeoSpline link={{ source: [-122.4, 37.8], target: [2.3, 48.9] }} class="stroke-primary" />
```

The `loft` prop controls how high the arc rises above the surface (default `1.0`):

:example{ component="GeoSpline" name="world-map" }

## Rotation

Set initial rotation on the projection using the `rotate` prop with yaw (longitude), pitch (latitude), and roll:

```svelte
<Chart
	geo={{
		projection: geoOrthographic,
		domain: countries,
		rotate: { yaw: -100, pitch: -40, roll: 0 }
	}}
/>
```

For interactive rotation, use `transform={{ mode: 'projection' }}` — see the [Transform guide](/docs/guides/transform#projection-mode).

:example{ component="GeoPath" name="animated-globe" }

## Clipping

### `clipAngle`

Controls the angular extent of the visible hemisphere for globe projections. Set to `90` for a standard hemisphere:

```svelte
<Chart geo={{ projection: geoOrthographic, clipAngle: 90 }}>
```

### `clipExtent`

Restricts rendering to a rectangular pixel region:

```svelte
<Chart geo={{ projection: geoMercator, clipExtent: [[0, 0], [width, height]] }}>
```

Pass `true` to clip to the chart dimensions (`[[0, 0], [width, height]]`) — e.g. to trim the `Sphere` overflow under `geoMercator`. Clips at the projection level, so it also applies to the canvas renderer and leaves non-projected marks (e.g. `Labels`) untouched:

```svelte
<Chart geo={{ projection: geoMercator, domain: countries, clipExtent: true }}>
```

## Tooltips on maps

Set `tooltip` on each `GeoPath` to wire up pointer events automatically. The default tooltipContext `manual` mode is used, where each shape calls `show`/`hide` on pointer enter/leave:

```svelte
<Chart geo={{ projection: geoAlbersUsa, domain: states }}>
	<Layer>
		{#each states.features as feature}
			<GeoPath geojson={feature} tooltip />
		{/each}
	</Layer>
	<Tooltip.Root>
		{#snippet children({ data })}
			<Tooltip.Header value={data.properties.name} />
		{/snippet}
	</Tooltip.Root>
</Chart>
```

:example{ component="GeoPath" name="tooltip" }

For more on tooltip modes and configuration, see the [Tooltip guide](/docs/guides/tooltip).

## Pan & zoom on maps

Geographic pan/zoom is handled by the transform system. There are two main approaches:

### Projection mode

The projection itself is updated on every transform change, keeping geographic coordinates accurate:

```svelte
<Chart
	geo={{ projection: geoMercator, domain: states }}
	transform={{ mode: 'projection', scrollMode: 'scale' }}
/>
```

:example{ component="GeoPath" name="transform-projection" }

### Canvas mode

Applies a CSS/SVG transform to the rendered output without re-projecting. Faster but less geographically accurate at extreme zoom levels:

```svelte
<Chart
	geo={{ projection: geoAlbersUsa, domain: states }}
	transform={{ mode: 'canvas', scrollMode: 'scale' }}
/>
```

:example{ component="GeoPath" name="transform-canvas" }

### World map

The same patterns work at world scale — click a country to zoom in:

:example{ component="GeoPath" name="transform-world-projection" }

:example{ component="GeoPath" name="transform-world-canvas" }

### Globe rotation

Globe projections auto-detect rotation mode — dragging rotates the globe instead of panning:

```svelte
<Chart
	geo={{ projection: geoOrthographic, domain: countries }}
	transform={{ mode: 'projection' }}
/>
```

:example{ component="GeoPath" name="translucent-globe" }

For full details on constraints, inertia, and programmatic zoom, see the [Transform guide](/docs/guides/transform).

## Secondary projections with `GeoProjection`

The `geo` prop on `Chart` provides the primary projection context. Use the `GeoProjection` component to create a secondary projection scope for overlay effects like a translucent globe:

```svelte
<Chart geo={{ projection: geoOrthographic, domain: countries }}>
	<Layer>
		<!-- Primary projection renders country outlines -->
		{#each countries.features as feature}
			<GeoPath geojson={feature} />
		{/each}
	</Layer>

	<!-- Secondary projection with different clipAngle for back-face -->
	<GeoProjection projection={geoOrthographic} domain={countries} clipAngle={180}>
		<Layer>
			{#each countries.features as feature}
				<GeoPath geojson={feature} class="fill-surface-content/5" />
			{/each}
		</Layer>
	</GeoProjection>
</Chart>
```

:example{ component="GeoPath" name="translucent-globe" }

## Context access

### Within a snippet

```svelte
<Chart geo={{ projection: geoMercator, domain: countries }}>
	{#snippet children({ context })}
		<!-- context.geo.projection is the configured d3 projection -->
	{/snippet}
</Chart>
```

### Within a custom component

```svelte
<script lang="ts">
	import { getGeoContext } from 'layerchart';
	const geo = getGeoContext();
	// geo.projection — the d3 projection instance
	// geo.fitSizeRange — the [width, height] used for fitSize
</script>
```

### External to Chart

```svelte
<script lang="ts">
	import { type ChartState } from 'layerchart';
	let context = $state<ChartState>(null!);
	// context.geo.projection available here
</script>

<Chart bind:context geo={{ projection: geoMercator, domain: countries }}>
	<!-- ... -->
</Chart>
```

## GeoState properties

| Property       | Type               | Description                              |
| -------------- | ------------------ | ---------------------------------------- |
| `projection`   | `GeoProjection`    | The configured d3 projection instance    |
| `fitSizeRange` | `[number, number]` | The `[width, height]` used for `fitSize` |
| `chartWidth`   | `number`           | Current chart width (synced from Chart)  |
| `chartHeight`  | `number`           | Current chart height (synced from Chart) |

### Configuration props (`GeoStateProps`)

| Prop               | Type                                              | Description                                                                 |
| ------------------ | ------------------------------------------------- | --------------------------------------------------------------------------- |
| `projection`       | `() => GeoProjection`                             | D3 projection factory (pass uncalled, e.g. `geoMercator`)                   |
| `domain`           | `GeoDomain`                                       | What to fit the projection to: corners, a `center` and `radius`, or GeoJSON |
| `fitGeojson`       | `GeoPermissibleObjects`                           | GeoJSON to fit to (`domain` is used over it)                                |
| `fixedAspectRatio` | `number`                                          | Fixed aspect ratio instead of responsive chart dimensions                   |
| `clipAngle`        | `number`                                          | Angular extent of visible hemisphere (degrees)                              |
| `clipExtent`       | `[[number, number], [number, number]] \| boolean` | Rectangular pixel clipping region (`true` = chart dimensions)               |
| `rotate`           | `{ yaw, pitch, roll }`                            | Initial rotation in degrees                                                 |
| `scale`            | `number`                                          | Manual projection scale (overrides the fit scale)                           |
| `translate`        | `[number, number]`                                | Manual projection translate (overrides the fit translate)                   |
| `center`           | `[number, number]`                                | Projection center `[longitude, latitude]`                                   |
| `reflectX`         | `boolean`                                         | Mirror the projection horizontally                                          |
| `reflectY`         | `boolean`                                         | Mirror the projection vertically                                            |

## Quick reference

| Use case               | Configuration                                             | Example                                                                           |
| ---------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------- |
| US map                 | `geo={{ projection: geoAlbersUsa, domain }}`              | [us-country-map](/docs/components/GeoPath/us-country-map)                         |
| Choropleth             | `GeoPath` + color scale                                   | [choropleth](/docs/components/GeoPath/choropleth)                                 |
| World globe            | `geo={{ projection: geoOrthographic, domain }}`           | [translucent-globe](/docs/components/GeoPath/translucent-globe)                   |
| Animated globe         | `rotate` + animation                                      | [animated-globe](/docs/components/GeoPath/animated-globe)                         |
| Map with points        | `Circle` with `cx`/`cy` as longitude/latitude             | [clusters](/docs/components/GeoTile/clusters)                                     |
| Map with tiles         | `GeoTile` with tile URL                                   | [basic](/docs/components/GeoTile/basic)                                           |
| Globe with tiles       | `GeoTile` + `geoOrthographic`                             | [globe](/docs/components/GeoTile/globe)                                           |
| Zoomable tile map      | `GeoTile` + `transform={{ mode: 'projection' }}`          | [zoomable-seamless-layers](/docs/components/GeoTile/zoomable-seamless-layers)     |
| Markers over tiles     | `GeoTile` + `Group` in `<Layer type="html">`              | [markers](/docs/components/GeoTile/markers)                                       |
| Clusters over tiles    | `GeoTile` + `Cluster`                                     | [earthquakes](/docs/components/Cluster/earthquakes)                               |
| Heatmap over tiles     | `GeoTile` + `Density`                                     | [heatmap](/docs/components/GeoTile/heatmap)                                       |
| Curved connections     | `GeoSpline` with `link`                                   | [world-map](/docs/components/GeoSpline/world-map)                                 |
| Map tooltips           | `tooltipContext` + `GeoPath tooltip`                      | [tooltip](/docs/components/GeoPath/tooltip)                                       |
| Pan/zoom (projection)  | `transform={{ mode: 'projection', scrollMode: 'scale' }}` | [transform-projection](/docs/components/GeoPath/transform-projection)             |
| Pan/zoom (canvas)      | `transform={{ mode: 'canvas', scrollMode: 'scale' }}`     | [transform-canvas](/docs/components/GeoPath/transform-canvas)                     |
| World map (projection) | Projection mode + world countries                         | [transform-world-projection](/docs/components/GeoPath/transform-world-projection) |
| World map (canvas)     | Canvas mode + world countries                             | [transform-world-canvas](/docs/components/GeoPath/transform-world-canvas)         |
| Globe rotation         | `transform={{ mode: 'projection' }}` + `geoOrthographic`  | [translucent-globe](/docs/components/GeoPath/translucent-globe)                   |
| Globe with inertia     | `transform={{ mode: 'projection', inertia: true }}`       | [transform-globe-inertia](/docs/components/GeoPath/transform-globe-inertia)       |
| Bubble map             | `GeoPath` + scaled circles                                | [bubble-map](/docs/components/GeoPath/bubble-map)                                 |
| Spike map              | `GeoPath` + spike marks                                   | [spike-map](/docs/components/GeoPath/spike-map)                                   |
| Secondary projection   | `<GeoProjection>` component                               | [translucent-globe](/docs/components/GeoPath/translucent-globe)                   |
| State with counties    | Nested GeoJSON features                                   | [us-state-with-counties](/docs/components/GeoPath/us-state-with-counties)         |

## API reference

- [GeoProjection](/docs/components/GeoProjection) — projection context component (also available via `<Chart geo={...}>`, or as a secondary projection context)
- [GeoPath](/docs/components/GeoPath) — geographic shape rendering
- [GeoPoint](/docs/components/GeoPoint) — geographic point plotting (deprecated, use [Circle](/docs/components/Circle) or [Group](/docs/components/Group))
- [GeoTile](/docs/components/GeoTile) — raster map tiles
- [Attribution](/docs/components/Attribution) — credits for a map's tiles
- [GeoCircle](/docs/components/GeoCircle) — circular geographic regions
- [GeoSpline](/docs/components/GeoSpline) — curved geographic connections
