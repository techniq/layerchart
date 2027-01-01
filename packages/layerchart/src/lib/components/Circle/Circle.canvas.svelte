<script lang="ts" module>
  export type { CircleProps, CirclePropsWithoutHTML } from './Circle.shared.svelte.js';
</script>

<script lang="ts">
  import { clsx } from 'clsx';
  import { merge } from '@layerstack/utils';
  import { renderCircle, type ComputedStylesOptions } from '$lib/utils/canvas.js';
  import { resolveColorProp, resolveStyleProp } from '$lib/utils/dataProp.js';
  import { createKey } from '$lib/utils/key.svelte.js';
  import { CircleState, circleMarkInfo, type CircleProps } from './Circle.shared.svelte.js';

  let { ...rest }: CircleProps = $props();

  const c = new CircleState(() => rest as CircleProps);

  function getStyleOptions(
    styleOverrides: ComputedStylesOptions | undefined,
    itemFill?: string | undefined,
    itemStroke?: string | undefined,
    itemFillOpacity?: number | undefined,
    itemStrokeWidth?: number | undefined,
    itemOpacity?: number | undefined,
    itemClass?: string | undefined,
    itemStrokeOpacity?: number | undefined
  ) {
    return styleOverrides
      ? merge(
          {
            styles: { strokeWidth: itemStrokeWidth ?? c.staticStrokeWidth },
          },
          styleOverrides
        )
      : {
          // Use raw `rest.fill` / `rest.stroke` (not `staticFill`) so canvas
          // accepts non-string values like `CanvasPattern` / `CanvasGradient`.
          styles: {
            fill: itemFill ?? (rest.fill as any),
            fillOpacity: itemFillOpacity ?? c.staticFillOpacity,
            stroke: itemStroke ?? (rest.stroke as any),
            strokeOpacity: itemStrokeOpacity ?? c.staticStrokeOpacity,
            strokeWidth: itemStrokeWidth ?? c.staticStrokeWidth,
            opacity: itemOpacity ?? c.staticOpacity,
          },
          classes: clsx('lc-circle', itemClass ?? c.staticClassName),
          style:
            [
              (rest as any).style as string | undefined,
              c.dashArrayAttr ? `stroke-dasharray: ${c.dashArrayAttr}` : undefined,
            ]
              .filter(Boolean)
              .join('; ') || undefined,
        };
  }

  function render(
    ctx: CanvasRenderingContext2D,
    styleOverrides: ComputedStylesOptions | undefined
  ) {
    if (c.dataMode) {
      for (const item of c.resolvedItems) {
        const resolvedFill = resolveColorProp(rest.fill, item.d, c.chartCtx.cScale);
        const resolvedStroke = resolveColorProp(rest.stroke, item.d, c.chartCtx.cScale);
        const resolvedFillOpacity = resolveStyleProp(rest.fillOpacity, item.d);
        const resolvedStrokeWidth = resolveStyleProp(rest.strokeWidth, item.d);
        const resolvedOpacity = resolveStyleProp(rest.opacity, item.d);
        const resolvedClass = resolveStyleProp(rest.class, item.d);
        const styleOpts = getStyleOptions(
          styleOverrides,
          resolvedFill,
          resolvedStroke,
          resolvedFillOpacity,
          resolvedStrokeWidth,
          resolvedOpacity,
          resolvedClass,
          resolveStyleProp(rest.strokeOpacity, item.d)
        );
        const m = c.viewportMatrix;
        if (m) {
          // `viewport`: cancel the isometric view about the circle, so it draws round
          ctx.save();
          ctx.translate(item.cx, item.cy);
          ctx.transform(m.a, m.b, m.c, m.d, 0, 0);
          ctx.translate(-item.cx, -item.cy);
          renderCircle(ctx, item, styleOpts);
          ctx.restore();
        } else {
          renderCircle(ctx, item, styleOpts);
        }
      }
    } else {
      const styleOpts = getStyleOptions(styleOverrides);
      const pixel = { cx: c.motionCx, cy: c.motionCy, r: c.motionR };
      const m = c.viewportMatrix;
      if (m) {
        ctx.save();
        ctx.translate(pixel.cx, pixel.cy);
        ctx.transform(m.a, m.b, m.c, m.d, 0, 0);
        ctx.translate(-pixel.cx, -pixel.cy);
        renderCircle(ctx, pixel, styleOpts);
        ctx.restore();
      } else {
        renderCircle(ctx, pixel, styleOpts);
      }
    }
  }

  // TODO: Use objectId to work around Svelte 4 reactivity issue (even when memoizing gradients)
  const fillKey = createKey(() => rest.fill);
  const strokeKey = createKey(() => rest.stroke);

  c.chartCtx.registerComponent({
    name: 'Circle',
    kind: 'mark',
    markInfo: () => circleMarkInfo(rest as CircleProps, c.dataMode),
    canvasRender: {
      render,
      events: {
        click: (rest as any).onclick,
        pointerdown: (rest as any).onpointerdown,
        pointerenter: (rest as any).onpointerenter,
        pointermove: (rest as any).onpointermove,
        pointerleave: (rest as any).onpointerleave,
      },
      deps: () => [
        c.viewportMatrix,
        c.dataMode,
        c.dataMode ? c.resolvedItems : null,
        c.motionCx,
        c.motionCy,
        c.motionR,
        fillKey.current,
        rest.fillOpacity,
        strokeKey.current,
        rest.strokeOpacity,
        rest.strokeWidth,
        rest.opacity,
        rest.class,
        (rest as any).style,
        c.dashArrayAttr,
      ],
    },
  });
</script>

<!-- Also in the svg variant, which a chart drawing only to canvas doesn't bundle -->
<style>
  @layer base {
    :global(:where(.lc-circle)) {
      --fill-color: var(--color-surface-content, currentColor);
      --stroke-color: initial;
    }

    :global(:where(svg.lc-circle):not([fill])) {
      fill: var(--fill-color);
    }

    :global(:where(svg.lc-circle):not([stroke])) {
      stroke: var(--stroke-color);
    }
  }
</style>
