import { describe, expect, it } from 'vitest';
import { Vector2 } from 'three';
import { extrude, ShapeContext, withoutSpikes } from './shapes.js';

const v = (points: [number, number][]) => points.map(([x, y]) => new Vector2(x, y));
const xy = (points: Vector2[]) => points.map((p) => [p.x, p.y]);

/** The area of a flat geometry's triangles */
function area(context: ShapeContext) {
  const geometry = extrude(context, 0, 0, 8, true)!;
  const position = geometry.getAttribute('position');
  const index = geometry.index!;
  let total = 0;
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const ax = position.getX(a);
    const az = position.getZ(a);
    total += Math.abs(
      (position.getX(b) - ax) * (position.getZ(c) - az) -
        (position.getX(c) - ax) * (position.getZ(b) - az)
    );
  }
  return total / 2;
}

describe('withoutSpikes', () => {
  it('drops a point the outline reaches only to turn back, across its start', () => {
    // A square whose top edge runs out to x = 100 and back (as a projection's clip runs along a
    // pole drawn as a line), the spike's tip its first point
    expect(
      xy(
        withoutSpikes(
          v([
            [100, 0.004],
            [10, 0.002],
            [10, 10],
            [0, 10],
            [0, 0],
            [100, 0.004],
          ])
        )
      )
    ).toEqual([
      [10, 0.002],
      [10, 10],
      [0, 10],
      [0, 0],
    ]);
  });

  it('leaves nothing of an outline that runs along a curve and back', () => {
    // As a projection's clip leaves along the sphere's edge
    const arc = v([
      [20, 0],
      [30, 8],
      [40, 10],
      [50, 8],
      [60, 0],
      [50, 8],
      [40, 10],
      [30, 8],
    ]);
    expect(withoutSpikes(arc).length).toBeLessThan(3);
  });

  it('keeps sharp corners that turn back off the line', () => {
    const narrow = v([
      [0, 0],
      [100, 0.5],
      [0, 1],
    ]);
    expect(withoutSpikes(narrow)).toHaveLength(3);
  });
});

describe('extrude', () => {
  it('fills a ring with a spike as a canvas fills it', () => {
    // A strip 20 across whose top runs out to x = 200 and back, a hair apart (as a projection's
    // clip runs along a pole drawn as a line), which earcut fills out to the spike's tip
    const context = new ShapeContext();
    context.moveTo(200, 0.012);
    context.lineTo(20, 0.006);
    context.lineTo(20, -100);
    context.lineTo(0, -100);
    context.lineTo(0, 0);
    context.closePath();
    expect(area(context)).toBeCloseTo(2000, 0);
  });
});
