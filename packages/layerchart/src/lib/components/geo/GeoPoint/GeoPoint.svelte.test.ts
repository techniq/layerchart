import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import GeoPointHarness from '$lib/tests/GeoPointHarness.svelte';

/** An element's rect, from the chart's top left */
function rectOf(selector: string) {
  const root = document.querySelector('.lc-root-container')!.getBoundingClientRect();
  const { x, y, width, height } = document.querySelector(selector)!.getBoundingClientRect();
  return { x: x - root.x, y: y - root.y, width, height };
}

describe('GeoPoint', () => {
  for (const layer of ['svg', 'html'] as const) {
    it(`draws a circle at the place, with its class, in an ${layer} layer`, async () => {
      render(GeoPointHarness, { layer, class: 'custom' });
      await expect.poll(() => document.querySelector('.lc-geo-point')).not.toBeNull();
      expect(document.querySelector('.lc-geo-point')!.classList).toContain('custom');
      const { x, y, width, height } = rectOf('.lc-geo-point');
      expect(x + width / 2).toBeCloseTo(200, 0);
      expect(y + height / 2).toBeCloseTo(150, 0);
    });
  }

  it('places its own markup at the place, with its class, in an html layer', async () => {
    render(GeoPointHarness, { layer: 'html', marker: true, class: 'custom' });
    await expect.poll(() => document.querySelector('.lc-geo-point-group button')).not.toBeNull();
    expect(document.querySelector('.lc-geo-point-group')!.classList).toContain('custom');
    const { x, y } = rectOf('.lc-geo-point-group button');
    expect(x).toBeCloseTo(200, 0);
    expect(y).toBeCloseTo(150, 0);
  });
});
