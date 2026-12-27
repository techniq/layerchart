import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { geoMercator, geoOrthographic } from 'd3-geo';

import GeoTileHarness from '$lib/tests/GeoTileHarness.svelte';
import type { MapStyle } from '$lib/utils/mapStyle.js';
import { loadedTiles } from '../TileImage/TileImage.shared.svelte.js';
import type { VectorTileCoords, VectorTileData } from '$lib/utils/vectorTile.js';

/** A tile filled with one color, as a data URL (so nothing is fetched) */
function solid(color: string) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const context = canvas.getContext('2d')!;
  context.fillStyle = color;
  context.fillRect(0, 0, 256, 256);
  return canvas.toDataURL();
}

/** Distinct colors (and so cache keys) per test and zoom, so none starts out cached from another */
let test = 0;
const color = (z: number) => [(z * 40) % 256, (test * 60) % 256, 120];
const images = new Map<string, string>();
function tint(z: number) {
  const key = color(z).join();
  if (!images.has(key)) images.set(key, solid(`rgb(${key})`));
  return images.get(key)!;
}

/**
 * Images whose URL starts `hold:` don't load until `release()`d, as tiles still on their way
 * over a slow connection
 */
const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!;
let held: { image: HTMLImageElement; url: string }[] = [];
function hold() {
  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    ...src,
    set(this: HTMLImageElement, value: string) {
      if (value.startsWith('hold:')) held.push({ image: this, url: value });
      else src.set!.call(this, value);
    },
  });
}
function release(as: (url: string) => string) {
  for (const { image, url } of held.splice(0)) src.set!.call(image, as(url));
}
afterEach(() => {
  Object.defineProperty(HTMLImageElement.prototype, 'src', src);
  held = [];
});

/** The images loaded for tiles at zoom `z` (one color, so one image) */
const loadedAt = (z: number) =>
  [...loadedTiles].filter(([url]) => url.includes(`#${z}/`)).map(([, t]) => t.href);

/** The tiles (each outlined, with `debug`), those drawn from their own image, and stand-ins */
const outlines = () => document.querySelectorAll('.lc-tile-image-debug-rect');
const own = () => document.querySelectorAll(':scope svg > g image.lc-tile-image');
const standIns = () => [...document.querySelectorAll('svg svg image')] as SVGImageElement[];

