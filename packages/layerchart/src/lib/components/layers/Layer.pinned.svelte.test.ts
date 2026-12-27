import { describe, expect, it, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-svelte';

import TestHarness, { chartTestId } from '$lib/tests/TestHarness.svelte';
import type { ChartState } from '$lib/states/chart.svelte.js';
import Text from '../Text/Text.svelte';
import Rect from '../Rect/Rect.svelte';

// Zoomed 2x, panned 10 across and 20 down
const transform = { mode: 'canvas', initialScale: 2, initialTranslate: { x: 10, y: 20 } };
const chartProps = { width: 400, height: 300, transform };

const expectMatrix = (actual: Record<string, number> | null, expected: Record<string, number>) => {
  expect(actual).not.toBeNull();
  for (const key of ['a', 'b', 'c', 'd', 'e', 'f'] as const) {
    expect(actual![key]).toBeCloseTo(expected[key], 3);
  }
};

describe('Layer pinned along one axis', () => {
  it('follows the pan and zoom along the other axis only', async () => {
    let ctx: ChartState<any, any, any> = null!;
    render(TestHarness, {
      chartProps,
      layerProps: { center: false, ignoreTransform: 'y' },
      component: Rect,
      componentProps: { x: 0, y: 0, width: 10, height: 10 },
      oncontext: (c: any) => (ctx = c),
    });
    await vi.waitFor(() => expect(ctx?.transform.mode).toBe('canvas'));

    expectMatrix(ctx.layerMatrix({ ignoreTransform: 'y' }), {
      a: 2,
      b: 0,
      c: 0,
      d: 1,
      e: 10,
      f: 0,
    });
    expectMatrix(ctx.layerMatrix({ ignoreTransform: 'x' }), {
      a: 1,
      b: 0,
      c: 0,
      d: 2,
      e: 0,
      f: 20,
    });

    // And the layer draws exactly that
    await vi.waitFor(() => {
      const g = document.querySelector(
        `[data-testid="${chartTestId}"] .lc-layout-svg-g-transform`
      ) as SVGGElement;
      const drawn = g.transform.baseVal.consolidate()?.matrix;
      expectMatrix(drawn as any, { a: 2, b: 0, c: 0, d: 1, e: 10, f: 0 });
    });
  });

  it('follows nothing without a `canvas` transform', async () => {
    let ctx: ChartState<any, any, any> = null!;
    render(TestHarness, {
      chartProps: { width: 400, height: 300 },
      layerProps: { center: false, ignoreTransform: 'y' },
      component: Rect,
      componentProps: { x: 0, y: 0, width: 10, height: 10 },
      oncontext: (c: any) => (ctx = c),
    });
    await vi.waitFor(() => expect(ctx).not.toBeNull());
    expect(ctx.layerMatrix({ ignoreTransform: 'y' })).toBeNull();
  });

  for (const layer of ['svg', 'html'] as const) {
    it(`keeps ${layer} text its size, its anchor following`, async () => {
      const textProps = { value: 'Semifinals', x: 100, y: 50, class: 'pinned-text' };

      render(TestHarness, {
        chartProps: { width: 400, height: 300 },
        layer,
        layerProps: { center: false },
        component: Text,
        componentProps: textProps,
      });
      const chart = () =>
        document.querySelector(`[data-testid="${chartTestId}"]`)!.getBoundingClientRect();
      /** The text's box, from the chart's top-left */
      const box = () => {
        const r = document.querySelector('.pinned-text')!.getBoundingClientRect();
        return {
          left: r.left - chart().left,
          top: r.top - chart().top,
          width: r.width,
          height: r.height,
        };
      };
      await vi.waitFor(() => expect(document.querySelector('.pinned-text')).not.toBeNull());
      const plain = box();
      cleanup();

      render(TestHarness, {
        chartProps,
        layer,
        layerProps: { center: false, ignoreTransform: 'y' },
        component: Text,
        componentProps: textProps,
      });
      // Its start at 100 * 2 + 10 across, as far down as it was
      await vi.waitFor(() => expect(box().left).toBeCloseTo(plain.left + 110, 0));
      const pinned = box();
      expect(pinned.width).toBeCloseTo(plain.width, 0);
      expect(pinned.height).toBeCloseTo(plain.height, 0);
      expect(pinned.top).toBeCloseTo(plain.top, 0);
    });
  }

  it("truncates text to its `width` as it's stretched", async () => {
    render(TestHarness, {
      chartProps,
      layer: 'html',
      layerProps: { center: false, ignoreTransform: 'y' },
      component: Text,
      // 60px wide stretched 2x: room for 120px, which 'Quarterfinals' fits, though not 60px
      componentProps: { value: 'Quarterfinals', x: 0, y: 20, width: 60, truncate: true },
    });
    await vi.waitFor(() =>
      expect(document.querySelector('.lc-text')?.textContent?.trim()).toBe('Quarterfinals')
    );
  });
});
