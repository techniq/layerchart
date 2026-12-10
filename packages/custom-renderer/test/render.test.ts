import assert from 'node:assert/strict';
import { test } from 'node:test';

import { flushSync } from 'svelte';

import { render, renderToSVG } from '../src/index.ts';

const { default: AreaChart } = await import('./fixtures/AreaChart.svelte');
const { default: Gauge } = await import('./fixtures/Gauge.svelte');

const data = [3, 5, 2, 8, 6, 9, 4].map((y, x) => ({ x, y }));

test('renders a chart to standalone SVG', () => {
  const svg = renderToSVG(AreaChart, { props: { data } });

  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="200" height="100"/);
  // the browser-only container <div>s are unwrapped
  assert.doesNotMatch(svg, /<div/);
  assert.match(svg, /class="lc-path lc-area-path"/);
  // one circle per point
  assert.equal(svg.match(/<circle /g)?.length, data.length);
});

test('applies LayerChart CSS defaults as attributes', () => {
  const svg = renderToSVG(AreaChart, { props: { data }, theme: 'dark' });

  // the spline's path has no fill of its own: CSS gives it `fill: transparent`
  const spline = svg.match(/<path [^>]*class="lc-path stroke-2"[^>]*>/)?.[0];
  assert.ok(spline, 'spline path');
  assert.match(spline, /fill="none"/);
  // its own stroke is kept
  assert.match(spline, /stroke="#38bdf8"/);
  // axis ticks are muted, labels get a halo in the surface color
  assert.match(svg, /<line [^>]*lc-axis-tick[^>]*stroke="rgba\(255,255,255,0\.5\)"/);
  assert.match(svg, /lc-text-svg[^>]*overflow="visible"/);
});

test('leaves elements as rendered with `theme: false`', () => {
  const svg = renderToSVG(AreaChart, { props: { data }, theme: false });
  const spline = svg.match(/<path [^>]*class="lc-path stroke-2"[^>]*>/)?.[0];
  assert.doesNotMatch(spline!, /fill=/);
});

test('updates live, re-serializing only what changed', async () => {
  const { live } = await import('./fixtures/live.svelte.ts');
  const changes: unknown[] = [];
  const view = render(Gauge, {
    props: live,
    onchange: (node) => changes.push(node),
  });
  const before = view.toSVG();
  assert.match(before, /42%/);

  changes.length = 0;
  live.value = 75;
  flushSync();
  assert.ok(changes.length > 0 && changes.length < 10, `few nodes changed (${changes.length})`);
  const after = view.toSVG();
  assert.match(after, /75%/);
  assert.notEqual(before, after);

  changes.length = 0;
  live.value = 75;
  flushSync();
  assert.equal(changes.length, 0, 'setting the same value changes nothing');
  view.destroy();
});
