import { beforeEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { flushSync } from 'svelte';

import LazyChartsHarness from '$lib/tests/LazyChartsHarness.svelte';

const built = (i: number) =>
  document.querySelector(`[data-chart="${i}"] .lc-root-container svg`) != null;
const placeholderShown = (i: number) =>
  document.querySelector(`[data-chart="${i}"] .lc-root-container .placeholder`) != null;

describe('Chart lazy', () => {
  // Tests scroll the page — start each at the top, where chart 0 is on screen
  beforeEach(() => window.scrollTo(0, 0));

  it('builds the first on-screen chart in the first flush and defers the rest', () => {
    render(LazyChartsHarness, { count: 20, lazy: true });
    flushSync();
    expect(built(0)).toBe(true);
    expect(built(19)).toBe(false);
    // The container is still laid out, so the page doesn't shift once it builds
    const container = document.querySelector('[data-chart="19"] .lc-root-container')!;
    expect(container.getBoundingClientRect().height).toBe(300);
  });

  it('builds the other on-screen charts one at a time, in later tasks', async () => {
    render(LazyChartsHarness, { count: 20, lazy: true });
    flushSync();
    // Chart 1 is on screen too (300px charts in a taller viewport), but waits its turn
    expect(window.innerHeight).toBeGreaterThan(300);
    expect(built(1)).toBe(false);
    await expect.poll(() => built(1)).toBe(true);
    expect(built(19)).toBe(false);
  });

  it('builds a chart once it scrolls near the viewport, and keeps it', async () => {
    render(LazyChartsHarness, { count: 20, lazy: true });
    document.querySelector('[data-chart="19"]')!.scrollIntoView();
    await expect.poll(() => built(19)).toBe(true);
    window.scrollTo(0, 0);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    expect(built(19)).toBe(true);
  });

  it('builds everything when not lazy', () => {
    render(LazyChartsHarness, { count: 20, lazy: false });
    flushSync();
    expect(built(19)).toBe(true);
  });

  it('renders the placeholder until the chart is built', async () => {
    render(LazyChartsHarness, { count: 20, lazy: true });
    flushSync();
    expect(placeholderShown(0)).toBe(false);
    expect(placeholderShown(19)).toBe(true);
    document.querySelector('[data-chart="19"]')!.scrollIntoView();
    await expect.poll(() => built(19)).toBe(true);
    expect(placeholderShown(19)).toBe(false);
  });

  it('defaults to the `lazy` setting', () => {
    render(LazyChartsHarness, { count: 20, settingsLazy: true });
    flushSync();
    expect(built(0)).toBe(true);
    expect(built(19)).toBe(false);
  });

  it('lets a chart opt out of the `lazy` setting', () => {
    render(LazyChartsHarness, { count: 20, settingsLazy: true, lazy: false });
    flushSync();
    expect(built(19)).toBe(true);
  });

  describe('with keyboard navigation', () => {
    const root = (i: number) =>
      document.querySelector<HTMLElement>(`[data-chart="${i}"] .lc-root-container`)!;
    const plotArea = (i: number) =>
      document.querySelector<HTMLElement>(`[data-chart="${i}"] .lc-tooltip-context`);

    it('keeps a chart that is not built yet in the tab order, named', () => {
      render(LazyChartsHarness, { count: 20, lazy: true, label: 'Squares' });
      flushSync();
      expect(built(19)).toBe(false);
      expect(root(19).getAttribute('tabindex')).toBe('0');
      expect(root(19).getAttribute('aria-label')).toBe('Squares');
    });

    it('builds the chart when focused, and hands focus to its plot area', async () => {
      render(LazyChartsHarness, { count: 20, lazy: true, label: 'Squares' });
      flushSync();
      root(19).focus();

      await expect.poll(() => document.activeElement === plotArea(19)).toBe(true);
      expect(built(19)).toBe(true);
      // One tab stop again, named once — on the plot area
      expect(root(19).hasAttribute('tabindex')).toBe(false);
      expect(root(19).hasAttribute('aria-label')).toBe(false);
      expect(plotArea(19)!.getAttribute('aria-label')).toBe('Squares');
      // Focus arrived from the keyboard, so it lands on the first point as tabbing in does
      await expect
        .poll(() => plotArea(19)!.querySelector('[aria-live]')?.textContent?.trim())
        .toBe('0, 0. 1 of 10');
    });

    it('adds no stand-in tab stop with `keyboard` off', () => {
      render(LazyChartsHarness, { count: 20, lazy: true, keyboard: false });
      flushSync();
      expect(root(19).hasAttribute('tabindex')).toBe(false);
    });
  });
});
