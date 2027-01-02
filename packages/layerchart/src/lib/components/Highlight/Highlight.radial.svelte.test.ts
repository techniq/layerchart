import { expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';

import LineChart from '../charts/LineChart/LineChart.svg.svelte';

it('draws the highlighted area of a radial chart as an arc, loaded when first shown', async () => {
  const { container } = render(LineChart, {
    data: Array.from({ length: 12 }, (_, month) => ({ month, value: 10 + month })),
    x: 'month',
    y: 'value',
    radial: true,
    highlight: { area: true },
    tooltipContext: { mode: 'bisect-x' },
    width: 300,
    height: 300,
  } as any);

  await vi.waitFor(() => {
    const target = container.querySelector('.lc-tooltip-context')!;
    const { x, y, width, height } = target.getBoundingClientRect();
    const at = { bubbles: true, clientX: x + width * 0.75, clientY: y + height / 2 };
    target.dispatchEvent(new PointerEvent('pointerenter', at));
    target.dispatchEvent(new PointerEvent('pointermove', at));
    expect(container.querySelector('path.lc-highlight-area')?.getAttribute('d')).toMatch(/^M.*A/);
  });
});
