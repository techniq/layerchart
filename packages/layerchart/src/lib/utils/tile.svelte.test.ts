import { flushSync, tick } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isTileJSONUrl, TileSource, tileUrl, type TileUrl } from './tile.svelte.js';

describe('tileUrl', () => {
  it('fills a template’s zoom, column, and row', () => {
    expect(tileUrl('https://tile.openstreetmap.org/{z}/{x}/{y}.png')(1, 2, 3)).toBe(
      'https://tile.openstreetmap.org/3/1/2.png'
    );
  });

  it('counts `{-y}` rows from the bottom (TMS)', () => {
    expect(tileUrl('/tiles/{z}/{x}/{-y}.pbf')(1, 2, 3)).toBe('/tiles/3/1/5.pbf');
  });

  it('fills every placeholder, in any order, leaving others', () => {
    expect(tileUrl('/{y}/{x}/{z}/{y}?key={key}')(4, 5, 6)).toBe('/5/4/6/5?key={key}');
  });

  it('returns a function as given', () => {
    const fn = (x: number, y: number, z: number) => `${z}-${x}-${y}`;
    expect(tileUrl(fn)).toBe(fn);
  });
});

describe('isTileJSONUrl', () => {
  it('is a string without `{z}` / `{x}` / `{y}`', () => {
    expect(isTileJSONUrl('https://tiles.openfreemap.org/planet')).toBe(true);
    expect(isTileJSONUrl('https://tile.openstreetmap.org/{z}/{x}/{y}.png')).toBe(false);
    expect(isTileJSONUrl('/tiles/{z}/{x}/{-y}.pbf')).toBe(false);
    expect(isTileJSONUrl(() => '')).toBe(false);
    expect(isTileJSONUrl(undefined)).toBe(false);
  });
});

describe('TileSource', () => {
  afterEach(() => vi.unstubAllGlobals());

  function track(url: () => TileUrl | undefined) {
    let source!: TileSource;
    const cleanup = $effect.root(() => {
      source = new TileSource(url);
    });
    flushSync();
    return { source, cleanup };
  }

  it('uses a template or function right away', () => {
    const { source, cleanup } = track(() => '/{z}/{x}/{y}.png');
    expect(source.url?.(1, 2, 3)).toBe('/3/1/2.png');
    expect(source.maxZoom).toBeUndefined();
    cleanup();
  });

  it('reads a TileJSON URL’s template and deepest zoom, once loaded', async () => {
    const fetch = vi.fn(async () =>
      Response.json({ tiles: ['https://example.com/v1/{z}/{x}/{y}.pbf'], maxzoom: 14 })
    );
    vi.stubGlobal('fetch', fetch);
    const { source, cleanup } = track(() => 'https://example.com/tilejson-a');
    expect(source.url).toBeUndefined();
    await vi.waitFor(() => expect(source.url).toBeDefined());
    expect(source.url?.(1, 2, 3)).toBe('https://example.com/v1/3/1/2.pbf');
    expect(source.maxZoom).toBe(14);
    expect(fetch).toHaveBeenCalledTimes(1);
    cleanup();
  });

  it('follows a TileJSON’s `tms` scheme', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ tiles: ['/t/{z}/{x}/{y}.png'], scheme: 'tms' }))
    );
    const { source, cleanup } = track(() => 'https://example.com/tilejson-tms');
    await vi.waitFor(() => expect(source.url).toBeDefined());
    expect(source.url?.(1, 2, 3)).toBe('https://example.com/t/3/1/5.png');
    cleanup();
  });

  it('reads a TileJSON’s tiles relative to where it is', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ tiles: ['../tiles/osm/{z}/{x}/{y}'] }))
    );
    const { source, cleanup } = track(() => 'https://example.com/v1/tilejson-relative/');
    await vi.waitFor(() => expect(source.url).toBeDefined());
    expect(source.url?.(1, 2, 3)).toBe('https://example.com/v1/tiles/osm/3/1/2');
    cleanup();
  });

  it('fetches a TileJSON once across sources', async () => {
    const fetch = vi.fn(async () => Response.json({ tiles: ['/{z}/{x}/{y}'] }));
    vi.stubGlobal('fetch', fetch);
    const a = track(() => 'https://example.com/tilejson-shared');
    const b = track(() => 'https://example.com/tilejson-shared');
    await vi.waitFor(() => expect(a.source.url && b.source.url).toBeDefined());
    await tick();
    expect(fetch).toHaveBeenCalledTimes(1);
    a.cleanup();
    b.cleanup();
  });
});
