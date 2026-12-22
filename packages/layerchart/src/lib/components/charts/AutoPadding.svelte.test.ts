import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { scaleBand } from 'd3-scale';

import ChartBindings from './__fixtures__/ChartBindings.svelte';
import InjectedStylesAxis from './__fixtures__/InjectedStylesAxis.svelte';
import BarChart from './BarChart/BarChart.svelte';
import BarChartCanvas from './BarChart/BarChart.canvas.svelte';
import LineChart from './LineChart/LineChart.svelte';
import PieChart from './PieChart/PieChart.svelte';

const size = { width: 400, height: 300 };

function setup(component: any, props: Record<string, any>) {
  let bound: { ref: any; context: any } = { ref: undefined, context: undefined };
  // Under `props`, as a chart's own `props` would otherwise be read as a `render()` option
  const result = render(ChartBindings, {
    props: { component, ...size, ...props, onbind: (b: typeof bound) => (bound = b) },
  });
  return { ...result, context: () => bound.context };
}

/** How far any axis text pokes outside the chart's container, per side (0 when it all fits) */
function textOverflow(container: HTMLElement, selector = '.lc-axis-tick-label, .lc-axis-label') {
  const root = container.querySelector<HTMLElement>('.lc-root-container')!.getBoundingClientRect();
  const overflow = { top: 0, right: 0, bottom: 0, left: 0 };
  for (const el of container.querySelectorAll(selector)) {
    const rect = el.getBoundingClientRect();
    if (!rect.width) continue;
    overflow.left = Math.max(overflow.left, root.left - rect.left);
    overflow.top = Math.max(overflow.top, root.top - rect.top);
    overflow.right = Math.max(overflow.right, rect.right - root.right);
    overflow.bottom = Math.max(overflow.bottom, rect.bottom - root.bottom);
  }
  return overflow;
}

/** The leftmost axis text and the plot's left edge, in page pixels */
function leftmostText(container: HTMLElement) {
  let left = Infinity;
  for (const el of container.querySelectorAll('.lc-axis-tick-label')) {
    const rect = el.getBoundingClientRect();
    if (rect.width) left = Math.min(left, rect.left);
  }
  return left;
}

const values = (max: number) => [
  { x: 'a', y: max },
  { x: 'b', y: max / 2 },
];

