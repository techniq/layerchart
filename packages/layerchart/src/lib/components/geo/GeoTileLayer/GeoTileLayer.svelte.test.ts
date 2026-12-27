import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { geoMercator, geoOrthographic } from 'd3-geo';
import GeoTileHarness from '$lib/tests/GeoTileHarness.svelte';
import type { VectorTileData, VectorTileFeature } from '$lib/utils/vectorTile.js';

let test = 0;

/** Each tile with an area in its top left quarter */
const data: VectorTileData = {
  land: {
    name: 'land',
    extent: 4096,
    features: [
      {
        layer: 'land',
        type: 'Polygon',
        properties: { name: 'Quarter' },
        geometry: [[0, 0, 2048, 0, 2048, 2048, 0, 2048, 0, 0]],
      },
    ],
  },
};

/**
 * Click at a point of the chart (from its middle, where four tiles meet), as the pointer would:
 * on what's drawn there (a synthetic event, so the shared cursor isn't moved)
 */
function clickAt(dx: number, dy: number) {
  const root = document.querySelector('.lc-root-container')!;
  const rect = root.getBoundingClientRect();
  const clientX = rect.left + rect.width / 2 + dx;
  const clientY = rect.top + rect.height / 2 + dy;
  const target = document.elementFromPoint(clientX, clientY)!;
  const init = { clientX, clientY, bubbles: true };
  target.dispatchEvent(new PointerEvent('pointermove', init));
  target.dispatchEvent(new MouseEvent('click', init));
}

describe('GeoTileLayer', () => {
  for (const [layer, projection, on] of [
    ['svg', geoMercator, 'svg'],
    ['canvas', geoMercator, 'canvas'],
    ['svg', geoOrthographic, 'a globe in svg'],
    ['canvas', geoOrthographic, 'a globe on canvas'],
  ] as const) {
    it(`calls \`onclick\` with the feature clicked in, on ${on}`, async () => {
      test++;
      const clicked: VectorTileFeature[] = [];
      const url = (x: number, y: number, z: number) =>
        `data:application/octet-stream;base64,AA==#click-${test}-${z}/${x}/${y}`;
      render(GeoTileHarness, {
        url,
        format: () => data,
        layer,
        projection,
        layers: [{ fill: 'rgb(0, 0, 0)', onclick: (_, feature) => clicked.push(feature) }],
      });
      // Drawn
      await expect
        .poll(() =>
          layer === 'svg'
            ? document.querySelectorAll('.lc-geo-tile-layer path').length
            : document.querySelector('canvas') != null
        )
        .toBeTruthy();
      await new Promise((resolve) => setTimeout(resolve, 300));

      // In the top left quarter of the tile below and right of the middle
      clickAt(10, 10);
      await expect.poll(() => clicked.length).toBe(1);
      expect(clicked[0].properties.name).toBe('Quarter');
      // In the bottom right quarter of the tile above and left: nothing there
      clickAt(-10, -10);
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(clicked).toHaveLength(1);
    });
  }

  /** Each tile with a line across its middle */
  const across: VectorTileData = {
    road: {
      name: 'road',
      extent: 4096,
      features: [
        {
          layer: 'road',
          type: 'LineString',
          properties: {},
          geometry: [[-100, 2048, 4196, 2048]],
        },
      ],
    },
  };

  it('draws lines either side of a gap with `strokeGapWidth`, on canvas', async () => {
    test++;
    const url = (x: number, y: number, z: number) =>
      `data:application/octet-stream;base64,AA==#gap-${test}-${z}/${x}/${y}`;
    render(GeoTileHarness, {
      url,
      format: () => across,
      // (Tiles about 84 pixels across, their middles on the chart)
      zoomDelta: 2,
      layer: 'canvas',
      layers: [{ stroke: 'rgb(255, 0, 0)', strokeWidth: 3, strokeGapWidth: 8 }],
    });
    const canvas = () => document.querySelector<HTMLCanvasElement>('canvas.lc-layout-canvas');
    /** Runs of red down a column of the canvas, in CSS pixels: where each starts, how long */
    const runs = () => {
      const c = canvas()!;
      const scale = c.width / c.getBoundingClientRect().width;
      const x = Math.round(c.width / 2 + 37 * scale);
      const pixels = c.getContext('2d')!.getImageData(x, 0, 1, c.height).data;
      const found: { start: number; length: number }[] = [];
      for (let y = 0; y < c.height; y++) {
        const red = pixels[y * 4] > 200 && pixels[y * 4 + 3] > 200;
        const last = found.at(-1);
        if (red && last && last.start + last.length === y / scale) last.length += 1 / scale;
        else if (red) found.push({ start: y / scale, length: 1 / scale });
      }
      return found;
    };
    // A row of tiles' line, two lines either side of its gap, in each of the 4 rows
    await expect.poll(() => runs().length, { timeout: 5000 }).toBe(8);
    const [a, b] = runs();
    expect(a.length).toBeCloseTo(3, 0);
    expect(b.start - (a.start + a.length)).toBeCloseTo(8, 0);
  });

  it('draws lines either side of a gap with `strokeGapWidth`, on svg', async () => {
    test++;
    const url = (x: number, y: number, z: number) =>
      `data:application/octet-stream;base64,AA==#gap-${test}-${z}/${x}/${y}`;
    render(GeoTileHarness, {
      url,
      format: () => across,
      zoomDelta: 2,
      layers: [{ stroke: 'rgb(255, 0, 0)', strokeWidth: 3, strokeGapWidth: 8 }],
    });
    await expect.poll(() => document.querySelectorAll('.lc-geo-tile-layer-line').length).toBe(24);
    // The chart's svg, drawn as an image onto a canvas
    const svg = document.querySelector<SVGSVGElement>('svg.lc-layout-svg')!;
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
      new XMLSerializer().serializeToString(svg)
    )}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 300;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0, 400, 300);
    const column = context.getImageData(237, 0, 1, 300).data;
    const red: number[] = [];
    for (let y = 0; y < 300; y++) if (column[y * 4] > 200 && column[y * 4 + 3] > 200) red.push(y);
    // The first row of tiles' line: 3 pixels, a gap of 8, 3 pixels
    const first = red.filter((y) => y < red[0] + 20);
    expect(first.length).toBeCloseTo(6, -0.5);
    expect(first.at(-1)! - first[0]).toBeCloseTo(13, -0.5);
    expect(first.filter((y) => y > first[0] + 4 && y < first[0] + 10)).toEqual([]);
  });
});
