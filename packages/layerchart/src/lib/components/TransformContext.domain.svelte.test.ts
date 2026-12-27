import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { scaleBand, scaleLog, scaleTime } from 'd3-scale';

import type { ChartState } from '$lib/states/chart.svelte.js';
import TransformTestHarness from '$lib/tests/TransformTestHarness.svelte';

/** A `domain` transform's pan and zoom, by where the values drawn are */
describe('domain transform', () => {
  let ctx: ChartState<any, any, any>;

  const data = [
    { x: 10, y: 10 },
    { x: 90, y: 75 },
  ];
  async function show(chart: Record<string, any> = {}, transform: Record<string, any> = {}) {
    render(TransformTestHarness, {
      chartProps: {
        data,
        x: 'x',
        y: 'y',
        width: 400,
        height: 300,
        padding: 0,
        transform: { mode: 'domain', axis: 'both', motion: 'none', ...transform },
        ...chart,
      },
      oncontext: (c: any) => (ctx = c),
    });
    await vi.waitFor(() => expect(ctx?.transformState?.mode).toBe('domain'));
  }
  beforeEach(() => (ctx = undefined as any));

  /** The values at a pixel */
  const at = (x: number, y: number) => [+ctx.xScale.invert!(x), +ctx.yScale.invert!(y)];

  const padded = { xPadding: [15, 5], yPadding: [5, 20] };
  describe.each([
    ['plain', {}],
    ['padded', padded],
    ['rounded', { xNice: true, yNice: true }],
    ['padded and rounded', { ...padded, xNice: true, yNice: 4 }],
    ['on a log scale', { ...padded, xScale: scaleLog(), xNice: true }],
    ['clamped', { ...padded, xScale: scaleLog().clamp(true) }],
    ['reversed', { ...padded, xReverse: true, yDomain: [75, 10] }],
    ['over time', { ...padded, x: (d: any) => new Date(2024, 0, d.x), xScale: scaleTime() }],
  ])('%s', (_name, chart) => {
    it('keeps what is under the pointer there as it zooms', async () => {
      await show(chart);
      // (Dates are to the millisecond)
      const digits = 'x' in chart ? -1 : 6;
      const before = at(130, 220);
      for (const zoom of [1.3, 1.3, 4, 0.7]) {
        ctx.transform.scaleTo(zoom, { x: 130, y: 220 });
        await vi.waitFor(() => expect(at(130, 220)[0]).toBeCloseTo(before[0], digits));
        expect(at(130, 220)[1]).toBeCloseTo(before[1]);
      }
      expect(ctx.transform.scale).toBeCloseTo(1.3 * 1.3 * 4 * 0.7);
    });

    it('zooms every point by the scale, evenly', async () => {
      await show(chart);
      const [a, b] = [at(100, 100), at(200, 200)];
      ctx.transform.scaleTo(3, { x: 100, y: 100 });
      await vi.waitFor(() => expect(ctx.xScale(b[0])).toBeCloseTo(400, 3));
      expect(ctx.yScale(b[1])).toBeCloseTo(400);
      expect(ctx.xScale(a[0])).toBeCloseTo(100, 3);
    });

    it('opens as it would without a transform', async () => {
      await show(chart);
      for (const [scale, base, size] of [
        [ctx.xScale, ctx.baseXScale, 400],
        [ctx.yScale, ctx.baseYScale, 300],
      ] as const) {
        for (const value of base.domain()) expect(scale(value)).toBeCloseTo(base(value)!, 4);
        expect(+scale.invert!(size / 2)).toBeCloseTo(
          +base.invert!(size / 2),
          'x' in chart ? -1 : 6
        );
      }
    });
  });

  it('pans with the pointer, whichever way the axes run', async () => {
    for (const chart of [
      padded,
      { ...padded, xReverse: true },
      // Down the plot
      { y: (d: any) => new Date(2024, 0, d.y), yScale: scaleTime() },
    ]) {
      ctx = undefined as any;
      await show(chart);
      const target = document.querySelector('.lc-transform-context:last-of-type');
      expect(target).toBeTruthy();
      const before = at(200, 150);
      const state = ctx.transformState as any;
      state.setTranslate(state._applyTranslate(0, 0, 40, -25));
      await vi.waitFor(() => expect(ctx.xScale(before[0])).toBeCloseTo(240));
      expect(ctx.yScale(before[1])).toBeCloseTo(125, 3);
      document.body.innerHTML = '';
    }
  });

  it('pans a band scale with the pointer', async () => {
    await show(
      { y: (d: any) => `${d.y}`, yScale: scaleBand() },
      { axis: 'y', scaleExtent: undefined }
    );
    ctx.transform.scaleTo(2, { x: 200, y: 0 });
    await vi.waitFor(() => expect(ctx.yScale('75')).toBeCloseTo(300));
    const before = ctx.yScale('75')!;
    const state = ctx.transformState as any;
    state.setTranslate(state._applyTranslate(0, 0, 0, -25));
    await vi.waitFor(() => expect(ctx.yScale('75')).toBeCloseTo(before - 25));
  });

  describe('zoomTo()', () => {
    it.each([
      ['plain', {}],
      ['padded and rounded', { ...padded, xNice: true, yNice: true }],
      ['down the plot', { y: (d: any) => new Date(2024, 0, d.y), yScale: scaleTime() }],
    ])('centers what is drawn there, zoomed in already or not (%s)', async (_name, chart) => {
      await show(chart);
      const near = at(100, 60);
      ctx.transform.zoomTo({ x: 100, y: 60 }, { width: 100, height: 75 });
      await vi.waitFor(() => expect(ctx.transform.scale).toBeCloseTo(4));
      expect(ctx.xScale(near[0])).toBeCloseTo(200);
      expect(ctx.yScale(near[1])).toBeCloseTo(150, 3);

      const next = at(300, 250);
      ctx.transform.zoomTo({ x: 300, y: 250 });
      await vi.waitFor(() => expect(ctx.xScale(next[0])).toBeCloseTo(200));
      expect(ctx.yScale(next[1])).toBeCloseTo(150, 3);
      expect(ctx.transform.scale).toBeCloseTo(4);
    });

    it('zooms in no further than `maxScale` and `scaleExtent`', async () => {
      await show({}, { scaleExtent: [1, 6] });
      ctx.transform.zoomTo({ x: 200, y: 150 }, { width: 200, height: 150 });
      await vi.waitFor(() => expect(ctx.transform.scale).toBeCloseTo(2));
      ctx.transform.zoomTo({ x: 200, y: 150 }, { width: 4, height: 3 }, { maxScale: 5 });
      await vi.waitFor(() => expect(ctx.transform.scale).toBeCloseTo(5));
      ctx.transform.zoomTo({ x: 200, y: 150 }, { width: 4, height: 3 });
      await vi.waitFor(() => expect(ctx.transform.scale).toBeCloseTo(6));
    });
  });

  it('opens at `initial`, fitted to where it is drawn', async () => {
    const rect = { x: 50, y: 0, width: 200, height: 150 };
    await show(padded, { initial: ({ fit }: any) => fit(rect) });
    expect(ctx.transform.scale).toBeCloseTo(2);
    // Its corners, at the plot's
    expect(ctx.xScale(+ctx.baseXScale.invert!(50))).toBeCloseTo(0);
    expect(ctx.yScale(+ctx.baseYScale.invert!(0))).toBeCloseTo(0);
    expect(ctx.yScale(+ctx.baseYScale.invert!(150))).toBeCloseTo(300);
  });

  it('opens at `initialDomain`, within its padding', async () => {
    await show(
      { ...padded, xNice: true, yNice: true },
      { initialDomain: { x: [20, 60], y: [30, 40] } }
    );
    expect(ctx.xDomain[0]).toBeCloseTo(20);
    expect(ctx.xDomain[1]).toBeCloseTo(60);
    expect(ctx.xScale(20)).toBeCloseTo(15);
    expect(ctx.xScale(60)).toBeCloseTo(395);
    // `x` sets the zoom, `y` where it starts
    expect(ctx.yDomain[0]).toBeCloseTo(30);
  });

  describe('domainExtent', () => {
    const extent = { min: 'data', max: 'data' };
    it.each([
      ['padded', padded],
      ['reversed', { ...padded, xDomain: [90, 10] }],
    ])('stays within the data (%s)', async (_name, chart) => {
      await show(chart, { domainExtent: { x: extent, y: extent } });
      const ends = [ctx.xScale(10), ctx.xScale(90)];
      ctx.transform.setScale(4);
      for (const [x, y] of [
        [5000, 5000],
        [-5000, -5000],
      ]) {
        ctx.transform.setTranslate({ x, y });
        const edge = x > 0 ? 0 : 1;
        const end = 'xDomain' in chart ? 1 - edge : edge;
        await vi.waitFor(() => expect(ctx.xScale(end ? 90 : 10)).toBeCloseTo(ends[end]));
        expect(ctx.yScale(edge ? 75 : 10)).toBeCloseTo(edge ? 20 : 295);
      }
    });

    it('holds one end, with a value', async () => {
      await show({}, { domainExtent: { x: { min: 0 } } });
      ctx.transform.setTranslate({ x: 5000, y: 0 });
      await vi.waitFor(() => expect(ctx.xDomain[0]).toBeCloseTo(0));
      ctx.transform.setTranslate({ x: -5000, y: 0 });
      await vi.waitFor(() => expect(ctx.xDomain[0]).toBeGreaterThan(90));
    });

    it('holds an end while easing in on it', async () => {
      await show(padded, {
        motion: { type: 'tween', duration: 100 },
        domainExtent: { x: extent, y: extent },
      });
      const before = at(300, 100);
      ctx.transform.scaleTo(2, { x: 300, y: 100 });
      await vi.waitFor(() => expect(ctx.transform.scale).toBe(2));
      expect(at(300, 100)[0]).toBeCloseTo(before[0]);
      expect(at(300, 100)[1]).toBeCloseTo(before[1]);
    });

    it('zooms in no closer than `minRange`', async () => {
      await show(padded, { domainExtent: { x: { minRange: 8 } } });
      ctx.transform.setScale(4);
      const before = at(130, 220);
      ctx.transform.scaleTo(100, { x: 130, y: 220 });
      await vi.waitFor(() => expect(ctx.xDomain[1] - ctx.xDomain[0]).toBeCloseTo(8));
      expect(at(130, 220)[0]).toBeCloseTo(before[0]);
      expect(at(130, 220)[1]).toBeCloseTo(before[1]);
    });
  });
});
