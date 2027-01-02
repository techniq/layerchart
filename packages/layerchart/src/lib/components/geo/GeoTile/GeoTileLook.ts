import type { VectorTileFeature } from '$lib/utils/vectorTile.js';

/** Water's layers: OpenMapTiles' (and Mapbox's) `water`, Shortbread's `ocean` and `water_polygons` */
const water = ['water', 'ocean', 'water_polygons'];
/** Layers placing labels (OpenMapTiles' `*_name`, Shortbread's `*_labels`), repeating others' lines */
const labels = /(_name|label)s?$/;

/**
 * A look for any vector tiles, without a `style` or `GeoTileLayer`s: every layer's areas, then water
 * over them, then every line, then places' and streets' names (OpenMapTiles' layers, and
 * Shortbread's).  What each `GeoTileLayer` draws, and the layers `GeoTileLabels` does.
 */
export const geoTileLook = {
  areas: {
    filter: (f: VectorTileFeature) => f.type === 'Polygon' && !water.includes(f.layer),
  },
  water: { layer: water, filter: (f: VectorTileFeature) => f.type === 'Polygon' },
  lines: { filter: (f: VectorTileFeature) => f.type === 'LineString' && !labels.test(f.layer) },
  labels: { layer: ['place', 'transportation_name', 'place_labels', 'street_labels'] },
};
