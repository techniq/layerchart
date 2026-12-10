import { describe, expect, it } from 'vitest';
import { moveBoxes, pointLabelLayout } from './pointLabel.js';

describe('pointLabelLayout', () => {
  it('centers text on its point by default', () => {
    expect(pointLabelLayout(40, 10)).toEqual({
      text: { x: 0, y: 0 },
      icon: undefined,
      boxes: [{ x: -20, y: -5, width: 40, height: 10 }],
    });
  });

  it('puts text on the side `placement` names, moved by `dx` / `dy`', () => {
    expect(pointLabelLayout(40, 10, { placement: 'right' }).text).toEqual({ x: 20, y: 0 });
    expect(pointLabelLayout(40, 10, { placement: 'top-left' }).text).toEqual({ x: -20, y: -5 });
    expect(pointLabelLayout(40, 10, { placement: 'bottom', dy: 3 }).text).toEqual({ x: 0, y: 8 });
  });

  it("takes up its icon's box too, moved from its point", () => {
    const layout = pointLabelLayout(40, 10, {
      placement: 'right',
      dx: 6,
      icon: { href: 'data:', width: 12, height: 12, dy: -6 },
    });
    expect(layout.icon).toEqual({ x: -6, y: -12, width: 12, height: 12 });
    expect(layout.boxes).toEqual([{ x: 6, y: -5, width: 40, height: 10 }, layout.icon]);
    expect(moveBoxes(layout.boxes, 100, 50)[1]).toEqual({ x: 94, y: 38, width: 12, height: 12 });
  });

  it('takes up only its icon without text', () => {
    const layout = pointLabelLayout(0, 0, { icon: { href: 'data:', width: 8, height: 8 } });
    expect(layout.boxes).toEqual([{ x: -4, y: -4, width: 8, height: 8 }]);
  });
});
