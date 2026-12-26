import { describe, expect, it } from 'vitest';
import { drawnParts, layoutBoxes, pointLabelLayouts } from './pointLabel.js';

const icon = { href: 'data:', width: 12, height: 12 };

describe('pointLabelLayouts', () => {
  it('centers text on its point by default', () => {
    expect(pointLabelLayouts(40, 10)).toEqual([
      {
        text: { x: 0, y: 0, anchor: 'middle' },
        icon: undefined,
        boxes: [{ x: -20, y: -5, width: 40, height: 10 }],
      },
    ]);
  });

  it('puts text on the side `placement` names, moved by `dx` / `dy`', () => {
    const textOf = (options: Parameters<typeof pointLabelLayouts>[2]) =>
      pointLabelLayouts(40, 10, options)[0].text;
    expect(textOf({ placement: 'right' })).toEqual({ x: 0, y: 0, anchor: 'start' });
    expect(textOf({ placement: 'top-left' })).toEqual({ x: 0, y: -5, anchor: 'end' });
    expect(textOf({ placement: 'bottom', dy: 3 })).toEqual({ x: 0, y: 8, anchor: 'middle' });
  });

  it('lays it out on each side of a list, out from the point by `dx` / `dy`', () => {
    const layouts = pointLabelLayouts(40, 10, {
      placement: ['right', 'left', 'top'],
      dx: 6,
      dy: 4,
    });
    expect(layouts.map(({ text }) => text)).toEqual([
      { x: 6, y: 0, anchor: 'start' },
      { x: -6, y: 0, anchor: 'end' },
      { x: 0, y: -9, anchor: 'middle' },
    ]);
  });

  it("takes up its icon's box too, moved from its point", () => {
    const layouts = pointLabelLayouts(40, 10, {
      placement: 'right',
      dx: 6,
      icon: { ...icon, dy: -6 },
    });
    const [layout] = layouts;
    expect(layout.icon).toEqual({ x: -6, y: -12, width: 12, height: 12 });
    expect(layout.boxes).toEqual([{ x: 6, y: -5, width: 40, height: 10 }, layout.icon]);
    // Where its point is on screen, half as large
    expect(layoutBoxes(layouts, 100, 50, 0.5).boxes[1]).toEqual({
      x: 97,
      y: 44,
      width: 6,
      height: 6,
    });
  });

  const textOf = (options: Parameters<typeof pointLabelLayouts>[2]) =>
    pointLabelLayouts(40, 10, { icon, ...options })[0].text;

  it('keeps text clear of its icon by default', () => {
    expect(textOf({ placement: 'right' })).toEqual({ x: 10, y: 0, anchor: 'start' });
    expect(textOf({ placement: 'left' })).toEqual({ x: -10, y: 0, anchor: 'end' });
    expect(textOf({ placement: 'top' })).toEqual({ x: 0, y: -12, anchor: 'middle' });
    // The shorter way from a corner
    expect(textOf({ placement: 'bottom-right' })).toEqual({ x: 0, y: 12, anchor: 'start' });
    // Moved the other way by hand
    expect(textOf({ placement: 'right', dy: 3 })).toEqual({ x: 10, y: 3, anchor: 'start' });
    // Over it, as meant
    expect(textOf({ placement: 'center' })).toEqual({ x: 0, y: 0, anchor: 'middle' });
  });

  it('puts text exactly `dx` / `dy` from its point, unless its icon is to be kept `clear`', () => {
    expect(textOf({ placement: 'right', dx: 2 })?.x).toBe(2);
    expect(textOf({ placement: 'right', dx: 0 })?.x).toBe(0);
    expect(textOf({ placement: 'left', dx: 3 })?.x).toBe(3);
    const clear = { ...icon, clear: true };
    expect(textOf({ placement: 'right', dx: 2, icon: clear })?.x).toBe(10);
    expect(textOf({ placement: 'bottom', dy: 4, icon: clear })?.y).toBe(12);
    // Far enough already, or over it as meant
    expect(textOf({ placement: 'right', dx: 15, icon: clear })?.x).toBe(15);
    expect(textOf({ placement: 'bottom', dy: -5, icon: clear })?.y).toBe(0);
  });

  it('aligns its lines on the side `textAnchor` names, the text where it was', () => {
    const [layout] = pointLabelLayouts(40, 10, { placement: 'right', dx: 6, textAnchor: 'middle' });
    expect(layout.text).toEqual({ x: 26, y: 0, anchor: 'middle' });
    expect(layout.boxes[0].x).toBe(6);
    expect(textOf({ textAnchor: 'start' })).toEqual({ x: -20, y: 0, anchor: 'start' });
  });

  it('takes up only its icon without text', () => {
    const [layout] = pointLabelLayouts(0, 0, { icon });
    expect(layout.boxes).toEqual([{ x: -6, y: -6, width: 12, height: 12 }]);
  });

  it('goes without its text, or its icon, where `optional`', () => {
    const both = { text: { optional: true }, icon: { optional: true, padding: 5 } };
    const layouts = pointLabelLayouts(40, 10, { icon, occlude: both });
    expect(layouts.map(({ text, icon, part }) => [!!text, !!icon, !!part])).toEqual([
      [true, true, false],
      [false, true, true],
      [true, false, true],
    ]);
    expect(layouts[1].boxes[0].padding).toBe(5);
    // Nothing to go without
    expect(pointLabelLayouts(40, 10, { occlude: both })).toHaveLength(1);
  });
});

describe('drawnParts', () => {
  it('keeps what two layouts share as one fades into the other', () => {
    const layouts = pointLabelLayouts(40, 10, {
      placement: ['right', 'left'],
      icon,
      occlude: { text: { optional: true } },
    });
    // From its text on the right, to the left
    const moved = drawnParts(layouts, [
      [1, 0.25],
      [0, 0.75],
    ]);
    expect(moved.icon).toBe(1);
    expect(moved.texts.map(({ x, opacity }) => [Math.sign(x), opacity])).toEqual([
      [-1, 0.25],
      [1, 0.75],
    ]);
    // To its icon alone
    const alone = drawnParts(layouts, [
      [2, 0.75],
      [0, 0.25],
    ]);
    expect(alone.icon).toBe(1);
    expect(alone.texts.map(({ opacity }) => opacity)).toEqual([0.25]);
  });
});
