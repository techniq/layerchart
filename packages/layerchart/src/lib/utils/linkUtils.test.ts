import { describe, expect, it } from 'vitest';
import { curveBumpY } from 'd3-shape';

import { getLinkD3Path, linkNodeEdges } from './linkUtils.js';

describe('getLinkD3Path', () => {
  it('draws a link whose ends line up — a child straight below its parent', () => {
    const d = getLinkD3Path({
      source: { x: 50, y: 0 },
      target: { x: 50, y: 100 },
      sweep: 'none',
      curve: curveBumpY,
      orientation: 'vertical',
    });
    expect(d).not.toBe('M0,0L0,0');
    expect(d).toMatch(/^M50,0/);
  });

  it('draws nothing for a link with no length', () => {
    const d = getLinkD3Path({
      source: { x: 50, y: 50 },
      target: { x: 50, y: 50 },
      sweep: 'none',
      curve: curveBumpY,
    });
    expect(d).toBe('M0,0L0,0');
  });
});

describe('linkNodeEdges', () => {
  it('ends a link at the edges of the nodes it joins', () => {
    const { source, target } = linkNodeEdges(
      { x: 0, y: 0 },
      { x: 100, y: 50 },
      { orientation: 'horizontal', nodeWidth: 40 }
    );
    expect(source).toEqual({ x: 20, y: 0 });
    expect(target).toEqual({ x: 80, y: 50 });
  });

  it('meets between nodes nearer than their half sizes, rather than crossing', () => {
    const { source, target } = linkNodeEdges(
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { orientation: 'horizontal', nodeWidth: (n: number) => n, sourceNode: 40, targetNode: 20 }
    );
    // Insets of 20 and 10 scaled to fit the 30 between them
    expect(source.x).toBeCloseTo(20);
    expect(target.x).toBeCloseTo(20);
  });
});
