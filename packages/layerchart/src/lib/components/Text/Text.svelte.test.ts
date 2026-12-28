import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';

import TestHarness, { componentTestId } from '$lib/tests/TestHarness.svelte';
import Text from './Text.svelte';

describe('Text', () => {
  describe('pixel mode', () => {
    it('should render text with pixel values', async () => {
      render(TestHarness, {
        component: Text,
        componentProps: {
          x: 50,
          y: 50,
          value: 'Hello',
        },
      });

      const el = page.getByTestId(componentTestId);
      await expect.element(el).toBeInTheDocument();
    });

    it('should preserve CSS-like string values as SVG values', async () => {
      render(TestHarness, {
        component: Text,
        componentProps: {
          x: '50%',
          y: '50%',
          value: 'Centered',
          textAnchor: 'middle',
        },
      });

      const el = page.getByTestId(componentTestId);
      await expect.element(el).toBeInTheDocument();
    });
  });

  describe('data mode', () => {
    const data = [
      { date: new Date('2024-01-01'), value: 20, label: 'A' },
      { date: new Date('2024-02-01'), value: 40, label: 'B' },
      { date: new Date('2024-03-01'), value: 60, label: 'C' },
    ];

    it('should render one text per data item with string accessors', async () => {
      render(TestHarness, {
        component: Text,
        chartProps: {
          data,
          x: 'date',
          y: 'value',
          yDomain: [0, 100],
        },
        componentProps: {
          x: 'date',
          y: 'value',
          value: (d: any) => d.label,
        },
      });

      const texts = page.getByTestId(componentTestId).elements();
      await expect.poll(() => texts.length).toBe(3);
    });

    it('should resolve value as data property name in data mode', async () => {
      render(TestHarness, {
        component: Text,
        chartProps: {
          data,
          x: 'date',
          y: 'value',
          yDomain: [0, 100],
        },
        componentProps: {
          x: 'date',
          y: 'value',
          value: 'label',
        },
      });

      const texts = page.getByTestId(componentTestId).elements();
      await expect.poll(() => texts.length).toBe(3);

      // Check that the text content is resolved from the data property
      const tspans = document.querySelectorAll('.lc-text-tspan');
      const textContents = Array.from(tspans).map((el) => el.textContent);
      expect(textContents).toEqual(['A', 'B', 'C']);
    });

    it('should resolve data-driven fill through cScale', async () => {
      const colorData = [
        { date: new Date('2024-01-01'), value: 20, label: 'A', category: 'X' },
        { date: new Date('2024-02-01'), value: 40, label: 'B', category: 'Y' },
        { date: new Date('2024-03-01'), value: 60, label: 'C', category: 'X' },
      ];

      render(TestHarness, {
        component: Text,
        chartProps: {
          data: colorData,
          x: 'date',
          y: 'value',
          yDomain: [0, 100],
          c: 'category',
          cRange: ['steelblue', 'coral'],
        },
        componentProps: {
          x: 'date',
          y: 'value',
          value: 'label',
          fill: 'category',
        },
      });

      const texts = page.getByTestId(componentTestId).elements();
      await expect.poll(() => texts.length).toBe(3);

      // Text elements are <text> inside <svg>, check the fill attribute
      expect(texts[0].getAttribute('fill')).toBe('steelblue');
      expect(texts[1].getAttribute('fill')).toBe('coral');
      expect(texts[2].getAttribute('fill')).toBe('steelblue');
    });

    it('should pass literal CSS colors through unchanged in data mode', async () => {
      render(TestHarness, {
        component: Text,
        chartProps: {
          data,
          x: 'date',
          y: 'value',
          yDomain: [0, 100],
        },
        componentProps: {
          x: 'date',
          y: 'value',
          value: 'label',
          fill: 'red',
        },
      });

      const texts = page.getByTestId(componentTestId).elements();
      await expect.poll(() => texts.length).toBe(3);

      expect(texts[0].getAttribute('fill')).toBe('red');
      expect(texts[1].getAttribute('fill')).toBe('red');
    });

    it('should use explicit data prop over chart context data', async () => {
      const explicitData = [{ date: new Date('2024-01-01'), value: 20, label: 'Only' }];

      render(TestHarness, {
        component: Text,
        chartProps: {
          data,
          x: 'date',
          y: 'value',
          yDomain: [0, 100],
        },
        componentProps: {
          data: explicitData,
          x: 'date',
          y: 'value',
          value: 'label',
        },
      });

      const texts = page.getByTestId(componentTestId).elements();
      await expect.poll(() => texts.length).toBe(1);
    });

    it('should enter data mode when only `data` prop is set, using chart accessors', async () => {
      render(TestHarness, {
        component: Text,
        chartProps: {
          data,
          x: 'date',
          y: 'value',
          yDomain: [0, 100],
        },
        componentProps: {
          data,
          value: 'label',
        },
      });

      const texts = page.getByTestId(componentTestId).elements();
      await expect.poll(() => texts.length).toBe(3);

      const ys = texts.map((t) => Number(t.getAttribute('y')));
      expect(ys[0]).toBeGreaterThan(ys[1]);
      expect(ys[1]).toBeGreaterThan(ys[2]);
    });

    it('should fall back to chart x accessor when only y is omitted', async () => {
      render(TestHarness, {
        component: Text,
        chartProps: {
          data,
          x: 'date',
          y: 'value',
          yDomain: [0, 100],
        },
        componentProps: {
          data,
          x: 'date',
          value: 'label',
        },
      });

      const texts = page.getByTestId(componentTestId).elements();
      await expect.poll(() => texts.length).toBe(3);

      const ys = texts.map((t) => Number(t.getAttribute('y')));
      expect(ys[0]).toBeGreaterThan(ys[2]);
    });
  });
});

