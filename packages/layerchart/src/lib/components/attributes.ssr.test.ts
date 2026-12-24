import { describe, it, expect } from 'vitest';
import { render } from 'svelte/server';

import { isometric } from '$lib/views/isometric.js';
import AttributesChart from './__fixtures__/AttributesChart.svelte';
import LineChart from './charts/LineChart/LineChart.svelte';
import BarChart from './charts/BarChart/BarChart.svelte';

const data = [
  { x: 1, y: 10 },
  { x: 2, y: 30 },
];

const chartProps = {
  ssr: true,
  width: 400,
  height: 200,
  data,
  x: 'x',
  y: 'y',
  id: 'revenue',
  'data-testid': 'chart',
};

function renderChart(layer: 'svg' | 'html', props = {}) {
  return render(AttributesChart, {
    props: { layer, ...chartProps, yDomain: [0, 40], padding: { left: 20 }, ...props },
  }).body;
}

/** The `[tag, attribute names]` of every element in `html` */
function elements(html: string) {
  return [...html.matchAll(/<([a-z][a-zA-Z0-9]*)\s([^>]*?)\/?>/g)].map(
    ([, tag, attrs]) =>
      [tag, [...attrs.matchAll(/([^\s=]+)(?:="[^"]*")?/g)].map(([, name]) => name)] as const
  );
}

describe('rendered attributes', () => {
  it('the chart root carries its HTML attributes, not its options', () => {
    const [[, root]] = elements(renderChart('svg'));

    expect(root).toEqual(expect.arrayContaining(['id', 'data-testid']));
    for (const name of ['data', 'x', 'y', 'ydomain', 'yDomain', 'padding']) {
      expect(root).not.toContain(name);
    }
  });

  it('text carries no layout options', () => {
    const texts = elements(renderChart('svg')).filter(([tag]) => tag === 'text');
    expect(texts.length).toBeGreaterThan(0);
    for (const [, names] of texts) {
      expect(names).toContain('text-anchor');
      for (const name of ['value', 'textAnchor', 'verticalAnchor', 'capHeight', 'lineHeight']) {
        expect(names).not.toContain(name);
      }
    }
  });

  it.each(['svg', 'html'] as const)("data-mode marks don't write their data (%s)", (layer) => {
    const html = renderChart(layer);

    expect(html).not.toContain('[object Object]');
    // `x` / `y` are attributes of `<svg>`, `<text>`, `<tspan>` and `<rect>` only
    expect(html).not.toMatch(/<(?!svg|text|tspan|rect)[a-z]+ [^>]*\s(data|x|y)="/);
  });

  it.each([
    ['LineChart', LineChart, { x: 'x', y: 'y', points: true, labels: true }],
    ['BarChart', BarChart, { x: 'x', y: 'y', labels: true }],
  ] as const)("%s doesn't pass its options to the elements it renders", (_, Component, props) => {
    for (const layer of ['svg', 'html'] as const) {
      const { body } = render(Component as any, {
        props: { ...chartProps, ...props, layer, debug: false },
      });
      for (const [tag, names] of elements(body)) {
        for (const name of ['layer', 'debug', 'corners', 'strokeWidth', 'series', 'labels']) {
          expect(names, `<${tag}> (${layer})`).not.toContain(name);
        }
      }
    }
  });

  // Svelte before 5.61.1 writes the getter of a derived `style:name` shorthand into the markup
  it.each(['svg', 'html'] as const)('styles are values, not functions (%s)', (layer) => {
    // The view gives the html layer a `transform`
    const html = renderChart(layer, { view: isometric });

    expect(html).not.toContain('function');
    expect(html).toMatch(/class="lc-root-container[^>]*style="position: relative;/);
    if (layer === 'html') {
      expect(html).toMatch(/class="lc-layout-html[^>]*style="transform: matrix\(/);
    }
  });
});