describe("padding 'auto'", () => {
  it('sizes the left padding to the y-axis tick labels', async () => {
    const small = setup(BarChart, { data: values(120), x: 'x', y: 'y', padding: { left: 'auto' } });
    await expect.poll(() => small.context()?.padding.left).toBeGreaterThan(0);
    const smallLeft = small.context().padding.left;
    small.unmount();

    const large = setup(BarChart, {
      data: values(12_000_000),
      x: 'x',
      y: 'y',
      padding: { left: 'auto' },
    });
    await expect.poll(() => large.context()?.padding.left).toBeGreaterThan(smallLeft + 20);
    expect(textOverflow(large.container).left).toBeLessThanOrEqual(1);
    // Fitted, not just generous: the widest label reaches (close to) the container's edge
    const root = large.container.querySelector('.lc-root-container')!.getBoundingClientRect();
    expect(leftmostText(large.container) - root.left).toBeLessThan(4);
  });

  it("fits every side with padding='auto'", async () => {
    const { container, context } = setup(LineChart, {
      data: [
        { x: 0, y: 1_000_000 },
        { x: 100_000, y: 3_000_000 },
      ],
      x: 'x',
      y: 'y',
      padding: 'auto',
    });
    await expect.poll(() => context()?.padding.left).toBeGreaterThan(20);
    const overflow = textOverflow(container);
    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
      expect(overflow[side], side).toBeLessThanOrEqual(1);
    }
  });

  it('fits long category names on a horizontal bar chart', async () => {
    const { container, context } = setup(BarChart, {
      data: [
        { name: 'A rather long category name', value: 10 },
        { name: 'Short', value: 20 },
      ],
      x: 'value',
      y: 'name',
      orientation: 'horizontal',
      padding: { left: 'auto' },
    });
    await expect.poll(() => context()?.padding.left).toBeGreaterThan(80);
    expect(textOverflow(container).left).toBeLessThanOrEqual(1);
  });

  it('settles on a narrow horizontal bar chart whose last tick label comes and goes', async () => {
    // At this width the x axis's last label pokes out with no right padding, but the room for it
    // drops that tick (#1062)
    const { container, context } = setup(BarChart, {
      width: 300,
      height: 240,
      data: [
        { name: 'Engineering team', value: 7.5 },
        { name: 'Customer support', value: 3.2 },
        { name: 'Product design dept', value: 5.1 },
        { name: 'Marketing & sales ops', value: 6.4 },
        { name: 'Operations', value: 2.2 },
      ],
      x: 'value',
      y: 'name',
      orientation: 'horizontal',
      padding: 'auto',
      props: { xAxis: { format: (v: number) => `${v} hr` } },
    });
    await expect.poll(() => context()?.padding.left).toBeGreaterThan(80);
    const padding = { ...context().padding };
    // Past the shrink delay: still the same, rather than flipping between two
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(context().padding).toEqual(padding);
    expect(textOverflow(container).right).toBeLessThanOrEqual(1);
  });

  it('stays bounded while its container is hidden, and fits again once shown', async () => {
    const { container, context } = setup(BarChart, {
      width: undefined,
      height: undefined,
      data: values(3),
      x: 'x',
      y: 'y',
      padding: 'auto',
    });
    Object.assign(container.style, { width: '400px', height: '200px' });
    await expect.poll(() => context()?.height).toBeGreaterThan(100);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const shown = { ...context().padding };

    // 0 × 0: without a floor on the plot size, its labels land outside it and the room made for
    // them pushes them further, without end
    container.style.display = 'none';
    await expect.poll(() => context().containerWidth).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 300));
    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
      expect(context().padding[side], side).toBeLessThan(50);
    }

    container.style.display = '';
    await expect.poll(() => context().padding).toEqual(shown);
  });

  it('leaves room for the axis title beside the tick labels', async () => {
    const { container, context } = setup(BarChart, {
      data: values(12_000),
      x: 'x',
      y: 'y',
      padding: { left: 'auto' },
      props: { yAxis: { label: 'Revenue' } },
    });
    await expect.poll(() => context()?.padding.left).toBeGreaterThan(20);
    await expect.poll(() => container.querySelector('.lc-axis-label')).toBeTruthy();

    const title = container.querySelector('.lc-axis-label')!.getBoundingClientRect();
    // Tick labels only: the title is anchored at its cap height, so its line box pokes a few
    // pixels past the edge with any padding
    expect(textOverflow(container, '.lc-axis-tick-label').left).toBeLessThanOrEqual(1);
    // The title doesn't run into the tick labels
    expect(title.right).toBeLessThanOrEqual(leftmostText(container) + 1);
  });

  it('shrinks again when the labels get shorter', async () => {
    const { context, rerender } = setup(BarChart, {
      data: values(12_000_000),
      x: 'x',
      y: 'y',
      padding: { left: 'auto' },
    });
    await expect.poll(() => context()?.padding.left).toBeGreaterThan(40);
    const wide = context().padding.left;

    await rerender({ data: values(12) });
    await expect.poll(() => context().padding.left).toBeLessThan(wide - 20);
  });

  it('keeps room for the legend below a fitted bottom axis', async () => {
    const { container, context } = setup(BarChart, {
      data: [
        { x: 'a', y: 10, z: 'one' },
        { x: 'b', y: 20, z: 'two' },
      ],
      x: 'x',
      y: 'y',
      series: [
        { key: 'one', data: [{ x: 'a', y: 10 }] },
        { key: 'two', data: [{ x: 'b', y: 20 }] },
      ],
      legend: true,
      padding: { bottom: 'auto' },
    });
    await expect.poll(() => container.querySelector('.lc-legend-container')).toBeTruthy();
    await expect.poll(() => context()?.padding.bottom).toBeGreaterThan(32);

    const legend = container.querySelector('.lc-legend-container')!.getBoundingClientRect();
    let labelsBottom = -Infinity;
    for (const el of container.querySelectorAll('.lc-axis-tick-label')) {
      labelsBottom = Math.max(labelsBottom, el.getBoundingClientRect().bottom);
    }
    expect(legend.top).toBeGreaterThanOrEqual(labelsBottom - 1);
  });

  it('falls back to no padding on a radial chart', async () => {
    const { context } = setup(PieChart, {
      data: [
        { key: 'a', value: 1 },
        { key: 'b', value: 2 },
      ],
      key: 'key',
      value: 'value',
      padding: 'auto',
    });
    await expect.poll(() => context()?.padding).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
  });

  it('keeps explicit sides and leaves charts without auto alone', async () => {
    const mixed = setup(BarChart, {
      data: values(120),
      x: 'x',
      y: 'y',
      padding: { left: 'auto', top: 30 },
    });
    await expect.poll(() => mixed.context()?.padding.top).toBe(30);
    mixed.unmount();

    const fixed = setup(BarChart, { data: values(12_000_000), x: 'x', y: 'y' });
    await expect.poll(() => fixed.context()?.padding.left).toBe(20);
  });

  it('adjusts what fits with a function', async () => {
    const auto = setup(BarChart, { data: values(12_000), x: 'x', y: 'y', padding: 'auto' });
    await expect.poll(() => auto.context()?.padding.left).toBeGreaterThan(20);
    const fitted = { ...auto.context().padding };
    auto.unmount();

    const extra = setup(BarChart, {
      data: values(12_000),
      x: 'x',
      y: 'y',
      padding: { left: (fit: number) => fit + 10, top: (fit: number) => Math.max(fit, 30) },
    });
    await expect.poll(() => extra.context()?.padding.left).toBe(fitted.left + 10);
    expect(extra.context().padding.top).toBe(30);
    extra.unmount();

    const all = setup(BarChart, {
      data: values(12_000),
      x: 'x',
      y: 'y',
      padding: (fit: number) => fit + 5,
    });
    await expect.poll(() => all.context()?.padding.left).toBe(fitted.left + 5);
    expect(all.context().padding.bottom).toBe(fitted.bottom + 5);
  });
});

