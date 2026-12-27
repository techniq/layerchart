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
  import { attributionSources } from '$lib/utils/attribution.svelte.js';
  import { extractLayerProps } from '$lib/utils/attributes.js';
  import {
    loadedAncestor,
    loadedTiles,
    loadTileWithAncestor,
    tileError,
    tileLoading,
    trackUncachedTile,
  } from '../TileImage/TileImage.shared.svelte.js';
  import { placesTilesWhole, TileSource, tileLoadUrl } from '$lib/utils/tile.svelte.js';
  import type { TilePixels, WarpTile } from '$lib/utils/mapWarp.js';
  import { watchIdle, type TileProgress } from '$lib/utils/tileIdle.svelte.js';
  import { GeoTileStyle } from './GeoTileStyle.svelte.js';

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
    attribution,
    tileSize: tileSizeProp,
    disableCache = false,
    debug = false,
    group,
    children,
    onIdle,
  }: GeoTileBaseProps = $props();

  const ctx = getChartContext();
  const geo = getGeoContext();
  const layerCtx = getLayerContext();

  /** A style's vector tiles by default */
  const format = $derived(formatProp ?? (style ? 'mvt' : 'image'));
  const tileSize = $derived(tileSizeProp ?? (style ? 512 : 256));

  /** Its `style`, loaded */
  const mapStyle = new GeoTileStyle(() => style);
  const styled = $derived(mapStyle.current);

  /** A tile's URL: from a template (a TileJSON's, once loaded) or as the function given */
  const source = new TileSource(() => urlProp ?? styled?.url);
  /** Or with `load`, a key for each tile it loads (keying caches as a URL does) */
  const url = $derived(load ? tileLoadUrl(load) : source.url);
  /** (`load`ed tiles are always kept: they have no URL to draw from again) */
  const noCache = $derived(disableCache && !load);
  /** As deep as the service goes: as `maxZoom` says, else its style's source or TileJSON */
  const maxZoom = $derived(maxZoomProp ?? styled?.maxZoom ?? source.maxZoom ?? Infinity);

  // Credited by the chart's `Attribution`, if it has one
  $effect(() =>
    attributionSources(ctx).add(() => attribution ?? source.attribution ?? styled?.attribution)
  );

  const center = $derived(geo.projection?.([0, 0]) ?? [0, 0]);

  /** The map's zoom: where a tile would be `tileSize` pixels across */
  const zoom = $derived(
    geo.projection ? Math.log2((geo.projection.scale() * 2 * Math.PI) / tileSize) : 0
  );

  /** Pixels across the world */
  const world = $derived(geo.projection ? geo.projection.scale() * 2 * Math.PI : undefined);

  /**
   * How far around the world (as a share of it) the map's center is from longitude 0: none, unless
   * its projection is rotated (ex. `geoMercator().rotate([180, 0])`, centered on the Pacific)
   */
  const turn = $derived.by(() => {
    const [yaw] = geo.projection?.rotate?.() ?? [0];
    if (!yaw || !world) return 0;
    return ((geo.projection!([-yaw, 0])?.[0] ?? center[0]) - center[0]) / world;
  });

  /** On another projection than Web Mercator's, the tiles are bent to it (ex. around a globe) */
  const bent = $derived(!!geo.projection && !placesTilesWhole(geo.projection));
  /** What bends them, loaded only by charts that do */
  let warping = $state.raw<typeof import('$lib/utils/mapWarp.js')>();
  $effect(() => {
    if (bent && !warping) import('$lib/utils/mapWarp.js').then((module) => (warping = module));
  });
  const warp = $derived(
    bent && warping && geo.projection ? new warping.MapWarp(geo.projection) : null
  );
  const warpArea = $derived({
    x: -ctx.padding.left,
    y: -ctx.padding.top,
    width: ctx.containerWidth,
    height: ctx.containerHeight,
  });
  const warpOptions = $derived({
    tileSize,
    zoomDelta,
    maxZoom,
    // (A vector tile of half the world or more isn't an area of a globe to fill)
    minZoom: format === 'image' ? 0 : Math.min(2, maxZoom),
  });

  const allTiles = $derived(
    d3Tile()
      .size([ctx.containerWidth, ctx.containerHeight])
      .translate([center[0] + ctx.padding.left, center[1] + ctx.padding.top])
      .scale(world)
      // (Around past the world's edge, when the map's center isn't its middle)
      .clampX(!turn)
      .tileSize(tileSize)
      // No deeper than the service goes: its deepest tiles, enlarged
      .zoomDelta(Math.min(zoomDelta, maxZoom - zoom))()
  );
  /** Those of the one world the projection draws, half of it either side of its center */
  const tiles = $derived.by(() => {
    if (bent) return warp?.tiles(warpArea, warpOptions) ?? [];
    if (!turn) return allTiles;
    const { translate, scale } = allTiles;
    const within = allTiles.filter(([x, , z]: number[]) => {
      const from = x / 2 ** z - turn;
      return from < 1 - 1e-9 && from + 2 ** -z > 1e-9;
    });
    return Object.assign(within, { translate, scale });
  });

  const translate = $derived(tiles.translate);
  const scale = $derived(tiles.scale);

  /** Where that world is across the chart, to cut the tiles at its edges to (else they're on them) */
  const edges = $derived.by(() => {
    if (bent || !turn || !tiles.length) return null;
    const columns = 2 ** tiles[0][2];
    return { x: (turn * columns + translate[0]) * scale, width: columns * scale };
  });
  const id = $props.id();

  /** Bumped as tiles arrive, to draw the canvas again */
  let arrived = $state(0);
  /** Tiles asked for and not yet arrived */
  const awaiting = new Set<string>();

  /** Load a tile, to draw again once it's here */
  function want(x: number, y: number, z: number) {
    const key = url!(x, y, z);
    if (awaiting.has(key)) return;
    awaiting.add(key);
    loadTileWithAncestor(url!, x, y, z)
      .then(
        () => arrived++,
        () => {}
      )
      .finally(() => awaiting.delete(key));
  }

  /** The pixels of the tiles drawn last, bent */
  let pixels = new Map<HTMLImageElement, TilePixels>();
  let buffer: HTMLCanvasElement | undefined;

  /** Draw the tiles bent to the projection, each pixel from where on them it is */
  function renderBent(context: CanvasRenderingContext2D) {
    if (!warp || !url) return;
    const used = new Map<HTMLImageElement, TilePixels>();
    const read = (image: HTMLImageElement) => {
      let found = used.get(image) ?? pixels.get(image);
      if (!found) {
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const tile = canvas.getContext('2d', { willReadFrequently: true })!;
        tile.drawImage(image, 0, 0);
        found = tile.getImageData(0, 0, canvas.width, canvas.height);
      }
      used.set(image, found);
      return found;
    };
    buffer ??= document.createElement('canvas');
    // As sharp as the screen, once still
    const resolution = ctx.transform.moving ? 1 : Math.min(2, window.devicePixelRatio || 1);
    warp.drawImages(buffer, warpArea, resolution, warpOptions, ([x, y, z]) => {
      const own = loadedTiles.get(url(x, y, z));
      if (own) return { pixels: read(own.image), tile: [x, y, z] };
      want(x, y, z);
      const standIn = loadedAncestor(url, x, y, z);
      if (!standIn) return null;
      const n = Math.round(1 / standIn.size);
      const tile: WarpTile = [Math.floor(x / n), Math.floor(y / n), z - Math.log2(n)];
      return { pixels: read(standIn.tile.image), tile };
    });
    pixels = used;
    context.save();
    context.beginPath();
    warp.path({ type: 'Sphere' }, context);
    context.clip();
    context.drawImage(buffer, warpArea.x, warpArea.y, warpArea.width, warpArea.height);
    context.restore();
  }

  // Svg can't bend an image: drawn as one of them all, bent
  let bentHref = $state<string>();
  $effect(() => {
    if (layerCtx !== 'svg' || format !== 'image' || children || !warp) return;
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    [arrived, url, warpOptions];
    const { x, y, width, height } = warpArea;
    if (!width || !height) return;
    const canvas = document.createElement('canvas');
    const scale = ctx.transform.moving ? 1 : Math.min(2, window.devicePixelRatio || 1);
    canvas.width = width * scale;
    canvas.height = height * scale;
    const context = canvas.getContext('2d')!;
    context.setTransform(scale, 0, 0, scale, -x * scale, -y * scale);
    untrack(() => renderBent(context));
    bentHref = canvas.toDataURL();
  });

  function render(context: CanvasRenderingContext2D) {
    if (!url) return;
    if (bent) return renderBent(context);
    // The tiles are placed in the chart's pixels, and the canvas is already moved inside its
    // padding.  Rounded to whole pixels, so neighbors share an edge exactly (no seams between them)
    const px = (column: number) => Math.round((column + translate[0]) * scale - ctx.padding.left);
    const py = (row: number) => Math.round((row + translate[1]) * scale - ctx.padding.top);
    const cut = () => {
      if (!edges) return;
      context.beginPath();
      context.rect(edges.x - ctx.padding.left, -ctx.padding.top, edges.width, ctx.containerHeight);
      context.clip();
    };
    context.save();
    cut();
    for (const [x, y, z] of tiles) {
      const dx = px(x);
      const dy = py(y);
      const width = px(x + 1) - dx;
      const height = py(y + 1) - dy;
      if (noCache) {
        const image = new Image();
        // Drawn once it loads, after this render: through the canvas's transform as it is now
        const transform = context.getTransform();
        const key = url(x, y, z);
        trackUncachedTile(key, 'loading');
        image.onerror = () => trackUncachedTile(key, 'failed');
        image.onload = () => {
          trackUncachedTile(key, 'loaded');
          context.save();
          context.setTransform(transform);
          cut();
          context.drawImage(image, dx, dy, width, height);
          context.restore();
        };
        image.src = key;
        continue;
      }
      const key = url(x, y, z);
      const own = loadedTiles.get(key);
      if (own) {
        context.drawImage(own.image, dx, dy, width, height);
        continue;
      }
      want(x, y, z);
      // While its own loads, part of its nearest ancestor already loaded, enlarged
      const standIn = loadedAncestor(url, x, y, z);
      if (standIn) {
        const { image } = standIn.tile;
        const w = image.naturalWidth;
        const h = image.naturalHeight;
        context.drawImage(
          image,
          standIn.u0 * w,
          standIn.v0 * h,
          standIn.size * w,
          standIn.size * h,
          dx,
          dy,
          width,
          height
        );
      }
    }
    context.restore();
  }

  /** Its vector tiles', once what draws them is loaded */
  let vectorProgress = $state.raw<TileProgress>();
  watchIdle(
    () => onIdle,
    () => [tiles, zoom, url, format, style, ctx.containerWidth, ctx.containerHeight],
    {
      get busy() {
        if (!ctx.containerWidth || !ctx.containerHeight || ctx.transform.moving) return true;
        if (mapStyle.busy || source.busy || (bent && !warp)) return true;
        // (Without a `url`, there's nothing to draw, nor to wait for)
        if (!url) return false;
        if (format !== 'image') return (!style || !!styled) && (vectorProgress?.busy ?? true);
        return tiles.some(([x, y, z]: number[]) => tileLoading(url(x, y, z)));
      },
      get errors() {
        const own = !url
          ? []
          : format !== 'image'
            ? (vectorProgress?.errors ?? [])
            : tiles.flatMap(([x, y, z]: number[]) => tileError(url(x, y, z)) ?? []);
        return [...mapStyle.errors, ...source.errors, ...own];
      },
    }
  );

  // Images only: a mark's children aren't drawn, and vector tiles' `GeoTileLayer`s draw themselves
  // (`GeoTile.canvas` mounts it anew as `format` switches between them)
  if (layerCtx === 'canvas' && untrack(() => format) === 'image') {
    ctx.registerComponent({
      name: 'GeoTile',
      kind: 'mark',
      canvasRender: {
        render,
        deps: () => [tiles, url, arrived, bent && [warp, ctx.transform.moving]],
      },
    });
  }
