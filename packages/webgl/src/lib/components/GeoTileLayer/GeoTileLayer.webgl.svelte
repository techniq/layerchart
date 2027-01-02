<script lang="ts" module>
  import type { GeoTileLayerProps } from './GeoTileLayer.shared.svelte.js';
</script>

<script lang="ts">
  import type { ColorProp, DataProp } from 'layerchart';
  import { siblingPosition } from 'layerchart/utils/siblingOrder.svelte';
  import type { VectorTileData, VectorTileFeature } from 'layerchart/utils/vectorTile';
  import GeoPath from '../GeoPath/GeoPath.webgl.svelte';
  import { getGeoTileLayers } from '../GeoTile/GeoTileLayers.js';
  import { vectorTileGeoJSON, type VectorTileGeoFeature } from '../../utils/vectorTileGeo.js';

  let props: GeoTileLayerProps = $props();

  // Drawn by its `GeoTile`, onto each tile's image (or, with `z`, standing up below)
  const layers = getGeoTileLayers();
  if (!layers) {
    console.warn('GeoTileLayer: draw it in a `GeoTile` with a vector `format` (ex. `"mvt"`)');
  }
  const order = layers && siblingPosition(layers.order);
  $effect(() => order && layers?.add(() => props, order));

  /** Its areas in each tile's data as GeoJSON: built once per tile, and again as what picks them changes */
  const built = $derived.by(() => {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    [props.layer, props.filter];
    return new WeakMap<VectorTileData, ReturnType<typeof vectorTileGeoJSON>>();
  });

  /** With `z`, the tiles' areas to stand up, a `GeoPath` per tile (so tiles come and go alone) */
  const pieces = $derived.by(() => {
    if (props.z == null || !layers) return [];
    const { layer, filter } = props;
    const names = layer == null ? null : Array.isArray(layer) ? layer : [layer];
    const cache = built;
    const pieces: { key: string; geojson: ReturnType<typeof vectorTileGeoJSON> }[] = [];
    for (const { key, tile, data } of layers.data) {
      let geojson = cache.get(data);
      if (!geojson) {
        geojson = { type: 'FeatureCollection', features: [] };
        for (const name of names ?? Object.keys(data)) {
          if (data[name])
            geojson.features.push(...vectorTileGeoJSON(data[name], tile, filter).features);
        }
        cache.set(data, geojson);
      }
      if (geojson.features.length) pieces.push({ key, geojson });
    }
    return pieces;
  });

  /** Its props, read from the vector tile feature each GeoJSON feature is from */
  const z = $derived.by((): DataProp<any> | undefined => {
    const z = props.z;
    if (z == null || typeof z === 'number') return z;
    return (d: VectorTileGeoFeature) =>
      typeof z === 'function' ? z(d.feature) : d.feature.properties[z];
  });
  const color = (
    prop: ColorProp<VectorTileFeature> | null | undefined
  ): ColorProp<any> | null | undefined =>
    typeof prop === 'function' ? (d: VectorTileGeoFeature) => prop(d.feature) : prop;
</script>

{#each pieces as piece (piece.key)}
  <GeoPath
    geojson={piece.geojson}
    {z}
    fill={color(props.fill) ??
      'color-mix(in oklab, var(--color-surface-content) 12%, var(--color-surface-100))'}
    stroke={color(props.stroke) ?? null}
    strokeWidth={props.strokeWidth}
    fillOpacity={props.fillOpacity}
    strokeOpacity={props.strokeOpacity}
    opacity={props.opacity}
    class={props.class}
  />
{/each}
