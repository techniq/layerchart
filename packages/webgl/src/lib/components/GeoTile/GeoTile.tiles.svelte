<script lang="ts" module>
  import type { GeoTileProps } from './GeoTile.shared.svelte.js';
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import { Group, LineBasicMaterial, MathUtils, Mesh, type BufferGeometry } from 'three';
  import type { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
  import { getChartContext } from 'layerchart';
  import { GeoTileStyle, geoTileLook } from 'layerchart/base';
  import { TileSource, tileLoadUrl, wrapTileColumn } from 'layerchart/utils/tile.svelte';
  import { attributionSources } from 'layerchart/utils/attribution.svelte';
  import { loadError, watchIdle } from 'layerchart/utils/tileIdle.svelte';
  import type { VectorTileFeature } from 'layerchart/utils/vectorTile';
  import type { LabelCollisions } from 'layerchart/utils/labelCollisions.svelte';
  import { SiblingOrder } from 'layerchart/utils/siblingOrder.svelte';

  import { getSceneContext, groupOpacity, type SceneLabel } from '../../contexts/scene.svelte.js';
  import { rankLayer } from '../../utils/layering.js';
  import { TurnDropped } from '../../utils/frameBudget.js';
  import {
    ancestor,
    loadTileImage,
    peekTileImage,
    sampleElevation,
    tileLatitude,
    tileLongitude,
    type Tile,
  } from '../../utils/tiles.js';
  import type { GeoTileLayerProps } from '../GeoTileLayer/GeoTileLayer.shared.svelte.js';
  import { setGeoTileLayers } from './GeoTileLayers.js';
  import { TileDrapes } from './tiles/TileDrapes.js';
  import { TileElevation } from './tiles/TileElevation.svelte.js';
  import { TileGround } from './tiles/TileGround.svelte.js';
  import { TileMap } from './tiles/TileMap.svelte.js';
  import { TileMaterials, TileTextures } from './tiles/TileMaterials.js';
  import { TilePicker } from './tiles/TilePicker.svelte.js';
  import { TileTerrain } from './tiles/TileTerrain.js';
  import type { VectorTiles } from './tiles/VectorTiles.svelte.js';
  import {
    blankEntry,
    elevationRange,
    overlaps,
    type AncestorPart,
    type Entry,
  } from './tiles/entry.js';
  import { tileGeometry, tileOutline } from './tiles/geometry.js';

  let {
    url: urlProp,
    load,
    style,
    format: formatProp,
    background: backgroundProp,
    zoomDelta = 0,
    ahead,
    tileSize: tileSizeProp,
    maxZoom: maxZoomProp,
    attribution,
    elevation: elevationProp,
    segments,
    disableCache = false,
    opacity: opacityProp = 1,
    debug = false,
    tooltip = false,
    onTilesChange,
    onIdle,
    children,
  }: Omit<GeoTileProps, 'group'> = $props();

  /** The `Group`s it's in (ex. its `group`) dim it, as an SVG `<g>`'s opacity does */
  const inGroup = groupOpacity();
  const opacity = $derived(opacityProp * inGroup());

  /** A style's vector tiles by default */
  const format = $derived(formatProp ?? (style ? 'mvt' : 'image'));
  const tileSize = $derived(tileSizeProp ?? (style ? 512 : 256));

  /** Its `style`, loaded */
  const mapStyle = new GeoTileStyle(() => style);
  const styled = $derived(mapStyle.current);

  /** A tile's image URL, from a template or as the function given (or the style's source's) */
  const source = new TileSource(() => urlProp ?? styled?.url);
  /** Until a TileJSON `url`'s document arrives, no tiles are drawn (see `tiles`) */
  const url = $derived((load ? tileLoadUrl(load) : source.url) ?? (() => ''));
  /** As deep as the image tiles go: as `maxZoom` says, else their style's source or TileJSON */
  const maxZoom = $derived(maxZoomProp ?? styled?.maxZoom ?? source.maxZoom ?? Infinity);
  /** Vector tiles, drawn onto each tile's image (see `vectorTiles`) */
  const vector = $derived(format !== 'image');

  /** Where its terrain comes from, if it has any */
  const elevation = new TileElevation(
    () => elevationProp,
    () => segments
  );

  const ctx = getChartContext();
  const scene = getSceneContext();

  // Credited by the chart's `Attribution`, if it has one: its tiles, then its terrain's
  $effect(() =>
    attributionSources(ctx).add(() => attribution ?? source.attribution ?? styled?.attribution)
  );
  $effect(() => attributionSources(ctx).add(() => elevation.attribution));

  /** Its objects, stacked with other marks' in the order they're declared */
  const layer = scene.layer();
  /** How the chart places its tiles */
  const map = new TileMap(ctx, scene);

  /** The map's zoom: where a tile would be `tileSize` pixels across (as the core `GeoTile`'s) */
  const zoom = $derived(
    ctx.geo.projection ? Math.log2((ctx.geo.projection.scale() * 2 * Math.PI) / tileSize) : 0
  );

  /** What draws its vector tiles, loaded only by charts with any */
  let vectorTiles = $state.raw<VectorTiles>();
  $effect(() => {
    if (!vector || untrack(() => vectorTiles)) return;
    let current = true;
    import('./tiles/VectorTiles.svelte.js').then(({ VectorTiles }) => {
      if (!current) return;
      vectorTiles = new VectorTiles(map, picker, {
        get url() {
          return url;
        },
        get format() {
          return format === 'image' ? 'mvt' : format;
        },
        get maxZoom() {
          return maxZoom;
        },
        get tileSize() {
          return tileSize;
        },
        get zoomDelta() {
          return zoomDelta;
        },
        get opacity() {
          return opacity;
        },
        get background() {
          return backgroundProp;
        },
        get styled() {
          return styled;
        },
        get sprite() {
          return mapStyle.sprite;
        },
        get unstyled() {
          return !!style && !styled;
        },
        get layers() {
          return layerProps.map((props) => props());
        },
        get standing() {
          return standing;
        },
        get terrain() {
          return !!elevationProp;
        },
        get tiles() {
          return tiles;
        },
        get wantsData() {
          return dataWanters > 0;
        },
        get kept() {
          return entries.size + aheadWanted.size;
        },
      });
    });
    return () => {
      current = false;
    };
  });
  $effect(() => (vector ? vectorTiles?.loadData() : undefined));
  $effect(() => vectorTiles?.followLines(entries.values()));

  /** With a vector `format`, its `GeoTileLayer` children's props, in order */
  let addedLayers = $state.raw<{ props: () => GeoTileLayerProps; order: () => number }[]>([]);
  const layerProps = $derived(
    [...addedLayers].sort((a, b) => a.order() - b.order()).map(({ props }) => props)
  );
  setGeoTileLayers({
    get layers() {
      return layerProps;
    },
    // (Not following the layers already there: a layer's effect adds it)
    add(props, order) {
      const added = { props, order };
      addedLayers = [...untrack(() => addedLayers), added];
      return () => (addedLayers = untrack(() => addedLayers).filter((l) => l !== added));
    },
    order: new SiblingOrder(),
    get data() {
      return vectorTiles?.standData ?? [];
    },
    get labelData() {
      return vectorTiles?.labelData ?? [];
    },
    get tileSize() {
      return tileSize;
    },
    get zoom() {
      return picker.styleZoom;
    },
    // (Called from an effect, which mustn't come to depend on the count)
    want() {
      untrack(() => dataWanters++);
      return () => untrack(() => dataWanters--);
    },
    ground: (longitude, latitude) => ground.height(longitude, latitude),
    hidden: (x, y, z) => ground.hidden(x, y, z),
    collisions(make) {
      if (!collisions && !makingCollisions) {
        makingCollisions = true;
        // Made outside the label asking, so it outlives it (what a component makes goes with it)
        queueMicrotask(() => (collisions = make()));
      }
      return collisions;
    },
  });
  /** No source layers (the same each time, for a style's names off at the zoom) */
  const none: string[] = [];
  /** Its labels' collisions, once one asks (see `GeoTileLayers.collisions`) */
  let collisions = $state.raw<LabelCollisions>();
  let makingCollisions = false;
  /** How many want the vector tiles' data (ex. `GeoTileLabels`), besides layers standing up */
  let dataWanters = $state(0);

  /** Whether a `GeoTileLayer` stands its areas up (by `z`), from the vector tiles' data */
  const standing = $derived(vector && layerProps.some((props) => props().z != null));

  /** Whether its tiles are lit, taking shadows (see `draw`), so the floor beneath needn't */
  const shaded = $derived(!!ctx.view && !!(elevation.url || map.sphere || standing));
  $effect(() => (shaded ? scene.coverFloor() : undefined));

  /** A tile's image's URL, or what `vectorTiles` draws it by */
  const imageUrl = $derived.by(() => {
    const drawn = vector && vectorTiles;
    return drawn
      ? (x: number, y: number, z: number) => drawn.keyOf(wrapTileColumn(x, z), y, z)
      : url;
  });
  /** As deep as tiles' images go: vector tiles' are drawn for any tile */
  const imageMaxZoom = $derived(vector ? Infinity : maxZoom);

  const peekImage = (key: string) =>
    vector ? vectorTiles?.peek(key) : (peekTileImage(key) ?? undefined);

  /** How deep the tiles go: as deep as the deepest service, else to street level */
  const deepest = $derived(
    Math.min(
      22,
      Number.isFinite(Math.max(imageMaxZoom, elevation.maxZoom))
        ? Math.max(imageMaxZoom, elevation.maxZoom)
        : 19
    )
  );

  const picker = new TilePicker(map, {
    get tileSize() {
      return tileSize;
    },
    get zoomDelta() {
      return zoomDelta;
    },
    get deepest() {
      return deepest;
    },
    get ahead() {
      return ahead ? [...scene.ahead, ...[ahead].flat()] : scene.ahead;
    },
    get landing() {
      return scene.landing;
    },
    get terrain() {
      return !!elevation.url;
    },
    rangeOf: (tile) => elevation.knownRange(tile),
  });
  /** The tiles drawn, once there's somewhere to load them from */
  const tiles = $derived(load || source.url ? picker.tiles : []);
  $effect(() => onTilesChange?.(tiles));

  /** Every tile wanted, loaded or loading, by its images' URLs */
  const entries = new Map<string, Entry>();
  const group = new Group();
  layer.add(group);

  /** Bumped as tiles load or go, for what depends on all of them (ex. the elevation's range) */
  let version = $state(0);

  const textures = new TileTextures();
  const materials = new TileMaterials();
  let outlineMaterial: LineBasicMaterial | undefined;

  /** Those with terrain, for how high the ground is */
  const ground = new TileGround(map, () => {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    version;
    return elevation.url ? entries.values() : [];
  });
  const terrain = new TileTerrain(map, entries, textures);

  /** Whether its terrain takes marks laid onto it: in a 3D view of a flat Web Mercator map */
  const draped = $derived(!!elevationProp && !!ctx.view && map.wholeTiles);
  $effect(() => {
    if (!draped) return;
    const drapes = new TileDrapes(map, entries, () => tileSize / 2 ** zoomDelta);
    const stop = scene.drapeOnto(drapes.draw);
    return () => {
      stop();
      drapes.dispose();
    };
  });

  /**
   * A tile's mesh scaled to the `z` scale (in meters), and layered by how sharp it is: where tiles
   * overlap (ex. tiles left behind under those taking their place, stand-ins, and the backdrop),
   * the sharpest shows, and tiles drawn from their own image over all.  Not by depth: a coarser
   * tile's terrain smooths a canyon over, hundreds of meters above the river a sharper one shows.
   * With terrain, by leaving out of each the ground another shows (see `TileTerrain`), so which is in
   * front elsewhere is still by depth.  Without:
   * Each draws, sharpest first, only where none sharper has (marking the stencil with its rank),
   * so a coarser one fills just what they leave; one fading in draws over them all, last.  Their
   * skirts come after all but the backdrop, showing only in the cracks left between them: ranked
   * with its tile, a sharp one's skirt would stand as a wall over the coarser ground before it.
   */
  function fit(entry: Entry) {
    const mesh = entry.mesh;
    if (!mesh) return;
    const back = entry.stale || !entry.loaded || entry.backdrop;
    // Its own image over all; else by its image's zoom, those left behind over a stand-in from the
    // same zoom
    const from = 2 * entry.imageZoom + (entry.stale ? 1 : 0);
    const onTerrain = !!entry.elevation && !entry.backdrop;
    const rank = !back || onTerrain ? 255 : (entry.backdrop ? backdropRank : skirtRank) + 1 + from;
    if (onTerrain) terrain.arrange();
    rankLayer(mesh, rank, entry.fading != null);
    if (entry.skirt) entry.skirt.renderOrder = -(entry.backdrop ? backdropRank : skirtRank);
    // Its lines only where it's drawn, over all ranked so (not where a sharper tile hides it)
    vectorTiles?.rankLines(entry, rank);
    if (map.inMeters) {
      mesh.scale.set(1, map.heightScale.k, 1);
      mesh.position.set(0, map.heightScale.b, 0);
    } else {
      mesh.scale.set(1, 1, 1);
      mesh.position.set(0, 0, 0);
    }
  }

  /** The backdrop's skirts' rank, its tiles above it, and the rest's skirts above those (see `fit`) */
  const backdropRank = 1;
  const skirtRank = 100;

  /**
   * The skirt below a tile's edges, drawn with its mesh's own material (so its image, light, and
   * the marks laid onto it) but for its rank, as it's drawn
   */
  function skirtOf(entry: Entry, geometry: BufferGeometry) {
    const mesh = entry.mesh!;
    const skirt = new Mesh(geometry, mesh.material);
    skirt.receiveShadow = mesh.receiveShadow;
    let ranked = 0;
    skirt.onBeforeRender = (_renderer, _scene, _camera, _geometry, material) => {
      ranked = material.stencilRef;
      material.stencilRef = entry.backdrop ? backdropRank : skirtRank;
    };
    skirt.onAfterRender = (_renderer, _scene, _camera, _geometry, material) => {
      material.stencilRef = ranked;
    };
    // (Not for the pointer: only its tile's ground is)
    skirt.raycast = () => {};
    mesh.add(skirt);
    return skirt;
  }

  /** Draw a loaded tile (again, after something it's placed by changed) */
  function draw(entry: Entry, fade = true) {
    if (!entry.image) return;
    const { geometry, skirt, ground } = tileGeometry(map, entry, {
      segments,
      lit: standing,
      sink: backdropSink,
    });
    entry.ground = ground;
    entry.fresh = true;
    if (entry.mesh) {
      entry.mesh.geometry.dispose();
      entry.mesh.geometry = geometry;
    } else {
      // Lit over terrain or the globe, or beneath areas standing up (taking their shadows)
      const lit = !!(ctx.view && (entry.elevation || map.sphere || standing));
      const material = materials.take(lit, !!entry.elevation, opacity);
      material.map = textures.take(entry.imageKey, entry.image);
      entry.mesh = new Mesh(geometry, material);
      entry.mesh.receiveShadow = lit;
      // (Flat ground has none to cast: casting, it'd shadow itself in stripes that crawl as the
      // view turns)
      entry.mesh.castShadow = lit && !!(entry.elevation || map.sphere);
      group.add(entry.mesh);
      entry.mesh.userData.backdrop = entry.backdrop;
      if (untrack(() => pickable) && !entry.backdrop) entry.unpick = pick(entry);
      // Over terrain, swapped in at once: fading in over ground of another shape (finer or coarser
      // than what's beneath) shows its peaks through it, translucent.  And a vector tile's image
      // without a background: what it takes the place of, as see-through, would show through it
      // as it fades in, its areas twice as dark until it's gone
      if (fade && !entry.elevation && !vectorTiles?.isSeeThrough(entry.image)) fadeIn(entry);
    }
    entry.skirt?.removeFromParent();
    entry.skirt?.geometry.dispose();
    entry.skirt = skirt && skirtOf(entry, skirt);
    // (Not the backdrop's: it shows only where a tile is yet to be, its lines over theirs)
    if (vectorTiles?.drawsLines && !entry.backdrop) {
      // On the mesh, so it's scaled with it
      entry.lines ??= vectorTiles.linesOf(entry);
      if (entry.lines) {
        entry.mesh.add(entry.lines);
        vectorTiles.placeLines(entry);
      }
    }
    if (entry.outline) {
      entry.outline.removeFromParent();
      entry.outline.geometry.dispose();
      entry.outline = null;
    }
    if (debug && !entry.backdrop) {
      // On the mesh, so it's scaled with it
      entry.outline = tileOutline(
        map,
        entry,
        (outlineMaterial ??= new LineBasicMaterial({ color: 0xff3366 }))
      );
      entry.mesh.add(entry.outline);
    }
    fit(entry);
    scene.invalidate();
  }

  function remove(key: string, entry: Entry) {
    entries.delete(key);
    entry.unpick?.();
    terrain.endMorph(entry);
    if (entry.elevation && !entry.backdrop) terrain.arrange();
    if (entry.mesh) {
      group.remove(entry.mesh);
      entry.mesh.geometry.dispose();
      entry.skirt?.geometry.dispose();
      materials.release(entry.mesh.material);
      textures.release(entry.imageKey);
    }
    entry.drape?.dispose();
    entry.drape = null;
    entry.drapeGround?.texture.dispose();
    entry.drapeGround = null;
    if (entry.outline) {
      entry.outline.removeFromParent();
      entry.outline.geometry.dispose();
    }
    for (const object of entry.lines?.children ?? []) {
      const lines = object as LineSegments2;
      lines.geometry.dispose();
      lines.material.dispose();
    }
  }

  // The tiles wanted: load those new to the view, and let go of those it's left
  $effect(() => {
    // (As it is, until what draws its vector tiles loads)
    if (vector && !vectorTiles) return;
    const wanted = new Map<
      string,
      { tile: Tile; imageKey: string; elevationKey: string | null; backdrop: boolean }
    >();
    // With `children` (and image tiles), they draw in place of the tiles, so none load
    const none = !!children && !vector;
    for (const tile of none ? [] : tiles) {
      const imagePart = ancestor(tile, imageMaxZoom);
      const imageKey = imageUrl(...imagePart.tile);
      const elevationKey = elevation.keyOf(tile);
      wanted.set(`${tile.join('/')} ${imageKey} ${elevationKey}`, {
        tile,
        imageKey,
        elevationKey,
        backdrop: false,
      });
    }
    // The backdrop, none of it already wanted for itself
    const ownTiles = new Set(tiles.map((tile) => tile.join('/')));
    for (const tile of none ? [] : picker.backdrop) {
      if (ownTiles.has(tile.join('/'))) continue;
      const imageKey = imageUrl(...ancestor(tile, imageMaxZoom).tile);
      const elevationKey = elevation.keyOf(tile);
      wanted.set(`backdrop ${tile.join('/')} ${imageKey} ${elevationKey}`, {
        tile,
        imageKey,
        elevationKey,
        backdrop: true,
      });
    }
    untrack(() => {
      // Those the view has left stay a moment, behind, until those taking their place
      // are drawn: so moving the camera never opens a hole while tiles load
      for (const [key, entry] of entries) {
        if (wanted.has(key)) {
          // Its own image left undrawn as the view left it: made again (below), from scratch
          if (entry.dropped) remove(key, entry);
          else if (entry.stale) setStale(entry, false);
        } else if (!entry.mesh) remove(key, entry);
        else if (!entry.stale) setStale(entry, true);
      }
      for (const [key, { tile, imageKey, elevationKey, backdrop }] of wanted) {
        if (entries.has(key)) continue;
        const imagePart = ancestor(tile, imageMaxZoom);
        const part = elevation.partOf(tile);
        const entry = blankEntry(tile, imageKey, imagePart);
        entry.backdrop = backdrop;
        entries.set(key, entry);
        // Drawn at once from what's loaded of an ancestor (ex. the tile it's zoomed in from),
        // blurrier until its own arrive, so zooming in (or out) never waits on an empty space.
        // Behind any sharper tiles left behind over it (see `fit`)
        const early = standIn(tile, !!elevationKey);
        if (early) {
          // From its own image and elevation, loaded before (ex. turning back to it), it's drawn
          // as it'll stay, rather than fading in as if it had just arrived
          const own =
            early.imageKey === imageKey &&
            (early.elevation
              ? elevation.url!(...early.elevation.part.tile) === elevationKey
              : !elevationKey);
          Object.assign(entry, early);
          draw(entry, !own);
        }
        const heights = elevationKey ? elevation.load(elevationKey).catch(() => null) : null;
        // Its stand-in shaped by its own elevation as soon as that's here (usually well before its
        // image), rather than a coarser ancestor's: standing higher or lower than the tiles
        // beside it, its skirts would show as walls between them meanwhile
        heights?.then((data) => {
          if (!data || entries.get(key) !== entry || entry.loaded || !entry.mesh) return;
          if (entry.elevation?.data === data) return;
          entry.elevation = { data, part, range: elevationRange(data, part) };
          draw(entry);
        });
        Promise.all([
          loadImage(tile, () => entries.get(key) === entry && !entry.stale),
          heights,
        ]).then(
          ([loaded, data]) => {
            // Gone from the view while loading
            if (entries.get(key) !== entry) return;
            const own = blankEntry(tile, loaded.imageKey, loaded.imagePart);
            own.backdrop = backdrop;
            own.image = loaded.image;
            if (data) own.elevation = { data, part, range: elevationRange(data, part) };
            own.loaded = true;
            if (entry.mesh) {
              if (
                entry.imageKey === loaded.imageKey &&
                entry.elevation?.data === own.elevation?.data
              ) {
                // Its own were already there to draw from
                entry.loaded = true;
                fit(entry);
                sweep();
                return;
              }
              // The stand-in stays beneath while its own fade in over it
              setStale(entry, true);
              entries.set(`${key} ~${++standIns}`, entry);
            }
            entries.set(key, own);
            draw(own);
            sweep();
            version++;
          },
          // With none of its ancestors' images either, it's left out, or left as its stand-in
          (error) => {
            entry.loaded = true;
            if (error instanceof TurnDropped) entry.dropped = true;
            sweep();
          }
        );
      }
      sweep();
      // However long loading takes, those left behind go in a moment
      clearTimeout(sweepTimer);
      sweepTimer = setTimeout(() => sweep(true), 2000);
      version++;
    });
  });

  let standIns = 0;

  /** Whether names are to be drawn, once what draws them is loaded (and asks for their data) */
  const named = $derived(
    vector &&
      (style
        ? !!vectorTiles?.styleLayers.some((layer) => layer.kind === 'labels')
        : !children && !layerProps.length)
  );
  watchIdle(
    () => onIdle,
    () => [version, tiles, zoom, scene.cameraVersion, ctx.containerWidth, ctx.containerHeight],
    {
      get busy() {
        if (!ctx.containerWidth || !ctx.containerHeight || ctx.transform.moving) return true;
        if (!scene.camera || (ctx.view && !scene.fitted) || picker.busy) return true;
        if (mapStyle.busy || source.busy || elevation.busy) return true;
        if (!load && !source.url) return false;
        if (vector && (!vectorTiles || vectorTiles.busy || (named && !dataWanters))) return true;
        if (collisions?.busy) return true;
        for (const entry of entries.values()) {
          if (entry.fading != null || entry.morph) return true;
          if (!entry.loaded && !entry.stale && !entry.backdrop) return true;
        }
        return false;
      },
      get errors() {
        const images = tiles.flatMap(
          (tile) => missing.get(imageUrl(...ancestor(tile, imageMaxZoom).tile)) ?? []
        );
        return [
          ...mapStyle.errors,
          ...source.errors,
          ...images,
          ...(vectorTiles?.errors ?? []),
          ...elevation.errorsOf(tiles),
        ];
      },
    }
  );

  /**
   * The tiles `ahead` loaded (images and elevation, not drawn) while they're still ahead, so the
   * view finds them there as it gets to them (see `standIn`): each once at a time
   */
  let aheadWanted = new Set<string>();
  const aheadLoading = new Set<string>();
  $effect(() => {
    if (vector && !vectorTiles) return;
    const none = !!children && !vector;
    const wanted = new Map<string, Tile>();
    for (const tile of none ? [] : picker.ahead) wanted.set(tile.join('/'), tile);
    untrack(() => {
      aheadWanted = new Set(wanted.keys());
      for (const [key, tile] of wanted) {
        if (aheadLoading.has(key)) continue;
        aheadLoading.add(key);
        const still = () => aheadWanted.has(key);
        const elevationKey = elevation.keyOf(tile);
        Promise.allSettled([
          loadImage(tile, still, true),
          elevationKey ? elevation.load(elevationKey) : null,
        ]).then(() => aheadLoading.delete(key));
      }
    });
  });

  /** Images a service doesn't have (ex. open ocean past the zoom it stops at there), and why */
  const missing = new Map<string, Error>();

  /**
   * A tile's image, or where the service has none for it (ex. satellite imagery that stops at
   * zoom 8 over open ocean), the nearest of its ancestors' (up to 8 zooms up) to show part of,
   * enlarged
   */
  async function loadImage(tile: Tile, wanted?: () => boolean, later = false) {
    const top = Math.min(tile[2], imageMaxZoom);
    for (let z = top; z >= Math.max(0, top - 8); z--) {
      const imagePart = ancestor(tile, z);
      const imageKey = imageUrl(...imagePart.tile);
      if (missing.has(imageKey)) continue;
      if (wanted && !wanted()) throw new TurnDropped();
      try {
        const image = await (vectorTiles && vector
          ? vectorTiles.load(imageKey, wanted, later)
          : loadTileImage(imageKey, { cache: !disableCache }));
        return { image, imageKey, imagePart };
      } catch (error) {
        // (Left out as no longer wanted, rather than missing)
        if (error instanceof TurnDropped) throw error;
        missing.set(imageKey, loadError(error, `tile ${imageKey}`));
      }
    }
    throw new Error(`No image for tile ${tile.join('/')}`);
  }

  /**
   * What a tile can be drawn from right away: the nearest of its ancestors (up to 6 zooms up,
   * or itself) whose image, and elevation if it has one, are already loaded
   */
  function standIn(tile: Tile, withElevation: boolean) {
    if (disableCache) return null;
    const found = <T,>(deepest: number, peek: (part: AncestorPart) => T | undefined, reach = 6) => {
      const top = Math.min(tile[2], deepest);
      for (let z = top; z >= Math.max(0, top - reach); z--) {
        const part = ancestor(tile, z);
        const value = peek(part);
        if (value) return { part, value };
      }
      return null;
    };
    // Over terrain, from any ancestor's image (at the least, the backdrop's): blurry for a moment,
    // but at its own height, rather than leaving the backdrop sunk beneath its neighbors to show
    const image = found(
      imageMaxZoom,
      (part) => peekImage(imageUrl(...part.tile)),
      withElevation ? Infinity : 6
    );
    if (!image) return null;
    const terrain = withElevation
      ? found(elevation.zoomOf(tile), (part) => elevation.peek(part.tile))
      : null;
    if (withElevation && !terrain) return null;
    const from = image.part.tile;
    const imageKey = imageUrl(...from);
    // A vector tile's drawn again for its part of it, rather than its lines enlarged with it
    const drawn = vector && from[2] < tile[2] ? vectorTiles?.standIn(tile, from) : null;
    return {
      image: drawn ?? image.value,
      imageKey: drawn ? `${imageKey} for ${tile.join('/')}` : imageKey,
      imagePart: drawn ? ancestor(tile, tile[2]) : image.part,
      imageZoom: from[2],
      elevation: terrain
        ? {
            data: terrain.value,
            part: terrain.part,
            range: elevationRange(terrain.value, terrain.part),
          }
        : null,
    };
  }

  let sweepTimer: ReturnType<typeof setTimeout> | undefined;
  /**
   * Let go of tiles the view has left, each once the tiles wanted over it are drawn, at least as
   * sharp, and done fading in (or all of them `now`).  And show the backdrop only where a tile
   * wanted has yet to be: beneath tiles with transparent parts (ex. labels over imagery), or at
   * `opacity` below 1, it would otherwise show through
   */
  function sweep(now = false) {
    const wanted = [...entries.values()].filter((e) => !e.stale && !e.backdrop);
    for (const [key, entry] of [...entries]) {
      if (!entry.stale) continue;
      const from = entry.imageZoom;
      const covered = (e: Entry) =>
        e.fading == null && (e.loaded || (!!e.mesh && e.imageZoom >= from));
      if (now || wanted.every((e) => !overlaps(e.tile, entry.tile) || covered(e)))
        remove(key, entry);
    }
    const drawn = (e: Entry) => e.loaded && !!e.mesh && e.fading == null;
    for (const entry of entries.values()) {
      if (entry.backdrop && entry.mesh)
        entry.mesh.visible = wanted.some((e) => overlaps(e.tile, entry.tile) && !drawn(e));
    }
    scene.invalidate();
  }

  /** How long a tile takes to fade in, over what it takes the place of */
  const fadeDuration = 200;
  let fadeFrame = 0;
  function fadeIn(entry: Entry) {
    entry.fading = performance.now();
    entry.mesh!.material.opacity = 0;
    // Over the tiles beneath, after them (see `fit`)
    fit(entry);
    if (!fadeFrame) fadeFrame = requestAnimationFrame(fade);
  }
  function fade(now: number) {
    fadeFrame = 0;
    let done = false;
    let more = false;
    for (const entry of entries.values()) {
      if (entry.fading == null || !entry.mesh) continue;
      // (A frame can be timed a little before the fade began)
      const t = MathUtils.clamp((now - entry.fading) / fadeDuration, 0, 1);
      entry.mesh.material.opacity = opacity * t;
      if (t < 1) more = true;
      else {
        entry.fading = null;
        fit(entry);
        done = true;
      }
    }
    if (done) sweep();
    scene.invalidate();
    if (more) fadeFrame = requestAnimationFrame(fade);
  }

  /** Mark a tile as left behind (or wanted again): drawn behind, so new tiles show over it */
  function setStale(entry: Entry, stale: boolean) {
    entry.stale = stale;
    fit(entry);
    scene.invalidate();
  }

  // Built again when what places them changes: the projection, the globe, and (when heights
  // aren't in meters) the `z` scale
  $effect(() => {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    [map.projectionKey, map.sphere, segments, ctx.view, debug, map.inMeters];
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    map.inMeters || ctx.zScale;
    untrack(() => {
      for (const entry of entries.values()) if (entry.mesh) draw(entry);
    });
  });

  // In meters, a new `z` scale only rescales them
  $effect(() => {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    map.heightScale;
    untrack(() => {
      for (const entry of entries.values()) fit(entry);
    });
    scene.invalidate();
  });

  $effect(() => {
    for (const entry of entries.values())
      if (entry.mesh && entry.fading == null) entry.mesh.material.opacity = opacity;
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    version;
    scene.invalidate();
  });

  // The elevation's range over the tiles drawn, to widen an automatic `zDomain`
  // Only ever widened (in 50m steps) while the map stays where it is: tiles coming and going as the
  // camera moves would otherwise keep changing it, and the `z` scale and the view's fit with it
  let widest: [number, number] | null = null;
  let widestFor = '';
  const zExtent = $derived.by((): [number, number] | null => {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    version;
    const key = `${map.projectionKey} ${elevation.url ? untrack(() => elevation.url!(0, 0, 0)) : ''}`;
    if (key !== widestFor) [widest, widestFor] = [null, key];
    let min = widest?.[0] ?? Infinity;
    let max = widest?.[1] ?? -Infinity;
    for (const entry of untrack(() => [...entries.values()])) {
      // (Not the backdrop's, which reaches past the map)
      if (!entry.elevation || entry.backdrop) continue;
      min = Math.min(min, Math.floor(entry.elevation.range[0] / 50) * 50);
      max = Math.max(max, Math.ceil(entry.elevation.range[1] / 50) * 50);
    }
    if (!(min <= max)) return null;
    if (widest && widest[0] === min && widest[1] === max) return widest;
    return (widest = [min, max]);
  });
  /** How far (in meters) the backdrop's terrain sinks beneath the tiles': a twentieth of its rise */
  const backdropSink = $derived.by(() => {
    const [low, high] = (ctx.zDomain ?? [0, 0]).map(Number);
    return elevation.url && high > low ? (high - low) / 20 : 0;
  });
  $effect(() => {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    backdropSink;
    untrack(() => {
      for (const entry of entries.values()) if (entry.backdrop && entry.mesh) draw(entry);
    });
  });

  ctx.registerComponent({
    name: 'GeoTile',
    kind: 'mark',
    // Something from the start (a chart only follows marks with something to say when they
    // mount), with elevation to load
    markInfo: () => ({ zExtent: elevation.url ? (zExtent ?? [0, 0]) : undefined }),
  });

  // Each tile labeled with its zoom / column / row, for `debug`
  $effect(() => {
    if (!debug) return;
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    version;
    const place = map.placer();
    const labels: SceneLabel[] = tiles.map(([x, y, z]) => {
      const [px, up, py] = place(tileLongitude(x + 0.5, z), tileLatitude(y + 0.5, z), 2);
      return {
        key: `${z}/${x}/${y}`,
        x: px,
        y: py,
        z: up,
        text: `${z}/${x}/${y}`,
        class: 'text-xs',
      };
    });
    return scene.addLabels(labels);
  });

  /** Its `GeoTileLayer`s showing the tooltip for, or clicked on, the feature under the pointer */
  const pointedLayers = $derived(
    vector ? layerProps.map((p) => p()).filter((p) => (p.tooltip || p.onclick) && p.z == null) : []
  );
  /** Whether the pointer picks the tiles: for `tooltip`, or a layer's features */
  const pickable = $derived(tooltip || pointedLayers.length > 0);
  /** Each feature picked, and the layer it was picked from */
  const pickedFrom = new WeakMap<VectorTileFeature, GeoTileLayerProps>();

  /**
   * Let the pointer pick a tile: for the tooltip, the longitude / latitude under it, and its
   * elevation, or a `GeoTileLayer`'s feature there
   */
  function pick(entry: Entry) {
    return scene.addPickable({
      object: entry.mesh!,
      tooltip: () => tooltip || pointedLayers.some((props) => props.tooltip),
      events: () =>
        pointedLayers.length
          ? {
              onclick: (e, { data }) => pickedFrom.get(data)?.onclick?.(e, data),
            }
          : undefined,
      datum: (hit) => {
        const point = scene.toChart(hit.point);
        const [longitude, latitude] = map.sphere
          ? map.sphere.fromScene([point.x, point.z, point.y])
          : (ctx.geo.projection?.invert?.([point.x, point.y]) ?? [NaN, NaN]);
        if (!Number.isFinite(longitude)) return undefined;
        const found = pointedLayers.length
          ? vectorTiles?.featureAt(entry.tile, longitude, latitude, pointedLayers)
          : undefined;
        if (found) {
          pickedFrom.set(found.feature, found.props);
          return found.feature;
        }
        if (!tooltip) return undefined;
        let meters: number | undefined;
        if (entry.elevation && hit.uv) {
          // Where in the tile it hit, from its image coordinates
          const { u0, v0, size } = entry.imagePart;
          const u = (hit.uv.x - u0) / size;
          const v = (1 - hit.uv.y - v0) / size;
          const { data, part } = entry.elevation;
          meters = sampleElevation(data, part.u0 + u * part.size, part.v0 + v * part.size);
        }
        const [x, y, z] = entry.tile;
        return { longitude, latitude, elevation: meters, tile: [wrapTileColumn(x, z), y, z] };
      },
    });
  }

  // Tiles drawn before `tooltip` (or a layer's) was turned on (or off)
  $effect(() => {
    const on = pickable;
    untrack(() => {
      for (const entry of entries.values()) {
        entry.unpick?.();
        entry.unpick = on && entry.mesh && !entry.backdrop ? pick(entry) : null;
      }
    });
  });

  $effect(() => () => {
    clearTimeout(sweepTimer);
    cancelAnimationFrame(fadeFrame);
    // (Nor are those still loading, or ahead, drawn for no one)
    aheadWanted = new Set();
    for (const [key, entry] of [...entries]) remove(key, entry);
    terrain.dispose();
    materials.dispose();
    layer.remove(group);
    outlineMaterial?.dispose();
    scene.invalidate();
  });
</script>

{#if styled && vectorTiles}
  <!-- The style's names, and areas standing up: loaded with the vector tiles' code -->
  {#await Promise.all( [import('../GeoTileLabels/GeoTileLabels.webgl.svelte'), import('../GeoTileLayer/GeoTileLayer.webgl.svelte'), import('./GeoTileLabelsZooms.svelte')] ) then [{ default: GeoTileLabels }, { default: GeoTileLayer }, { default: GeoTileLabelsZooms }]}
    {#each vectorTiles.standingLayers as standingLayer (standingLayer.id)}
      <GeoTileLayer {...standingLayer.props} />
    {/each}
    {#each vectorTiles.styleLayers as styleLayer (styleLayer.id)}
      {#if styleLayer.kind === 'labels'}
        <!-- (Those off at the zoom kept in their place, labeling nothing, so their order holds) -->
        <GeoTileLabelsZooms minzoom={styleLayer.minzoom} maxzoom={styleLayer.maxzoom}>
          <GeoTileLabels
            {...styleLayer.props}
            layer={styleLayer.drawn ? styleLayer.props.layer : none}
          />
        </GeoTileLabelsZooms>
      {/if}
    {/each}
  {/await}
{/if}
{#if children}
  {@render children({ tiles, zoom })}
{:else if vector && !style}
  <!-- Places' and streets' names over all, as the core `GeoTile`'s look: loaded with the vector tiles' code -->
  {#await import('../GeoTileLabels/GeoTileLabels.webgl.svelte') then { default: GeoTileLabels }}
    <GeoTileLabels {...geoTileLook.labels} />
  {/await}
{/if}