describe('GeoTile', () => {
  it('draws a new tile from its loaded parent while its own loads (zooming in)', async () => {
    test++;
    hold();
    let slow = Infinity;
    const url = (x: number, y: number, z: number) =>
      z === slow ? `hold:${test}/${z}/${x}/${y}` : `${tint(z)}#${z}/${x}/${y}`;
    const screen = render(GeoTileHarness, { url, zoomDelta: 0 });
    await expect.poll(() => outlines().length).toBeGreaterThan(0);
    await expect.poll(() => own().length).toBe(outlines().length);
    const z = Number(
      /(\d+)$/.exec(document.querySelector('.lc-tile-image-debug-text')!.textContent!)![1]
    );

    slow = z + 1;
    await screen.rerender({ url, zoomDelta: 1 });
    await expect.poll(() => standIns().length).toBe(outlines().length);
    for (const image of standIns()) expect(loadedAt(z)).toContain(image.getAttribute('href'));

    release((url) => tint(Number(url.split('/')[1])));
    await expect.poll(() => standIns().length).toBe(0);
    await expect.poll(() => own().length).toBe(outlines().length);
  });

  it('draws a new tile from an ancestor loaded with the tiles before (zooming out)', async () => {
    test++;
    hold();
    let slow = Infinity;
    const url = (x: number, y: number, z: number) =>
      z === slow ? `hold:${test}/${z}/${x}/${y}` : `${tint(z)}#${z}/${x}/${y}`;
    const screen = render(GeoTileHarness, { url, zoomDelta: 2 });
    await expect.poll(() => outlines().length).toBeGreaterThan(0);
    await expect.poll(() => own().length).toBe(outlines().length);
    const z = Number(
      /(\d+)$/.exec(document.querySelector('.lc-tile-image-debug-text')!.textContent!)![1]
    );

    // Zoomed out two, the new tiles' parents are the ancestors loaded three zooms up
    slow = z - 2;
    await screen.rerender({ url, zoomDelta: 0 });
    await expect.poll(() => standIns().length).toBe(outlines().length);
    for (const image of standIns()) expect(loadedAt(z - 3)).toContain(image.getAttribute('href'));
  });

  it('draws a new tile from its loaded parent while its own loads, on canvas', async () => {
    test++;
    hold();
    let slow = Infinity;
    const url = (x: number, y: number, z: number) =>
      z === slow ? `hold:${test}/${z}/${x}/${y}` : `${tint(z)}#${z}/${x}/${y}`;
    const screen = render(GeoTileHarness, { url, zoomDelta: 0, layer: 'canvas' });
    const canvas = () => document.querySelector('canvas')!;
    /** The color at the middle of the chart */
    const middle = () => {
      const c = canvas();
      return [...c.getContext('2d')!.getImageData(c.width / 2, c.height / 2, 1, 1).data];
    };
    // Its tiles' zoom: the one whose color is drawn
    await expect.poll(() => middle()[3]).toBe(255);
    const z = [...Array(24).keys()].find((k) => color(k)[0] === middle()[0])!;
    expect(z).toBeDefined();

    slow = z + 1;
    await screen.rerender({ url, zoomDelta: 1, layer: 'canvas' });
    // Its new tiles are held, so what's drawn is the parent's, rather than nothing
    await expect.poll(() => held.length).toBeGreaterThan(0);
    expect(middle().slice(0, 3)).toEqual(color(z));

    release((url) => tint(Number(url.split('/')[1])));
    await expect.poll(() => middle().slice(0, 3)).toEqual(color(slow));
  });

  it("places image tiles on canvas where the map is, inside the chart's padding", async () => {
    test++;
    // Tiles west of the prime meridian one color, east of it another (an edge between tiles at
    // any zoom), so where the colors meet is where longitude 0 is drawn
    const [west, east] = [`rgb(200, ${(test * 60) % 256}, 0)`, `rgb(0, ${(test * 60) % 256}, 200)`];
    const url = (x: number, y: number, z: number) =>
      `${solid(x < 2 ** (z - 1) ? west : east)}#${z}/${x}/${y}`;
    const padding = 24;
    render(GeoTileHarness, { url, layer: 'canvas', padding });
    const c = document.querySelector('canvas')!;
    const ratio = c.width / c.clientWidth;
    /** The color `dx` pixels either side of where longitude 0 is, halfway down the chart */
    const at = (dx: number) => {
      // The (square) area's middle, in the middle of the plot inside the padding
      const x = padding + (400 - 2 * padding) / 2 + dx;
      const y = padding + (300 - 2 * padding) / 2;
      return [...c.getContext('2d')!.getImageData(x * ratio, y * ratio, 1, 1).data].slice(0, 3);
    };
    await expect.poll(() => at(-4)).toEqual([200, (test * 60) % 256, 0]);
    expect(at(4)).toEqual([0, (test * 60) % 256, 200]);
  });

  describe('onIdle', () => {
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    /** What it was called with, each time */
    const idles = () => {
      const calls: { errors: Error[] }[] = [];
      return { calls, onIdle: (idle: { errors: Error[] }) => void calls.push(idle) };
    };
    /** Places near each corner of a tile, so some are in view */
    const places = (): VectorTileData => ({
      place: {
        name: 'place',
        extent: 4096,
        features: [300, 3796].flatMap((x) =>
          [300, 3796].map((y) => ({
            layer: 'place',
            type: 'Point' as const,
            properties: { name: `${x} ${y}` },
            geometry: [[x, y]],
          }))
        ),
      },
    });
    /** A byte for each tile, at a data URL (its own each test), so nothing is fetched */
    const bytes = () => {
      const id = ++test;
      return (x: number, y: number, z: number) =>
        `data:application/octet-stream;base64,AA==#idle-${id}-${z}/${x}/${y}`;
    };

    for (const layer of ['svg', 'canvas'] as const) {
      for (const disableCache of [false, true]) {
        it(`waits for image tiles, on ${layer}${disableCache ? ' (uncached)' : ''}`, async () => {
          test++;
          hold();
          const { calls, onIdle } = idles();
          const slow = disableCache
            ? // (An `<image>`'s `href` can't be held)
              (x: number, y: number, z: number) => `${tint(z)}#idle-${test}-${z}/${x}/${y}`
            : (x: number, y: number, z: number) => `hold:idle-${test}/${z}/${x}/${y}`;
          render(GeoTileHarness, { url: slow, layer, disableCache, onIdle });
          if (!disableCache) {
            await expect.poll(() => held.length).toBeGreaterThan(0);
            await wait(200);
            expect(calls).toEqual([]);
            release((url) => tint(Number(url.split('/')[1])));
          }
          await expect.poll(() => calls).toEqual([{ errors: [] }]);
          if (layer === 'canvas') {
            const context = document.querySelector('canvas')!.getContext('2d')!;
            const { width, height } = context.canvas;
            expect(context.getImageData(width / 2, height / 2, 1, 1).data[3]).toBe(255);
          }
          // Once, while nothing changes
          await wait(200);
          expect(calls).toHaveLength(1);
        });
      }

      it(`is called with why tiles couldn't be loaded, on ${layer}`, async () => {
        test++;
        const { calls, onIdle } = idles();
        const url = (x: number, y: number, z: number) =>
          `${x % 2 ? tint(z) : 'data:image/png;base64,AA=='}#broken-${test}-${z}/${x}/${y}`;
        render(GeoTileHarness, { url, layer, onIdle });
        await expect.poll(() => calls.length).toBe(1);
        expect(calls[0].errors.length).toBeGreaterThan(0);
        for (const { message } of calls[0].errors) expect(message).toMatch(/broken-/);
      });

      it(`waits for vector tiles and their names to fade in, on ${layer}`, async () => {
        const { calls, onIdle } = idles();
        const waiting: (() => void)[] = [];
        const format = () =>
          new Promise<VectorTileData>((resolve) => waiting.push(() => resolve(places())));
        const url = bytes();
        const screen = render(GeoTileHarness, { url, format, layer, onIdle });
        await expect.poll(() => waiting.length).toBeGreaterThan(0);
        await wait(200);
        expect(calls).toEqual([]);
        waiting.splice(0).forEach((arrive) => arrive());
        await expect.poll(() => calls).toEqual([{ errors: [] }]);
        if (layer === 'svg') {
          const names = [...document.querySelectorAll('.lc-geo-tile-labels-text')];
          expect(names.length).toBeGreaterThan(0);
          for (const name of names) expect(name.getAttribute('opacity') ?? '1').toBe('1');
        }

        // Again, once it's settled at another size, and at another zoom (with more tiles to load)
        await screen.rerender({ url, format, layer, onIdle, width: 380 });
        await wait(100);
        waiting.splice(0).forEach((arrive) => arrive());
        await expect.poll(() => calls.length).toBe(2);
        await screen.rerender({ url, format, layer, onIdle, width: 380, zoomDelta: 1 });
        await expect.poll(() => waiting.length).toBeGreaterThan(0);
        await wait(200);
        expect(calls).toHaveLength(2);
        waiting.splice(0).forEach((arrive) => arrive());
        await expect.poll(() => calls.length).toBe(3);
      });
    }

    it("waits for a style's icons to be drawn, on canvas", async () => {
      const { calls, onIdle } = idles();
      // Its sprite a red square, its index held back
      const sheet = document.createElement('canvas');
      sheet.width = sheet.height = 20;
      const context = sheet.getContext('2d')!;
      context.fillStyle = 'rgb(255, 0, 0)';
      context.fillRect(0, 0, 20, 20);
      const image = await (await fetch(sheet.toDataURL())).blob();
      const { fetch: original } = window;
      let index: (() => void) | undefined;
      window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input instanceof Request ? input.url : input);
        if (!url.includes('/idle-sprite')) return original(input, init);
        if (!url.includes('.json')) return new Response(image);
        await new Promise<void>((resolve) => (index = resolve));
        return Response.json({ dot: { x: 0, y: 0, width: 20, height: 20, pixelRatio: 1 } });
      }) as typeof fetch;
      try {
        const url = bytes();
        const style: MapStyle = {
          version: 8,
          sprite: `${location.origin}/idle-sprite-${test}`,
          sources: {
            tiles: { type: 'vector', tiles: [url('{x}' as any, '{y}' as any, '{z}' as any)] },
          },
          layers: [
            {
              id: 'dots',
              type: 'symbol',
              source: 'tiles',
              'source-layer': 'place',
              layout: { 'icon-image': 'dot', 'icon-allow-overlap': true },
            },
          ],
        };
        render(GeoTileHarness, { style, format: () => places(), layer: 'canvas', onIdle });
        await expect.poll(() => index).toBeTruthy();
        await wait(300);
        expect(calls).toEqual([]);
        index!();
        await expect.poll(() => calls).toEqual([{ errors: [] }]);
        const canvas = document.querySelector('canvas')!;
        const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
        let red = 0;
        for (let i = 0; i < data.length; i += 4)
          if (data[i] > 250 && data[i + 1] < 5 && data[i + 3] > 250) red++;
        expect(red).toBeGreaterThan(100);
      } finally {
        window.fetch = original;
      }
    });

    it("is called with why its style couldn't be loaded, rather than never", async () => {
      const { calls, onIdle } = idles();
      const style = 'data:application/json,nonsense' as any;
      render(GeoTileHarness, { style, layer: 'canvas', onIdle });
      await expect.poll(() => calls.length).toBe(1);
      expect(calls[0].errors).toHaveLength(1);
    });
  });

  describe('on another projection than Web Mercator', () => {
    /** What's drawn, at a point of the 400 × 300 chart */
    const colorAt = async (layer: 'svg' | 'canvas') => {
      let source: CanvasImageSource = document.querySelector('canvas')!;
      if (layer === 'svg') {
        const image = new Image();
        image.src = document.querySelector('.lc-geo-tile-group image')!.getAttribute('href')!;
        await image.decode();
        source = image;
      }
      const copy = document.createElement('canvas');
      [copy.width, copy.height] = [400, 300];
      const context = copy.getContext('2d')!;
      context.drawImage(source, 0, 0, 400, 300);
      return (x: number, y: number) => [...context.getImageData(x, y, 1, 1).data];
    };

    for (const layer of ['svg', 'canvas'] as const) {
      it(`bends image tiles around a globe, on ${layer}`, async () => {
        test++;
        // The Americas' half of the world one color, the other's another
        const [west, east] = [`rgb(200, ${test}, 0)`, `rgb(0, ${test}, 200)`];
        const url = (x: number, y: number, z: number) =>
          `${solid(x < 2 ** (z - 1) ? west : east)}#globe-${z}/${x}/${y}`;
        render(GeoTileHarness, {
          url,
          layer,
          projection: geoOrthographic,
          area: { type: 'Sphere' } as any,
        });
        await expect
          .poll(async () => {
            if (layer === 'svg' && !document.querySelector('.lc-geo-tile-group image')) return null;
            const at = await colorAt(layer);
            return [at(190, 150), at(210, 150), at(200 - 100, 60), at(200 + 100, 60)];
          })
          .toEqual([
            [200, test, 0, 255],
            [0, test, 200, 255],
            [200, test, 0, 255],
            [0, test, 200, 255],
          ]);
        // To its edge, and no further (its radius half the chart's height)
        const at = await colorAt(layer);
        expect(at(200 - 146, 150)[3]).toBe(255);
        expect(at(200 - 154, 150)[3]).toBe(0);
        expect(at(200 - 120, 40)[3]).toBe(0);
      });
    }
  });

  for (const [layer, projection, on] of [
    ['canvas', geoMercator, 'canvas'],
    ['canvas', geoOrthographic, 'a globe on canvas'],
    ['svg', geoOrthographic, 'a globe in svg'],
  ] as const) {
    it(`draws another service's tiles once its \`url\` changes, on ${on}`, async () => {
      test++;
      const service = (color: string) => {
        const image = solid(color);
        return (x: number, y: number, z: number) => `${image}#${on}-${z}/${x}/${y}`;
      };
      const middle = async () => {
        let source: CanvasImageSource | null = document.querySelector('canvas');
        if (layer === 'svg') {
          const href = document.querySelector('.lc-geo-tile-group image')?.getAttribute('href');
          if (!href) return null;
          source = new Image();
          source.src = href;
          await source.decode();
        }
        const copy = document.createElement('canvas');
        [copy.width, copy.height] = [400, 300];
        const context = copy.getContext('2d')!;
        context.drawImage(source!, 0, 0, 400, 300);
        return [...context.getImageData(200, 150, 1, 1).data];
      };
      // Only its `url` changing: a new projection would draw the map again anyway
      let current = $state.raw(service('rgb(200, 0, 0)'));
      render(GeoTileHarness, {
        get url() {
          return current;
        },
        layer,
        projection,
      });
      await expect.poll(middle).toEqual([200, 0, 0, 255]);
      // Once all its tiles are here, as each arriving draws the map again
      await new Promise((resolve) => setTimeout(resolve, 300));
      current = service('rgb(0, 0, 200)');
      await expect.poll(middle).toEqual([0, 0, 200, 255]);
    });
  }

  describe('on a map centered elsewhere than longitude 0', () => {
    it('carries on across 180°, on canvas', async () => {
      test++;
      const [east, west] = [`rgb(200, ${test}, 0)`, `rgb(0, ${test}, 200)`];
      const asked: number[] = [];
      const url = (x: number, y: number, z: number) => {
        asked.push(x / 2 ** z);
        return `${solid(x < 2 ** (z - 1) ? west : east)}#${z}/${x}/${y}`;
      };
      render(GeoTileHarness, {
        url,
        layer: 'canvas',
        projection: () => geoMercator().rotate([180, 0]),
        area: {
          type: 'MultiPoint',
          coordinates: [
            [170, -10],
            [-170, 10],
          ],
        },
      });
      const c = document.querySelector('canvas')!;
      const ratio = c.width / c.clientWidth;
      const at = (x: number) => [
        ...c.getContext('2d')!.getImageData(x * ratio, 150 * ratio, 1, 1).data,
      ];
      // The east's last tiles, then the west's first, each to the chart's edge
      await expect.poll(() => at(2)).toEqual([200, test, 0, 255]);
      await expect.poll(() => at(398)).toEqual([0, test, 200, 255]);
      expect(at(196)).toEqual([200, test, 0, 255]);
      expect(at(204)).toEqual([0, test, 200, 255]);
      // Asked for as the service has them
      expect(asked.every((x) => x >= 0 && x < 1)).toBe(true);
    });

    it('draws one world, a tile its edge cuts through in part at both ends', async () => {
      test++;
      const url = (x: number, y: number, z: number) => `${tint(z)}#one-${test}-${z}/${x}/${y}`;
      render(GeoTileHarness, {
        url,
        // (Its edges at 80°, within a tile)
        projection: () => geoMercator().rotate([100, 0]),
        area: {
          type: 'MultiPoint',
          coordinates: [
            [81, -30],
            [79, 30],
          ],
        },
        // Tiles about 100 pixels across, on a world 400
        zoomDelta: 1,
      });
      await expect.poll(() => outlines().length).toBeGreaterThan(0);
      const spans = [...outlines()].map((rect) => {
        const x = Number(rect.getAttribute('x'));
        return [x, x + Number(rect.getAttribute('width'))];
      });
      // (Cut to the world: 400 pixels across, 358° of it)
      const world = document.querySelector('.lc-geo-tile-group clipPath rect')!;
      const [x, width] = ['x', 'width'].map((name) => Number(world.getAttribute(name)));
      expect(width).toBeCloseTo((400 * 360) / 358, 0);
      expect(x).toBeCloseTo(200 - width / 2, 0);
      expect(Math.min(...spans.map(([from]) => from))).toBeLessThanOrEqual(x + 0.01);
      expect(Math.max(...spans.map(([, to]) => to))).toBeGreaterThanOrEqual(x + width - 0.01);
    });

    it('draws vector tiles, and names, only as far as its edges', async () => {
      test++;
      const url = (x: number, y: number, z: number) =>
        `data:application/octet-stream;base64,AA==#edges-${test}-${z}/${x}/${y}`;
      // (Its edges at 80°, within a tile, and the chart twice as wide as the world)
      const around = { projection: () => geoMercator().rotate([100, 0]) };
      const area = {
        type: 'MultiPoint' as const,
        coordinates: [
          [-100, -80],
          [-100, 80],
        ],
      };
      const whole = (_: Uint8Array, [x, y, z]: VectorTileCoords): VectorTileData => ({
        land: {
          name: 'land',
          extent: 4096,
          features: [
            {
              layer: 'land',
              type: 'Polygon',
              properties: {},
              geometry: [[0, 0, 4096, 0, 4096, 4096, 0, 4096, 0, 0]],
            },
            {
              layer: 'land',
              type: 'Point',
              properties: { name: `${z}/${x}/${y}` },
              geometry: [[2048, 2048]],
            },
          ],
        },
      });
      const shared = { ...around, area, url, format: whole, zoomDelta: 1 };
      const screen = render(GeoTileHarness, { ...shared, layers: [{ layer: 'land' }] });
      const pieces = () => [...document.querySelectorAll('.lc-geo-tile-layer > svg')];
      await expect.poll(() => pieces().length).toBeGreaterThan(0);
      const spans = pieces().map((piece) => {
        const x = Number(piece.getAttribute('x'));
        return [x, x + Number(piece.getAttribute('width'))];
      });
      const [from, to] = [Math.min(...spans.map(([x]) => x)), Math.max(...spans.map(([, x]) => x))];
      const world =
        (300 / (2 * Math.log(Math.tan(Math.PI / 4 + (40 * Math.PI) / 180)))) * 2 * Math.PI;
      expect(Math.abs(from - (200 - world / 2))).toBeLessThanOrEqual(1);
      expect(Math.abs(to - (200 + world / 2))).toBeLessThanOrEqual(1);

      // Each tile's name once, on the map
      await screen.rerender({ ...shared, layers: undefined, labels: { occlude: false } });
      const names = () =>
        [...document.querySelectorAll('text.lc-geo-tile-labels-text')].map((l) => l.textContent);
      await expect.poll(() => names().length).toBeGreaterThan(0);
      expect(new Set(names()).size).toBe(names().length);
    });
  });

  it('draws a vector tile from those it holds, however few have loaded (zooming out)', async () => {
    test++;
    // Every tile wholly one area (from a byte at a data URL, so nothing is fetched).  Those `held`
    // never arrive, as tiles on their way over a slow connection.
    const whole: VectorTileData = {
      land: {
        name: 'land',
        extent: 4096,
        features: [
          {
            layer: 'land',
            type: 'Polygon',
            properties: {},
            geometry: [[0, 0, 4096, 0, 4096, 4096, 0, 4096, 0, 0]],
          },
        ],
      },
    };
    let held = ([x, y]: VectorTileCoords) => x % 2 === 0 && y % 2 === 0;
    const format = (_: Uint8Array, tile: VectorTileCoords) =>
      held(tile) ? new Promise<VectorTileData>(() => {}) : whole;
    const url = (x: number, y: number, z: number) =>
      `data:application/octet-stream;base64,AA==#children-${test}-${z}/${x}/${y}`;
    /** The tiles drawn (by the default look's first layer, its areas) */
    const pieces = () => [...document.querySelectorAll('.lc-geo-tile-layer:first-of-type > svg')];

    // Three of each four tiles at this zoom load, the fourth held
    const screen = render(GeoTileHarness, { url, format, zoomDelta: 1 });
    await expect.poll(() => pieces().length).toBeGreaterThan(0);
    await new Promise((resolve) => setTimeout(resolve, 200));
    const loaded = pieces().length;
    // (Whole pixels, tiles all one size)
    const size = Number(pieces()[0].getAttribute('width'));

    // A zoom out, every tile has one held among those it holds, and is held itself: those loaded
    // stand in, where they were
    held = () => true;
    await screen.rerender({ url, format, zoomDelta: 0 });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(pieces()).toHaveLength(loaded);
    for (const piece of pieces()) expect(Number(piece.getAttribute('width'))).toBe(size);
  });

  it('fills each vector tile with its `background`, beneath its layers', async () => {
    test++;
    // An empty tile (a byte, at a data URL so nothing is fetched): only the background drawn
    const url = (x: number, y: number, z: number) =>
      `data:application/octet-stream;base64,AA==#background-${test}-${z}/${x}/${y}`;
    render(GeoTileHarness, { url, format: () => ({}), background: 'rgb(1, 2, 3)' });
    const backgrounds = () => [...document.querySelectorAll('.lc-geo-tile-background')];
    await expect.poll(() => backgrounds().length).toBeGreaterThan(0);
    for (const rect of backgrounds()) {
      expect(getComputedStyle(rect).fill).toBe('rgb(1, 2, 3)');
      expect(Number(rect.getAttribute('width'))).toBeGreaterThan(0);
    }
  });

  it("draws a map style's background, areas, and names, from its source's tiles", async () => {
    test++;
    // Each tile wholly land, with a place's name near its corner (the chart's middle, where four
    // tiles meet), decoded from a byte at a data URL, so nothing is fetched
    const data: VectorTileData = {
      land: {
        name: 'land',
        extent: 4096,
        features: [
          {
            layer: 'land',
            type: 'Polygon',
            properties: { kind: 'park' },
            geometry: [[0, 0, 4096, 0, 4096, 4096, 0, 4096, 0, 0]],
          },
        ],
      },
      place: {
        name: 'place',
        extent: 4096,
        features: [
          { layer: 'place', type: 'Point', properties: { name: 'Here' }, geometry: [[200, 200]] },
        ],
      },
    };
    const style: MapStyle = {
      version: 8,
      sources: {
        tiles: {
          type: 'vector',
          tiles: [`data:application/octet-stream;base64,AA==#style-${test}-{z}/{x}/{y}`],
        },
      },
      layers: [
        { id: 'background', type: 'background', paint: { 'background-color': 'rgb(1, 2, 3)' } },
        {
          id: 'parks',
          type: 'fill',
          source: 'tiles',
          'source-layer': 'land',
          filter: ['==', ['get', 'kind'], 'park'],
          paint: { 'fill-color': 'rgb(4, 5, 6)' },
        },
        {
          id: 'places',
          type: 'symbol',
          source: 'tiles',
          'source-layer': 'place',
          layout: { 'text-field': '{name}', 'text-size': 20, 'text-transform': 'uppercase' },
        },
      ],
    };
    render(GeoTileHarness, { style, format: () => data });

    const backgrounds = () => [...document.querySelectorAll('.lc-geo-tile-background')];
    await expect.poll(() => backgrounds().length).toBeGreaterThan(0);
    expect(getComputedStyle(backgrounds()[0]).fill).toBe('rgb(1, 2, 3)');
    await expect
      .poll(() => document.querySelector('.lc-geo-tile-layer-fill')?.getAttribute('fill'))
      .toBe('rgb(4, 5, 6)');
    const name = () => document.querySelector('.lc-geo-tile-labels-text');
    await expect.poll(() => name()?.textContent).toBe('HERE');
    // Its size, over the labels' own
    expect(getComputedStyle(name()!).fontSize).toBe('20px');
  });

  it('loads image tiles with `load`, in place of fetching a URL', async () => {
    test++;
    const asked: string[] = [];
    const bytes = new Map<number, Promise<ArrayBuffer>>();
    render(GeoTileHarness, {
      load: (x, y, z) => {
        asked.push(`${z}/${x}/${y}`);
        if (!bytes.has(z))
          bytes.set(
            z,
            fetch(tint(z)).then((r) => r.arrayBuffer())
          );
        return bytes.get(z)!;
      },
    });
    await expect.poll(() => own().length).toBeGreaterThan(0);
    expect(asked.length).toBeGreaterThan(0);
  });

  it('loads vector tiles with `load`', async () => {
    test++;
    const whole: VectorTileData = {
      land: {
        name: 'land',
        extent: 4096,
        features: [
          {
            layer: 'land',
            type: 'Polygon',
            properties: {},
            geometry: [[0, 0, 4096, 0, 4096, 4096, 0, 4096, 0, 0]],
          },
        ],
      },
    };
    const asked: string[] = [];
    render(GeoTileHarness, {
      load: async (x, y, z) => {
        asked.push(`${z}/${x}/${y}`);
        return new Uint8Array([test]);
      },
      format: () => whole,
    });
    await expect
      .poll(() => document.querySelectorAll('.lc-geo-tile-layer-fill').length)
      .toBeGreaterThan(0);
    expect(asked.length).toBeGreaterThan(0);
  });
});
