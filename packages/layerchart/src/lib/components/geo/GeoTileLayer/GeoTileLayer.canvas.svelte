<script lang="ts" module>
  export type { GeoTileLayerProps } from './GeoTileLayer.shared.svelte.js';
</script>

<script lang="ts">
  import { clsx } from 'clsx';
  import { renderPath2D, type ComputedStylesOptions } from '$lib/utils/canvas.js';
  import { GeoTileLayerState, type GeoTileLayerProps } from './GeoTileLayer.shared.svelte.js';

  let props: GeoTileLayerProps = $props();

  const s = new GeoTileLayerState(() => props);

  function render(ctx: CanvasRenderingContext2D, styleOverrides?: ComputedStylesOptions) {
    // Picked by the pointer: drawn in the color it's picked by (lines a little wider, to reach)
    const hit = styleOverrides?.styles?.fill;
    for (const item of s.items) {
      const { box, extent } = item;
      const [u, v, size] = item.view;
      // The tile's units to the chart's pixels: paths built once, placed anew as the map moves
      const sx = box.width / (size * extent);
      const sy = box.height / (size * extent);
      const matrix = new DOMMatrix([
        sx,
        0,
        0,
        sy,
        box.x - u * extent * sx,
        box.y - v * extent * sy,
      ]);

      ctx.save();
      ctx.beginPath();
      ctx.rect(box.x, box.y, box.width, box.height);
      ctx.clip();
      for (const path of item.paths) {
        path.path2d ??= new Path2D(path.d);
        const placed = new Path2D();
        placed.addPath(path.path2d, matrix);
        if (hit) {
          if (path.kind === 'fill') {
            ctx.fillStyle = hit;
            ctx.fill(placed);
          } else {
            ctx.strokeStyle = hit;
            ctx.lineWidth = Math.max(props.strokeWidth ?? 1, 6);
            ctx.stroke(placed);
          }
          continue;
        }
        renderPath2D(ctx, placed, {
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
        });
      }
      ctx.restore();
    }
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
        props.strokeDasharray,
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
