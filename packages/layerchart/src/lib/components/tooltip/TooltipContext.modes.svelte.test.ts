import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';

import type { TooltipMode } from './TooltipContext.svelte';
import ModeChart from './__fixtures__/ModeChart.svelte';

/** Move over a point of the chart as a pointer would, on whichever element is there */
function hover(container: HTMLElement, x: number, y: number) {
  const root = container.querySelector('.lc-root-container')!.getBoundingClientRect();
  const init = { bubbles: true, clientX: root.x + x, clientY: root.y + y };
  const target = document.elementFromPoint(init.clientX, init.clientY)!;
  target.dispatchEvent(new PointerEvent('pointerenter', init));
  target.dispatchEvent(new PointerEvent('pointermove', init));
  return target;
}

describe('TooltipContext modes', () => {
  afterEach(cleanup);

  // Over the third row by `x`, nearest the second by `y`, and within the bounds of the last
  const modes: [TooltipMode, number][] = [
    ['bisect-x', 2],
    ['bisect-band', 2],
    ['band', 2],
    ['bounds', 3],
    ['quadtree', 2],
    ['quadtree-x', 2],
    ['quadtree-y', 1],
    ['voronoi', 2],
  ];

  describe.each(['svg', 'canvas'] as const)('on %s', (layer) => {
    it.each(modes)('finds the data in `%s` mode', async (mode, row) => {
      let context: any;
      const { container } = render(ModeChart, { layer, mode, oncontext: (c) => (context = c) });

      await vi.waitFor(() => {
        hover(container, 260, 160);
        expect(context.tooltip.data?.x).toBe(row);
      });
      expect(context.tooltip.source).toBe(context.id);

      const target = hover(container, 260, 160);
      target.dispatchEvent(new PointerEvent('pointerleave'));
      container
        .querySelector('.lc-tooltip-context')!
        .dispatchEvent(new PointerEvent('pointerleave'));
      await vi.waitFor(() => expect(context.tooltip.data).toBe(null));
    });
  });

  it('finds the data of a radial band', async () => {
    let context: any;
    const { container } = render(ModeChart, {
      layer: 'svg',
      mode: 'band',
      radial: true,
      oncontext: (c) => (context = c),
    });
    // Clockwise from the top, a quarter each
    await vi.waitFor(() => {
      hover(container, 240, 140);
      expect(context.tooltip.data?.x).toBe(1);
    });
  });

  it('draws what it searches in `debug`', async () => {
    const { container } = render(ModeChart, { layer: 'svg', mode: 'quadtree', debug: true });
    container.style.setProperty('--color-danger', 'red');
    await expect
      .poll(() => container.querySelectorAll('.lc-tooltip-quadtree-rect').length)
      .toBeGreaterThan(0);
    // Outlined, not painted black over the chart
    const cell = container.querySelector('.lc-tooltip-quadtree-rect')!;
    expect(getComputedStyle(cell).fill).not.toBe('rgb(0, 0, 0)');
  });
});
