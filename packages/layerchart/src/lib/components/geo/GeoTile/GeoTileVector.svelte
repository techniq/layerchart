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
  import { SiblingOrder } from '$lib/utils/siblingOrder.svelte.js';
  import { getGeoContext } from '$lib/contexts/geo.js';
  import { geoTileLook } from './GeoTileLook.js';
  import GeoPath from '../GeoPath/GeoPath.svelte';
  import type { MapWarp } from '$lib/utils/mapWarp.js';
  import type { GeoTileStyle } from './GeoTileStyle.svelte.js';
  import { loadError, type TileProgress } from '$lib/utils/tileIdle.svelte.js';

  let {
    tiles,
    turn,
    warp,
    url,
    format,
    zoom,
    background: backgroundProp,
    style,
    progress = $bindable(),
    children,
  }: {
    /** As `d3-tile` lays them out: `[x, y, z]`s, their `translate` and `scale` */
    tiles: [number, number, number][] & { translate: [number, number]; scale: number };
    /** How far around the world the map's center is from longitude 0, as a share of it */
    turn: number;
    /** What bends them to a projection other than Web Mercator */
    warp: MapWarp | null;
    url: (x: number, y: number, z: number) => string;
    format: 'mvt' | VectorTileDecode;
    zoom: number;
    background?: string;
    /** Its style (or none) */
    style: GeoTileStyle;
    /** Whether its tiles and labels are drawn yet, for `onIdle` */
    progress?: TileProgress;
    children?: Snippet<[{ tiles: any[]; zoom: number }]>;
  } = $props();

  const ctx = getChartContext();
  const geo = getGeoContext();

  /** The style's zoom: as its 512 pixel tiles are, whatever size these are drawn */
  const styleZoom = $derived(
    geo.projection ? Math.log2((geo.projection.scale() * 2 * Math.PI) / 512) : 0
  );
  /** Its layers, as drawn at the zoom */
  const styleLayers = $derived(style.current?.layers(styleZoom, style.sprite) ?? []);
  const background = $derived(backgroundProp ?? style.current?.background(styleZoom));

  const decode = $derived(typeof format === 'function' ? format : decodeMvt);

  /** Bumped as tiles arrive */
  let version = $state(0);
  /** Tiles loading, by URL */
  const pending = new Map<string, AbortController>();
  /** Those wanted that couldn't be loaded, and why */
  const failed = new Map<string, Error>();

  $effect(() => {
    const wanted = new Set<string>();
    for (const [x, y, z] of tiles) {
      const key = url(x, y, z);
      wanted.add(key);
      if (pending.has(key) || getCachedVectorTile(key)) continue;
      const controller = new AbortController();
      pending.set(key, controller);
      failed.delete(key);
      loadVectorTile(key, [x, y, z], decode, { signal: controller.signal })
        .then((data) => {
          setCachedVectorTile(key, data);
          version++;
        })
        .catch((e) => {
          if (e?.name === 'AbortError') return;
          console.warn(e);
          failed.set(key, loadError(e, `tile ${key}`));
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
    for (const key of failed.keys()) if (!wanted.has(key)) failed.delete(key);
  });

  onDestroy(() => {
    for (const controller of pending.values()) controller.abort();
    pending.clear();
  });

  /** How many zooms up to look for a loaded tile to stand in for one loading */
  const ancestorDepth = 6;

  /** A tile's square in the chart's pixels: rounded to whole ones, so neighbors share an edge exactly */
  const boxOf = $derived.by(() => {
    if (warp) return () => ({ x: 0, y: 0, width: 0, height: 0 });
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

  /** The part of a square across that's on the map, whose edges can cut through a tile */
  const shownOf = $derived.by(() => {
    if (!turn) return ({ x, width }: GeoTileDraw['box']) => ({ x, width });
    const from = Math.round(world.x + turn * world.size);
    const to = Math.round(world.x + (1 + turn) * world.size);
    return (box: GeoTileDraw['box']) => {
      const x = Math.max(box.x, from);
      return { x, width: Math.max(0, Math.min(box.x + box.width, to) - x) };
    };
  });

  /** How many zooms down to look for loaded tiles to stand in for one loading (zoomed out) */
  const descendantDepth = 3;

  const draws = $derived.by(() => {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    version;

    const result: GeoTileDraw[] = [];
    // (A tile the map's edge cuts through is drawn at both ends of it)
    const keyOf = (x: number, y: number, z: number) => {
      const around = Math.floor(x / 2 ** z);
      return around ? `${url(x, y, z)}@${around}` : url(x, y, z);
    };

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
      const data = getCachedVectorTile(url(x, y, z));
      if (data) {
        // Its square, in the map's tiles
        const n = 2 ** (z - tiles[0][2]);
        const box = boxOf(x / n, y / n, 1 / n);
        result.push({
          key: keyOf(x, y, z),
          tile: [x, y, z],
          data,
          box,
          shown: shownOf(box),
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
        const ancestorKey = keyOf(ax, ay, z - d);
        const ancestor = getCachedVectorTile(url(ax, ay, z - d));
        if (!ancestor) continue;
        for (const [bx, by, bz] of bare) {
          const n = 2 ** (bz - (z - d));
          const view: GeoTileDraw['view'] = [(bx - ax * n) / n, (by - ay * n) / n, 1 / n];
          const k = 2 ** (bz - z);
          const box = boxOf(bx / k, by / k, 1 / k);
          result.push({
            key: `${ancestorKey}#${view.join(',')}`,
            tile: [ax, ay, z - d],
            data: ancestor,
            box,
            shown: shownOf(box),
            view,
          });
        }
        break;
      }
    }
    return turn ? result.filter(({ shown }) => shown.width) : result;
  });

  const world = $derived.by(() => {
    const size = (geo.projection?.scale() ?? 0) * 2 * Math.PI;
    const [x, y] = geo.projection?.([0, 0]) ?? [0, 0];
    return { x: x - size / 2, y: y - size / 2, size };
  });

  const collisions = new LabelCollisions({ zoom: () => zoom });
  const waits = new Set<() => boolean>();
  progress = {
    get busy() {
      return pending.size > 0 || collisions.busy || [...waits].some((waiting) => waiting());
    },
    get errors() {
      return [...failed.values()];
    },
  };

  setGeoTileContext({
    get draws() {
      return draws;
    },
    get world() {
      return world;
    },
    get zoom() {
      return zoom;
    },
    get turn() {
      return turn;
    },
    get warp() {
      return warp;
    },
    collisions,
    waits,
    order: new SiblingOrder(),
  });
</script>

{#if background && warp}
  <GeoPath
    geojson={{ type: 'Sphere' }}
    fill={background}
    stroke="none"
    class="lc-geo-tile-background"
  />
{:else if background}
  <!-- Every tile's, loaded or not -->
  {#each tiles as [x, y, z] (`${z}/${x}/${y}`)}
    {@const box = boxOf(x, y, 1)}
    {@const shown = shownOf(box)}
    <Rect
      x={shown.x}
      y={box.y}
      width={shown.width}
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
{:else if !style.current}
  <!-- A look for any tiles -->
  <GeoTileLayer {...geoTileLook.areas} />
  <GeoTileLayer {...geoTileLook.water} class="lc-geo-tile-water" />
  <GeoTileLayer {...geoTileLook.lines} />
  <GeoTileLabels {...geoTileLook.labels} />
{/if}

<style>
  @layer base {
    :global(:where(.lc-geo-tile-water)) {
      --fill-color: color-mix(in oklab, var(--color-info, rgb(59 130 246)) 35%, transparent);
    }
  }
</style>
