import { describe, it, expect } from 'vitest';
import { render } from 'vitest-browser-svelte';

import AttributesChart from './__fixtures__/AttributesChart.svelte';

describe('rendered attributes', () => {
  it.each(['svg', 'html'] as const)(
    '`{@attach}` reaches the rendered elements (%s)',
    async (layer) => {
      const attached = new Set<string>();
      render(AttributesChart, {
        props: {
          layer,
          width: 400,
          height: 200,
          data: [{ x: 1, y: 10 }],
          x: 'x',
          y: 'y',
          attach: (name: string) => (node: Element) => {
            attached.add(`${name}:${node.tagName.toLowerCase()}`);
          },
        },
      });

      // `Text` in the HTML layer renders no attributes from its props at all
      const expected =
        layer === 'svg'
          ? ['chart:div', 'layer:svg', 'circle:circle', 'text:text']
          : ['chart:div', 'layer:div', 'circle:div'];
      await expect.poll(() => [...attached].sort()).toEqual(expected.sort());
    }
  );
});
