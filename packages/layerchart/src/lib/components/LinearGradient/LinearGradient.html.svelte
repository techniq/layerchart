<script lang="ts" module>
  export type {
    LinearGradientProps,
    LinearGradientPropsWithoutHTML,
  } from './LinearGradient.shared.svelte.js';
</script>

<script lang="ts">
  import { createId } from '$lib/utils/createId.js';
  import { parsePercent } from '$lib/utils/math.js';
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
    children,
  }: LinearGradientProps = $props();

  /** A fraction of the box: `'50%'`, or `0.5` (as SVG's `objectBoundingBox` reads them) */
  const fraction = (value: string | number) =>
    typeof value === 'string' && !value.trim().endsWith('%') ? Number(value) : parsePercent(value);

  /**
   * A CSS `linear-gradient()` laid out across the element's box as SVG lays out its default
   * (`objectBoundingBox`) gradient: from `x1` / `y1` to `x2` / `y2` (fractions of the box), turned
   * by `rotate` about its top left corner.  Across, down, or corner to corner, a CSS keyword
   * direction stretches with the box as SVG's does (ex. `to bottom right`'s stripes run between the
   * other two corners); at other angles its stripes are square to it.
   */
  function createCSSGradient(): string {
    if (!stops?.length) return '';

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
    const dx = bx - ax;
    const dy = by - ay;
    const length2 = dx * dx + dy * dy || 1;
    /** How far along SVG's gradient a point of the box is (0 at its start, 1 at its end) */
    const along = (x: number, y: number) => ((x - ax) * dx + (y - ay) * dy) / length2;

    const eps = 1e-6;
    const sx = Math.sign(Math.abs(dx) < eps ? 0 : dx);
    const sy = Math.sign(Math.abs(dy) < eps ? 0 : dy);
    let direction: string;
    /** Where CSS's gradient line starts and ends, in the box */
    let start: [number, number];
    let end: [number, number];
    if (sx === 0 || sy === 0 || Math.abs(Math.abs(dx) - Math.abs(dy)) < eps) {
      // Across, down, or corner to corner
      const side = [
        sy < 0 ? 'top' : sy > 0 ? 'bottom' : '',
        sx < 0 ? 'left' : sx > 0 ? 'right' : '',
      ]
        .filter(Boolean)
        .join(' ');
      direction = `to ${side || 'right'}`;
      // From the side or corner it leaves to the one it heads for
      start = [sx < 0 ? 1 : 0, sy < 0 ? 1 : 0];
      end = side ? [sx > 0 ? 1 : 0, sy > 0 ? 1 : 0] : [1, 0];
    } else {
      // At an angle: clockwise from up, as CSS measures it, through the box's center
      const angle = Math.atan2(dx, -dy);
      direction = `${(angle * 180) / Math.PI}deg`;
      const [ux, uy] = [Math.sin(angle), -Math.cos(angle)];
      const half = (Math.abs(ux) + Math.abs(uy)) / 2;
      start = [0.5 - ux * half, 0.5 - uy * half];
      end = [0.5 + ux * half, 0.5 + uy * half];
    }

    // SVG's stop offsets, as positions along CSS's line
    const s0 = along(...start);
    const s1 = along(...end);
    const position = (offset: number) => `${((offset - s0) / (s1 - s0 || 1)) * 100}%`;

    const cssStops = stops
      .map((stop, i) =>
        Array.isArray(stop)
          ? `${stop[1]} ${position(fraction(stop[0]))}`
          : `${stop} ${position(stops.length > 1 ? i / (stops.length - 1) : 0)}`
      )
      .join(', ');

    return `linear-gradient(${direction}, ${cssStops})`;
  }
</script>

{@render children?.({ id, gradient: createCSSGradient() })}
