import { describe, expect, it } from 'vitest';

import { fitTransform, resolveInitialView } from './transformFit.js';

const size = { width: 400, height: 300 };

describe('fitTransform', () => {
  it('fits the tighter side, centred', () => {
    // 200×100 fits 400×300 at 2 (by width), leaving 100px above and below
    expect(fitTransform({ width: 200, height: 100 }, size)).toEqual({
      scale: 2,
      translate: { x: 0, y: 50 },
    });
  });

  it('places a rect that starts away from the origin', () => {
    const { scale, translate } = fitTransform({ x: 50, y: 20, width: 200, height: 100 }, size);
    expect(scale).toBe(2);
    expect(translate).toEqual({ x: -100, y: 10 });
  });

  it('keeps padding clear, per side', () => {
    // 352 wide after `right: 48`, so 200 wide fits at 1.76
    const { scale, translate } = fitTransform({ width: 200, height: 100 }, size, {
      padding: { right: 48 },
    });
    expect(scale).toBeCloseTo(1.76);
    expect(translate.x).toBeCloseTo(0);
    expect(translate.y).toBeCloseTo((300 - 176) / 2);
  });

  it('fits only the width, from the top, letting the rest run on', () => {
    const { scale, translate } = fitTransform({ width: 200, height: 400 }, size, {
      fit: 'width',
      align: { y: 'start' },
      padding: 10,
    });
    expect(scale).toBeCloseTo(380 / 200);
    expect(translate).toEqual({ x: 10, y: 10 });
  });

  it('aligns to the end', () => {
    const { translate } = fitTransform({ width: 100, height: 100 }, size, { align: 'end' });
    // 3× fits the height; 300 wide, so 100px to spare at the left
    expect(translate).toEqual({ x: 100, y: 0 });
  });

  it("doesn't magnify past `maxScale`", () => {
    expect(fitTransform({ width: 40, height: 30 }, size, { maxScale: 1 })).toEqual({
      scale: 1,
      translate: { x: 180, y: 135 },
    });
  });

  it('stays within `scaleExtent`', () => {
    expect(fitTransform({ width: 4000, height: 3000 }, size, { scaleExtent: [0.5, 4] }).scale).toBe(
      0.5
    );
  });

  it('centres a point at a given zoom', () => {
    expect(fitTransform({ x: 100, y: 50, width: 0, height: 0 }, size, { scale: 2 })).toEqual({
      scale: 2,
      translate: { x: 0, y: 50 },
    });
  });
});

describe('resolveInitialView', () => {
  it('fills in what `initial` leaves out', () => {
    expect(resolveInitialView(() => ({ scale: 2 }), size)).toEqual({
      scale: 2,
      translate: { x: 0, y: 0 },
    });
  });

  it('waits for a size', () => {
    let called = false;
    const view = resolveInitialView(
      () => {
        called = true;
        return { scale: 2 };
      },
      { width: 0, height: 300 }
    );
    expect(view).toBeNull();
    expect(called).toBe(false);
  });

  it('hands `initial` a `fit` within `scaleExtent`', () => {
    const view = resolveInitialView(({ fit }) => fit({ width: 40, height: 30 }), size, [0.5, 2]);
    expect(view?.scale).toBe(2);
  });
});
