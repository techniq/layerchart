import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';

import TestHarness from '$lib/tests/TestHarness.svelte';
import Circle from './Circle/Circle.svelte';
import Ellipse from './Ellipse/Ellipse.svelte';
import Line from './Line/Line.svelte';
import Polygon from './Polygon/Polygon.svelte';
import Text from './Text/Text.svelte';

/** Each across the middle of a 200 × 100 plot, on its own and for a row */
const marks = [
  ['Circle', Circle, { cx: 100, cy: 50, r: 20 }, { cx: 'x', cy: 'y', r: 20 }],
  ['Ellipse', Ellipse, { cx: 100, cy: 50, rx: 30, ry: 20 }, { cx: 'x', cy: 'y', rx: 30, ry: 20 }],
  ['Line', Line, { x1: 50, y1: 50, x2: 150, y2: 50 }, { x1: 'x', y1: 'y', x2: 'x2', y2: 'y' }],
  [
    'Polygon',
    Polygon,
    { cx: 100, cy: 50, r: 20, points: 4 },
    { cx: 'x', cy: 'y', r: 20, points: 4 },
  ],
  ['Text', Text, { x: 100, y: 50, value: 'M' }, { x: 'x', y: 'y', value: 'name' }],
] as const;

const chartProps = {
  data: [{ x: 50, x2: 150, y: 50, name: 'M', faint: 0.25 }],
  x: 'x',
  y: 'y',
  xDomain: [0, 200],
  yDomain: [0, 100],
  width: 200,
  height: 100,
};
const outline = { fill: 'none', stroke: 'rgb(255 0 0)', strokeWidth: 8 };

describe.each(marks)('%s `strokeOpacity`', (name, component, onItsOwn, perRow) => {
  const cases = [
    ['on its own', { ...onItsOwn, strokeOpacity: 0.25 }],
    ['for a row', { ...perRow, strokeOpacity: (d: any) => d?.faint }],
  ] as const;

  it.each(cases)('is on its element, %s', async (_, props) => {
    const { container } = render(TestHarness, {
      component,
      chartProps,
      componentProps: { ...outline, ...props },
    });
    const element = () => container.querySelector(`.lc-${name.toLowerCase()}`);
    await expect.poll(() => element()?.getAttribute('stroke-opacity')).toBe('0.25');
  });

  it.each(cases)('fades it on a canvas, %s', async (_, props) => {
    const { container } = render(TestHarness, {
      component,
      chartProps,
      layer: 'canvas',
      componentProps: { ...outline, ...props },
    });
    /** The most opaque pixel drawn */
    const strongest = () => {
      const canvas = container.querySelector('canvas');
      if (!canvas?.width) return 0;
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
      let alpha = 0;
      for (let i = 3; i < data.length; i += 4) alpha = Math.max(alpha, data[i]);
      return alpha / 255;
    };
    await expect.poll(strongest).toBeGreaterThan(0.2);
    expect(strongest()).toBeLessThan(0.3);
  });
});
