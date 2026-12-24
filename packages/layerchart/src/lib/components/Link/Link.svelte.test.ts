import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import { geoIdentity } from 'd3-geo';

import TestHarness, { chartTestId } from '$lib/tests/TestHarness.svelte';
import Link from './Link.svelte';

/** Each link's path's ends, on the flat plot */
async function renderLinks(linkProps: Record<string, any>, chartProps: Record<string, any> = {}) {
  document.body.innerHTML = '';
  render(TestHarness, {
    chartProps: { data: [], width: 400, height: 300, padding: 0, ...chartProps },
    layerProps: { center: false },
    component: Link,
    componentProps: { type: 'straight', ...linkProps },
  });
  const chart = page.getByTestId(chartTestId);
  await expect.element(chart).toBeInTheDocument();
  const paths = [
    ...(chart.element() as HTMLElement).querySelectorAll<SVGPathElement>('path.lc-link'),
  ];
  return paths.map((path) => ({
    start: path.getPointAtLength(0),
    end: path.getPointAtLength(path.getTotalLength()),
  }));
}

describe('Link of rows', () => {
  it('places each end through the chart scales, an end without `y2` level with the start', async () => {
    const data = [{ a: 0, b: 5, c: 10 }];
    const chart = { data, x: 'a', y: 'b', xDomain: [0, 10], yDomain: [0, 10] };
    const [{ start, end }] = await renderLinks({ data, x1: 'a', y1: 'b', x2: 'c' }, chart);
    expect(end.y).toBeCloseTo(start.y, 3);
    expect(end.x - start.x).toBeCloseTo(400, 3);
  });

  it("places each end at its longitude and latitude through a map's projection", async () => {
    const data = [{ from: [10, 20], to: [110, 120] }];
    const [{ start, end }] = await renderLinks(
      {
        data,
        x1: (d: any) => d.from[0],
        y1: (d: any) => d.from[1],
        x2: (d: any) => d.to[0],
        y2: (d: any) => d.to[1],
      },
      { geo: { projection: geoIdentity } }
    );
    // As the projection places them (centered in the chart), 100 apart each way
    expect(end.x - start.x).toBeCloseTo(100, 3);
    expect(end.y - start.y).toBeCloseTo(100, 3);
  });

  it('draws an array of links between their `source` and `target` nodes', async () => {
    const links = [
      { source: { x: 10, y: 20 }, target: { x: 110, y: 220 } },
      { source: { x: 10, y: 20 }, target: { x: 300, y: 40 } },
    ];
    const drawn = await renderLinks({ data: links });
    expect(drawn).toHaveLength(2);
    drawn.forEach(({ start, end }, i) => {
      expect(start.x).toBeCloseTo(links[i].source.x, 3);
      expect(start.y).toBeCloseTo(links[i].source.y, 3);
      expect(end.x).toBeCloseTo(links[i].target.x, 3);
      expect(end.y).toBeCloseTo(links[i].target.y, 3);
    });
  });

  it('draws one link when `data` is a single link', async () => {
    const drawn = await renderLinks({
      data: { source: { x: 10, y: 20 }, target: { x: 110, y: 220 } },
    });
    expect(drawn).toHaveLength(1);
    expect(drawn[0].end.x).toBeCloseTo(110, 3);
  });
});

describe('Link between node edges', () => {
  const xy = { x: (d: any) => d.x, y: (d: any) => d.y };

  it('runs from the edges facing each other with `nodeWidth`, either way across', async () => {
    const links = [
      // Rightward, as a bracket's left half
      { source: { x: 100, y: 50 }, target: { x: 300, y: 150 } },
      // Leftward, as its right half
      { source: { x: 300, y: 50 }, target: { x: 100, y: 150 } },
    ];
    const [right, left] = await renderLinks({
      data: links,
      ...xy,
      orientation: 'horizontal',
      nodeWidth: 80,
    });
    expect(right.start.x).toBeCloseTo(140, 3);
    expect(right.end.x).toBeCloseTo(260, 3);
    expect(left.start.x).toBeCloseTo(260, 3);
    expect(left.end.x).toBeCloseTo(140, 3);
    expect(right.start.y).toBeCloseTo(50, 3);
  });

  it('takes a node size from a function of the node, and `nodeHeight` for a vertical link', async () => {
    const [drawn] = await renderLinks({
      data: { source: { x: 50, y: 20, h: 10 }, target: { x: 150, y: 220, h: 40 } },
      ...xy,
      orientation: 'vertical',
      nodeHeight: (node: any) => node.h,
    });
    expect(drawn.start.y).toBeCloseTo(25, 3);
    expect(drawn.end.y).toBeCloseTo(200, 3);
    expect(drawn.start.x).toBeCloseTo(50, 3);
  });

  it('reads `x` / `y` by property name', async () => {
    // Not swapped as a horizontal tree's would be
    const [drawn] = await renderLinks({
      data: { source: { x: 100, y: 50 }, target: { x: 300, y: 150 } },
      x: 'x',
      y: 'y',
      orientation: 'horizontal',
    });
    expect(drawn.start.x).toBeCloseTo(100, 3);
    expect(drawn.start.y).toBeCloseTo(50, 3);
    expect(drawn.end.x).toBeCloseTo(300, 3);
    expect(drawn.end.y).toBeCloseTo(150, 3);
  });

  it('keeps level ends where they are', async () => {
    const [drawn] = await renderLinks({
      data: { source: { x: 50, y: 20 }, target: { x: 50, y: 220 } },
      ...xy,
      orientation: 'horizontal',
      nodeWidth: 80,
    });
    expect(drawn.start.x).toBeCloseTo(50, 3);
    expect(drawn.end.x).toBeCloseTo(50, 3);
  });
});
