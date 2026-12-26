import { describe, expect, it } from 'vitest';
import { arrangeGround, cutGround, drawnGround } from './ground.js';
import type { Tile } from './tiles.js';

describe('arrangeGround', () => {
  const item = (tile: Tile, order: number) => ({ tile, order });

  it('hides a tile beneath one over all of it, and cuts out of one those within it', () => {
    const coarse = item([0, 0, 1], 5);
    const sharp = item([1, 0, 2], 9);
    const blurry = item([0, 1, 2], 1);
    const elsewhere = item([1, 1, 1], 1);
    const result = arrangeGround([coarse, sharp, blurry, elsewhere]);
    expect(result.get(coarse)).toEqual([[1, 0, 2]]);
    expect(result.get(sharp)).toEqual([]);
    expect(result.get(blurry)).toBe(null);
    // Not over the same ground as any: whole, however low its order
    expect(result.get(elsewhere)).toEqual([]);
  });

  it('shows one of two of the same tile', () => {
    const old = item([0, 0, 1], 5);
    const next = item([0, 0, 1], 9);
    const result = arrangeGround([next, old]);
    expect(result.get(old)).toBe(null);
    expect(result.get(next)).toEqual([]);
  });
});

describe('cutGround', () => {
  /** An `n` × `n` grid's quads, each by its first point's index */
  const grid = (n: number) => {
    const index: number[] = [];
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) index.push(...Array(6).fill(j * (n + 1) + i));
    return new Uint16Array(index);
  };
  const left = (index: ArrayLike<number>) => [...new Set(Array.from(index))];

  it('leaves out the quads under a hole', () => {
    // The right half's upper quarter of a 4 × 4 grid
    const cut = cutGround(grid(4), 4, [3, 5, 4], [[7, 10, 5]]);
    expect(cut.length).toBe(6 * 12);
    expect(left(cut)).not.toContain(2);
    expect(left(cut)).not.toContain(8);
    expect(left(cut)).toContain(0);
    expect(left(cut)).toContain(12);
  });

  it('leaves out a quad smaller holes cover together, not one they cover part of', () => {
    const quarters: Tile[] = [
      [0, 0, 1],
      [1, 0, 1],
      [0, 1, 1],
      [1, 1, 1],
    ];
    expect(cutGround(grid(1), 1, [0, 0, 0], quarters.slice(0, 3)).length).toBe(6);
    expect(cutGround(grid(1), 1, [0, 0, 0], quarters).length).toBe(0);
  });
});

describe('drawnGround', () => {
  const flat = (height: number) => new Float32Array(4).fill(height);

  it('reads the deepest tile drawn at a spot, part way from what it was', () => {
    const drawn = drawnGround(
      [
        { tile: [0, 0, 0] as Tile, n: 1, heights: flat(10) },
        {
          tile: [0, 0, 1] as Tile,
          n: 1,
          heights: flat(20),
          from: { heights: flat(0), progress: (now: number) => now },
        },
      ],
      0.25
    );
    expect(drawn.heightAt(0.75, 0.75)).toBe(10);
    expect(drawn.heightAt(0.25, 0.25)).toBe(5);
    expect(drawn.over([3, 3, 2])?.tile).toEqual([0, 0, 0]);
    expect(drawn.over([1, 1, 2])?.tile).toEqual([0, 0, 1]);
    // A tile spanning both
    expect([...drawn.heightsOn([0, 0, 0], 1, flat(0))]).toEqual([5, 10, 10, 10]);
  });

  it('leaves heights as they are where nothing was drawn', () => {
    expect([...drawnGround([], 0).heightsOn([0, 0, 0], 1, flat(7))]).toEqual([7, 7, 7, 7]);
  });
});
