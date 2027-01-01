import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';
import { scaleBand } from 'd3-scale';

import * as agnostic from '$lib/index.js';
import * as canvas from '$lib/canvas.js';
import * as html from '$lib/html.js';
import * as svg from '$lib/svg.js';

const data = [
  { x: 0, y: 20 },
  { x: 1, y: 5 },
  { x: 2, y: 15 },
];

const props = {
  data,
  x: 'x',
  y: 'y',
  series: [{ key: 'y', color: 'red' }],
  width: 300,
  height: 200,
  padding: 0,
  axis: false,
  grid: false,
  rule: false,
  highlight: false,
  tooltipContext: false,
};

/** What's drawn on demand: the props drawing it, and its class in the DOM */
const parts = {
  points: [{ points: true }, '.lc-point'],
  labels: [{ labels: true }, '.lc-labels-text'],
  annotations: [{ annotations: [{ type: 'line', x: 1 }] }, '.lc-annotation-line, .lc-line'],
  'highlighted bar': [
    { xScale: scaleBand(), highlight: { data: data[2], bar: true } },
    '.lc-highlight-bar',
  ],
} as const;

/** How many pixels a chart's canvas has drawn on */
function inked(container: HTMLElement) {
  let count = 0;
  for (const node of container.querySelectorAll('canvas')) {
    if (!node.width || !node.height) continue;
    const pixels = node.getContext('2d')!.getImageData(0, 0, node.width, node.height).data;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) count++;
  }
  return count;
}

describe('what a chart draws on demand', () => {
  afterEach(cleanup);

  for (const [name, [partProps, selector]] of Object.entries(parts)) {
    it.each([
      ['layerchart', agnostic.Chart],
      ['layerchart/svg', svg.Chart],
      ['layerchart/html', html.Chart],
    ] as const)(`draws the ${name} from \`%s\``, async (_, Chart) => {
      const { container } = render(Chart as any, { ...props, ...partProps } as any);
      await expect.poll(() => container.querySelectorAll(selector).length).toBeGreaterThan(0);
    });

    it(`draws the ${name} from \`layerchart/canvas\``, async () => {
      const { container } = render(canvas.Chart as any, { ...props, ...partProps } as any);
      await vi.waitFor(() => expect(inked(container)).toBeGreaterThan(0));
    });
  }

  it.each([
    ['layerchart', agnostic.Chart, false],
    ['layerchart/svg', svg.Chart, false],
    ['layerchart/canvas', canvas.Chart, true],
  ] as const)('draws a straight radial grid from `%s`', async (_, Chart, isCanvas) => {
    const radial = { ...props, radial: true, grid: { x: false, y: true, radialY: 'linear' } };
    const { container } = render(Chart as any, radial as any);
    await vi.waitFor(() =>
      isCanvas
        ? expect(inked(container)).toBeGreaterThan(0)
        : expect(container.querySelector('.lc-grid-y-radial-line')).not.toBeNull()
    );
  });
});
