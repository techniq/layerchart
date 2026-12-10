<!--
  @component
  A `GeoTile`'s vector tiles: loads those covering the view (dropping any no longer wanted), finds
  a loaded tile to stand in for each still loading, and draws them with its children (or a
  default look).  Imported by `GeoTile` only when drawing vector tiles.
-->
<script lang="ts">
  import { onDestroy, type Snippet } from 'svelte';

  import { getChartContext } from '$lib/contexts/chart.js';
  import {
    decodeMvt,
    getCachedVectorTile,
    loadVectorTile,
    setCachedVectorTile,
    type VectorTileDecode,
  } from '$lib/utils/vectorTile.js';
  import GeoTileLayer from '../GeoTileLayer/GeoTileLayer.svelte';
  import GeoTileLabels from '../GeoTileLabels/GeoTileLabels.svelte';
  import Rect from '../../Rect/Rect.svelte';
  import { setGeoTileContext, type GeoTileDraw } from './GeoTileContext.js';
  import { LabelCollisions } from '$lib/utils/labelCollisions.svelte.js';
  import { getGeoContext } from '$lib/contexts/geo.js';
  import type { LoadedMapStyle } from '$lib/utils/mapStyle.js';

  let {
    tiles,
    url,
    format,
    zoom,
    background: backgroundProp,
    styled,
    children,
  }: {
    /** As `d3-tile` lays them out: `[x, y, z]`s, their `translate` and `scale` */
    tiles: [number, number, number][] & { translate: [number, number]; scale: number };
    url: (x: number, y: number, z: number) => string;
    format: 'mvt' | VectorTileDecode;
    zoom: number;
    background?: string;
    /** A style to draw the tiles with, loaded */
    styled?: LoadedMapStyle;
    children?: Snippet<[{ tiles: any[]; zoom: number }]>;
  } = $props();

  const ctx = getChartContext();
  const geo = getGeoContext();

  /** What reads a style, loaded with it (only by charts drawing one) */
  let reader = $state.raw<typeof import('$lib/utils/mapStyle.js')>();
  $effect(() => {
    if (styled && !reader) import('$lib/utils/mapStyle.js').then((m) => (reader = m));
  });
  /** The style's zoom: as its 512 pixel tiles are, whatever size these are drawn */
  const styleZoom = $derived(
    geo.projection ? Math.log2((geo.projection.scale() * 2 * Math.PI) / 512) : 0
  );
  /** Its icons, once loaded (names are drawn without them till then) */
  let sprite = $state.raw<import('$lib/utils/mapStyle.js').MapStyleSprite | null>(null);
  $effect(() => {
    const from = styled;
    sprite = null;
    from?.sprite.then((loaded) => {
      if (styled === from) sprite = loaded;
    });
  });
  /** Its layers, as drawn at the zoom */
  const styleLayers = $derived(
    styled && reader ? reader.styleLayers(styled.style, styled.source, styleZoom, sprite) : []
  );
  const background = $derived(
    backgroundProp ??
      (styled && reader ? reader.styleBackground(styled.style, styleZoom) : undefined)
  );

  const decode = $derived(typeof format === 'function' ? format : decodeMvt);

  /** Bumped as tiles arrive */
  let version = $state(0);
  /** Tiles loading, by URL */
  const pending = new Map<string, AbortController>();

  $effect(() => {
    const wanted = new Set<string>();
    for (const [x, y, z] of tiles) {
      const key = url(x, y, z);
      wanted.add(key);
      if (pending.has(key) || getCachedVectorTile(key)) continue;
      const controller = new AbortController();
      pending.set(key, controller);
      loadVectorTile(key, [x, y, z], decode, { signal: controller.signal })
        .then((data) => {
          setCachedVectorTile(key, data);
          version++;
        })
        .catch((e) => {
          if (e?.name !== 'AbortError') console.warn(e);
        })
        .finally(() => {
          if (pending.get(key) === controller) pending.delete(key);
        });
    }
    // Panned or zoomed away before they arrived
    for (const [key, controller] of pending) {
      if (!wanted.has(key)) {
        controller.abort();
        pending.delete(key);
      }
    }
  });

  onDestroy(() => {
    for (const controller of pending.values()) controller.abort();
    pending.clear();
  });

  /** Layers placing labels (OpenMapTiles' `*_name`, Shortbread's `*_labels`), not drawn by default */
  const labelLayer = /(_name|label)s?$/;
  /** Places' and streets' names: OpenMapTiles' layers, and Shortbread's */
  const labelLayers = ['place', 'transportation_name', 'place_labels', 'street_labels'];
  /** Water's layers: OpenMapTiles' (and Mapbox's) `water`, Shortbread's `ocean` and `water_polygons` */
  const waterLayers = ['water', 'ocean', 'water_polygons'];

  /** How many zooms up to look for a loaded tile to stand in for one loading */
  const ancestorDepth = 6;

  /** A tile's square in the chart's pixels: rounded to whole ones, so neighbors share an edge exactly */
  const boxOf = $derived.by(() => {
    const [tx, ty] = tiles.translate;
    const k = tiles.scale;
    const left = ctx.padding.left;
    const top = ctx.padding.top;
    const px = (column: number) => Math.round((column + tx) * k - left);
    const py = (row: number) => Math.round((row + ty) * k - top);
    return (x0: number, y0: number, size: number) => {
      const x = px(x0);
      const y = py(y0);
      return { x, y, width: px(x0 + size) - x, height: py(y0 + size) - y };
    };
  });

  /** How many zooms down to look for loaded tiles to stand in for one loading (zoomed out) */
  const descendantDepth = 3;

  const draws = $derived.by(() => {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    version;

    const result: GeoTileDraw[] = [];

    /**
     * Draws the loaded tiles within `[x, y, z]` (it, else its descendants `depth` zooms down), and
     * gathers the parts none cover into `bare`
     */
    const cover = (
      x: number,
      y: number,
      z: number,
      depth: number,
      bare: [number, number, number][]
    ): boolean => {
      const key = url(x, y, z);
      const data = getCachedVectorTile(key);
      if (data) {
        // Its square, in the map's tiles
        const n = 2 ** (z - tiles[0][2]);
        result.push({
          key,
          tile: [x, y, z],
          data,
          box: boxOf(x / n, y / n, 1 / n),
          view: [0, 0, 1],
        });
        return true;
      }
      if (!depth) {
        bare.push([x, y, z]);
        return false;
      }
      const drawn = result.length;
      const bareFrom = bare.length;
      let any = false;
      for (const [dx, dy] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ]) {
        any = cover(x * 2 + dx, y * 2 + dy, z + 1, depth - 1, bare) || any;
      }
      // None loaded within it: bare as a whole (one piece of an ancestor, not many)
      if (!any) {
        result.length = drawn;
        bare.length = bareFrom;
        bare.push([x, y, z]);
      }
      return any;
    };

    for (const [x, y, z] of tiles) {
      // It, else (zoomed out) those it holds that are loaded, however many
      const bare: [number, number, number][] = [];
      if (getCachedVectorTile(url(x, y, z))) cover(x, y, z, 0, bare);
      else cover(x, y, z, descendantDepth, bare);
      if (!bare.length) continue;

      // Where none are (zoomed in), the part of a loaded ancestor each bare piece lies in
      for (let d = 1; d <= Math.min(ancestorDepth, z); d++) {
        const ax = Math.floor(x / 2 ** d);
        const ay = Math.floor(y / 2 ** d);
        const ancestorKey = url(ax, ay, z - d);
        const ancestor = getCachedVectorTile(ancestorKey);
        if (!ancestor) continue;
        for (const [bx, by, bz] of bare) {
          const n = 2 ** (bz - (z - d));
          const view: GeoTileDraw['view'] = [(bx - ax * n) / n, (by - ay * n) / n, 1 / n];
          const k = 2 ** (bz - z);
          result.push({
            key: `${ancestorKey}#${view.join(',')}`,
            tile: [ax, ay, z - d],
            data: ancestor,
            box: boxOf(bx / k, by / k, 1 / k),
            view,
          });
        }
        break;
      }
    }
    return result;
  });

  setGeoTileContext({
    get draws() {
      return draws;
    },
    get zoom() {
      return zoom;
    },
    collisions: new LabelCollisions({ zoom: () => zoom }),
  });
