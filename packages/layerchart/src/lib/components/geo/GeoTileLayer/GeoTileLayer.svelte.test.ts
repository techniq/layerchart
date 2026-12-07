import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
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
  for (const layer of ['svg', 'canvas'] as const) {
    it(`calls \`onclick\` with the feature clicked in, on ${layer}`, async () => {
      test++;
      const clicked: VectorTileFeature[] = [];
      const url = (x: number, y: number, z: number) =>
        `data:application/octet-stream;base64,AA==#click-${test}-${z}/${x}/${y}`;
      render(GeoTileHarness, {
        url,
        format: () => data,
        layer,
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
});
