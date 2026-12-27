import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { getChartImageBlob } from 'layerchart';

import type { SceneLabel } from '../contexts/scene.svelte.js';
import Exported from '../components/layers/__fixtures__/Exported.svelte';

/** Export a chart, reading the image's pixels as `[r, g, b, a]` at CSS pixels of it */
async function exported(container: HTMLElement, pixelRatio = 1) {
  const layer = container.querySelector<HTMLElement>('.lc-layout-webgl')!;
  const bitmap = await createImageBitmap(await getChartImageBlob(container, { pixelRatio }));
  const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0);
  const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  const pixel = (x: number, y: number) => {
    const i = 4 * (Math.round(y * pixelRatio) * bitmap.width + Math.round(x * pixelRatio));
    return [...data.slice(i, i + 4)];
  };
  /** The box around what's drawn in a color, in CSS pixels */
  const bounds = (color: [number, number, number]) => {
    const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 200 || color.some((c, k) => Math.abs(c - data[i + k]) > 60)) continue;
      const x = ((i / 4) % bitmap.width) / pixelRatio;
      const y = Math.floor(i / 4 / bitmap.width) / pixelRatio;
      box.left = Math.min(box.left, x);
      box.top = Math.min(box.top, y);
      box.right = Math.max(box.right, x);
      box.bottom = Math.max(box.bottom, y);
    }
    return box;
  };
  return { width: bitmap.width, height: bitmap.height, layer, pixel, bounds };
}

/** Wait for the scene to be drawn, with this many labels over it */
async function drawn(container: HTMLElement, labels = 0) {
  await expect
    .poll(() => {
      const layer = container.querySelector<HTMLElement>('.lc-layout-webgl');
      return (
        !!layer?.querySelector('canvas') &&
        layer.style.visibility !== 'hidden' &&
        layer.querySelectorAll('.lc-webgl-label').length === labels
      );
    })
    .toBe(true);
}

const label = (props: Partial<SceneLabel>): SceneLabel => ({
  key: props.text ?? 'label',
  text: '',
  x: 0,
  y: 0,
  z: 0,
  fontSize: 20,
  ...props,
});

describe('getChartImageBlob of a `WebGL` layer', () => {
  it('has its scene, beneath the layers above it', async () => {
    const { container } = render(Exported);
    await drawn(container);
    // Long after its last frame was shown, and cleared
    await new Promise((resolve) => setTimeout(resolve, 200));
    const { width, height, pixel } = await exported(container);
    expect([width, height]).toEqual([400, 300]);
    expect(pixel(170, 150)).toEqual([255, 0, 0, 255]);
    expect(pixel(200, 150)).toEqual([0, 200, 0, 255]);
    expect(pixel(20, 20)[3]).toBe(0);
  });

  it('is as large as its `pixelRatio` asks for', async () => {
    const { container } = render(Exported);
    await drawn(container);
    const { width, height, pixel } = await exported(container, 3);
    expect([width, height]).toEqual([1200, 900]);
    expect(pixel(170, 150)).toEqual([255, 0, 0, 255]);
  });

  it('has its labels where the page has them: turned, wrapped, grown, and as styled', async () => {
    const labels = [
      label({ text: 'Turned', x: 60, y: 60, rotate: -45, color: 'rgb(0, 0, 255)' }),
      label({ text: 'Several words wrapped', x: 330, y: 60, width: 80, color: 'rgb(255, 0, 255)' }),
      label({
        text: 'grown',
        x: 80,
        y: 240,
        scale: 1.5,
        color: 'rgb(0, 160, 160)',
        style: 'text-transform: uppercase',
      }),
    ];
    const { container } = render(Exported, { labels });
    await drawn(container, 3);
    const { layer, bounds } = await exported(container, 2);
    const origin = layer.getBoundingClientRect();
    const colors = [
      [0, 0, 255],
      [255, 0, 255],
      [0, 160, 160],
    ] as [number, number, number][];
    [...layer.querySelectorAll('.lc-webgl-label')].forEach((element, i) => {
      const page = element.getBoundingClientRect();
      const box = bounds(colors[i]);
      // Its letters within its box on the page, filling most of it
      expect(box.left).toBeGreaterThanOrEqual(page.left - origin.left - 2);
      expect(box.right).toBeLessThanOrEqual(page.right - origin.left + 2);
      expect(box.top).toBeGreaterThanOrEqual(page.top - origin.top - 2);
      expect(box.bottom).toBeLessThanOrEqual(page.bottom - origin.top + 4);
      expect((box.right - box.left) / page.width).toBeGreaterThan(0.75);
      expect((box.bottom - box.top) / page.height).toBeGreaterThan(0.6);
    });
  });

  it('has its labels along a path, every letter on it', async () => {
    const text = 'Broadway';
    const along = label({ text, screen: { x: 100, y: 230 }, path: 'M-80,0L80,0' });
    const { container } = render(Exported, {
      labels: [{ ...along, style: 'fill: rgb(0, 0, 255)' }],
    });
    await drawn(container, 1);
    const { layer, bounds } = await exported(container, 2);
    const origin = layer.getBoundingClientRect();
    const letters = layer.querySelector('textPath') as SVGTextPathElement;
    const box = bounds([0, 0, 255]);
    // From the start of its first letter to the end of its last
    const start = letters.getStartPositionOfChar(0).x + 100;
    const end = letters.getEndPositionOfChar(text.length - 1).x + 100;
    expect(Math.abs(box.left - start)).toBeLessThan(4);
    expect(Math.abs(box.right - end)).toBeLessThan(4);
    // Its middle on the path, so its capitals reach above it and its `y` below
    const page = layer.querySelector('text')!.getBoundingClientRect();
    expect(box.top).toBeLessThan(225);
    expect(box.bottom).toBeGreaterThan(234);
    expect(box.top).toBeGreaterThan(page.top - origin.top - 1);
    expect(box.bottom).toBeLessThan(page.bottom - origin.top + 1);
  });

  it('has its labels’ images', async () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 10;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'rgb(0, 0, 255)';
    ctx.fillRect(0, 0, 10, 10);
    const image = { href: canvas.toDataURL(), width: 30, height: 20 };
    const { container } = render(Exported, { labels: [label({ x: 60, y: 60, image })] });
    await drawn(container, 1);
    await expect.poll(() => container.querySelector('img')!.complete).toBe(true);
    const box = (await exported(container)).bounds([0, 0, 255]);
    expect(box).toEqual({ left: 45, top: 50, right: 74, bottom: 69 });
  });

  it("says so when it's off screen, where it isn't drawn", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { container } = render(Exported, { top: 20_000 });
    await expect.poll(() => container.querySelector('.lc-layout-webgl')).toBeTruthy();
    const { pixel } = await exported(container);
    expect(pixel(170, 150)[3]).toBe(0);
    expect(pixel(200, 150)).toEqual([0, 200, 0, 255]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('off screen'));
    warn.mockRestore();
  });
});
