import { describe, expect, it } from 'vitest';
import { boxesAlongLine, clipLine, linePath, placeAlongLine } from './lineLabel.js';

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

describe('placeAlongLine', () => {
  const bounds = { width: 200, height: 200 };

  it('places a label at the middle of a straight line, left to right', () => {
    const placed = placeAlongLine([180, 100, 20, 100], 40, 10, bounds)!;
    expect(placed).not.toBeNull();
    expect(placed.x).toBeCloseTo(100);
    expect(placed.y).toBeCloseTo(100);
    expect(placed.points[0]).toBeCloseTo(75);
    expect(placed.points[placed.points.length - 2]).toBeCloseTo(125);
  });

  it("doesn't place one on a line too short for it", () => {
    expect(placeAlongLine([20, 100, 60, 100], 40, 10, bounds)).toBeNull();
  });

  it('moves it off a sharp bend to a straight stretch', () => {
    // A hairpin at its middle, a long straight after it
    const placed = placeAlongLine([20, 100, 60, 100, 20, 120, 20, 120, 190, 120], 40, 10, bounds)!;
    expect(placed).not.toBeNull();
    expect(placed.y).toBeCloseTo(120);
  });

  it("doesn't place one past the bounds' edge", () => {
    expect(placeAlongLine([-100, 100, 50, 100], 120, 10, bounds)).toBeNull();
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
