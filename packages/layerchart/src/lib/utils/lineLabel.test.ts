import { describe, expect, it } from 'vitest';
import {
  anchorsAlongLine,
  boxesAlongLine,
  clipLine,
  joinLines,
  linePath,
  placeAtAnchors,
  spaceAnchors,
} from './lineLabel.js';

describe('clipLine', () => {
  it('keeps the parts of a line inside a rectangle', () => {
    // In, out past the right, and back in
    const parts = clipLine([0, 5, 20, 5, 20, 8, 5, 8], 0, 0, 10, 10);
    expect(parts).toEqual([
      [0, 5, 10, 5],
      [10, 8, 5, 8],
    ]);
  });

  it('leaves out a line wholly outside it', () => {
    expect(clipLine([20, 20, 30, 30], 0, 0, 10, 10)).toEqual([]);
  });
});

describe('anchorsAlongLine', () => {
  it('finds the middle, then every spacing out from it either way in turn', () => {
    // 100 long: its middle at 50, then 70 and 30, then 90 and 10
    expect(anchorsAlongLine([0, 0, 100, 0], 20)).toEqual([0.5, 0.7, 0.3, 0.9, 0.1]);
  });

  it('gives them as fractional point indices', () => {
    expect(anchorsAlongLine([0, 0, 10, 0, 10, 10], 100)).toEqual([1]);
    expect(anchorsAlongLine([0, 0, 10, 0, 10, 30], 100)[0]).toBeCloseTo(4 / 3);
  });
});

describe('anchorsAlongLine where the line comes in from past its start', () => {
  it('starts at least half a spacing in, as many as fit', () => {
    // 100 long, from 20 on: 3 of them, 40 apart
    expect(anchorsAlongLine([0, 0, 100, 0], 40, true)).toEqual([0.2, 0.6, 1]);
    expect(anchorsAlongLine([0, 0, 100, 0], 100, true)).toEqual([0.75]);
  });

  it('finds none on a line shorter than that', () => {
    expect(anchorsAlongLine([0, 0, 10, 0], 100, true)).toEqual([]);
    expect(anchorsAlongLine([0, 0, 10, 0], 100)).toEqual([0.5]);
  });
});

describe('joinLines', () => {
  const block = (text: string, ...points: number[]) => ({ text, points });

  it("joins a street's blocks end to end, whichever order they come in", () => {
    const joined = joinLines([
      block('Main', 10, 0, 20, 0),
      block('Oak', 10, 0, 10, 10),
      block('Main', 20, 0, 30, 5),
      block('Main', 0, 0, 10, 0),
    ]);
    expect(joined).toEqual([block('Oak', 10, 0, 10, 10), block('Main', 0, 0, 10, 0, 20, 0, 30, 5)]);
  });

  it('joins two by the one between them, and closes a loop', () => {
    expect(
      joinLines([block('A', 0, 0, 1, 0), block('A', 2, 0, 3, 0), block('A', 1, 0, 2, 0)])
    ).toEqual([block('A', 0, 0, 1, 0, 2, 0, 3, 0)]);
    expect(joinLines([block('B', 0, 0, 1, 0, 1, 1), block('B', 1, 1, 0, 0)])).toEqual([
      block('B', 0, 0, 1, 0, 1, 1, 0, 0),
    ]);
  });

  it('leaves those without text, and those not meeting, apart', () => {
    const lines = [block('', 0, 0, 1, 0), block('', 1, 0, 2, 0), block('C', 5, 5, 6, 6)];
    expect(joinLines(lines)).toEqual(lines);
  });
});

describe('placeAtAnchors', () => {
  const bounds = { width: 200, height: 200 };

  it('places a label about an anchor of a straight line, left to right', () => {
    const [placed] = placeAtAnchors([180, 100, 20, 100], [0.5], 40, 10, bounds);
    expect(placed.x).toBeCloseTo(100);
    expect(placed.y).toBeCloseTo(100);
    expect(placed.anchor).toBe(0.5);
    expect(placed.points[0]).toBeCloseTo(75);
    expect(placed.points[placed.points.length - 2]).toBeCloseTo(125);
  });

  it('keeps it at the same spot on the line however the line is drawn (not slid along it)', () => {
    const [near] = placeAtAnchors([0, 100, 160, 100], [0.25], 40, 10, bounds);
    const [far] = placeAtAnchors([0, 100, 320, 100], [0.25], 40, 10, bounds);
    expect(near.x).toBeCloseTo(40);
    expect(far.x).toBeCloseTo(80);
  });

  it("doesn't place one on a line too short for it, or too near its end", () => {
    expect(placeAtAnchors([20, 100, 60, 100], [0.5], 40, 10, bounds)).toEqual([]);
    expect(placeAtAnchors([0, 100, 200, 100], [0.05], 40, 10, bounds)).toEqual([]);
  });

  it('leaves it out at a sharp bend, rather than moving it', () => {
    // A hairpin at the anchor
    const line = [20, 100, 60, 100, 20, 120, 20, 120, 190, 120];
    expect(placeAtAnchors(line, [1], 40, 10, bounds)).toEqual([]);
    expect(placeAtAnchors(line, [3.5], 40, 10, bounds)[0].y).toBeCloseTo(120);
  });

  it("places one partly past the bounds' edge (cut off there), but none wholly past it", () => {
    expect(placeAtAnchors([-100, 100, 50, 100], [0.6], 40, 10, bounds)).toHaveLength(1);
    expect(placeAtAnchors([-300, 100, -100, 100], [0.5], 40, 10, bounds)).toEqual([]);
  });

  it('places one within `margin` past the edge too, though not drawn', () => {
    const line = [-300, 100, -100, 100];
    expect(placeAtAnchors(line, [0.5], 40, 10, bounds, { margin: 50 })).toEqual([]);
    const [past] = placeAtAnchors(line, [0.5], 40, 10, bounds, { margin: 200 });
    expect(past.drawn).toBe(false);
    expect(placeAtAnchors([-100, 100, 50, 100], [0.6], 40, 10, bounds)[0].drawn).toBe(true);
  });
});

describe('boxesAlongLine', () => {
  it('covers the line in squares of its height', () => {
    const boxes = boxesAlongLine([0, 0, 20, 0], 10);
    expect(boxes[0]).toEqual({ x: -5, y: -5, width: 10, height: 10 });
    expect(boxes.at(-1)).toEqual({ x: 15, y: -5, width: 10, height: 10 });
  });
});

describe('linePath', () => {
  it('draws through the points', () => {
    expect(linePath([0, 0, 10, 5])).toBe('M0.0,0.0L10.0,5.0');
  });
});

describe('spaceAnchors', () => {
  const road = (points: number[], text = 'Road') => ({
    text,
    points,
    anchors: [0.5],
    width: 40,
    height: 10,
  });

  it('keeps those of a name no nearer than `spacing` to one kept before', () => {
    // Three pieces of one road, end to end, and another road beside them
    const lines = [
      road([0, 0, 100, 0]),
      road([100, 0, 200, 0]),
      road([200, 0, 300, 0]),
      road([100, 20, 200, 20], 'Other'),
    ];
    expect(spaceAnchors(lines, 150)).toEqual([[0.5], [], [0.5], [0.5]]);
  });

  it("leaves out those its label doesn't fit at, keeping no others from them", () => {
    const lines = [road([0, 0, 30, 0]), road([40, 0, 140, 0])];
    expect(spaceAnchors(lines, 150)).toEqual([[], [0.5]]);
  });
});
