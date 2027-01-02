import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';

import Circle from '$lib/components/Circle/Circle.svelte';
import Group from '$lib/components/Group/Group.svelte';
import MarkHarness from '$lib/tests/MarkHarness.svelte';
import TestHarness, { chartTestId } from '$lib/tests/TestHarness.svelte';
import Pie from './Pie.svelte';

const data = [
  { x: 1, count: 3 },
  { x: 1, count: 1 },
];

describe('Pie', () => {
  /** How wide the first slice is: half the pie, or three quarters (still as wide as it all) */
  async function firstSlice(componentProps: Record<string, any>) {
    render(MarkHarness, {
      chartProps: { data, x: 'x', width: 300, height: 300 },
      layerProps: { center: true },
      component: Pie,
      componentProps: { outerRadius: 100, sort: null, ...componentProps },
    });
    await expect.element(page.getByTestId(chartTestId)).toBeInTheDocument();
    const el = page.getByTestId(chartTestId).element() as HTMLElement;
    const slices = el.querySelectorAll<SVGPathElement>('path.lc-arc-line');
    expect(slices).toHaveLength(2);
    return slices[0].getBBox().width;
  }

  it("sizes its slices by the chart's `x`", async () => {
    expect(await firstSlice({})).toBeCloseTo(100, 0);
  });

  it('sizes them by its own `value`', async () => {
    expect(await firstSlice({ value: 'count' })).toBeCloseTo(200, 0);
  });

  it('takes `value` as a function', async () => {
    expect(await firstSlice({ value: (d: any) => d.count })).toBeCloseTo(200, 0);
  });

  it.each([
    ['leaves the pointer to what is beneath it', false],
    ['takes the pointer with a `tooltip`', true],
  ])('%s, on canvas', async (_name, tooltip) => {
    const onclick = vi.fn();
    render(TestHarness, {
      chartProps: { data, x: 'x', width: 300, height: 300, tooltipContext: { mode: 'manual' } },
      layer: 'canvas',
      layerProps: { center: true },
      component: Group,
      childComponents: [
        { component: Circle, props: { r: 100, onclick } },
        { component: Pie, props: { outerRadius: 100, value: 'count', tooltip } },
      ],
    });
    await expect.element(page.getByTestId(chartTestId)).toBeInTheDocument();
    const canvas = page.getByTestId(chartTestId).element().querySelector('canvas')!;
    const click = () => {
      const { left, top } = canvas.getBoundingClientRect();
      canvas.dispatchEvent(
        new MouseEvent('click', { clientX: left + 200, clientY: top + 170, bubbles: true })
      );
      return onclick.mock.calls.length;
    };
    if (tooltip) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(click()).toBe(0);
    } else {
      await expect.poll(click).toBeGreaterThan(0);
    }
  });
});