</script>

{#if format !== 'image'}
  <!-- (With a style, once it's loaded) -->
  {#if layerCtx !== 'html' && url && (!style || styled) && (!bent || warp)}
    <!-- Only charts drawing vector tiles load what draws them -->
    {#await import('./GeoTileVector.svelte') then { default: GeoTileVector }}
      <GeoTileVector
        {tiles}
        turn={bent ? 0 : turn}
        {warp}
        {url}
        {format}
        {zoom}
        {background}
        style={mapStyle}
        bind:progress={vectorProgress}
        {children}
      />
    {/await}
  {/if}
{:else if layerCtx === 'svg' && url}
  {#if children}
    {@render children({ tiles, zoom })}
  {:else if bent}
    {#if bentHref}
      <Group {...extractLayerProps(group, 'lc-geo-tile-group')}>
        <image
          href={bentHref}
          x={warpArea.x}
          y={warpArea.y}
          width={warpArea.width}
          height={warpArea.height}
          preserveAspectRatio="none"
        />
      </Group>
    {/if}
  {:else}
    <Group
      x={-ctx.padding.left}
      y={-ctx.padding.top}
      clip-path={edges ? `url(#${id}-edges)` : undefined}
      {...extractLayerProps(group, 'lc-geo-tile-group')}
    >
      {#if edges}
        <clipPath id="{id}-edges">
          <rect x={edges.x} y={0} width={edges.width} height={ctx.containerHeight} />
        </clipPath>
      {/if}
      {#each tiles as [x, y, z] (`${x} ${url(x, y, z)}`)}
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
