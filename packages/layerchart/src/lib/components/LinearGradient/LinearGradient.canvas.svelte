<script lang="ts" module>
  export type {
    LinearGradientProps,
    LinearGradientPropsWithoutHTML,
  } from './LinearGradient.shared.svelte.js';
</script>

<script lang="ts">
  import { asAny } from '$lib/utils/types.js';
  import { getChartContext } from '$lib/contexts/chart.js';
  import { createLinearGradient, getComputedStyles, setBoxPaint } from '$lib/utils/canvas.js';
  import { parsePercent } from '$lib/utils/math.js';
  import { createId } from '$lib/utils/createId.js';
  import type { LinearGradientProps } from './LinearGradient.shared.svelte.js';

  const uid = $props.id();

  let {
    id = createId('linearGradient-', uid),
    stops = ['var(--tw-gradient-from)', 'var(--tw-gradient-to)'],
    vertical = false,
    x1 = '0%',
    y1 = '0%',
    x2 = vertical ? '0%' : '100%',
    y2 = vertical ? '100%' : '0%',
    rotate,
    units = 'objectBoundingBox',
    class: className,
    children,
    ...rest
  }: LinearGradientProps = $props();

  const ctx = getChartContext();

  let canvasGradient = $state<CanvasGradient>();

  function render(_ctx: CanvasRenderingContext2D) {
    const _stops = stops.map((stop, i) => {
      if (Array.isArray(stop)) {
        const { fill } = getComputedStyles(_ctx.canvas, {
          styles: { fill: stop[1] },
          classes: className,
        });
        return { offset: parsePercent(stop[0]), color: fill };
      } else {
        const { fill } = getComputedStyles(_ctx.canvas, {
          styles: { fill: stop },
          classes: className,
        });
        return { offset: i / (stops.length - 1), color: fill };
      }
    });

    if (units === 'objectBoundingBox') {
      // Laid out across each shape it paints (0 to 1 across and down its bounding box, as SVG's
      // `objectBoundingBox`): made here in that unit box, and drawn in each shape's (see
      // `setBoxPaint`).  `rotate` turns it about the box's top left corner, as SVG's
      // `gradientTransform` does.
      const fraction = (value: string | number) =>
        typeof value === 'string' && !value.trim().endsWith('%')
          ? Number(value)
          : parsePercent(value);
      let [ax, ay, bx, by] = [x1, y1, x2, y2].map(fraction);
      if (rotate) {
        const angle = (rotate * Math.PI) / 180;
        const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
        [ax, ay, bx, by] = [
          ax * cos - ay * sin,
          ax * sin + ay * cos,
          bx * cos - by * sin,
          bx * sin + by * cos,
        ];
      }
      const gradient = createLinearGradient(_ctx, ax, ay, bx, by, _stops);
      setBoxPaint(gradient, { x1: ax, y1: ay, x2: bx, y2: by, stops: _stops });
      canvasGradient = gradient;
      return;
    }

    // In the chart's own space (SVG's `userSpaceOnUse`): from the plot's origin, a percentage of
    // the chart's size, or pixels
    const at = (value: string | number, size: number) =>
      typeof value === 'string' && !value.trim().endsWith('%')
        ? Number(value)
        : parsePercent(value) * size;
    const gradient = createLinearGradient(
      _ctx,
      at(x1, ctx.containerWidth),
      at(y1, ctx.containerHeight),
      at(x2, ctx.containerWidth),
      at(y2, ctx.containerHeight),
      _stops
    );

    canvasGradient = gradient;
  }

  ctx.registerComponent({
    name: 'Gradient',
    kind: 'group',
    canvasRender: {
      render,
      deps: () => [x1, y1, x2, y2, rotate, units, stops, className],
    },
  });
</script>

{@render children?.({ id, gradient: asAny(canvasGradient) })}
