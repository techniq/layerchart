import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';

import MarkHarness from '$lib/tests/MarkHarness.svelte';
import Labels from './Labels.svelte';

type Point = { x: number; y: number; name: string };

/** Each label shown, by the side of its point it's on */
function sidesOf(
  data: Point[],
  occlude?: boolean | { padding?: number; pointRadius?: number },
  layout: 'voronoi' | null = 'voronoi'
) {
  const { container } = render(MarkHarness, {
    chartProps: {
      data,
      x: 'x',
      y: 'y',
      xDomain: [0, 400],
      yDomain: [300, 0],
      width: 400,
      height: 300,
    },
    component: Labels,
    componentProps: { layout: layout ?? undefined, value: 'name', offset: 10, occlude },
  });
  const origin = container.querySelector('svg')!.getBoundingClientRect();
  return Object.fromEntries(
    [...container.querySelectorAll('text.lc-labels-text')].map((text) => {
      const box = text.getBoundingClientRect();
      const point = data.find((d) => d.name === text.textContent)!;
      const x = origin.x + point.x;
      const y = origin.y + point.y;
      const side =
        box.left > x
          ? 'right'
          : box.right < x
            ? 'left'
            : box.top + box.height / 2 > y
              ? 'below'
              : 'above';
      return [text.textContent, side];
    })
  );
}

describe('Labels layout="voronoi" occlude', () => {
  // `Long name` has the most room to its right, where another point is
  const data = [
    { x: 150, y: 150, name: 'Long name' },
    { x: 212, y: 150, name: '' },
    { x: 130, y: 150, name: '' },
  ];

  it('places a label over another point by default', async () => {
    expect(sidesOf(data, true)['Long name']).toBe('right');
  });

  it('turns a label to another side to keep it clear of a point, with `pointRadius`', async () => {
    const side = sidesOf(data, { pointRadius: 9 })['Long name'];
    expect(['above', 'below']).toContain(side);
  });

  it('hides a label with no side clear of the points', async () => {
    const around = [...data, { x: 150, y: 135, name: '' }, { x: 150, y: 165, name: '' }];
    expect(sidesOf(around, { pointRadius: 9 })).not.toHaveProperty('Long name');
    expect(sidesOf(around, true)).toHaveProperty('Long name');
  });

  it('turns a label to another side to keep it clear of a roomier one', async () => {
    // Both have the most room between them, too little for both names
    const facing = [
      { x: 130, y: 150, name: '' },
      { x: 150, y: 150, name: 'Long name' },
      { x: 250, y: 150, name: 'Longer name' },
      { x: 270, y: 150, name: '' },
    ];
    expect(sidesOf(facing)).toMatchObject({ 'Long name': 'right', 'Longer name': 'left' });

    const sides = Object.entries(sidesOf(facing, true)).filter(([name]) => name);
    expect(sides).toHaveLength(2);
    expect(sides.filter(([, side]) => side === 'above' || side === 'below')).toHaveLength(1);
  });
});

describe('Labels occlude without a layout', () => {
  const data = [
    { x: 150, y: 150, name: 'Long name' },
    { x: 170, y: 150, name: 'Longer name' },
    { x: 300, y: 150, name: 'Another' },
  ];

  it('keeps labels at their placement, the first of those that overlap', () => {
    expect(sidesOf(data, undefined, null)).toEqual({
      'Long name': 'above',
      'Longer name': 'above',
      Another: 'above',
    });
    expect(sidesOf(data, true, null)).toEqual({ 'Long name': 'above', Another: 'above' });
    expect(sidesOf([...data].reverse(), true, null)).toEqual({
      'Longer name': 'above',
      Another: 'above',
    });
  });

  it('hides a label over another point, with `pointRadius`', () => {
    const over = [...data, { x: 300, y: 135, name: '' }];
    expect(sidesOf(over, true, null)).toHaveProperty('Another');
    expect(sidesOf(over, { pointRadius: 8 }, null)).not.toHaveProperty('Another');
  });
});
