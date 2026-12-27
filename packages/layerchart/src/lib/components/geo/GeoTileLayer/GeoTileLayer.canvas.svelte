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

  function render(ctx: CanvasRenderingContext2D, styleOverrides?: ComputedStylesOptions) {
    // Picked by the pointer: drawn in the color it's picked by (lines a little wider, to reach)
    const hit = styleOverrides?.styles?.fill;
    const gapWidth = props.strokeGapWidth ?? 0;
    const gaps = gapWidth > 0 && !hit ? gapLayer(ctx) : null;
    if (gaps) {
      drawWithGaps(ctx, gaps, gapWidth);
      return;
    }
    for (const item of s.items) {
      const { box, shown } = item;
      // The tile's units to the chart's pixels: paths built once, placed anew as the map moves
      const matrix = tileMatrix(item);
      const scale = matrix.a;

      ctx.save();
      ctx.beginPath();
      ctx.rect(shown.x, box.y, shown.width, box.height);
      ctx.clip();
      // Lines meeting (ex. a road's pieces, and their casings) without notches, as Svg's
      ctx.lineCap = props.strokeLinecap ?? 'round';
      ctx.lineJoin = 'round';
      for (const path of item.paths) {
        const path2d = (path.path2d ??= new Path2D(path.d));
        if (hit) {
          ctx.save();
          ctx.transform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f);
          if (path.kind === 'fill') {
            ctx.fillStyle = hit;
            ctx.fill(path2d);
          } else {
            ctx.strokeStyle = hit;
            ctx.lineWidth = Math.max(props.strokeWidth ?? 1, 6) / scale;
            ctx.stroke(path2d);
          }
          ctx.restore();
          continue;
        }
        renderPath2D(
          ctx,
          path2d,
          {
            styles: {
              fill: path.kind === 'line' ? 'none' : (path.fill ?? s.fill),
              stroke: path.stroke ?? s.stroke,
              strokeWidth: props.strokeWidth,
              strokeDasharray: props.strokeDasharray,
              fillOpacity: props.fillOpacity,
              strokeOpacity: props.strokeOpacity,
              opacity: props.opacity,
            },
            classes: clsx(
              path.kind === 'fill' ? 'lc-geo-tile-layer-fill' : 'lc-geo-tile-layer-line',
              props.class
            ),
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
    const classes = clsx('lc-geo-tile-layer-line', props.class);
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
      for (const item of s.items) {
        const { box, shown } = item;
        const matrix = tileMatrix(item);
        const scale = matrix.a;
        layer.save();
        layer.beginPath();
        layer.rect(shown.x, box.y, shown.width, box.height);
        layer.clip();
        // (In the tile's units: its widths and dashes scaled down to stay as many pixels)
        layer.transform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f);
        for (const path of item.paths) {
          const path2d = (path.path2d ??= new Path2D(path.d));
          if (pass === 'gaps') {
            layer.setLineDash([]);
            layer.lineWidth = gapWidth / scale;
            layer.globalAlpha = 1;
            layer.stroke(path2d);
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
          layer.stroke(path2d);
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
        s.items,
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