describe("padding 'auto' measures the font labels render in", () => {
  // Stand-ins for utility classes (ex. Tailwind's `text-sm`) and a chart-level font
  beforeAll(() => {
    document.head.insertAdjacentHTML(
      'beforeend',
      `<style>
        .auto-padding-text-sm { font-size: 14px; }
        .auto-padding-wide-font { font-family: monospace; letter-spacing: 1px; }
        .auto-padding-lc-text .lc-text { font-size: 14px; }
      </style>`
    );
  });

  const data = [{ name: 'Genome sequencing analysis', count: 120 }];
  const props = { data, x: 'count', y: 'name', orientation: 'horizontal', padding: 'auto' };

  /** Left edge of the widest label, from the container's left edge */
  function labelInset(container: HTMLElement) {
    const root = container.querySelector('.lc-root-container')!.getBoundingClientRect();
    return leftmostText(container) - root.left;
  }

  it('fits labels sized by a class', async () => {
    const { container, context } = setup(BarChart, {
      ...props,
      props: { yAxis: { tickLabelProps: { class: 'auto-padding-text-sm' } } },
    });
    await expect.poll(() => context()?.padding.left).toBeGreaterThan(150);
    expect(textOverflow(container).left).toBeLessThanOrEqual(1);
    expect(labelInset(container)).toBeLessThan(4);
  });

  it('fits labels in a font inherited from the chart', async () => {
    const { container, context } = setup(BarChart, { ...props, class: 'auto-padding-wide-font' });
    await expect.poll(() => context()?.padding.left).toBeGreaterThan(150);
    expect(textOverflow(container).left).toBeLessThanOrEqual(1);
    expect(labelInset(container)).toBeLessThan(4);
  });

  it('fits labels sized through `.lc-text`, the class `Text` draws them with', async () => {
    // How a chart container can size all chart text (ex. shadcn-svelte's `[&_.lc-text]:text-xs`)
    const { container, context } = setup(BarChart, { ...props, class: 'auto-padding-lc-text' });
    await expect.poll(() => context()?.padding.left).toBeGreaterThan(150);
    expect(textOverflow(container).left).toBeLessThanOrEqual(1);
    expect(labelInset(container)).toBeLessThan(4);
  });

  it('leaves room for a title sized through `.lc-text`', async () => {
    const { container, context } = setup(BarChart, {
      data: values(12_000),
      x: 'x',
      y: 'y',
      padding: { left: 'auto' },
      class: 'auto-padding-lc-text',
      props: { yAxis: { label: 'Revenue' } },
    });
    await expect.poll(() => context()?.padding.left).toBeGreaterThan(20);
    await expect.poll(() => container.querySelector('.lc-axis-label')).toBeTruthy();

    const title = container.querySelector('.lc-axis-label')!.getBoundingClientRect();
    expect(textOverflow(container, '.lc-axis-tick-label').left).toBeLessThanOrEqual(1);
    // As much room between the title and the tick labels as the gap allows, not squeezed out
    expect(leftmostText(container) - title.right).toBeGreaterThanOrEqual(3);
  });

  it('measures canvas labels the same as svg ones', async () => {
    const tickLabelProps = { class: 'auto-padding-text-sm' };
    const svg = setup(BarChart, { ...props, props: { yAxis: { tickLabelProps } } });
    await expect.poll(() => svg.context()?.padding.left).toBeGreaterThan(150);
    const left = svg.context().padding.left;
    svg.unmount();

    const canvas = setup(BarChartCanvas, { ...props, props: { yAxis: { tickLabelProps } } });
    await expect.poll(() => canvas.context()?.padding.left).toBe(left);
  });

  describe('with styles injected as the axis mounts', () => {
    // Svelte never removes a style it injected — left in place, the next test (or a retry) would
    // find it already there
    afterEach(() => {
      for (const style of document.querySelectorAll('head > style')) {
        if (style.textContent?.includes('--injected-font-size')) style.remove();
      }
    });

    /** A left axis that `InjectedStylesAxis` sizes to `fontSize` once it has first measured */
    function setupInjected(fontSize: string) {
      let context: any;
      const result = render(InjectedStylesAxis, {
        props: {
          data,
          x: 'count',
          y: 'name',
          yScale: scaleBand(),
          padding: { left: 'auto' },
          fontSize,
          axis: { placement: 'left' },
          onbind: (c: any) => (context = c),
        },
      });
      return { ...result, context: () => context };
    }

    it('measures again once they land', async () => {
      const { container, context } = setupInjected('14px');
      await expect.poll(() => context()?.padding.left).toBeGreaterThan(150);
      expect(textOverflow(container).left).toBeLessThanOrEqual(1);
      expect(labelInset(container)).toBeLessThan(4);
    });

    it('draws the first frame at the size they call for, not one it shrinks from', async () => {
      const { container, context } = setupInjected('7px');
      await expect.poll(() => context()?.padding.left).toBeGreaterThan(0);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const painted = context().padding.left;
      expect(labelInset(container)).toBeLessThan(4);

      // Past the shrink delay: nothing left to settle
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(context().padding.left).toBe(painted);
    });
  });

  it('measures again once a web font loads', async () => {
    const sheet = document.createElement('style');
    sheet.textContent = '.auto-padding-font-loads { font-size: 10px; }';
    document.head.append(sheet);
    try {
      const { context } = setup(BarChart, {
        ...props,
        props: { yAxis: { tickLabelProps: { class: 'auto-padding-font-loads' } } },
      });
      await expect.poll(() => context()?.padding.left).toBeGreaterThan(100);
      const before = context().padding.left;

      // What a web font arriving looks like to the chart: the same class measures wider, with
      // nothing reactive changed — until the font set says it's done loading
      sheet.textContent = '.auto-padding-font-loads { font-size: 14px; }';
      document.fonts.dispatchEvent(new Event('loadingdone'));
      await expect.poll(() => context().padding.left).toBeGreaterThan(before + 30);
    } finally {
      sheet.remove();
    }
  });
});
