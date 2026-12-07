<script lang="ts" module>
  import type { Component } from 'svelte';
  import type { GeoTilePropsWithoutHTML } from './GeoTile.shared.svelte.js';

  export type GeoTileBaseLayerComponents = {
    Group: Component<any>;
    TileImage: Component<any>;
  };

  export type GeoTileBaseProps = GeoTilePropsWithoutHTML & GeoTileBaseLayerComponents;
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  // @ts-expect-error
  import { tile as d3Tile } from 'd3-tile';

  import { getChartContext } from '$lib/contexts/chart.js';
  import { getGeoContext } from '$lib/contexts/geo.js';
  import { getLayerContext } from '$lib/contexts/layer.js';
  import { extractLayerProps } from '$lib/utils/attributes.js';
  import {
    loadedAncestor,
    loadedTiles,
    loadTileWithAncestor,
  } from '../TileImage/TileImage.shared.svelte.js';
  import { TileSource, tileLoadUrl } from '$lib/utils/tile.svelte.js';
  import type { LoadedMapStyle } from '$lib/utils/mapStyle.js';

  let {
    Group,
    TileImage,
    url: urlProp,
    load,
    style,
    format: formatProp,
    background,
    zoomDelta = 0,
    maxZoom: maxZoomProp,
    tileSize: tileSizeProp,
    disableCache = false,
    debug = false,
    group,
    children,
  }: GeoTileBaseProps = $props();

  const ctx = getChartContext();
  const geo = getGeoContext();
  const layerCtx = getLayerContext();

  /** A style's vector tiles by default */
  const format = $derived(formatProp ?? (style ? 'mvt' : 'image'));
  const tileSize = $derived(tileSizeProp ?? (style ? 512 : 256));

  /** The style, once loaded (with what reads it: only for charts drawing one) */
  let loaded = $state.raw<{ from: GeoTileBaseProps['style'] } & LoadedMapStyle>();
  $effect(() => {
    const from = style;
    if (!from) return;
    let current = true;
    import('$lib/utils/mapStyle.js')
      .then((m) => m.loadMapStyle(from))
      .then((result) => {
        if (current) loaded = { from, ...result };
      })
      .catch((e) => console.warn(e));
    return () => {
      current = false;
    };
  });
  const styled = $derived(style && loaded?.from === style ? loaded : undefined);

  /** A tile's URL: from a template (a TileJSON's, once loaded) or as the function given */
  const source = new TileSource(() => urlProp ?? styled?.url);
  /** Or with `load`, a key for each tile it loads (keying caches as a URL does) */
  const url = $derived(load ? tileLoadUrl(load) : source.url);
  /** (`load`ed tiles are always kept: they have no URL to draw from again) */
  const noCache = $derived(disableCache && !load);
  /** As deep as the service goes: as `maxZoom` says, else its style's source or TileJSON */
  const maxZoom = $derived(maxZoomProp ?? styled?.maxZoom ?? source.maxZoom ?? Infinity);

  const center = $derived(geo.projection?.([0, 0]) ?? [0, 0]);

  /** The map's zoom: where a tile would be `tileSize` pixels across */
  const zoom = $derived(
    geo.projection ? Math.log2((geo.projection.scale() * 2 * Math.PI) / tileSize) : 0
  );

  const tiles = $derived(
    d3Tile()
      .size([ctx.containerWidth, ctx.containerHeight])
      .translate([center[0] + ctx.padding.left, center[1] + ctx.padding.top])
      .scale(geo.projection ? geo.projection.scale() * 2 * Math.PI : undefined)
      .tileSize(tileSize)
      // No deeper than the service goes: its deepest tiles, enlarged
      .zoomDelta(Math.min(zoomDelta, maxZoom - zoom))()
  );

  const translate = $derived(tiles.translate);
  const scale = $derived(tiles.scale);

  /** Bumped as tiles arrive, to draw the canvas again */
  let arrived = $state(0);
  /** Tiles asked for and not yet arrived */
  const awaiting = new Set<string>();

  function render(ctx: CanvasRenderingContext2D) {
    if (!url) return;
    for (const [x, y, z] of tiles) {
      const dx = (x + translate[0]) * scale;
      const dy = (y + translate[1]) * scale;
      if (noCache) {
        const image = new Image();
        image.onload = () => ctx.drawImage(image, dx, dy, scale, scale);
        image.src = url(x, y, z);
        continue;
      }
      const key = url(x, y, z);
      const own = loadedTiles.get(key);
      if (own) {
        ctx.drawImage(own.image, dx, dy, scale, scale);
        continue;
      }
      if (!awaiting.has(key)) {
        awaiting.add(key);
        loadTileWithAncestor(url, x, y, z)
          .then(
            () => arrived++,
            () => {}
          )
          .finally(() => awaiting.delete(key));
      }
      // While its own loads, part of its nearest ancestor already loaded, enlarged
      const standIn = loadedAncestor(url, x, y, z);
      if (standIn) {
        const { image } = standIn.tile;
        const w = image.naturalWidth;
        const h = image.naturalHeight;
        ctx.drawImage(
          image,
          standIn.u0 * w,
          standIn.v0 * h,
          standIn.size * w,
          standIn.size * h,
          dx,
          dy,
          scale,
          scale
        );
      }
    }
  }

  // Images only: a mark's children aren't drawn, and vector tiles' `GeoTileLayer`s draw themselves
  // (`GeoTile.canvas` mounts it anew as `format` switches between them)
  if (layerCtx === 'canvas' && untrack(() => format) === 'image') {
    ctx.registerComponent({
      name: 'GeoTile',
      kind: 'mark',
      canvasRender: {
        render,
        deps: () => [tiles, arrived],
      },
    });
  }
</script>

{#if format !== 'image'}
  <!-- (With a style, once it's loaded) -->
  {#if layerCtx !== 'html' && url && (!style || styled)}
    <!-- Only charts drawing vector tiles load what draws them -->
    {#await import('./GeoTileVector.svelte') then { default: GeoTileVector }}
      <GeoTileVector {tiles} {url} {format} {zoom} {background} {styled} {children} />
    {/await}
  {/if}
{:else if layerCtx === 'svg' && url}
  {#if children}
    {@render children({ tiles, zoom })}
  {:else}
    <Group
      x={-ctx.padding.left}
      y={-ctx.padding.top}
      {...extractLayerProps(group, 'lc-geo-tile-group')}
    >
      {#each tiles as [x, y, z] (url(x, y, z))}
        <TileImage
          {url}
          {x}
          {y}
          {z}
          tx={translate[0]}
          ty={translate[1]}
          {scale}
          disableCache={noCache}
          {debug}
        />
      {/each}
    </Group>
  {/if}
{/if}