describe('Text in an Html layer', () => {
  it("stays on one line near the layer's right edge", async () => {
    const lineHeight = async (x: number) => {
      document.body.innerHTML = '';
      render(TestHarness, {
        chartProps: { width: 200, height: 100, padding: 0 },
        layer: 'html',
        layerProps: { center: false },
        component: Text,
        componentProps: { value: 'Round of 16', x, y: 50, class: 'edge-text' },
      });
      await expect.element(page.getByText('Round of 16')).toBeInTheDocument();
      return document.querySelector('.edge-text')!.getBoundingClientRect().height;
    };
    const open = await lineHeight(10);
    // 10px from the edge: no room for it, were it to shrink to fit
    expect(await lineHeight(190)).toBeCloseTo(open, 0);
  });
});

describe('Text truncate', () => {
  /** What `value` reads as, truncated to `width` in `layer` */
  async function truncated(layer: 'svg' | 'html', componentProps: Record<string, any>) {
    document.body.innerHTML = '';
    const style = document.createElement('style');
    style.textContent = '.small-text { font-size: 10px } .large-text { font-size: 32px }';
    document.head.append(style);
    render(TestHarness, {
      chartProps: { width: 300, height: 100, padding: 0 },
      layer,
      layerProps: { center: false },
      component: Text,
      componentProps: { x: 0, y: 50, truncate: true, ...componentProps },
    });
    // The `<text>` (or html `<div>`) drawn, past the probe `Text` measures with
    const query = () => document.querySelector('.lc-text:not([aria-hidden] *)');
    await expect.poll(query).toBeTruthy();
    // Let a measurement redone on mount land
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const text = query()!.textContent!.trim();
    style.remove();
    return text;
  }

  for (const layer of ['svg', 'html'] as const) {
    describe(`in an ${layer} layer`, () => {
      // One word, so it can't wrap: about 75px wide in the page's 16px font, 47px at 10px and
      // 150px at 32px
      const value = 'Semifinals';

      it('measures in the font its class sets', async () => {
        expect(await truncated(layer, { value, width: 60, class: 'small-text' })).toBe(value);
        expect(await truncated(layer, { value, width: 110, class: 'large-text' })).toMatch(/…$/);
      });

      it('measures at its `fontSize`', async () => {
        expect(await truncated(layer, { value, width: 60, fontSize: 10 })).toBe(value);
        expect(await truncated(layer, { value, width: 110, fontSize: 32 })).toMatch(/…$/);
      });

      it('keeps a `style` it is given to measure in', async () => {
        const style = { fontSize: '32px' } as CSSStyleDeclaration;
        expect(
          await truncated(layer, { value, width: 110, class: 'small-text', truncate: { style } })
        ).toMatch(/…$/);
      });
    });
  }

  describe('wrapping in an svg layer', () => {
    /** The lines `First Round` wraps to, `width` wide */
    async function lines(componentProps: Record<string, any>) {
      await truncated('svg', { value: 'First Round', truncate: false, ...componentProps });
      return [...document.querySelectorAll('.lc-text:not([aria-hidden] *) tspan')].map(
        (tspan) => tspan.textContent
      );
    }

    it('wraps by the font its class sets', async () => {
      // About 80px wide in the page's 16px font
      expect(await lines({ width: 70, class: 'small-text' })).toEqual(['First Round']);
      expect(await lines({ width: 120, class: 'large-text' })).toEqual(['First', 'Round']);
    });

    it('keeps truncated text on one line', async () => {
      expect(await lines({ width: 70, class: 'small-text', truncate: true })).toEqual([
        'First Round',
      ]);
    });
  });
});
