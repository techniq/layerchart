import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';

import AttributionHarness from './__fixtures__/AttributionHarness.svelte';

const image =
  'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/%3E';
const url = (x: number, y: number, z: number) => `${image}#${z}/${x}/${y}`;
const osm = {
  label: '© OpenStreetMap contributors',
  href: 'https://www.openstreetmap.org/copyright',
};

const root = () => document.querySelector<HTMLElement>('.lc-attribution');
const text = () =>
  document.querySelector('.lc-attribution-credits')?.textContent?.replace(/\s+/g, ' ').trim();
const links = () =>
  [...document.querySelectorAll<HTMLAnchorElement>('.lc-attribution-credits a')].map((a) => a.href);

afterEach(() => vi.restoreAllMocks());

describe('Attribution', () => {
  it('should credit what the tiles say to, then its own, each once', async () => {
    render(AttributionHarness, {
      tiles: [
        { url, attribution: [osm] },
        { url, attribution: `© <a href="${osm.href}">OpenStreetMap</a>` },
      ],
      attribution: { credits: [{ label: 'USGS' }] },
    });
    await expect.poll(text).toBe('© OpenStreetMap contributors, USGS');
    expect(links()).toEqual([osm.href]);
  });

  it('should credit tiles mounted after it, with nothing else to update it', async () => {
    // (Without a `transform`, whose loading would mount them all anew)
    render(AttributionHarness, {
      zoomable: false,
      tiles: [{ url, attribution: [osm] }],
    });
    await expect.poll(text).toBe('© OpenStreetMap contributors');
  });

  for (const layer of ['svg', 'canvas'] as const) {
    it(`should credit a TileJSON's service on ${layer}, following the tiles`, async () => {
      const tileJSON = `https://tiles.test/${layer}.json`;
      const fetched = vi.spyOn(globalThis, 'fetch').mockImplementation(
        async () =>
          new Response(
            JSON.stringify({
              tiles: [`${image}#{z}/{x}/{y}`],
              attribution: '<a href="https://tiles.test/">Test tiles</a>',
            })
          )
      );
      const screen = render(AttributionHarness, { layer, tiles: [{ url: tileJSON }] });
      await expect.poll(text).toBe('Test tiles');
      expect(fetched).toHaveBeenCalledWith(tileJSON);

      // Its own over the service's
      await screen.rerender({ layer, tiles: [{ url: tileJSON, attribution: 'Mine' }] });
      await expect.poll(text).toBe('Mine');
      await screen.rerender({ layer, tiles: [{ url, attribution: 'Others' }] });
      await expect.poll(text).toBe('Others');
      // Nothing to credit, nothing there
      await screen.rerender({ layer, tiles: [] });
      await expect.poll(root).toBe(null);
    });
  }

  it("should credit a style's source", async () => {
    render(AttributionHarness, {
      tiles: [
        {
          style: {
            sources: {
              map: { type: 'vector', tiles: ['data:,{z}/{x}/{y}'], attribution: 'Styled' },
              unused: { type: 'raster', attribution: 'Not drawn' },
            },
            layers: [{ id: 'water', type: 'fill', source: 'map', 'source-layer': 'water' }],
          },
        },
      ],
    });
    await expect.poll(text).toBe('Styled');
  });

  it('should stay on one line, with all of it in the title', async () => {
    const label = 'A source with a long name, '.repeat(20).trim();
    render(AttributionHarness, { attribution: { credits: [{ label }, osm] } });
    await expect.poll(text).toBe(`${label}, ${osm.label}`);
    const credits = document.querySelector<HTMLElement>('.lc-attribution-credits')!;
    expect(credits.title).toBe(`${label}, ${osm.label}`);
    expect(credits.scrollWidth).toBeGreaterThan(credits.clientWidth);
    expect(credits.clientHeight).toBeLessThan(24);
    const chart = root()!.offsetParent!.getBoundingClientRect();
    expect(root()!.getBoundingClientRect().left).toBeGreaterThanOrEqual(chart.left);
  });

  it('should close each time the map is moved, and open with its button', async () => {
    let context: any;
    render(AttributionHarness, {
      attribution: { credits: 'Source: USGS' },
      oncontext: (c: any) => (context = c),
    });
    await vi.waitFor(() => expect(context?.transformState).toBeTruthy());
    const button = page.getByRole('button', { name: 'Attribution' });
    await expect.element(button).toHaveAttribute('aria-expanded', 'true');
    expect(text()).toBe('Source: USGS');

    const wheel = () =>
      document
        .querySelector('.lc-transform-context')!
        .dispatchEvent(
          new WheelEvent('wheel', { deltaY: -100, clientX: 200, clientY: 100, bubbles: true })
        );
    wheel();
    await expect.element(button).toHaveAttribute('aria-expanded', 'false');
    expect(text()).toBeUndefined();

    // Opened again, until it's moved again
    (button.element() as HTMLElement).click();
    await expect.poll(text).toBe('Source: USGS');
    wheel();
    await expect.poll(text).toBeUndefined();
  });

  it('should stay as `open` is set', async () => {
    let context: any;
    render(AttributionHarness, {
      open: true,
      attribution: { credits: 'Source: USGS' },
      oncontext: (c: any) => (context = c),
    });
    await vi.waitFor(() => expect(context?.transformState).toBeTruthy());
    const { scale } = context.transform;
    context.transform.zoomIn();
    await expect.poll(() => context.transform.scale).toBeGreaterThan(scale);
    expect(text()).toBe('Source: USGS');
  });
});
