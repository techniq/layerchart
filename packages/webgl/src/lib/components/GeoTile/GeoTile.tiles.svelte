<script lang="ts" module>
  import type { Tile } from '../../utils/tiles.js';
  import type { GeoTileProps } from './GeoTile.shared.svelte.js';
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import {
    BufferAttribute,
    BufferGeometry,
    DoubleSide,
    EqualStencilFunc,
    FrontSide,
    Float32BufferAttribute,
    Box3,
    Color,
    type DataTexture,
    Frustum,
    Group,
    KeepStencilOp,
    LessDepth,
    LinearFilter,
    LinearMipmapLinearFilter,
    LineBasicMaterial,
    LineSegments,
    MathUtils,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    type Object3D,
    type Camera,
    MeshLambertMaterial,
    OrthographicCamera,
    PerspectiveCamera,
    SRGBColorSpace,
    Texture,
    Vector3,
    Vector4,
    WebGLRenderTarget,
    type WebGLRenderer,
  } from 'three';
  import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
  import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
  import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
  import { getChartContext, isScaleLinear } from 'layerchart';
  import { TileSource, tileLoadUrl } from 'layerchart/utils/tile.svelte';
  import { resolveColorProp } from 'layerchart/utils/dataProp';
  import type { VectorTileData, VectorTileFeature } from 'layerchart/utils/vectorTile';
  import type { LabelCollisions } from 'layerchart/utils/labelCollisions.svelte';

  import { getSceneContext, groupOpacity, type SceneLabel } from '../../contexts/scene.svelte.js';
  import { getSphere } from '../../utils/globe.js';
  import { rankLayer } from '../../utils/layering.js';
  import {
    drapeBoxes,
    drapeReaches,
    drapeSignature,
    groundPixel,
    groundTexture,
    groundView,
    setLineTile,
    tileCorners,
    widenLines,
    widestIn,
    type GroundView,
  } from '../../utils/drapes.js';
  import { arrangeGround, cutGround, drawnGround, type DrawnGround } from '../../utils/ground.js';
  import { nextTurn, TurnDropped } from '../../utils/frameBudget.js';
  import { placer } from '../../utils/marks.js';
  import {
    setLineCaps,
    setLineDistances,
    setLinePlane,
    useLineCaps,
    useLinePlane,
    type LinePlane,
  } from '../../utils/tileLines.js';
  import { setLineAlphas, useLineAlphas } from '../../utils/paint.svelte.js';
  import {
    ancestor,
    loadElevationTile,
    loadTileImage,
    peekElevationTile,
    peekTileImage,
    sampleElevation,
    tileCover,
    tileLatitude,
    tileLongitude,
    type ElevationTile,
  } from '../../utils/tiles.js';
  import type { TilePart, VectorTileLook, VectorTileStyle } from '../../utils/vectorTileImage.js';
  import type { LoadedMapStyle, MapStyleSprite } from 'layerchart/utils/mapStyle';
  import type { GeoTileLayerProps } from '../GeoTileLayer/GeoTileLayer.shared.svelte.js';
  import { setGeoTileLayers, type GeoTileData } from './GeoTileLayers.js';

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
    elevation: elevationProp,
    segments,
    disableCache = false,
    opacity: opacityProp = 1,
    debug = false,
    tooltip = false,
    onTilesChange,
    children,
  }: Omit<GeoTileProps, 'group'> = $props();

  /** The `Group`s it's in (ex. its `group`) dim it, as an SVG `<g>`'s opacity does */
  const inGroup = groupOpacity();
  const opacity = $derived(opacityProp * inGroup());

  /** A style's vector tiles by default */
  const format = $derived(formatProp ?? (style ? 'mvt' : 'image'));
  const tileSize = $derived(tileSizeProp ?? (style ? 512 : 256));

  /** The style, once loaded, with what reads it (only for charts drawing one) */
  let loaded = $state.raw<
    {
      from: GeoTileProps['style'];
      reader: typeof import('layerchart/utils/mapStyle');
    } & LoadedMapStyle
  >();
  $effect(() => {
    const from = style;
    if (!from) return;
    let current = true;
    import('layerchart/utils/mapStyle')
      .then(async (reader) => {
        const result = await reader.loadMapStyle(from);
        if (current) loaded = { from, reader, ...result };
      })
      .catch((e) => console.warn(e));
    return () => {
      current = false;
    };
  });
  const styled = $derived(style && loaded?.from === style ? loaded : undefined);

  /** A tile's image URL, from a template or as the function given (or the style's source's) */
  const source = new TileSource(() => urlProp ?? styled?.url);
  /** Until a TileJSON `url`'s document arrives, no tiles are drawn (see `tiles`) */
  const url = $derived((load ? tileLoadUrl(load) : source.url) ?? (() => ''));
  /** As deep as the image tiles go: as `maxZoom` says, else their style's source or TileJSON */
  const maxZoom = $derived(maxZoomProp ?? styled?.maxZoom ?? source.maxZoom ?? Infinity);
  /** Vector tiles, drawn onto each tile's image (see `imageUrl`) */
  const vector = $derived(format !== 'image');

  /** The elevation tiles' URLs, encoding, and deepest zoom, when there are any */
  const elevationSource = new TileSource(() => elevationProp?.url);
  const elevation = $derived(
    elevationProp?.load ? tileLoadUrl(elevationProp.load) : elevationSource.url
  );
  const elevationEncoding = $derived(elevationProp?.encoding ?? 'terrarium');
  const elevationMaxZoom = $derived(elevationProp?.maxZoom ?? elevationSource.maxZoom ?? Infinity);
  /**
   * How many zooms up from a tile its elevation comes from: an elevation tile's 256 pixels across
   * cover as many tiles as leaves a pixel for each of a tile's `segments` (two zooms up for 64).
   * Its own would be sampled every few pixels, and 16 times as many to load, decode and keep
   */
  const elevationLevels = $derived(Math.max(0, Math.round(Math.log2(256 / (segments ?? 64)))));
  /**
   * The deepest zoom a tile's elevation comes from: `elevationLevels` up, though no coarser than
   * zoom 11 unless the tile is itself.  Services' coarser elevation tiles are resampled with
   * artifacts (ex. AWS's, spikes 2km above a lake), which tiles drawn up close would show.
   */
  const elevationZoom = (tile: Tile) =>
    Math.max(
      0,
      Math.min(elevationMaxZoom, Math.max(tile[2] - elevationLevels, Math.min(tile[2], 11)))
    );

  const ctx = getChartContext();
  const scene = getSceneContext();
  /** Its objects, stacked with other marks' in the order they're declared */
  const layer = scene.layer();
  const sphere = $derived(getSphere(ctx));

  /** The map's zoom: where a tile would be `tileSize` pixels across (as the core `GeoTile`'s) */
  const zoom = $derived(
    ctx.geo.projection ? Math.log2((ctx.geo.projection.scale() * 2 * Math.PI) / tileSize) : 0
  );

  /** With a vector `format`, its `GeoTileLayer` children's props, in order */
  let layerProps = $state.raw<(() => GeoTileLayerProps)[]>([]);
  setGeoTileLayers({
    get layers() {
      return layerProps;
    },
    // (Not following the layers already there: a layer's effect adds it)
    add(props) {
      layerProps = [...untrack(() => layerProps), props];
      return () => (layerProps = untrack(() => layerProps).filter((p) => p !== props));
    },
    get data() {
      return standData;
    },
    get labelData() {
      return labelData;
    },
    get tileSize() {
      return tileSize;
    },
    get zoom() {
      return styleZoom;
    },
    // (Called from an effect, which mustn't come to depend on the count)
    want() {
      untrack(() => dataWanters++);
      return () => untrack(() => dataWanters--);
    },
    ground,
    hidden,
    collisions(make) {
      if (!collisions && !makingCollisions) {
        makingCollisions = true;
        // Made outside the label asking, so it outlives it (what a component makes goes with it)
        queueMicrotask(() => (collisions = make()));
      }
      return collisions;
    },
  });
  /** Its labels' collisions, once one asks (see `GeoTileLayers.collisions`) */
  let collisions = $state.raw<LabelCollisions>();
  let makingCollisions = false;
  /** How many want the vector tiles' data (ex. `GeoTileLabels`), besides layers standing up */
  let dataWanters = $state(0);

  /** Whether a `GeoTileLayer` stands its areas up (by `z`), from the vector tiles' data */
  const standing = $derived(vector && layerProps.some((props) => props().z != null));

  /** Places' and streets' names, labeled without children: OpenMapTiles' layers, and Shortbread's */
  const labelLayers = ['place', 'transportation_name', 'place_labels', 'street_labels'];

  /** Vector tiles' look without `GeoTileLayer` children, as the core `GeoTile`'s */
  const labelLayer = /(_name|label)s?$/;
  const waterLayers = ['water', 'ocean', 'water_polygons'];
  const defaultLayers: GeoTileLayerProps[] = [
    { filter: (f) => f.type === 'Polygon' && !waterLayers.includes(f.layer) },
    {
      layer: waterLayers,
      filter: (f) => f.type === 'Polygon',
      fill: 'color-mix(in oklab, var(--color-info, rgb(59 130 246)) 35%, transparent)',
    },
    { filter: (f) => f.type === 'LineString' && !labelLayer.test(f.layer) },
  ];
  /** Areas lightly filled and lines in a mid gray, as the core `GeoTileLayer`'s styles draw them */
  const areaFill =
    'color-mix(in oklab, var(--color-surface-content, currentColor) 8%, transparent)';
  const lineStroke =
    'color-mix(in oklab, var(--color-surface-content, currentColor) 35%, transparent)';

  /** A CSS color (custom properties and all) as a 2D canvas takes it: `null` for none */
  const rgb = { r: 0, g: 0, b: 0 };
  function canvasColor(value: string | null | undefined) {
    if (!value || value === 'none') return null;
    const resolved = scene.color(value);
    if (!resolved || resolved.opacity === 0) return null;
    const { r, g, b } = resolved.color.getRGB(rgb, SRGBColorSpace);
    const [R, G, B] = [r, g, b].map((c) => Math.round(c * 255));
    return `rgb(${R} ${G} ${B} / ${resolved.opacity})`;
  }

  /**
   * Beneath the layers: over terrain, the ground solid unless said otherwise (with a style, as its
   * background is, else as the page's surface)
   */
  const background = $derived(
    backgroundProp ?? (elevationProp && !style ? 'var(--color-surface-100, white)' : undefined)
  );

  const dashOf = (value: string | null | undefined) => value?.split(/[\s,]+/).map(Number) ?? null;

  /** How a layer draws onto the vector tiles' images: its props, and what its `class` sets */
  function toStyle(
    props: GeoTileLayerProps,
    cScale: typeof ctx.cScale,
    order: number,
    id?: string
  ): VectorTileStyle {
    const { layer, filter, fill, stroke } = props;
    // As CSS does in core's layers: a fill or stroke its classes set over its props', and a
    // `--fill-color` / `--stroke-color` they set under them
    const style = scene.style(props.class);
    const color = (prop: typeof fill, f: VectorTileFeature) =>
      prop == null ? null : resolveColorProp(prop, f, cScale);
    const opacity = (props.opacity ?? 1) * (style?.opacity ?? 1);
    return {
      id,
      order,
      layers: layer == null ? null : Array.isArray(layer) ? layer : [layer],
      filter,
      paint: (f, kind) => ({
        fill:
          kind === 'line'
            ? null
            : canvasColor(
                style?.fillSet ? style.fill : (color(fill, f) ?? style?.fill ?? areaFill)
              ),
        stroke: style?.strokeNone
          ? null
          : canvasColor(
              style?.strokeSet
                ? style.stroke
                : (color(stroke, f) ?? style?.stroke ?? (kind === 'line' ? lineStroke : null))
            ),
      }),
      strokeWidth: props.strokeWidth ?? style?.strokeWidth ?? 1,
      strokeGap: props.strokeGapWidth,
      dash: dashOf(props.strokeDasharray ?? style?.strokeDasharray),
      cap: props.strokeLinecap,
      fillOpacity: (props.fillOpacity ?? 1) * opacity,
      strokeOpacity: (props.strokeOpacity ?? 1) * opacity,
    };
  }

  /** A style's areas stood up, in a 3D view of a flat map (else drawn onto the tiles, their tops) */
  const standStyle = $derived(!!ctx.view && !elevationProp && !sphere);

  /**
   * How the vector tiles' images are drawn, at a tile's zoom (as a style's 512 pixel tiles' zoom):
   * the style's layers (at that zoom), then each `GeoTileLayer`'s, or the default look
   */
  const vectorLook = $derived.by((): ((zoom: number) => VectorTileLook) | null => {
    if (!vector || (style && !styled)) return null;
    const cScale = ctx.cScale;
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    scene.themeVersion;
    const drawn = layerProps.length || styled ? layerProps.map((p) => p()) : defaultLayers;
    // (Those standing their areas up draw them themselves)
    // (After the style's, however many it has at a zoom)
    const own = drawn
      .filter((props) => props.z == null)
      .map((props, i) => toStyle(props, cScale, 1e6 + i));
    const from = styled;
    const stand = standStyle;
    const under = background;
    const elevated = !!elevationProp;
    const byZoom = new Map<number, VectorTileLook>();
    return (zoom) => {
      let look = byZoom.get(zoom);
      if (look) return look;
      const styles: VectorTileStyle[] = [];
      // (Each in its place at every zoom, drawn or not: `order`)
      const layers = from ? from.reader.styleLayers(from.style, from.source, zoom) : [];
      for (const [order, l] of layers.entries()) {
        if (!l.drawn || l.kind === 'labels' || (l.kind === 'extrusion' && stand)) continue;
        if (l.kind === 'extrusion') {
          // Their tops
          const { layer, filter, fill, opacity } = l.props;
          styles.push(
            toStyle({ layer, filter, fill, fillOpacity: opacity, stroke: 'none' }, cScale, order)
          );
        } else {
          styles.push(toStyle(l.props, cScale, order, l.id));
        }
      }
      styles.push(...own);
      const color =
        under ??
        (from ? from.reader.styleBackground(from.style, zoom) : undefined) ??
        (elevated ? 'var(--color-surface-100, white)' : undefined);
      look = { styles, background: canvasColor(color) };
      byZoom.set(zoom, look);
      return look;
    };
  });

  /**
   * Each look the vector tiles are drawn with, by its id in their images' keys: anew as their
   * source or layers change, so each tile's image is drawn again (the last few kept for images
   * still loading)
   */
  const looks = new Map<number, (zoom: number) => VectorTileLook>();
  let looksMade = 0;
  const look = $derived.by(() => {
    if (!vectorLook) return 0;
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    [url, maxZoom, format, standing];
    const id = ++looksMade;
    looks.set(id, vectorLook);
    for (const old of looks.keys()) if (old <= id - 4) looks.delete(old);
    return id;
  });

  /**
   * The style's zoom, for its names and areas stood up: as its 512 pixel tiles', at the middle of
   * the view (flat, zoomed by the chart's `canvas` zoom; in a 3D view, as near or far as the
   * camera sees the ground there)
   */
  const styleZoom = $derived.by(() => {
    const projection = ctx.geo.projection;
    if (!projection) return 0;
    const flat = Math.log2((projection.scale() * 2 * Math.PI) / 512);
    if (!ctx.view) {
      // eslint-disable-next-line @typescript-eslint/no-unused-expressions
      looked;
      return flat + Math.log2(scene.zoom || 1);
    }
    const camera = scene.camera;
    if (!camera || !scene.fitted) return flat;
    // Follows the camera as it moves, a few times a second (as the tiles do)
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    looked;
    // Screen pixels a scene pixel spans there (as `viewTiles` measures tiles)
    const area = untrack(() => ctx.box.height) || scene.height;
    if (!(camera instanceof PerspectiveCamera)) {
      const ortho = camera as OrthographicCamera;
      return flat + Math.log2((area * ortho.zoom) / (ortho.top - ortho.bottom));
    }
    const focal = area / 2 / Math.tan(MathUtils.degToRad(camera.fov) / 2);
    const origin = scene.root.position;
    let distance: number;
    if (sphere) {
      const center = new Vector3(...sphere.center).add(origin);
      distance = camera.position.distanceTo(center) - sphere.radius;
    } else {
      // Along the line of sight to the ground
      const direction = camera.getWorldDirection(new Vector3());
      distance = (origin.y - camera.position.y) / direction.y;
      if (!(distance > 0)) distance = camera.position.distanceTo(origin);
    }
    return flat + Math.log2(focal / Math.max(distance, 1e-6));
  });
  /** No source layers (the same each time, for a style's names off at the zoom) */
  const none: string[] = [];
  /** Its icons, once loaded (names are drawn without them till then) */
  let sprite = $state.raw<MapStyleSprite | null>(null);
  $effect(() => {
    const from = styled;
    sprite = null;
    from?.sprite.then((icons) => {
      if (styled === from) sprite = icons;
    });
  });
  /** The style's layers at the map's zoom */
  const styleLayers = $derived(
    styled ? styled.reader.styleLayers(styled.style, styled.source, styleZoom, sprite) : []
  );
  /**
   * The style's areas to stand up, as `GeoTileLayer`s' props: the same as long as they read the
   * same (so their tiles' images aren't drawn again as the zoom changes within a level)
   */
  const standingCache = new Map<string, { id: string; props: GeoTileLayerProps }>();
  const standingLayers = $derived.by(() => {
    const result: { id: string; props: GeoTileLayerProps }[] = [];
    if (!standStyle) return result;
    for (const l of styleLayers) {
      if (l.kind !== 'extrusion' || !l.drawn) continue;
      const { layer, filter, fill, z, opacity } = l.props;
      const props = { layer, filter, fill, z, opacity };
      const before = standingCache.get(l.id);
      const same =
        before &&
        Object.entries(props).every(([k, v]) => before.props[k as keyof typeof props] === v);
      if (!same) standingCache.set(l.id, { id: l.id, props });
      result.push(standingCache.get(l.id)!);
    }
    return result;
  });

  /** Whether the chart's projection places tiles whole, on a flat map (see `placesTilesWhole`) */
  const wholeTiles = $derived(!sphere && placesTilesWhole(ctx.geo.projection));

  /**
   * Whether a projection places a tile's image as a whole, its parts where Web Mercator puts them
   * (scaled, turned and moved, as Web Mercator itself does, but not bent), around the map's middle
   */
  function placesTilesWhole(projection: typeof ctx.geo.projection) {
    const invert = projection?.invert;
    const middle = invert?.(projection!.translate());
    if (!middle) return false;
    const [lon, lat] = middle;
    // Points about the middle, from Web Mercator (shares of the world across and down) to the chart
    const toWorld = (longitude: number, latitude: number) => {
      const sin = Math.sin((Math.max(-80, Math.min(80, latitude)) * Math.PI) / 180);
      return [(longitude + 180) / 360, 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)];
    };
    const points = [
      [lon, lat],
      [lon + 4, lat],
      [lon, lat + 4],
      [lon + 4, lat + 4],
      [lon - 3, lat - 2],
    ].map(([longitude, latitude]) => ({
      world: toWorld(longitude, latitude),
      chart: projection!([longitude, latitude]),
    }));
    if (points.some(({ chart }) => !chart || !chart.every(Number.isFinite))) return false;
    // Where the first three place the others, as Web Mercator would (as shares of them apart)
    const [a, b, c] = points;
    const ex = [b.chart![0] - a.chart![0], b.chart![1] - a.chart![1]];
    const ey = [c.chart![0] - a.chart![0], c.chart![1] - a.chart![1]];
    const du = [b.world[0] - a.world[0], c.world[0] - a.world[0]];
    const dv = [b.world[1] - a.world[1], c.world[1] - a.world[1]];
    const det = du[0] * dv[1] - du[1] * dv[0];
    const across = Math.hypot(...ex) + Math.hypot(...ey);
    if (!det || !across) return false;
    return points.slice(3).every(({ world, chart }) => {
      const wu = world[0] - a.world[0];
      const wv = world[1] - a.world[1];
      // Shares of the steps to b and to c
      const s = (wu * dv[1] - du[1] * wv) / det;
      const t = (du[0] * wv - wu * dv[0]) / det;
      const x = a.chart![0] + s * ex[0] + t * ey[0];
      const y = a.chart![1] + s * ex[1] + t * ey[1];
      return Math.hypot(x - chart![0], y - chart![1]) < across * 1e-4;
    });
  }

  /**
   * Vector tiles' lines (and areas' outlines) drawn as lines over their images, their widths in
   * pixels on screen however enlarged their tiles are, as SVG's are: drawn onto the images, they'd
   * widen as the map zooms in on them, to twice as wide, then narrow at once as the next zoom's
   * tiles take their place.  On a flat map whose projection places tiles' images whole (as Web
   * Mercator does), rather than bent (ex. over terrain, or on a globe), and unlit: beneath areas
   * standing up in a 3D view, lines drawn as lines would show through their shadows
   */
  const vectorLines = $derived(vector && !elevationProp && !(ctx.view && standing) && wholeTiles);

  /**
   * A tile's image key: its image's URL, or for vector tiles, the tile (drawn from its own vector
   * tile, or part of an ancestor's past `maxZoom`, as sharp) in the look it's drawn with (its
   * lines drawn as lines, `l`)
   */
  const imageUrl = $derived(
    vector
      ? (x: number, y: number, z: number) => `${look}${vectorLines ? 'l' : ''} ${z}/${x}/${y}`
      : url
  );
  /** As deep as tiles' images go: vector tiles' are drawn for any tile */
  const imageMaxZoom = $derived(vector ? Infinity : maxZoom);

  /**
   * The vector tiles' code, once loaded (for the tiles loaded before, the pointer to pick their
   * features, and their lines)
   */
  let vectorCode: typeof import('../../utils/vectorTileImage.js') | undefined;

  /**
   * What each vector tile's image drawn without its lines draws them from (see `linesOf`): its
   * data, and the styles drawn at any zoom from its own to the next (as their widths change)
   */
  const imageLines = new WeakMap<
    HTMLCanvasElement,
    { data: VectorTileData; styles: VectorTileStyle[]; part: TilePart }
  >();

  /** Vector tiles' images drawn without a background, so see-through */
  const seeThrough = new WeakSet<HTMLCanvasElement | HTMLImageElement>();

  /** Vector tiles' images drawn, by key: the most recently used kept, the least dropped */
  const vectorImages = new Map<string, HTMLCanvasElement>();
  const vectorLoading = new Map<string, Promise<HTMLCanvasElement>>();
  function peekImage(key: string) {
    if (!vector) return peekTileImage(key);
    const image = vectorImages.get(key);
    if (image) {
      vectorImages.delete(key);
      vectorImages.set(key, image);
    }
    return image;
  }
  /**
   * What each vector tile's image loading is for: drawn in its turn only if one still is, and in
   * the turns others don't want if all it's for is `later` (see `ahead`)
   */
  const vectorWanted = new Map<string, Set<{ wanted: () => boolean; later: boolean }>>();
  function loadImageOf(
    key: string,
    wanted?: () => boolean,
    later = false
  ): Promise<HTMLImageElement | HTMLCanvasElement> {
    if (!vector) return loadTileImage(key, { cache: !disableCache });
    const image = peekImage(key);
    if (image) return Promise.resolve(image);
    let wanters = vectorWanted.get(key);
    if (!wanters) vectorWanted.set(key, (wanters = new Set()));
    // (Wanted by whatever asks without saying)
    wanters.add({ wanted: wanted ?? (() => true), later });
    let promise = vectorLoading.get(key);
    if (promise) return promise;
    const stillWanted = () => [...wanters].some(({ wanted }) => wanted());
    const onlyLater = () => [...wanters].every((wanter) => wanter.later || !wanter.wanted());
    const [id, coords] = key.split(' ');
    const [z, x, y] = coords.split('/').map(Number);
    const withLines = id.endsWith('l');
    // At the style's zoom for a tile `tileSize` pixels across
    const lookAt = looks.get(parseInt(id));
    const drawn = lookAt?.(z + Math.log2(tileSize / 512));
    if (!drawn) return Promise.reject(new Error(`No longer drawn: ${key}`));
    const part = ancestor([x, y, z], maxZoom);
    // Sharp on screen: about `tileSize` pixels across there
    const pixels = Math.min(1024, Math.round(tileSize * (window.devicePixelRatio || 1)));
    const dataUrl = url(...part.tile);
    const vectorFormat = format as Exclude<typeof format, 'image'>;
    // Only charts drawing vector tiles load what draws them
    promise = import('../../utils/vectorTileImage.js')
      .then(async (code) => {
        vectorCode = code;
        const data = await code.loadVectorTileData(dataUrl, part.tile, vectorFormat);
        // Drawn in its turn (see `nextTurn`), unless the view's left it by then
        await nextTurn(stillWanted, { later: onlyLater() });
        const canvas = code.drawVectorTile(
          data,
          drawn,
          part,
          pixels,
          pixels / tileSize,
          !withLines
        );
        if (withLines) {
          // Those drawn from its zoom to the next, once each (ex. minor streets as they appear)
          const styles = new Map<unknown, VectorTileStyle>();
          const upTo = lookAt?.(z + Math.log2(tileSize / 512) + 0.999)?.styles ?? [];
          for (const style of [...drawn.styles, ...upTo])
            if (!styles.has(style.id ?? style)) styles.set(style.id ?? style, style);
          const ordered = [...styles.values()].sort((a, b) => a.order - b.order);
          imageLines.set(canvas, { data, styles: ordered, part });
        }
        if (!drawn.background) seeThrough.add(canvas);
        return canvas;
      })
      .then((canvas) => {
        vectorImages.set(key, canvas);
        // Those drawn now (held by their textures anyway), and as many again of those the view
        // left, so turning back to them draws none again
        const keep = untrack(() => tiles.length + backdropTiles.length + aheadTiles.length) + 48;
        while (vectorImages.size > keep) vectorImages.delete(vectorImages.keys().next().value!);
        return canvas;
      })
      .finally(() => {
        vectorLoading.delete(key);
        vectorWanted.delete(key);
      });
    vectorLoading.set(key, promise);
    return promise;
  }

  /**
   * The tiles covering the chart (padding included), as the core `GeoTile` picks them: flat, for
   * what the chart's `canvas` pan and zoom show (a few times a second, see `looked`), so zooming
   * out shows more of the map and zooming in sharper tiles
   */
  const coverTiles = $derived.by(() => {
    const projection = ctx.geo.projection;
    if (!projection) return [];
    let k = 1;
    let pan = { x: 0, y: 0 };
    if (!ctx.view) {
      // eslint-disable-next-line @typescript-eslint/no-unused-expressions
      looked;
      k = scene.zoom;
      pan = scene.pan;
    }
    const center = projection([0, 0]) ?? [0, 0];
    return tileCover({
      scale: projection.scale() * k,
      center: [pan.x + k * center[0] + ctx.padding.left, pan.y + k * center[1] + ctx.padding.top],
      width: ctx.containerWidth,
      height: ctx.containerHeight,
      tileSize,
      zoomDelta,
    });
  });

  /**
   * Coarse tiles under the map: the chart's own cover three zooms up (in a 3D view, with their
   * neighbors, as the camera can look past the map's edge); on a globe, the whole world.  A 3D
   * view picks its tiles starting from these, and they're drawn beneath the tiles wanted as a
   * backdrop, so a tile still loading never leaves a hole
   */
  const rootTiles = $derived.by((): Tile[] => {
    const roots = new Map<string, Tile>();
    if (sphere) {
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) roots.set(`${x}/${y}`, [x, y, 2]);
      return [...roots.values()];
    }
    const z0 = Math.max(0, (coverTiles[0]?.[2] ?? 0) - 3);
    const spread = ctx.view ? 1 : 0;
    for (const [x, y, z] of coverTiles) {
      const n = 1 << (z - z0);
      for (let dy = -spread; dy <= spread; dy++) {
        for (let dx = -spread; dx <= spread; dx++) {
          const tile: Tile = [Math.floor(x / n) + dx, Math.floor(y / n) + dy, z0];
          if (tile[0] >= 0 && tile[1] >= 0 && tile[0] < 1 << z0 && tile[1] < 1 << z0)
            roots.set(tile.join('/'), tile);
        }
      }
    }
    return [...roots.values()];
  });

  /** How deep the tiles go: as deep as the deepest service, else to street level */
  const deepest = $derived(
    Math.min(
      22,
      Number.isFinite(Math.max(imageMaxZoom, elevationMaxZoom))
        ? Math.max(imageMaxZoom, elevationMaxZoom)
        : 19
    )
  );

  /**
   * Bumped as the camera moves, at most every 100ms and once more as it stops: picking tiles
   * every frame of a drag only to load and drop them as it passes costs more than it shows
   */
  let looked = $state(0);
  let lookTimer: ReturnType<typeof setTimeout> | undefined;
  let lastLook = 0;
  $effect(() => {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    scene.cameraVersion;
    const now = performance.now();
    clearTimeout(lookTimer);
    if (now - lastLook > 100) {
      lastLook = now;
      untrack(() => looked++);
    }
    lookTimer = setTimeout(() => {
      lastLook = performance.now();
      looked++;
    }, 100);
  });

  /**
   * The tiles picked last (and the tiles split to reach them), so a tile near the size it splits
   * at keeps its zoom as the camera moves to and fro: split once it looks `hysteresis` times
   * larger, joined again once its parts look `hysteresis` times smaller
   */
  let lastLeaves = new Set<string>();
  let lastSplit = new Set<string>();
  const hysteresis = 1.25;

  /** Where the camera was when the tiles were last picked, and when: how fast it's moving */
  let lastPick: { position: Vector3; time: number } | null = null;
  /** The camera's speed as the tiles were last picked, for those ahead too */
  let pickSpeed = 0;
  /** Picked moving, they're picked again a moment on, so stopped, it sees them all */
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(settleTimer));
  /**
   * Seconds a tile's parts should stay in view (at the camera's speed, at the least) to be worth
   * splitting it into: moving fast (ex. following a route), parts the camera's past in a moment
   * would only be loaded and let go, holding up those it's coming to.  Stopped, it sees them all.
   */
  const shortestStay = 0.5;

  /**
   * In a 3D view, the tiles the camera sees, each as deep as it needs to be to look about
   * `tileSize` pixels across on screen (with `zoomDelta`, sharper or coarser): sharp up close and
   * coarse in the distance, refined as the camera moves in.  Starting from coarse tiles around
   * the map, each splits in four while it looks larger than that, and is left out off screen.
   */
  const viewTiles = $derived.by((): Tile[] | null => {
    const camera = scene.camera;
    if (!ctx.view || !ctx.geo.projection || !camera || !scene.fitted) return null;
    // Follows the camera as it moves, a few times a second (see `looked`)
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    looked;
    // Scene units a second the camera's moving: none once it's stopped (the pick after it has)
    const now = performance.now();
    const speed = lastPick
      ? camera.position.distanceTo(lastPick.position) / Math.max(0.05, (now - lastPick.time) / 1000)
      : 0;
    lastPick = { position: camera.position.clone(), time: now };
    pickSpeed = speed;
    clearTimeout(settleTimer);
    if (speed > 1e-3) settleTimer = setTimeout(() => looked++, 250);
    const result = tilesSeenBy(camera, true, speed);

    lastLeaves = new Set(result.map((tile) => tile.join('/')));
    lastSplit = new Set();
    for (let [x, y, z] of result) {
      while (z > 0) {
        x >>= 1;
        y >>= 1;
        z--;
        const key = `${x}/${y}/${z}`;
        if (lastSplit.has(key)) break;
        lastSplit.add(key);
      }
    }
    return result;
  });

  /** Tiles' elevations' ranges, by what each was read from */
  const ranges = new WeakMap<ElevationTile, Map<string, [number, number]>>();
  /**
   * The lowest and highest a tile's terrain reaches, as the nearest elevation loaded (its own, or
   * up to 6 zooms up) has it, and somewhat more for what a coarser one smooths over: `null` with
   * none
   */
  function knownRange(tile: Tile): [number, number] | null {
    if (!elevation) return null;
    const top = elevationZoom(tile);
    for (let z = top; z >= Math.max(0, top - 6); z--) {
      const part = ancestor(tile, z);
      const data = peekElevationTile(elevation(...part.tile), elevationEncoding);
      if (!data) continue;
      let known = ranges.get(data);
      if (!known) ranges.set(data, (known = new Map()));
      const key = tile.join('/');
      let range = known.get(key);
      if (!range) {
        const [low, high] = rangeOf(data, part);
        const more = (high - low) * 0.1 + 20;
        known.set(key, (range = [low - more, high + more]));
      }
      return range;
    }
    return null;
  }

  /**
   * The tiles `camera` sees, each as deep as it needs to be (see `viewTiles`) - though no smaller
   * than it passes in a moment going at `speed` (see `shortestStay`) - those near the size they
   * split at kept at the zoom picked last if `sticky`
   */
  function tilesSeenBy(camera: Camera, sticky: boolean, speed = 0): Tile[] {
    camera.updateMatrixWorld();
    const frustum = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    );
    const origin = scene.root.position;
    const place = placer(ctx, sphere);
    const globeCenter = sphere ? new Vector3(...sphere.center).add(origin) : null;
    // On a globe, a tile is curved: its corners alone don't bound it, and it faces away from the
    // camera on the far side.  Up close only a small cap of it is above the horizon, so a coarse
    // tile is sampled finely enough that some of its points land in that cap
    const horizon =
      sphere && globeCenter
        ? Math.acos(Math.min(1, sphere.radius / camera.position.distanceTo(globeCenter)))
        : 0;
    const grids = new Map<number, number[][]>();
    const samplesAt = (z: number) => {
      if (!sphere) {
        return [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ];
      }
      let grid = grids.get(z);
      if (!grid) {
        // A sample at least every half the horizon's reach across the tile, 3 × 3 at the least
        const across = (2 * Math.PI) / 2 ** z;
        const n = Math.min(32, Math.max(2, Math.ceil(across / Math.max(horizon / 2, 1e-3))));
        const steps = Array.from({ length: n + 1 }, (_, k) => k / n);
        grid = steps.flatMap((v) => steps.map((u) => [u, v]));
        grids.set(z, grid);
      }
      return grid;
    };
    const facing = new Vector3();
    const toCamera = new Vector3();
    // The tallest terrain, read without following it: tiles loading widen the `z` domain, and
    // picking tiles again for it would load more, without end
    const lift = untrack(() => Number(ctx.zScale(ctx.zDomain?.[1] ?? 0)) || 0);
    const target = tileSize / 2 ** zoomDelta;
    // Screen pixels a scene pixel spans a unit away (perspective), or anywhere (orthographic): the
    // camera frames the plot area, `ctx.box.height` pixels tall
    const area = untrack(() => ctx.box.height) || scene.height;
    const perspective = camera instanceof PerspectiveCamera;
    const focal = perspective ? area / 2 / Math.tan(MathUtils.degToRad(camera.fov) / 2) : 0;
    const orthoScale = perspective
      ? 0
      : (area * (camera as OrthographicCamera).zoom) /
        ((camera as OrthographicCamera).top - (camera as OrthographicCamera).bottom);

    const box = new Box3();
    const corner = new Vector3();
    const nearest = new Vector3();
    /**
     * How low and high a tile reaches: from the floor to as high as its terrain does once that's
     * known, else to the tallest.  Every tile taken to be as tall as the tallest peak, once the
     * camera's lower than it, those anywhere near would all look right in front of it, and split at
     * once.  (From the floor, so a camera placed beneath its terrain, before it's there to be placed
     * above, still sees it to load it)
     */
    const reach = (tile: Tile): [number, number] => {
      const range = sphere ? null : untrack(() => knownRange(tile));
      if (!range) return [0, lift];
      const [low, high] = untrack(() => range.map((m) => Number(ctx.zScale(m))));
      return Number.isFinite(low + high) ? [Math.min(0, low), Math.max(0, high)] : [0, lift];
    };
    /** Whether a tile is in view, and about how many screen pixels across it looks */
    const measure = (tile: Tile) => {
      const [x, y, z] = tile;
      const heights = reach(tile);
      box.makeEmpty();
      let faces = !globeCenter;
      for (const [i, j] of samplesAt(z)) {
        const lon = tileLongitude(x + i, z);
        const lat = tileLatitude(y + j, z);
        // From the ground to the tallest terrain, so a peak beside the view still counts
        for (const height of heights) {
          const [px, up, py] = place(lon, lat, height);
          if (!Number.isFinite(px) || !Number.isFinite(py)) {
            return { visible: false, size: 0, across: 0 };
          }
          box.expandByPoint(corner.set(px, up, py).add(origin));
          if (globeCenter && !faces && height === heights[0]) {
            facing.copy(corner).sub(globeCenter);
            faces = facing.dot(toCamera.copy(camera.position).sub(corner)) > 0;
          }
        }
      }
      if (!faces || !frustum.intersectsBox(box)) return { visible: false, size: 0, across: 0 };
      const across = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
      if (!perspective) return { visible: true, size: across * orthoScale, across };
      const distance = box.clampPoint(camera.position, nearest).distanceTo(camera.position);
      return { visible: true, size: (across * focal) / Math.max(distance, across * 0.25), across };
    };

    const result: Tile[] = [];
    const visit = (tile: Tile) => {
      const { visible, size, across } = measure(tile);
      if (!visible) return;
      const [x, y, z] = tile;
      const key = tile.join('/');
      // Its parts, half as wide, passed too soon to be worth loading - unless they're there
      // already (split at the last pick): moving never takes detail away, only holds more back
      const fleeting =
        speed > 0 && across / 2 / speed < shortestStay && !(sticky && lastSplit.has(key));
      const splitAt = !sticky
        ? target
        : lastLeaves.has(key)
          ? target * hysteresis
          : lastSplit.has(key)
            ? target / hysteresis
            : target;
      if (size > splitAt && z < deepest && !fleeting && result.length < 256) {
        for (const [dx, dy] of [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ])
          visit([x * 2 + dx, y * 2 + dy, z + 1]);
      } else result.push(tile);
    };
    // On a flat Web Mercator map, from the whole world: the map reaches as far as the camera
    // sees, rather than ending a little past the chart
    for (const root of wholeTiles ? [[0, 0, 0] as Tile] : rootTiles) visit(root);
    return result;
  }

  /**
   * The tiles the cameras `ahead` see that the view's camera doesn't (yet), as the view's camera
   * moves
   */
  const aheadTiles = $derived.by((): Tile[] => {
    const cameras = ahead ? [ahead].flat() : [];
    if (!viewTiles || !cameras.length) return [];
    const inView = new Set(viewTiles.map((tile) => tile.join('/')));
    const found = new Map<string, Tile>();
    for (const camera of cameras) {
      for (const tile of tilesSeenBy(camera, false, pickSpeed)) {
        const key = tile.join('/');
        if (!inView.has(key)) found.set(key, tile);
      }
    }
    return [...found.values()];
  });

  /** The tiles drawn: those the camera sees in a 3D view, else those covering the chart */
  const tiles = $derived(load || source.url ? (viewTiles ?? coverTiles) : []);

  /**
   * Coarse tiles beneath those drawn, so one still loading never leaves a hole: `rootTiles`, or
   * in a 3D view of a flat Web Mercator map (reaching as far as the camera sees), those a couple
   * of zooms coarser than the coarsest in view, under all of them (no more than 32)
   */
  const backdropTiles = $derived.by((): Tile[] => {
    if (!viewTiles?.length || !wholeTiles) return rootTiles;
    let zoom = Math.max(0, Math.min(...viewTiles.map((tile) => tile[2])) - 2);
    for (;;) {
      const under = new Map<string, Tile>();
      for (const tile of viewTiles) {
        const { tile: parent } = ancestor(tile, zoom);
        under.set(parent.join('/'), parent);
      }
      if (under.size <= 32 || zoom === 0) return [...under.values()];
      zoom--;
    }
  });

  $effect(() => onTilesChange?.(tiles));

  /**
   * The deepest zoom names are taken from in a 3D view: no deeper than the map's zoom (the
   * style's, `floor`ed)
   */
  const labelZoom = $derived(
    ctx.view ? Math.max(0, Math.floor(styleZoom + Math.log2(512 / tileSize))) : Infinity
  );

  /** The service's tiles under the view, once each: a tile's own, or its ancestor at `zoom` */
  function tilesUpTo(zoom: number) {
    const wanted = new Map<string, Tile>();
    for (const tile of tiles) {
      const { tile: dataTile } = ancestor(tile, Math.min(maxZoom, zoom));
      wanted.set(url(...dataTile), dataTile);
    }
    return wanted;
  }
  /** Those areas standing up are drawn from (the sharpest there are) */
  const standWanted = $derived(standing ? tilesUpTo(Infinity) : new Map<string, Tile>());
  /**
   * Those names are taken from, and the zoom each stands for (past the service's deepest, where
   * it's overscaled): in a 3D view, each tile's parent (those drawn are half the style's size on
   * screen, for sharper images) and no deeper than `labelZoom`, so coarser in the distance, with
   * fewer names
   */
  const labelTiles = $derived.by(() => {
    const wanted = new Map<string, Tile>();
    const zooms = new Map<string, number>();
    if (!dataWanters) return { wanted, zooms };
    for (const tile of tiles) {
      const zoom = ctx.view ? Math.max(0, Math.min(labelZoom, tile[2] - 1 - zoomDelta)) : tile[2];
      const { tile: dataTile } = ancestor(tile, Math.min(maxZoom, zoom));
      const key = url(...dataTile);
      wanted.set(key, dataTile);
      zooms.set(key, Math.max(zooms.get(key) ?? 0, zoom));
    }
    return { wanted, zooms };
  });
  const labelWanted = $derived(labelTiles.wanted);
  /** Both, to load */
  const dataWanted = $derived(new Map([...standWanted, ...labelWanted]));
  /** Their data, as it arrives (those the view has left let go of) */
  const dataLoaded = new Map<string, VectorTileData>();
  let dataVersion = $state(0);
  $effect(() => {
    const wanted = dataWanted;
    const decode = format as Exclude<typeof format, 'image'>;
    for (const key of [...dataLoaded.keys()]) if (!wanted.has(key)) dataLoaded.delete(key);
    for (const [key, tile] of wanted) {
      if (dataLoaded.has(key)) continue;
      import('../../utils/vectorTileImage.js')
        .then((code) => (vectorCode = code).loadVectorTileData(key, tile, decode))
        .then((data) => {
          if (!dataWanted.has(key)) return;
          dataLoaded.set(key, data);
          dataVersion++;
        })
        .catch(() => {});
    }
  });
  /**
   * Each wanted tile's data, or until it arrives (as the core `GeoTile` draws them), that of a
   * loaded ancestor (zoomed in), else of those it holds a zoom down (zoomed out): so labels and
   * areas standing up stay as the map zooms past a tile's zoom, rather than leaving as their tiles
   * do and coming back as the next zoom's arrive
   */
  function dataOf(wanted: Map<string, Tile>): GeoTileData[] {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    dataVersion;
    const result = new Map<string, GeoTileData>();
    const cached = (tile: Tile) => {
      const key = url(...tile);
      const data = dataLoaded.get(key) ?? vectorCode?.getCachedVectorTile(key);
      return data ? { key, tile, data } : null;
    };
    for (const [key, tile] of wanted) {
      const data = dataLoaded.get(key);
      if (data) {
        result.set(key, { key, tile, data });
        continue;
      }
      const [x, y, z] = tile;
      let found = false;
      for (let d = 1; d <= Math.min(4, z) && !found; d++) {
        const from = cached([x >> d, y >> d, z - d]);
        if (from) {
          result.set(from.key, from);
          found = true;
        }
      }
      if (found || z >= maxZoom) continue;
      for (const [dx, dy] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ]) {
        const from = cached([x * 2 + dx, y * 2 + dy, z + 1]);
        if (from) result.set(from.key, from);
      }
    }
    return [...result.values()];
  }
  const standData = $derived(dataOf(standWanted));
  const labelData = $derived(
    dataOf(labelWanted).map((data) => ({
      ...data,
      zoom: labelTiles.zooms.get(data.key) ?? data.tile[2],
    }))
  );

  /** A tile once loaded: its mesh, and the image and elevation it's made from */
  type Entry = {
    tile: Tile;
    image: HTMLImageElement | HTMLCanvasElement | null;
    imageKey: string;
    /** The ancestor its image comes from, and where in it this tile is */
    imagePart: ReturnType<typeof ancestor>;
    /** Marks laid onto it, drawn from above (see `drawDrapes`) */
    drape?: WebGLRenderTarget | null;
    /** The size and ground its `drape` was drawn for */
    drapeKey?: string;
    /** How the camera saw it as its `drape` was drawn, and its ground as a texture, for its lines */
    drapeView?: GroundView;
    drapeGround?: { heights: Float32Array; texture: DataTexture } | null;
    /** Its ground's heights, as drawn (see `arrange`) */
    ground?: Omit<DrawnGround, 'tile' | 'from'> & { onGrid: Int32Array };
    /** Drawn anew since the tiles were last arranged */
    fresh?: boolean;
    /** Changing from the ground drawn before it (see `morphFrom`) */
    morph?: Morph | null;
    /** Its own image was left undrawn, the view having left it before its turn (see `nextTurn`) */
    dropped?: boolean;
    elevation: {
      data: ElevationTile;
      part: ReturnType<typeof ancestor>;
      range: [number, number];
    } | null;
    mesh: Mesh<BufferGeometry, MeshBasicMaterial | MeshLambertMaterial> | null;
    /** The skirt below its terrain's edges, on its mesh (see `skirtOf`) */
    skirt: Mesh<BufferGeometry, MeshBasicMaterial | MeshLambertMaterial> | null;
    /** Its vector tile's lines, drawn as lines over it (see `vectorLines`) */
    lines: Group | null;
    outline: LineSegments | null;
    /** Stops the pointer picking it for the tooltip */
    unpick: (() => void) | null;
    /**
     * Its image (and elevation) has arrived, or failed to.  Drawn before then, it's a stand-in:
     * drawn from an ancestor's while its own load
     */
    loaded: boolean;
    /** No longer wanted, but shown until the tiles taking its place are drawn */
    stale: boolean;
    /**
     * One of the coarse tiles beneath the map (see `backdropTiles`), a little beneath the terrain, and
     * shown only while a tile over it has yet to be drawn
     */
    backdrop: boolean;
    /** When it began fading in, while it is */
    fading: number | null;
  };
  /**
   * How a tile's ground changes from what was drawn before it: from its heights (on this one's
   * grid), and its image (by its key), since when
   */
  type Morph = {
    heights: Float32Array | null;
    imageKey: string | null;
    progress: (now: number) => number;
  };
  /** Every tile wanted, loaded or loading, by its images' URLs */
  const entries = new Map<string, Entry>();
  const group = new Group();
  layer.add(group);

  /** Bumped as tiles load or go, for what depends on all of them (ex. the elevation's range) */
  let version = $state(0);

  /** Textures shared by tiles showing parts of one image, until none does */
  const textures = new Map<string, { texture: Texture; users: number }>();
  function takeTexture(key: string, image: HTMLImageElement | HTMLCanvasElement) {
    let entry = textures.get(key);
    if (!entry) {
      const texture = new Texture(image);
      texture.colorSpace = SRGBColorSpace;
      texture.magFilter = LinearFilter;
      texture.minFilter = LinearMipmapLinearFilter;
      texture.anisotropy = 4;
      texture.needsUpdate = true;
      entry = { texture, users: 0 };
      textures.set(key, entry);
    }
    entry.users++;
    return entry.texture;
  }
  function releaseTexture(key: string) {
    const entry = textures.get(key);
    if (!entry || --entry.users > 0) return;
    entry.texture.dispose();
    textures.delete(key);
  }

  /**
   * The grid of points across a tile, placed through the projection (or on the globe).  Built
   * straight into typed arrays: a tile's made again as it loads, and a 64 × 64 grid's thousands
   * of points add up across many
   */
  function geometryOf(entry: Entry) {
    const [x, y, z] = entry.tile;
    // With elevation, a point for each of its pixels across the tile, up to 64: a tile past the
    // service's deepest zoom (ex. close to the camera) covers only a few of them, and a finer grid
    // would only add points along the same slopes
    const n =
      segments ??
      (entry.elevation
        ? 2 **
          MathUtils.clamp(
            Math.ceil(Math.log2(entry.elevation.part.size * entry.elevation.data.width)),
            2,
            6
          )
        : 16);
    const row = n + 1;
    const place = placer(ctx, sphere);
    const height = heights(entry);

    // The grid, then (with elevation) a skirt hanging below each edge, so neighbors' slightly
    // different edge heights don't open cracks between them
    // In the mesh's height units: meters (a twentieth of the tile's rise, and some), or pixels
    const skirt = !entry.elevation
      ? 0
      : inMeters
        ? (entry.elevation.range[1] - entry.elevation.range[0]) * 0.05 + 10
        : 4 * scene.unit + 2;
    // On a globe, the tiles along the top and bottom of the world reach on to the poles: Web
    // Mercator stops short of them (at about 85°), which would leave a hole at each.  The tile's
    // edge row of pixels is drawn on out to the pole, and its edge's heights level off to their
    // middle there.
    const north = !!sphere && y === 0;
    const south = !!sphere && y === (1 << z) - 1;
    const capRows = Math.max(2, Math.ceil(n / 8));
    const sides = skirt ? 4 - (north ? 1 : 0) - (south ? 1 : 0) : 0;
    const caps = (north ? 1 : 0) + (south ? 1 : 0);

    // Each side's skirt: its edge's points (copies of them, so lighting the edge doesn't take in
    // the skirt) over the same points dropped
    const count = row * row + caps * (capRows + 1) * row + sides * 2 * row;
    // (Placed in doubles, so normals found from them are as precise as before they're stored)
    const positions = new Float64Array(3 * count);
    const uvs = new Float32Array(2 * count);
    const valid = new Uint8Array(count);
    // Each point's on the grid (a skirt's its edge's), to light it as that
    const onGrid = new Int32Array(count);
    const index = new (count > 65535 ? Uint32Array : Uint16Array)(
      6 * (n * n + caps * capRows * n + sides * n)
    );
    let points = 0;
    let indices = 0;
    // The skirt's triangles, after the ground's (drawn apart from it, see `skirtOf`)
    let skirtFrom = 0;

    const { u0, v0, size } = entry.imagePart;
    const heightAt = new Float32Array(row * row);
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) heightAt[j * row + i] = height(i / n, j / n);

    // On a flat map placing tiles whole, a point's place across and down from the tile's corners'
    // (as the projection would place it, without projecting each)
    const corner = (i: number, j: number) =>
      place(tileLongitude(x + i, z), tileLatitude(y + j, z), 0);
    const corners = wholeTiles ? [corner(0, 0), corner(1, 0), corner(0, 1)] : null;
    const push = (px: number, up: number, py: number, u: number, v: number, grid: number) => {
      const o = points;
      positions[3 * o] = px;
      positions[3 * o + 1] = up;
      positions[3 * o + 2] = py;
      uvs[2 * o] = u;
      uvs[2 * o + 1] = v;
      onGrid[o] = grid;
      valid[o] = Number.isFinite(px) && Number.isFinite(py) && Number.isFinite(up) ? 1 : 0;
      return points++;
    };
    const vertex = (i: number, j: number, drop = 0) => {
      const up = heightAt[j * row + i] - drop;
      const u = u0 + (i / n) * size;
      const v = 1 - (v0 + (j / n) * size);
      if (corners) {
        const a = corners[0];
        const s = i / n;
        const t = j / n;
        return push(
          a[0] + s * (corners[1][0] - a[0]) + t * (corners[2][0] - a[0]),
          up,
          a[2] + s * (corners[1][2] - a[2]) + t * (corners[2][2] - a[2]),
          u,
          v,
          j * row + i
        );
      }
      const [px, pup, py] = place(tileLongitude(x + i / n, z), tileLatitude(y + j / n, z), up);
      return push(px, pup, py, u, v, j * row + i);
    };
    const quad = (a: number, b: number, c: number, d: number) => {
      if (!(valid[a] && valid[b] && valid[c] && valid[d])) return;
      index[indices++] = a;
      index[indices++] = c;
      index[indices++] = b;
      index[indices++] = b;
      index[indices++] = c;
      index[indices++] = d;
    };

    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) vertex(i, j);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const a = j * row + i;
        quad(a, a + 1, a + row, a + row + 1);
      }
    }

    const cap = (edge: number, pole: number) => {
      const edgeLatitude = tileLatitude(y + edge / n, z);
      let middle = 0;
      for (let i = 0; i <= n; i++) middle += heightAt[edge * row + i];
      middle /= row;
      const v = 1 - (v0 + (edge / n) * size);
      const start = points;
      for (let r = 0; r <= capRows; r++) {
        const t = r / capRows;
        const latitude = edgeLatitude + (pole - edgeLatitude) * t;
        for (let i = 0; i <= n; i++) {
          const [px, up, py] = place(
            tileLongitude(x + i / n, z),
            latitude,
            heightAt[edge * row + i] * (1 - t) + middle * t
          );
          push(px, up, py, u0 + (i / n) * size, v, -1);
        }
      }
      // Row by row from the edge, wound as the grid is (its northern row first)
      const at = (r: number, i: number) => start + r * row + i;
      for (let r = 0; r < capRows; r++) {
        const [above, below] = pole > 0 ? [r + 1, r] : [r, r + 1];
        for (let i = 0; i < n; i++)
          quad(at(above, i), at(above, i + 1), at(below, i), at(below, i + 1));
      }
    };
    if (north) cap(0, 90);
    if (south) cap(n, -90);

    skirtFrom = indices;
    if (skirt) {
      // Facing out from the tile, as its neighbors' cracks are seen into
      const side = (at: (k: number) => [number, number]) => {
        const top = points;
        for (let k = 0; k <= n; k++) vertex(...at(k));
        const bottom = points;
        for (let k = 0; k <= n; k++) {
          const [i, j] = at(k);
          vertex(i, j, skirt);
        }
        for (let k = 0; k < n; k++) quad(top + k + 1, top + k, bottom + k + 1, bottom + k);
      };
      // (Not along an edge reaching on to a pole)
      if (!north) side((k) => [k, 0]);
      side((k) => [n, k]);
      if (!south) side((k) => [n - k, n]);
      side((k) => [0, n - k]);
    }

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
    geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
    geometry.setIndex(new BufferAttribute(index.subarray(0, skirtFrom), 1));
    if (sphere) geometry.computeVertexNormals();
    else if (entry.elevation || standing) {
      geometry.setAttribute(
        'normal',
        new BufferAttribute(gridNormals(positions, valid, onGrid, n), 3)
      );
    }
    // (Only a flat map's, whose points are straight above each other: see `morphFrom`)
    const drawn = entry.elevation && inMeters ? { n, heights: heightAt, onGrid } : undefined;
    geometry.userData.n = n;
    geometry.userData.whole = geometry.index!.array;
    if (indices === skirtFrom) return { geometry, skirt: null, ground: drawn };

    // The same points, by triangles of its own
    const below = new BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes))
      below.setAttribute(name, attribute);
    below.setIndex(new BufferAttribute(index.subarray(skirtFrom, indices), 1));
    if (sphere) {
      // Lit as the edge it hangs from (its own points are in no ground's triangle)
      const normal = geometry.getAttribute('normal');
      for (let v = 0; v < count; v++) {
        const o = onGrid[v];
        if (o >= 0 && o !== v) normal.setXYZ(v, normal.getX(o), normal.getY(o), normal.getZ(o));
      }
    }
    return { geometry, skirt: below, ground: drawn };
  }

  /**
   * A flat map's tile's grid's normals, as `computeVertexNormals` finds them (quicker, knowing the
   * grid): each point's the sum of its triangles' (those drawn), and a skirt's points' those of the
   * edge they hang from
   */
  function gridNormals(
    positions: ArrayLike<number>,
    valid: Uint8Array,
    onGrid: Int32Array,
    n: number
  ) {
    const row = n + 1;
    const grid = new Float64Array(3 * row * row);
    // A triangle's normal, `(c - b) × (a - b)` as three.js finds it, added to each of its points
    const face = (a: number, b: number, c: number) => {
      const ia = 3 * a;
      const ib = 3 * b;
      const ic = 3 * c;
      const ux = positions[ic] - positions[ib];
      const uy = positions[ic + 1] - positions[ib + 1];
      const uz = positions[ic + 2] - positions[ib + 2];
      const vx = positions[ia] - positions[ib];
      const vy = positions[ia + 1] - positions[ib + 1];
      const vz = positions[ia + 2] - positions[ib + 2];
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      grid[ia] += nx;
      grid[ia + 1] += ny;
      grid[ia + 2] += nz;
      grid[ib] += nx;
      grid[ib + 1] += ny;
      grid[ib + 2] += nz;
      grid[ic] += nx;
      grid[ic + 1] += ny;
      grid[ic + 2] += nz;
    };
    // Each quad's two triangles, as the grid's index winds them
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const a = j * row + i;
        const b = a + 1;
        const c = a + row;
        const d = a + row + 1;
        if (!(valid[a] && valid[b] && valid[c] && valid[d])) continue;
        face(a, c, b);
        face(b, c, d);
      }
    }
    const normals = new Float32Array(3 * onGrid.length);
    for (let v = 0; v < onGrid.length; v++) {
      const o = 3 * onGrid[v];
      const length = o < 0 ? 0 : Math.hypot(grid[o], grid[o + 1], grid[o + 2]);
      if (!(length > 0)) normals[3 * v + 1] = 1;
      else {
        normals[3 * v] = grid[o] / length;
        normals[3 * v + 1] = grid[o + 1] / length;
        normals[3 * v + 2] = grid[o + 2] / length;
      }
    }
    return normals;
  }

  /**
   * A tile's height (in pixels, out from the globe on one) at `u` / `v`, shares of it across and
   * down: its elevation through the `z` scale, else flat
   */
  function heights(entry: Entry) {
    const zScale = ctx.zScale;
    const zero = sphere ? Number(zScale(0)) : 0;
    const raw = inMeters;
    // The backdrop sunk a little, so its coarse terrain doesn't show through finer tiles over it
    // (higher in a valley, as it smooths it)
    const sink = entry.backdrop ? backdropSink : 0;
    return (u: number, v: number) => {
      if (!entry.elevation) return 0;
      const { data, part } = entry.elevation;
      const meters = sampleElevation(data, part.u0 + u * part.size, part.v0 + v * part.size) - sink;
      return raw ? meters : Number(zScale(meters)) - zero;
    };
  }

  /** A tile's key among `groundTiles` (a number, quicker to find than a string) */
  const groundKey = (x: number, y: number, z: number) => (z * 2 ** 24 + y) * 2 ** 24 + x;

  /**
   * The tiles drawn with elevation, by their `groundKey`, and their zooms, deepest first, and the
   * highest any reaches (in meters)
   */
  const groundTiles = $derived.by(() => {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    version;
    const byKey = new Map<number, Entry>();
    const zooms = new Set<number>();
    let top = -Infinity;
    if (!elevation) return { byKey, zooms: [], top };
    for (const entry of entries.values()) {
      if (!entry.elevation || !entry.mesh || entry.backdrop) continue;
      const [x, y, z] = entry.tile;
      byKey.set(groundKey(x, y, z), entry);
      zooms.add(z);
      top = Math.max(top, entry.elevation.range[1]);
    }
    return { byKey, zooms: [...zooms].sort((a, b) => b - a), top };
  });

  /** Where a longitude / latitude is in Web Mercator, as shares of the world across and down */
  function mercatorWorld(longitude: number, latitude: number): [number, number] {
    const sin = Math.sin((latitude * Math.PI) / 180);
    return [(longitude + 180) / 360, 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)];
  }

  /**
   * The ground's height (in the chart's `z`) at a spot of the world (as shares of it across and
   * down): the sharpest tile drawn there with elevation's, else `0`.  Made once for many spots.
   */
  const groundAt = $derived.by(() => {
    const { byKey, zooms } = groundTiles;
    const zScale = ctx.zScale;
    // (Built in meters, scaled as each mesh is)
    const zero = Number(zScale(0)) || 0;
    const k = (Number(zScale(1)) || 0) - zero;
    const toZ = isScaleLinear(zScale)
      ? (m: number) => m * k + zero
      : (m: number) => Number(zScale(m));
    const sizes = zooms.map((z) => 2 ** z);
    // Each zoom's tiles' bounds (as shares of the world), to pass over those far from a spot
    const bounds = zooms.map(() => [Infinity, Infinity, -Infinity, -Infinity]);
    for (const [, entry] of byKey) {
      const [x, y, z] = entry.tile;
      const b = bounds[zooms.indexOf(z)];
      const size = 2 ** -z;
      b[0] = Math.min(b[0], x * size);
      b[1] = Math.min(b[1], y * size);
      b[2] = Math.max(b[2], (x + 1) * size);
      b[3] = Math.max(b[3], (y + 1) * size);
    }
    return (wx: number, wy: number) => {
      for (let z = 0; z < zooms.length; z++) {
        const b = bounds[z];
        if (wx < b[0] || wy < b[1] || wx >= b[2] || wy >= b[3]) continue;
        const fx = wx * sizes[z];
        const fy = wy * sizes[z];
        const x = Math.floor(fx);
        const y = Math.floor(fy);
        const elevation = byKey.get(groundKey(x, y, zooms[z]))?.elevation;
        if (!elevation) continue;
        const { data, part } = elevation;
        return toZ(
          sampleElevation(data, part.u0 + (fx - x) * part.size, part.v0 + (fy - y) * part.size)
        );
      }
      return 0;
    };
  });

  /** The ground's height at a longitude / latitude: the sharpest tile drawn there with elevation's */
  function ground(longitude: number, latitude: number) {
    if (!groundTiles.zooms.length) return 0;
    return groundAt(...mercatorWorld(longitude, latitude));
  }

  /**
   * How steep the ground is taken to be at most (rising over running, true to the world, before
   * the `z` scale exaggerates it): how far along a line of sight `hidden` skips where it's above
   * the ground
   */
  const steepest = 2;
  /** How many points along a line of sight `hidden` samples the ground at, at most */
  const hiddenSteps = 200;

  /**
   * What `hidden` reads, once for each frame's labels: the ground's height at a spot of the chart
   * (`x` across, `y` down: found in the world straight from there, on a flat map placing tiles
   * whole), how steep it can be there in the chart's pixels, and its highest
   */
  const sight = $derived.by(() => {
    const projection = ctx.geo.projection;
    const invert = projection?.invert;
    const { zooms, top } = groundTiles;
    if (!projection || !invert || !zooms.length || sphere) return null;
    const viaInvert = (x: number, y: number) => {
      const at = invert([x, y]);
      return at ? mercatorWorld(at[0], at[1]) : null;
    };
    // The middle of the plot, and spots a pixel across and down from it
    const [mx, my] = [ctx.width / 2, ctx.height / 2];
    const middle = invert([mx, my]);
    const [o, across, down] = [viaInvert(mx, my), viaInvert(mx + 1, my), viaInvert(mx, my + 1)];
    if (!middle || !o || !across || !down) return null;
    const [ax, ay] = [across[0] - o[0], across[1] - o[1]];
    const [bx, by] = [down[0] - o[0], down[1] - o[1]];
    const ground = groundAt;
    const heightAt = wholeTiles
      ? (x: number, y: number) =>
          ground(o[0] + (x - mx) * ax + (y - my) * bx, o[1] + (x - mx) * ay + (y - my) * by)
      : (x: number, y: number) => {
          const at = viaInvert(x, y);
          return at ? ground(at[0], at[1]) : 0;
        };
    // Pixels across a meter there (a hundredth of a degree north being 1113 meters), and up one
    const north = projection([middle[0], middle[1] + 0.01]);
    const there = projection(middle);
    if (!north || !there) return null;
    const acrossMeter = Math.hypot(north[0] - there[0], north[1] - there[1]) / 1113.2;
    const [low, high] = (ctx.zDomain ?? [0, 1]).map(Number);
    const upMeter = Math.abs(
      (Number(ctx.zScale(high)) - Number(ctx.zScale(low))) / (high - low || 1)
    );
    if (!(acrossMeter > 0)) return null;
    return {
      heightAt,
      slope: (steepest * upMeter) / acrossMeter,
      top: Number(ctx.zScale(top)),
    };
  });

  // The camera kept above the terrain, on a flat map
  $effect(() => scene.addGround((x, y) => sight?.heightAt(x, y) ?? null));

  /**
   * Whether the terrain hides a point of the chart (`x` across, `y` down, `z` up) from the camera:
   * the ground rising above the line of sight somewhere along it, on a flat map
   */
  function hidden(x: number, y: number, z: number) {
    // (Without terrain, before reading the camera: called for each label's points)
    if (!groundTiles.zooms.length || sphere) return false;
    const camera = scene.camera;
    const look = sight;
    if (!camera || !look) return false;
    const { heightAt, slope, top } = look;
    // The camera in the chart's coordinates, and the line of sight from it
    const ex = camera.position.x - scene.root.position.x;
    const ey = camera.position.z - scene.root.position.z;
    const ez = camera.position.y - scene.root.position.y;
    const [dx, dy, dz] = [x - ex, y - ey, z - ez];
    const run = Math.hypot(dx, dy);
    if (!run) return false;
    // Along it, short of the point itself (just above the ground), from where it comes down to
    // the highest ground: at each spot, on as far as the ground could rise to it, so seldom where
    // it's well above the ground and often where near (as a ridge it passes just over)
    let t = ez <= top ? 0 : dz < 0 ? (ez - top) / -dz : 1;
    const end = 0.98;
    // How fast the ground could close in on it, a pixel across
    const closing = Math.max(slope - dz / run, slope / 10);
    while (t < end) {
      const gap = ez + dz * t + 1 - heightAt(ex + dx * t, ey + dy * t);
      if (gap < 0) return true;
      t += Math.max(1 / hiddenSteps, gap / closing / run);
    }
    return false;
  }

  /**
   * On a flat map with a linear `z` scale, tiles are built with their heights in meters, and the
   * scale applied as each mesh's own height scale and offset: so a new `z` scale (as tiles load,
   * or an exaggeration changes) only rescales them, rather than building every tile again
   */
  const inMeters = $derived(!sphere && isScaleLinear(ctx.zScale));
  /** The `z` scale as a scale and offset, `meters × k + b` pixels */
  const heightScale = $derived.by(() => {
    const zero = Number(ctx.zScale(0)) || 0;
    const k = (Number(ctx.zScale(1)) || 0) - zero;
    // Flattened to nothing would leave nothing to pick (it can't be inverted)
    return { k: Math.abs(k) > 1e-9 ? k : 1e-9, b: zero };
  });

  /**
   * A tile's mesh scaled to the `z` scale (in meters), and layered by how sharp it is: where tiles
   * overlap (ex. tiles left behind under those taking their place, stand-ins, and the backdrop),
   * the sharpest shows, and tiles drawn from their own image over all.  Not by depth: a coarser
   * tile's terrain smooths a canyon over, hundreds of meters above the river a sharper one shows.
   * With terrain, by leaving out of each the ground another shows (see `arrange`), so which is in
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
    const from = 2 * entry.imagePart.tile[2] + (entry.stale ? 1 : 0);
    const terrain = !!entry.elevation && !entry.backdrop;
    const rank = !back || terrain ? 255 : (entry.backdrop ? backdropRank : skirtRank) + 1 + from;
    if (terrain) arrangeSoon();
    rankLayer(mesh, rank, entry.fading != null);
    if (entry.skirt) entry.skirt.renderOrder = -(entry.backdrop ? backdropRank : skirtRank);
    // Its lines only where it's drawn, over all ranked so (not where a sharper tile hides it)
    for (const object of entry.lines?.children ?? []) {
      const material = (object as LineSegments2).material;
      material.stencilWrite = true;
      material.stencilRef = rank;
      material.stencilFunc = EqualStencilFunc;
      material.stencilZPass = material.stencilFail = material.stencilZFail = KeepStencilOp;
    }
    if (inMeters) {
      mesh.scale.set(1, heightScale.k, 1);
      mesh.position.set(0, heightScale.b, 0);
    } else {
      mesh.scale.set(1, 1, 1);
      mesh.position.set(0, 0, 0);
    }
  }

  /** Whether the tiles are to be arranged before the next frame */
  let arranging = false;
  function arrangeSoon() {
    if (arranging) return;
    arranging = true;
    queueMicrotask(() => {
      arranging = false;
      arrange();
    });
  }

  /** The ground drawn as last arranged: its tiles' heights, and images (kept for those after) */
  let shown: (DrawnGround & { imageKey: string; imagePart: Entry['imagePart'] })[] = [];

  /**
   * Show each spot of the terrain from one tile, the sharpest there (see `fit`): others over the
   * same ground hidden, or that part of them left out.  And those showing now where another did
   * change from it, rather than all at once (see `morphFrom`)
   */
  function arrange() {
    const terrain: { tile: Tile; order: number; entry: Entry }[] = [];
    for (const entry of entries.values()) {
      if (!entry.mesh || !entry.elevation || entry.backdrop) continue;
      const back = entry.stale || !entry.loaded;
      const order = back ? 2 * entry.imagePart.tile[2] + (entry.stale ? 1 : 0) : 255;
      terrain.push({ tile: entry.tile, order, entry });
    }
    const now = performance.now();
    const before = drawnGround(shown, now);
    const next: typeof shown = [];
    for (const [{ entry }, holes] of arrangeGround(terrain)) {
      const mesh = entry.mesh!;
      const revealed = holes && (entry.fresh || !mesh.visible);
      mesh.visible = !!holes;
      if (!holes) continue;
      const { userData } = mesh.geometry;
      const cut = holes.map((hole) => hole.join('/')).join(' ');
      if (cut !== (userData.cut ?? '')) {
        userData.cut = cut;
        const index = holes.length
          ? cutGround(userData.whole, userData.n, entry.tile, holes)
          : userData.whole;
        mesh.geometry.setIndex(new BufferAttribute(index, 1));
      }
      if (!entry.ground) continue;
      if (revealed) morphFrom(entry, before, now);
      entry.fresh = false;
      next.push({
        tile: entry.tile,
        n: entry.ground.n,
        heights: entry.ground.heights,
        from: entry.morph?.heights
          ? { heights: entry.morph.heights, progress: entry.morph.progress }
          : null,
        imageKey: entry.imageKey,
        imagePart: entry.imagePart,
      });
      takeTexture(entry.imageKey, entry.image!);
    }
    for (const { imageKey } of shown) releaseTexture(imageKey);
    shown = next;
    scene.invalidate();
  }

  /** How long the ground takes to change from one tile's to another's */
  const morphDuration = 300;
  let morphFrame = 0;

  /**
   * Change a tile now showing from the ground drawn there before it: its heights (and how they're
   * lit), and where one tile's image covered it, its image.  Each opaque all along, unlike one
   * fading in over the other, whose peaks would show through
   */
  function morphFrom(
    entry: Entry,
    before: ReturnType<typeof drawnGround<(typeof shown)[number]>>,
    now: number
  ) {
    endMorph(entry);
    const uniforms = entry.mesh!.material.userData.drape;
    const { ground, tile } = entry;
    if (!shown.length || !uniforms || !ground) return;
    const { n, heights, onGrid } = ground;
    const old = before.heightsOn(tile, n, heights);
    // As good as the same (under a third of a pixel, at the map's own scale)
    const least = 0.3 / Math.abs(heightScale.k);
    const reshaped = old.some((height, i) => Math.abs(height - heights[i]) > least);
    const over = before.over(tile);
    const repainted = !!over && over.imageKey !== entry.imageKey && textures.has(over.imageKey);
    if (!reshaped && !repainted) return;

    uniforms.reshaped.value = reshaped ? 1 : 0;
    if (reshaped) {
      const { geometry } = entry.mesh!;
      const position = geometry.getAttribute('position');
      const from = new Float32Array(position.array);
      const fromHeight = new Float32Array(position.count);
      for (let v = 0; v < position.count; v++) {
        const change = onGrid[v] < 0 ? 0 : old[onGrid[v]] - heights[onGrid[v]];
        fromHeight[v] = from[3 * v + 1] += change;
      }
      const normals = gridNormals(from, new Uint8Array(position.count).fill(1), onGrid, n);
      for (const part of [geometry, entry.skirt?.geometry]) {
        part?.setAttribute('lcFromHeight', new BufferAttribute(fromHeight, 1));
        part?.setAttribute('lcFromNormal', new BufferAttribute(normals, 3));
      }
    }
    if (repainted) {
      // Where this tile is in that image, from where it is in its own
      const [x, y, z] = tile;
      const share = 2 ** (over.tile[2] - z);
      const size = share * over.imagePart.size;
      const u = over.imagePart.u0 + (x * share - over.tile[0]) * over.imagePart.size;
      const v = over.imagePart.v0 + (y * share - over.tile[1]) * over.imagePart.size;
      const own = entry.imagePart;
      const k = size / own.size;
      uniforms.fromMap.value = textures.get(over.imageKey)!.texture;
      textures.get(over.imageKey)!.users++;
      // (An image's `v` runs up)
      uniforms.fromUv.value.set(k, k, u - own.u0 * k, 1 - v - k * (1 - own.v0));
      uniforms.fromMapOn.value = 1;
    }
    uniforms.morph.value = 0;
    entry.morph = {
      heights: reshaped ? old : null,
      imageKey: repainted ? over.imageKey : null,
      progress: (at) =>
        MathUtils.smoothstep(MathUtils.clamp((at - now) / morphDuration, 0, 1), 0, 1),
    };
    if (!morphFrame) morphFrame = requestAnimationFrame(morphOn);
  }

  function morphOn(now: number) {
    morphFrame = 0;
    let more = false;
    for (const entry of entries.values()) {
      if (!entry.morph) continue;
      const t = entry.morph.progress(now);
      if (t < 1) {
        entry.mesh!.material.userData.drape.morph.value = t;
        more = true;
      } else endMorph(entry);
    }
    scene.invalidate();
    if (more) morphFrame = requestAnimationFrame(morphOn);
  }

  /** As it is once changed */
  function endMorph(entry: Entry) {
    if (!entry.morph) return;
    const { imageKey } = entry.morph;
    entry.morph = null;
    const uniforms = entry.mesh!.material.userData.drape;
    uniforms.morph.value = 1;
    uniforms.reshaped.value = 0;
    uniforms.fromMapOn.value = 0;
    uniforms.fromMap.value = null;
    if (imageKey) releaseTexture(imageKey);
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

  /** The tile's edge, following its terrain a little above it, for `debug` */
  function outlineOf(entry: Entry) {
    const [x, y, z] = entry.tile;
    const place = placer(ctx, sphere);
    const height = heights(entry);
    // A little above it, in the mesh's height units
    const lift = (2 * scene.unit) / (inMeters ? heightScale.k : 1);
    const steps = 16;
    // Around the edge: along the top, down the right, back along the bottom, up the left
    const edge: [number, number][] = [];
    for (let k = 0; k < steps; k++) edge.push([k / steps, 0]);
    for (let k = 0; k < steps; k++) edge.push([1, k / steps]);
    for (let k = 0; k < steps; k++) edge.push([1 - k / steps, 1]);
    for (let k = 0; k <= steps; k++) edge.push([0, 1 - k / steps]);
    const points: number[] = [];
    for (let k = 0; k < edge.length - 1; k++) {
      for (const [u, v] of [edge[k], edge[k + 1]]) {
        points.push(...place(tileLongitude(x + u, z), tileLatitude(y + v, z), height(u, v) + lift));
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
    return new LineSegments(geometry, outlineMaterial);
  }
  const outlineMaterial = new LineBasicMaterial({ color: 0xff3366 });

  /**
   * A vector tile's lines over a tile drawn from it (see `vectorLines`): a style's lines each, in
   * the tile's own coordinates (`[0, 1]` across and down), placed by `placeLines`.  In front of its
   * image, drawn after every tile's (where theirs show), a style's over those before it.  Where a
   * style's lines cross or meet, each pixel blended once (as a canvas strokes a path), so a
   * translucent line doesn't darken where its segments overlap.
   */
  function linesOf(entry: Entry) {
    const from = entry.image instanceof HTMLCanvasElement ? imageLines.get(entry.image) : undefined;
    if (!from || !vectorCode) return null;
    // The tile's part of its image's part of the vector tile
    const { u0, v0, size } = entry.imagePart;
    const part = {
      u0: from.part.u0 + u0 * from.part.size,
      v0: from.part.v0 + v0 * from.part.size,
      size: from.part.size * size,
    };
    const result = new Group();
    result.matrixAutoUpdate = false;
    // The tile's plane, found once a frame for all its lines
    const plane: LinePlane = { value: new Vector4() };
    let planeAt = -1;
    const styleCount = untrack(() => styled?.style.layers.length) ?? 0;
    for (const style of from.styles) {
      const lines = vectorCode.vectorTileLines(from.data, style, part);
      if (!lines) continue;
      const { segments } = lines;
      const positions = new Float32Array((segments.length / 2) * 3);
      for (let i = 0, j = 0; i < segments.length; i += 2, j += 3) {
        positions[j] = segments[i];
        positions[j + 2] = segments[i + 1];
      }
      const geometry = new LineSegmentsGeometry();
      geometry.setPositions(positions);
      geometry.setColors(lines.colors);
      setLineAlphas(geometry, lines.alphas);
      const material = new LineMaterial({
        vertexColors: true,
        transparent: true,
        // Each pixel once: a style's lines at one depth, its later ones failing where it's drawn
        depthWrite: true,
        depthFunc: LessDepth,
      });
      useLineAlphas(material);
      // In front of the tile, and of the styles before it: in other tiles too, whichever of them
      // each has lines of, where one's reach past its edge (a map style's, then `GeoTileLayer`s')
      const { order } = style;
      useLinePlane(material, plane, order >= 1e6 ? styleCount + order - 1e6 : order);
      if (lines.caps) {
        setLineCaps(geometry, lines.caps);
        useLineCaps(material);
      }
      const object = new LineSegments2(geometry, material);
      object.userData.style = style;
      object.userData.zoom = entry.tile[2];
      const before = object.onBeforeRender;
      // (Called with the camera too, as any object's, though `LineSegments2` is typed without it)
      (object as Object3D).onBeforeRender = (renderer, _scene, camera) => {
        before.call(object, renderer);
        if (planeAt === renderer.info.render.frame) return;
        planeAt = renderer.info.render.frame;
        setLinePlane(plane, object.matrixWorld, camera, renderer);
      };
      if (lines.distances) {
        material.dashed = true;
        setLineDistances(geometry, lines.distances);
      }
      // After every tile (fading in or not), so each tile's lines show only where it does, and
      // in their styles' order across tiles (a map style's, then its `GeoTileLayer`s')
      const slot = style.order >= 1e6 ? 5000 + (style.order - 1e6) : style.order;
      object.renderOrder = -0.4 + Math.min(slot, 30000) * 1e-5;
      // (The tile's picked rather than its lines)
      object.raycast = () => {};
      lookLines(object);
      result.add(object);
    }
    return result;
  }

  /**
   * A map style's lines' widths, dashes and opacities at its zoom now (as the core `GeoTile` draws
   * them), by its layers' ids: so they widen as the map zooms in, as its own tiles' don't.  Dashes
   * in pixels of the map as large as it is at zoom 0 (its tiles 512 across): those of the map stay
   * the same between zoom levels.
   */
  const lineLooks = $derived.by(() => {
    const result = new Map<string, { width: number; opacity: number; dash: number[] | null }>();
    if (!vectorLines) return result;
    const scale = 2 ** styleZoom;
    for (const l of styleLayers) {
      if (l.kind !== 'line' && l.kind !== 'fill') continue;
      const props = l.props as GeoTileLayerProps;
      result.set(l.id, {
        width: l.drawn ? (props.strokeWidth ?? 1) : 0,
        opacity: (props.strokeOpacity ?? 1) * (props.opacity ?? 1),
        dash: dashOf(props.strokeDasharray)?.map((d) => d / scale) ?? null,
      });
    }
    return result;
  });

  /** A style's lines at their width and opacity now (see `lineLooks`), and `opacity` */
  function lookLines(object: Object3D) {
    const lines = object as LineSegments2;
    const style = lines.userData.style as VectorTileStyle;
    const now = style.id ? untrack(() => lineLooks).get(style.id) : undefined;
    const width = now?.width ?? style.strokeWidth;
    const alpha = (now?.opacity ?? style.strokeOpacity) * untrack(() => opacity);
    const material = lines.material;
    material.linewidth = width;
    material.opacity = alpha;
    lines.visible = width > 0 && alpha > 0;
    if (style.dash) {
      // A map style's as shares of the tile (as its lines are measured), to stay where they are
      // along it however large it's drawn; others in screen pixels (see `placeLines`)
      const tile = now?.dash ? 512 / 2 ** (lines.userData.zoom as number) : 1;
      const [dash, gap = dash] = now?.dash ?? style.dash;
      material.dashSize = dash / tile;
      material.gapSize = gap / tile;
      lines.userData.dashesInTile = !!now?.dash;
    }
  }

  $effect(() => {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    [lineLooks, opacity];
    untrack(() => {
      for (const entry of entries.values()) entry.lines?.children.forEach(lookLines);
    });
    scene.invalidate();
  });

  /** A tile's lines placed with it: its corners where the projection puts them */
  function placeLines(entry: Entry) {
    const lines = entry.lines;
    if (!lines) return;
    const [x, y, z] = entry.tile;
    const place = placer(ctx, sphere);
    const at = (u: number, v: number) => place(tileLongitude(x + u, z), tileLatitude(y + v, z), 0);
    const [ax, ay, az] = at(0, 0);
    const [bx, by, bz] = at(1, 0);
    const [cx, cy, cz] = at(0, 1);
    // From `[u, 0, v]` to the scene (as the mesh's own coordinates)
    lines.matrix.set(
      bx - ax,
      0,
      cx - ax,
      ax,
      by - ay,
      1,
      cy - ay,
      ay,
      bz - az,
      0,
      cz - az,
      az,
      0,
      0,
      0,
      1
    );
    lines.matrixWorldNeedsUpdate = true;
    // Dashes in screen pixels: the pixels across the tile on screen (where the view's fitted)
    const pixels = Math.hypot(bx - ax, bz - az) / (scene.unit || 1);
    for (const object of lines.children) {
      const material = (object as LineSegments2).material;
      if (material.dashed) material.dashScale = object.userData.dashesInTile ? 1 : pixels;
    }
  }

  /**
   * Terrain taking marks laid onto it (see `SceneState.draped`): an image of them over its own,
   * placed by where on the ground each of its points is (`rect`, across and down), and shown
   * after it's lit, in their own colors.  And changing from what was drawn there before it (see
   * `morphFrom`)
   */
  function drapeable(material: MeshBasicMaterial | MeshLambertMaterial) {
    const uniforms = {
      drapeMap: { value: null as Texture | null },
      drapeRect: { value: new Vector4(0, 0, 1, 1) },
      drapeOn: { value: 0 },
      // How far along it is, and which are changing: its heights, its image
      morph: { value: 1 },
      reshaped: { value: 0 },
      fromMap: { value: null as Texture | null },
      fromUv: { value: new Vector4(1, 1, 0, 0) },
      fromMapOn: { value: 0 },
    };
    material.userData.drape = uniforms;
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform vec4 drapeRect;
          uniform float morph;
          uniform float reshaped;
          attribute float lcFromHeight;
          attribute vec3 lcFromNormal;
          varying vec2 vDrapeUv;`
        )
        .replace(
          '#include <beginnormal_vertex>',
          `#include <beginnormal_vertex>
          if (reshaped > 0.5) objectNormal = mix(lcFromNormal, objectNormal, morph);`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          if (reshaped > 0.5) transformed.y = mix(lcFromHeight, transformed.y, morph);
          vDrapeUv = vec2(
            (position.x - drapeRect.x) / (drapeRect.z - drapeRect.x),
            (drapeRect.w - position.z) / (drapeRect.w - drapeRect.y)
          );`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform sampler2D drapeMap;
          uniform float drapeOn;
          uniform float morph;
          uniform sampler2D fromMap;
          uniform vec4 fromUv;
          uniform float fromMapOn;
          varying vec2 vDrapeUv;`
        )
        .replace(
          '#include <map_fragment>',
          `vec4 image = texture2D(map, vMapUv);
          if (fromMapOn > 0.5)
            image = mix(texture2D(fromMap, vMapUv * fromUv.xy + fromUv.zw), image, morph);
          diffuseColor *= image;`
        )
        .replace(
          '#include <opaque_fragment>',
          `if (drapeOn > 0.5) {
            vec4 drape = texture2D(drapeMap, vDrapeUv);
            outgoingLight = outgoingLight * (1.0 - drape.a) + drape.rgb;
          }
          #include <opaque_fragment>`
        );
    };
    material.customProgramCacheKey = () => 'lc-geotile-drape';
  }

  /** Whether its terrain takes marks laid onto it: in a 3D view of a flat Web Mercator map */
  const drapes = $derived(!!elevationProp && !!ctx.view && wholeTiles);
  $effect(() => {
    if (!drapes) return;
    return scene.drapeOnto(drawDrapes);
  });
  /** The draped marks drawn smoothed (multisampled), then copied into each tile's own image */
  let drapeDrawn: WebGLRenderTarget | null = null;
  const drapeCamera = new OrthographicCamera();
  drapeCamera.up.set(0, 0, -1);
  drapeCamera.lookAt(0, -1, 0);
  drapeCamera.near = -1e7;
  drapeCamera.far = 1e7;
  drapeCamera.updateMatrixWorld();
  const drapeClear = new Color();
  const drapeViewport = new Vector4();
  $effect(() => () => drapeDrawn?.dispose());

  /**
   * How much wider or narrower than they should be lines laid onto a tile may get as the camera
   * moves, before they're drawn into it again, and how many tiles are for it a frame
   */
  const drapeTolerance = 1.06;
  const drapesRedrawn = 6;

  /** The draped marks as last drawn (see `drapeSignature`), and where on the ground they are */
  let drapeSeen = '';
  let drapeWhere: number[] = [];

  /**
   * Draw the marks laid onto the ground into the tiles of terrain under them, seen from straight
   * above, as many pixels across each as the tile looks on screen (see `viewTiles`), so their
   * widths read in screen pixels as they would otherwise: wider the farther off, and the more the
   * ground slants away (see `widenLines`), so a line keeps its width all along.  Checked each frame, but
   * drawn into a tile only as the marks change, it's new or reshaped, or the camera's moved enough
   * for their widths to show it, a few tiles a frame
   */
  function drawDrapes(renderer: WebGLRenderer) {
    const content = scene.draped;
    let signature = '';
    let lineMaterials: ReturnType<typeof widenLines> = [];
    if (content.children.length) {
      lineMaterials = widenLines(content);
      content.updateMatrixWorld();
      signature = drapeSignature(content);
    }
    const changed = signature !== drapeSeen;
    if (changed) {
      drapeSeen = signature;
      drapeWhere = signature ? drapeBoxes(content) : [];
    }
    const across = tileSize / 2 ** zoomDelta;
    const pixels = Math.min(2048, Math.ceil(across * renderer.getPixelRatio()));
    const target = renderer.getRenderTarget();
    renderer.getViewport(drapeViewport);
    renderer.getClearColor(drapeClear);
    const clearAlpha = renderer.getClearAlpha();
    let drew = false;
    const blended: typeof lineMaterials = [];
    const camera = lineMaterials.length && inMeters ? scene.camera : null;
    const view =
      camera && groundView(camera, scene, scene.root.position, heightScale, scene.targetDistance);
    // Those the camera's moved furthest for, first
    const outgrown = new Set<Entry>();
    if (view) {
      const by = new Map<Entry, number>();
      for (const entry of entries.values()) {
        const { drapeView: then, ground, mesh } = entry;
        // (Shaped anew, it's drawn again as it is)
        const box = mesh?.visible ? mesh.geometry.boundingBox : null;
        if (!entry.drape || !then || !ground || !box) continue;
        let most = 1;
        for (const [i, j] of tileCorners) {
          const { heights, n } = ground;
          const x = i ? box.max.x : box.min.x;
          const z = j ? box.max.z : box.min.z;
          const y = heights[j * n * (n + 1) + i * n];
          const was = groundPixel(then, x, y, z);
          groundPixel(view, x, y, z).forEach((width, k) => {
            most = Math.max(most, width / was[k], was[k] / width);
          });
        }
        if (most > drapeTolerance) by.set(entry, most);
      }
      const sorted = [...by].sort((a, b) => b[1] - a[1]);
      for (const [entry] of sorted.slice(0, drapesRedrawn)) outgrown.add(entry);
      if (sorted.length > drapesRedrawn) scene.invalidate();
    }
    for (const entry of entries.values()) {
      const mesh = entry.mesh;
      const uniforms = mesh?.material.userData.drape;
      if (!mesh || !uniforms) continue;
      const geometry = mesh.geometry;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox!;
      // Drawn already, as the marks are now, over this ground: (re)attached to its material, which
      // may be new (ex. its mesh made again), with no need to draw it again
      const key = `${pixels} ${min.x} ${min.z} ${max.x} ${max.z}`;
      if (!changed && entry.drapeKey === key && !outgrown.has(entry)) {
        if (entry.drape) {
          uniforms.drapeRect.value.set(min.x, min.z, max.x, max.z);
          uniforms.drapeMap.value = entry.drape.texture;
        }
        uniforms.drapeOn.value = entry.drape ? 1 : 0;
        continue;
      }
      entry.drapeKey = key;
      // (A margin for the marks' widths, a few pixels past them)
      const pixel = (max.x - min.x) / across;
      const on = view && entry.ground && { ...entry.ground, min, max, pixel };
      const margin = 16 * pixel * (on ? Math.max(1, widestIn(view, on) / 4) : 1);
      const under = !entry.backdrop && drapeReaches(drapeWhere, min.x, min.z, max.x, max.z, margin);
      if (!under) {
        uniforms.drapeOn.value = 0;
        entry.drape?.dispose();
        entry.drape = null;
        continue;
      }
      if (entry.drape?.width !== pixels) {
        entry.drape?.dispose();
        // Mipmapped, and filtered along the ground as it slants away, so a thin line seen far off
        // or at a glancing angle stays whole rather than breaking into dashes
        entry.drape = new WebGLRenderTarget(pixels, pixels, {
          depthBuffer: false,
          generateMipmaps: true,
          minFilter: LinearMipmapLinearFilter,
          anisotropy: renderer.capabilities.getMaxAnisotropy(),
        });
        entry.drape.texture.colorSpace = SRGBColorSpace;
        renderer.initRenderTarget(entry.drape);
      }
      if (drapeDrawn?.width !== pixels) {
        drapeDrawn?.dispose();
        drapeDrawn = new WebGLRenderTarget(pixels, pixels, { depthBuffer: false, samples: 4 });
        drapeDrawn.texture.colorSpace = SRGBColorSpace;
      }
      if (!drew) {
        // Line widths in pixels of a tile `across` pixels on screen (`Line2` reads the viewport)
        renderer.setViewport(0, 0, across, across);
        renderer.setClearColor(0x000000, 0);
        // Blended, their edges being smoothed by how opaque they are
        for (const material of lineMaterials) {
          if (material.transparent || !view) continue;
          material.transparent = true;
          blended.push(material);
        }
        drew = true;
      }
      // Its ground filling the image, east to the right and north up
      drapeCamera.left = min.x;
      drapeCamera.right = max.x;
      drapeCamera.top = -min.z;
      drapeCamera.bottom = -max.z;
      drapeCamera.updateProjectionMatrix();
      entry.drapeView = on ? view : undefined;
      if (on && entry.drapeGround?.heights !== on.heights) {
        entry.drapeGround?.texture.dispose();
        const texture = groundTexture(on.heights, on.n, max.x - min.x, max.z - min.z);
        entry.drapeGround = { heights: on.heights, texture };
      }
      if (on) setLineTile(view, { ...on, texture: entry.drapeGround!.texture });
      else setLineTile();
      renderer.setRenderTarget(drapeDrawn);
      renderer.clear(true, false, false);
      renderer.render(content, drapeCamera);
      renderer.copyTextureToTexture(drapeDrawn!.texture, entry.drape.texture);
      uniforms.drapeRect.value.set(min.x, min.z, max.x, max.z);
      uniforms.drapeMap.value = entry.drape.texture;
      uniforms.drapeOn.value = 1;
    }
    if (drew) {
      setLineTile();
      for (const material of blended) material.transparent = false;
      renderer.setClearColor(drapeClear, clearAlpha);
      renderer.setViewport(drapeViewport);
      renderer.setRenderTarget(target);
    }
  }

  /**
   * Materials of tiles gone, by kind, to draw new ones with: tiles come and go by the hundred as
   * the camera moves, and each new material has its program looked up (or made again, once the
   * last using it is gone)
   */
  const materials = new Map<string, (MeshBasicMaterial | MeshLambertMaterial)[]>();
  const materialsKept = 256;
  function takeMaterial(lit: boolean, drape: boolean) {
    const material = materials.get(`${lit} ${drape}`)?.pop();
    if (material) {
      material.opacity = opacity;
      const uniforms = material.userData.drape;
      if (uniforms) {
        uniforms.drapeOn.value = 0;
        uniforms.drapeMap.value = null;
        uniforms.morph.value = 1;
        uniforms.reshaped.value = 0;
        uniforms.fromMapOn.value = 0;
        uniforms.fromMap.value = null;
      }
      return material;
    }
    // Terrain only from above: from beneath, a slope past a tile's edge would show under it, in the
    // place of its skirt
    const side = drape ? FrontSide : DoubleSide;
    const options = { side, shadowSide: DoubleSide, transparent: true, opacity };
    const made = lit ? new MeshLambertMaterial(options) : new MeshBasicMaterial(options);
    made.userData.kind = `${lit} ${drape}`;
    if (drape) drapeable(made);
    return made;
  }
  function releaseMaterial(material: MeshBasicMaterial | MeshLambertMaterial) {
    material.map = null;
    const kind = material.userData.kind as string;
    let kept = materials.get(kind);
    if (!kept) materials.set(kind, (kept = []));
    if (kept.length < materialsKept) kept.push(material);
    else material.dispose();
  }

  /** Draw a loaded tile (again, after something it's placed by changed) */
  function draw(entry: Entry, fade = true) {
    if (!entry.image) return;
    const { geometry, skirt, ground } = geometryOf(entry);
    entry.ground = ground;
    entry.fresh = true;
    if (entry.mesh) {
      entry.mesh.geometry.dispose();
      entry.mesh.geometry = geometry;
    } else {
      // Lit over terrain or the globe, or beneath areas standing up (taking their shadows)
      const lit = !!(ctx.view && (entry.elevation || sphere || standing));
      const material = takeMaterial(lit, !!entry.elevation);
      material.map = takeTexture(entry.imageKey, entry.image);
      entry.mesh = new Mesh(geometry, material);
      entry.mesh.receiveShadow = lit;
      // (Flat ground has none to cast: casting, it'd shadow itself in stripes that crawl as the
      // view turns)
      entry.mesh.castShadow = lit && !!(entry.elevation || sphere);
      group.add(entry.mesh);
      entry.mesh.userData.backdrop = entry.backdrop;
      if (untrack(() => pickable) && !entry.backdrop) entry.unpick = pick(entry);
      // Over terrain, swapped in at once: fading in over ground of another shape (finer or coarser
      // than what's beneath) shows its peaks through it, translucent.  And a vector tile's image
      // without a background: what it takes the place of, as see-through, would show through it
      // as it fades in, its areas twice as dark until it's gone
      if (fade && !entry.elevation && !(entry.image && seeThrough.has(entry.image))) fadeIn(entry);
    }
    entry.skirt?.removeFromParent();
    entry.skirt?.geometry.dispose();
    entry.skirt = skirt && skirtOf(entry, skirt);
    // (Not the backdrop's: it shows only where a tile is yet to be, its lines over theirs)
    if (vectorLines && !entry.backdrop) {
      // On the mesh, so it's scaled with it
      entry.lines ??= linesOf(entry);
      if (entry.lines) {
        entry.mesh.add(entry.lines);
        placeLines(entry);
      }
    }
    if (entry.outline) {
      entry.outline.removeFromParent();
      entry.outline.geometry.dispose();
      entry.outline = null;
    }
    if (debug && !entry.backdrop) {
      // On the mesh, so it's scaled with it
      entry.outline = outlineOf(entry);
      entry.mesh.add(entry.outline);
    }
    fit(entry);
    scene.invalidate();
  }

  function remove(key: string, entry: Entry) {
    entries.delete(key);
    entry.unpick?.();
    endMorph(entry);
    if (entry.elevation && !entry.backdrop) arrangeSoon();
    if (entry.mesh) {
      group.remove(entry.mesh);
      entry.mesh.geometry.dispose();
      entry.skirt?.geometry.dispose();
      releaseMaterial(entry.mesh.material);
      releaseTexture(entry.imageKey);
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
    const wanted = new Map<
      string,
      { tile: Tile; imageKey: string; elevationKey: string | null; backdrop: boolean }
    >();
    // With `children` (and image tiles), they draw in place of the tiles, so none load
    const none = !!children && !vector;
    for (const tile of none ? [] : tiles) {
      const imagePart = ancestor(tile, imageMaxZoom);
      const imageKey = imageUrl(...imagePart.tile);
      const elevationKey = elevation
        ? elevation(...ancestor(tile, elevationZoom(tile)).tile)
        : null;
      wanted.set(`${tile.join('/')} ${imageKey} ${elevationKey}`, {
        tile,
        imageKey,
        elevationKey,
        backdrop: false,
      });
    }
    // The backdrop, none of it already wanted for itself
    const ownTiles = new Set(tiles.map((tile) => tile.join('/')));
    for (const tile of none ? [] : backdropTiles) {
      if (ownTiles.has(tile.join('/'))) continue;
      const imageKey = imageUrl(...ancestor(tile, imageMaxZoom).tile);
      const elevationKey = elevation
        ? elevation(...ancestor(tile, elevationZoom(tile)).tile)
        : null;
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
        const part = ancestor(tile, elevationZoom(tile));
        const entry = blank(tile, imageKey, imagePart);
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
              ? elevation!(...early.elevation.part.tile) === elevationKey
              : !elevationKey);
          Object.assign(entry, early);
          draw(entry, !own);
        }
        const terrain = elevationKey
          ? loadElevationTile(elevationKey, elevationEncoding).catch(() => null)
          : null;
        // Its stand-in shaped by its own elevation as soon as that's here (usually well before its
        // image), rather than a coarser ancestor's: standing higher or lower than the tiles
        // beside it, its skirts would show as walls between them meanwhile
        terrain?.then((data) => {
          if (!data || entries.get(key) !== entry || entry.loaded || !entry.mesh) return;
          if (entry.elevation?.data === data) return;
          entry.elevation = { data, part, range: rangeOf(data, part) };
          draw(entry);
        });
        Promise.all([
          loadImage(tile, () => entries.get(key) === entry && !entry.stale),
          terrain,
        ]).then(
          ([loaded, data]) => {
            // Gone from the view while loading
            if (entries.get(key) !== entry) return;
            const own = blank(tile, loaded.imageKey, loaded.imagePart);
            own.backdrop = backdrop;
            own.image = loaded.image;
            if (data) own.elevation = { data, part, range: rangeOf(data, part) };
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

  /**
   * The tiles `ahead` loaded (images and elevation, not drawn) while they're still ahead, so the
   * view finds them there as it gets to them (see `standIn`): each once at a time
   */
  let aheadWanted = new Set<string>();
  const aheadLoading = new Set<string>();
  $effect(() => {
    const none = !!children && !vector;
    const wanted = new Map<string, Tile>();
    for (const tile of none ? [] : aheadTiles) wanted.set(tile.join('/'), tile);
    untrack(() => {
      aheadWanted = new Set(wanted.keys());
      for (const [key, tile] of wanted) {
        if (aheadLoading.has(key)) continue;
        aheadLoading.add(key);
        const still = () => aheadWanted.has(key);
        const elevationKey = elevation
          ? elevation(...ancestor(tile, elevationZoom(tile)).tile)
          : null;
        Promise.allSettled([
          loadImage(tile, still, true),
          elevationKey ? loadElevationTile(elevationKey, elevationEncoding) : null,
        ]).then(() => aheadLoading.delete(key));
      }
    });
  });

  /** Images a service doesn't have (ex. open ocean past the zoom it stops at there) */
  const missing = new Set<string>();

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
      try {
        const image = await loadImageOf(imageKey, wanted, later);
        return { image, imageKey, imagePart };
      } catch (error) {
        // (Left out as no longer wanted, rather than missing)
        if (error instanceof TurnDropped) throw error;
        missing.add(imageKey);
      }
    }
    throw new Error(`No image for tile ${tile.join('/')}`);
  }

  function blank(tile: Tile, imageKey: string, imagePart: Entry['imagePart']): Entry {
    return {
      tile,
      image: null,
      imageKey,
      imagePart,
      elevation: null,
      mesh: null,
      skirt: null,
      lines: null,
      outline: null,
      unpick: null,
      loaded: false,
      stale: false,
      backdrop: false,
      fading: null,
    };
  }

  /** The lowest and highest elevation in the part of an elevation tile a tile shows */
  function rangeOf(data: ElevationTile, part: Entry['imagePart']): [number, number] {
    let min = Infinity;
    let max = -Infinity;
    for (let j = 0; j <= 16; j++) {
      for (let i = 0; i <= 16; i++) {
        const m = sampleElevation(
          data,
          part.u0 + (i / 16) * part.size,
          part.v0 + (j / 16) * part.size
        );
        if (m < min) min = m;
        if (m > max) max = m;
      }
    }
    return [min, max];
  }

  /**
   * What a tile can be drawn from right away: the nearest of its ancestors (up to 6 zooms up,
   * or itself) whose image, and elevation if it has one, are already loaded
   */
  function standIn(tile: Tile, withElevation: boolean) {
    if (disableCache) return null;
    const found = <T,>(
      deepest: number,
      peek: (part: Entry['imagePart']) => T | undefined,
      reach = 6
    ) => {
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
      ? found(elevationZoom(tile), (part) =>
          peekElevationTile(elevation!(...part.tile), elevationEncoding)
        )
      : null;
    if (withElevation && !terrain) return null;
    return {
      image: image.value,
      imageKey: imageUrl(...image.part.tile),
      imagePart: image.part,
      elevation: terrain
        ? { data: terrain.value, part: terrain.part, range: rangeOf(terrain.value, terrain.part) }
        : null,
    };
  }

  /** Whether `a` and `b` share any ground (one is the other, or within it) */
  function overlaps(a: Tile, b: Tile) {
    const z = Math.min(a[2], b[2]);
    return a[0] >> (a[2] - z) === b[0] >> (b[2] - z) && a[1] >> (a[2] - z) === b[1] >> (b[2] - z);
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
      const from = entry.imagePart.tile[2];
      const covered = (e: Entry) =>
        e.fading == null && (e.loaded || (!!e.mesh && e.imagePart.tile[2] >= from));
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

  /** What the projection does, rather than which object it is (one can be made again the same) */
  const projectionKey = $derived.by(() => {
    const p = ctx.geo.projection as any;
    if (!p) return '';
    return JSON.stringify([p.scale?.(), p.translate?.(), p.rotate?.(), p.center?.()]);
  });

  // Built again when what places them changes: the projection, the globe, and (when heights
  // aren't in meters) the `z` scale
  $effect(() => {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    [projectionKey, sphere, segments, ctx.view, debug, inMeters, inMeters ? null : ctx.zScale];
    untrack(() => {
      for (const entry of entries.values()) if (entry.mesh) draw(entry);
    });
  });

  // In meters, a new `z` scale only rescales them
  $effect(() => {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    heightScale;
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
    const key = `${projectionKey} ${elevation ? untrack(() => elevation!(0, 0, 0)) : ''}`;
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
    return elevation && high > low ? (high - low) / 20 : 0;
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
    markInfo: () => ({ zExtent: elevation ? (zExtent ?? [0, 0]) : undefined }),
  });

  // Each tile labeled with its zoom / column / row, for `debug`
  $effect(() => {
    if (!debug) return;
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    version;
    const place = placer(ctx, sphere);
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
   * The feature of a `GeoTileLayer` (with `tooltip` or `onclick`) drawn at a longitude / latitude
   * on a tile, the top layer's first: an area it's in, or a line within a few pixels
   */
  function featureAt([x, y, z]: Tile, longitude: number, latitude: number) {
    if (!vectorCode) return undefined;
    const part = ancestor([x, y, z], maxZoom);
    const data = vectorCode.getCachedVectorTile(url(...part.tile));
    if (!data) return undefined;
    const [px, py, pz] = part.tile;
    // Where in the data's tile, as a share of it across
    const sin = Math.sin((latitude * Math.PI) / 180);
    const u = ((longitude + 180) / 360) * 2 ** pz - px;
    const v = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * 2 ** pz - py;
    for (let i = pointedLayers.length - 1; i >= 0; i--) {
      const props = pointedLayers[i];
      const { layer } = props;
      const names = layer == null ? Object.keys(data) : Array.isArray(layer) ? layer : [layer];
      for (let n = names.length - 1; n >= 0; n--) {
        const tileLayer = data[names[n]];
        if (!tileLayer) continue;
        const { extent } = tileLayer;
        // A line's reach, half its width (a few pixels at least), the tile about `tileSize` across
        const reach =
          (Math.max((props.strokeWidth ?? 1) / 2, 3) * extent) / (tileSize * 2 ** (z - pz));
        const feature = vectorCode.vectorTileFeatureAt(
          tileLayer,
          u * extent,
          v * extent,
          reach,
          props.filter
        );
        if (feature) return { feature, props };
      }
    }
    return undefined;
  }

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
        const [longitude, latitude] = sphere
          ? sphere.fromScene([point.x, point.z, point.y])
          : (ctx.geo.projection?.invert?.([point.x, point.y]) ?? [NaN, NaN]);
        if (!Number.isFinite(longitude)) return undefined;
        const found = pointedLayers.length ? featureAt(entry.tile, longitude, latitude) : undefined;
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
        return { longitude, latitude, elevation: meters, tile: entry.tile };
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
    clearTimeout(lookTimer);
    cancelAnimationFrame(fadeFrame);
    cancelAnimationFrame(morphFrame);
    for (const [key, entry] of [...entries]) remove(key, entry);
    for (const { imageKey } of shown) releaseTexture(imageKey);
    shown = [];
    for (const kept of materials.values()) for (const material of kept) material.dispose();
    materials.clear();
    layer.remove(group);
    outlineMaterial.dispose();
    scene.invalidate();
  });
</script>

{#if styled}
  <!-- The style's names, and areas standing up: loaded with the vector tiles' code -->
  {#await Promise.all( [import('../GeoTileLabels/GeoTileLabels.webgl.svelte'), import('../GeoTileLayer/GeoTileLayer.webgl.svelte'), import('./GeoTileLabelsZooms.svelte')] ) then [{ default: GeoTileLabels }, { default: GeoTileLayer }, { default: GeoTileLabelsZooms }]}
    {#each standingLayers as standingLayer (standingLayer.id)}
      <GeoTileLayer {...standingLayer.props} />
    {/each}
    {#each styleLayers as styleLayer (styleLayer.id)}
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
    <GeoTileLabels layer={labelLayers} />
  {/await}
{/if}
