<script lang="ts" module>
  export type { GeoTileLayerProps } from './GeoTileLayer.shared.svelte.js';
</script>

<script lang="ts">
  import { clsx } from 'clsx';
  import {
    getComputedStyles,
    renderPath2D,
    type ComputedStylesOptions,
  } from '$lib/utils/canvas.js';
  import { GeoTileLayerState, type GeoTileLayerProps } from './GeoTileLayer.shared.svelte.js';

  let props: GeoTileLayerProps = $props();

  const s = new GeoTileLayerState(() => props);

  /** A canvas for lines with a gap, kept between draws */
  let gapCanvas: HTMLCanvasElement | undefined;

  /**
   * A layer the size of the chart's canvas, cleared, placed as it is: to draw lines with a gap
   * onto, their gap cut out of them there (what's beneath showing through once it's drawn onto the
   * chart's)
   */
  function gapLayer(ctx: CanvasRenderingContext2D) {
    gapCanvas ??= document.createElement('canvas');
    if (gapCanvas.width !== ctx.canvas.width) gapCanvas.width = ctx.canvas.width;
    if (gapCanvas.height !== ctx.canvas.height) gapCanvas.height = ctx.canvas.height;
    const layer = gapCanvas.getContext('2d');
    if (!layer) return null;
    layer.setTransform(1, 0, 0, 1, 0, 0);
    layer.clearRect(0, 0, gapCanvas.width, gapCanvas.height);
    layer.setTransform(ctx.getTransform());
    return layer;
  }

  /** A tile's units to the chart's pixels, where it's drawn now */
  function tileMatrix({ box, extent, view: [u, v, size] }: (typeof s.items)[number]) {
    const sx = box.width / (size * extent);
    const sy = box.height / (size * extent);
    return new DOMMatrix([sx, 0, 0, sy, box.x - u * extent * sx, box.y - v * extent * sy]);
  }

  /** Paths to draw together: a tile's, in its units and cut to its square, or all of them, bent */
  type Piece = {
    clip?: { x: number; y: number; width: number; height: number };
    matrix: DOMMatrix;
    paths: Paint[];
  };
  type Paint = {
    /** An area (and its outline), a line, or only an area's outline */
    kind: 'fill' | 'line' | 'outline';
    fill?: string;
    stroke?: string;
    readonly path2d: Path2D;
  };

  const pieces = $derived.by((): Piece[] => {
    if (!s.warped) {
      return s.items.map((item) => ({
        clip: { x: item.shown.x, y: item.box.y, width: item.shown.width, height: item.box.height },
        matrix: tileMatrix(item),
        paths: item.paths.map(({ kind, fill, stroke }, i) => ({
          kind,
          fill,
          stroke,
          // Built once, placed anew as the map moves
          get path2d() {
            return (item.paths[i].path2d ??= new Path2D(item.paths[i].d));
          },
        })),
      }));
    }
    const paths = s.warped.flatMap(({ kind, fill, stroke, draw }): Paint[] => {
      const shape = (shape: 'areas' | 'lines') => {
        let built: Path2D | undefined;
        return () => {
          if (!built) draw(shape, (built = new Path2D()));
          return built;
        };
      };
      const [areas, lines] = [shape('areas'), shape('lines')];
      const outline: Paint = {
        kind: kind === 'fill' ? 'outline' : 'line',
        stroke,
        get path2d() {
          return lines();
        },
      };
      if (kind === 'line') return [outline];
      // (An area's outline apart from it, as it isn't drawn where tiles cut it)
      const area: Paint = {
        kind,
        fill,
        stroke: 'none',
        get path2d() {
          return areas();
        },
      };
      return [area, outline];
    });
    return [{ matrix: new DOMMatrix(), paths }];
  });

  const classOf = (kind: Paint['kind']) =>
    clsx(kind === 'line' ? 'lc-geo-tile-layer-line' : 'lc-geo-tile-layer-fill', props.class);

  function clipTo(ctx: CanvasRenderingContext2D, clip: Piece['clip']) {
    if (!clip) return;
    ctx.beginPath();
    ctx.rect(clip.x, clip.y, clip.width, clip.height);
    ctx.clip();
  }

  function render(ctx: CanvasRenderingContext2D, styleOverrides?: ComputedStylesOptions) {
    // Picked by the pointer: drawn in the color it's picked by (lines a little wider, to reach)
    const hit = styleOverrides?.styles?.fill;
    const gapWidth = props.strokeGapWidth ?? 0;
    const gaps = gapWidth > 0 && !hit ? gapLayer(ctx) : null;
    if (gaps) {
      drawWithGaps(ctx, gaps, gapWidth);
      return;
    }
    for (const { clip, matrix, paths } of pieces) {
      const scale = matrix.a;

      ctx.save();
      clipTo(ctx, clip);
      // Lines meeting (ex. a road's pieces, and their casings) without notches, as Svg's
      ctx.lineCap = props.strokeLinecap ?? 'round';
      ctx.lineJoin = 'round';
      for (const path of paths) {
        if (hit) {
          if (path.kind === 'outline') continue;
          ctx.save();
          ctx.transform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f);
          if (path.kind === 'fill') {
            ctx.fillStyle = hit;
            ctx.fill(path.path2d);
          } else {
            ctx.strokeStyle = hit;
            ctx.lineWidth = Math.max(props.strokeWidth ?? 1, 6) / scale;
            ctx.stroke(path.path2d);
          }
          ctx.restore();
          continue;
        }
        const stroke = path.stroke ?? s.stroke;
        const classes = classOf(path.kind);
        if (path.kind === 'outline') {
          const look = getComputedStyles(ctx.canvas, { styles: { stroke }, classes });
          if (!look.stroke || look.stroke === 'none') continue;
        }
        renderPath2D(
          ctx,
          path.path2d,
          {
            styles: {
              fill: path.kind === 'fill' ? (path.fill ?? s.fill) : 'none',
              stroke,
              strokeWidth: props.strokeWidth,
              strokeDasharray: props.strokeDasharray,
              fillOpacity: props.fillOpacity,
              strokeOpacity: props.strokeOpacity,
              opacity: props.opacity,
            },
            classes,
          },
          undefined,
          matrix
        );
      }
      ctx.restore();
    }
  }

  /** Its lines either side of a gap: drawn whole onto `layer`, their gaps cut out, onto `ctx` */
  function drawWithGaps(
    ctx: CanvasRenderingContext2D,
    layer: CanvasRenderingContext2D,
    gapWidth: number
  ) {
    const classes = classOf('line');
    const width = gapWidth + 2 * (props.strokeWidth ?? 1);
    const dash =
      props.strokeDasharray
        ?.split(/[\s,]+/)
        .map(Number)
        .filter(Number.isFinite) ?? [];
    layer.lineCap = props.strokeLinecap ?? 'round';
    layer.lineJoin = 'round';
    for (const pass of ['lines', 'gaps'] as const) {
      layer.globalCompositeOperation = pass === 'gaps' ? 'destination-out' : 'source-over';
      for (const { clip, matrix, paths } of pieces) {
        const scale = matrix.a;
        layer.save();
        clipTo(layer, clip);
        // (In the tile's units: its widths and dashes scaled down to stay as many pixels)
        layer.transform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f);
        for (const path of paths) {
          if (!clip && path.kind === 'fill') continue;
          if (pass === 'gaps') {
            layer.setLineDash([]);
            layer.lineWidth = gapWidth / scale;
            layer.globalAlpha = 1;
            layer.stroke(path.path2d);
            continue;
          }
          // (Its color resolved against the chart's canvas, as its other lines' are)
          const look = getComputedStyles(ctx.canvas, {
            styles: { stroke: path.stroke ?? s.stroke },
            classes,
          });
          if (!look.stroke || look.stroke === 'none') continue;
          layer.strokeStyle = look.stroke;
          layer.lineWidth = width / scale;
          layer.setLineDash(dash.map((length) => length / scale));
          layer.globalAlpha = props.strokeOpacity ?? 1;
          layer.stroke(path.path2d);
        }
        layer.restore();
      }
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = props.opacity ?? 1;
    ctx.drawImage(layer.canvas, 0, 0);
    ctx.restore();
  }

  s.chartCtx.registerComponent({
    name: 'GeoTileLayer',
    kind: 'mark',
    canvasRender: {
      render,
      pick: s.pick,
      // (Only with `tooltip` or `onclick`: otherwise not drawn for the pointer to pick)
      events: {
        get pointermove() {
          return s.pointed ? s.onpointermove : undefined;
        },
        get pointerleave() {
          return s.pointed ? s.onpointerleave : undefined;
        },
        get click() {
          return s.pointed ? s.onclick : undefined;
        },
      },
      deps: () => [
        pieces,
        s.fill,
        s.stroke,
        props.strokeWidth,
        props.strokeGapWidth,
        props.strokeDasharray,
        props.strokeLinecap,
        props.fillOpacity,
        props.strokeOpacity,
        props.opacity,
        props.class,
      ],
    },
  });
</script>

<style>
  @layer base {
    /* Areas lightly filled (overlapping ones show through each other), lines in a mid gray */
    :global(
      :where(.lc-layout-svg .lc-geo-tile-layer-fill, svg.lc-geo-tile-layer-fill):not([fill])
    ) {
      fill: var(
        --fill-color,
        color-mix(in oklab, var(--color-surface-content, currentColor) 8%, transparent)
      );
    }
    :global(
      :where(.lc-layout-svg .lc-geo-tile-layer-fill, svg.lc-geo-tile-layer-fill):not([stroke])
    ) {
      stroke: var(--stroke-color, none);
    }
    :global(
      :where(.lc-layout-svg .lc-geo-tile-layer-line, svg.lc-geo-tile-layer-line):not([stroke])
    ) {
      stroke: var(
        --stroke-color,
        color-mix(in oklab, var(--color-surface-content, currentColor) 35%, transparent)
      );
    }
  }
</style>