</script>

{#if background}
  <!-- Every tile's, loaded or not -->
  {#each tiles as [x, y, z] (`${z}/${x}/${y}`)}
    {@const box = boxOf(x, y, 1)}
    <Rect
      x={box.x}
      y={box.y}
      width={box.width}
      height={box.height}
      fill={background}
      class="lc-geo-tile-background"
    />
  {/each}
{/if}
{#each styleLayers as styleLayer (styleLayer.id)}
  {@const { props } = styleLayer}
  <!-- (Those off at the zoom kept in their place, drawing nothing, so their order holds) -->
  {@const layer = styleLayer.drawn ? props.layer : []}
  {#if styleLayer.kind === 'labels'}
    <GeoTileLabels {...props} {layer} />
  {:else if styleLayer.kind === 'extrusion'}
    <!-- Areas stood up, as seen from above: their tops -->
    <GeoTileLayer
      {layer}
      filter={styleLayer.props.filter}
      fill={styleLayer.props.fill}
      fillOpacity={styleLayer.props.opacity}
      stroke="none"
    />
  {:else}
    <GeoTileLayer {...props} {layer} />
  {/if}
{/each}
{#if children}
  {@render children({ tiles, zoom })}
{:else if !styled}
  <!-- A look for any tiles: every layer's areas, then water over them, then every line (but those
  only placing labels, ex. `transportation_name`, repeating roads) -->
  <GeoTileLayer filter={(f) => f.type === 'Polygon' && !waterLayers.includes(f.layer)} />
  <GeoTileLayer
    layer={waterLayers}
    filter={(f) => f.type === 'Polygon'}
    class="lc-geo-tile-water"
  />
  <GeoTileLayer filter={(f) => f.type === 'LineString' && !labelLayer.test(f.layer)} />
  <!-- Places' and streets' names over all -->
  <GeoTileLabels layer={labelLayers} />
{/if}

<style>
  @layer base {
    :global(:where(.lc-geo-tile-water)) {
      --fill-color: color-mix(in oklab, var(--color-info, rgb(59 130 246)) 35%, transparent);
    }
  }
</style>
