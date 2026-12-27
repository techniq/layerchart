import { flushSync } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PaddingState } from './padding.svelte.js';

const room = (left: number, bottom = 0) => ({ top: 0, right: 0, bottom, left });

/** A `PaddingState` over `props`, which tests change in place */
function setup(props: Record<string, any>) {
  const state: Record<string, any> = $state({ axis: true, ...props });
  return { props: state, padding: new PaddingState(() => state) };
}

/** Lets a frame draw, after which the `'auto'` sides shrink only after a delay */
const paint = () => vi.advanceTimersToNextFrame();

describe('PaddingState', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('resolves a number to every side', () => {
    const { padding } = setup({ padding: 8 });
    expect(padding.current).toEqual({ top: 8, right: 8, bottom: 8, left: 8 });
    expect(padding.autoSides).toHaveLength(0);
  });

  it('fills the sides an object leaves out with 0', () => {
    const { padding } = setup({ padding: { left: 12 } });
    expect(padding.current).toEqual({ top: 0, right: 0, bottom: 0, left: 12 });
  });

  it("lists the sides set to 'auto' or a function as the auto sides", () => {
    expect(setup({ padding: 'auto' }).padding.autoSides).toEqual([
      'top',
      'right',
      'bottom',
      'left',
    ]);
    expect(
      setup({ padding: { left: 'auto', bottom: (auto: number) => auto } }).padding.autoSides
    ).toEqual(['bottom', 'left']);
  });

  it('sizes the auto sides to the most room reserved on each, and keeps the rest', () => {
    const { padding } = setup({ padding: { left: 'auto', top: 4 } });
    const y = Symbol('y');
    const y2 = Symbol('y2');
    padding.reserve(y, room(40));
    padding.reserve(y2, room(60));
    expect(padding.current).toEqual({ top: 4, right: 0, bottom: 0, left: 60 });
  });

  it("passes what 'auto' would be to a function side", () => {
    const { padding } = setup({ padding: { left: (auto: number) => auto + 5 } });
    padding.reserve(Symbol(), room(40));
    expect(padding.current.left).toBe(45);
  });

  it('grows at once, but shrinks only once a drawn frame has had a moment', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame'] });
    const { padding } = setup({ padding: { left: 'auto' } });
    const key = Symbol();
    padding.reserve(key, room(40));
    paint();

    padding.reserve(key, room(60));
    expect(padding.current.left).toBe(60);

    padding.reserve(key, room(30));
    expect(padding.current.left).toBe(60);
    vi.advanceTimersByTime(200);
    expect(padding.current.left).toBe(30);
  });

  it('shrinks at once before a frame has drawn', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame'] });
    const { padding } = setup({ padding: { left: 'auto' } });
    const key = Symbol();
    padding.reserve(key, room(60));
    padding.reserve(key, room(30));
    expect(padding.current.left).toBe(30);
  });

  it("keeps the larger room when shrinking makes what's laid out need it again", () => {
    // An axis whose last tick label pokes out of the plot with no padding, but drops (or moves
    // inside) once given room for it — neither fits what it lays out
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame'] });
    const { padding } = setup({ padding: { left: 'auto' } });
    const key = Symbol();
    let reserves = 0;
    const cleanup = $effect.root(() => {
      $effect.pre(() => {
        reserves++;
        padding.reserve(key, room(padding.current.left === 10 ? 0 : 10));
      });
    });
    try {
      // Before a frame has drawn, when shrinking applies at once (where it threw, #1062), and after
      for (const settle of [() => {}, paint, () => vi.advanceTimersByTime(200)]) {
        settle();
        flushSync();
        expect(padding.current.left).toBe(10);
      }
      expect(reserves).toBeLessThan(10);
    } finally {
      cleanup();
    }
  });

  it("falls back to the default padding once everything's released", () => {
    const { padding } = setup({ padding: { left: 'auto' } });
    const fallback = padding.current.left;
    const key = Symbol();
    padding.reserve(key, room(90));
    expect(padding.current.left).toBe(90);
    padding.release(key);
    expect(padding.current.left).toBe(fallback);
  });

  it('leaves the legend its room below the reserved bottom', () => {
    const { padding, props } = setup({ padding: { bottom: 'auto' } });
    padding.reserve(Symbol(), room(0, 20));
    const without = padding.current.bottom;
    props.legend = true;
    expect(padding.current.bottom).toBeGreaterThan(without);
  });
});
