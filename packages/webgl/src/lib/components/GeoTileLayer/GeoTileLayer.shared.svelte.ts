import type { DataProp } from 'layerchart';
import type { GeoTileLayerPropsWithoutHTML, VectorTileFeature } from 'layerchart/geo';

/**
 * The core `GeoTileLayer`'s props: in a `WebGL` scene, drawn onto its `GeoTile`'s tile images.
 * Then those of a `WebGL` layer's own (`z`).
 */
export type GeoTileLayerProps = GeoTileLayerPropsWithoutHTML & {
  /**
   * Stand its areas up (ex. buildings), each as tall as this says: a property key or function of
   * the feature (through the chart's `z` scale, ex. `'render_height'` meters), or a number of
   * pixels.  Lit, shadowed, and seen from the side as `GeoPath`'s extruded shapes are, rather than
   * drawn onto the tiles' images; lines aren't drawn.  On flat maps only (not over `elevation`
   * terrain or on a `globe`), from the ground up.
   */
  z?: DataProp<VectorTileFeature>;
};
