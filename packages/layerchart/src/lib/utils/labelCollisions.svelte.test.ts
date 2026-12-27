import { flushSync } from 'svelte';
import { describe, expect, it } from 'vitest';
import { LabelCollisions, type LabelCandidate } from './labelCollisions.svelte.js';

const box = { x: 0, y: 0, width: 20, height: 10 };

/** The labels placed from these candidates, given in this order */
const placedOf = (candidates: LabelCandidate[]) => {
  const collisions = new LabelCollisions();
  collisions.add(() => candidates);
  return [...collisions.placed];
};

describe('LabelCollisions', () => {
  it('places the higher priority of two overlapping labels', () => {
    const low = { boxes: box, priority: 1, id: 'a' };
    const high = { boxes: { ...box, x: 5 }, priority: 2, id: 'b' };
    expect(placedOf([low, high])).toEqual([high]);
  });

  it('places the same of two tied labels whichever order they come in, by their `id`', () => {
    const first = { boxes: box, priority: 1, id: 'Ohio' };
    const second = { boxes: { ...box, x: 5 }, priority: 1, id: 'Pennsylvania' };
    expect(placedOf([first, second])).toEqual([first]);
    expect(placedOf([second, first])).toEqual([first]);
  });

  it('places ties without an `id` in the order given', () => {
    const first = { boxes: box, priority: 1 };
    const second = { boxes: { ...box, x: 5 }, priority: 1 };
    expect(placedOf([second, first])).toEqual([second]);
  });

  it('places groups by their `order`, whichever was added last', () => {
    const under = { boxes: box, priority: 2 };
    const over = { boxes: { ...box, x: 5 }, priority: 1 };
    const collisions = new LabelCollisions();
    collisions.add(
      () => [over],
      () => 0,
      () => 1
    );
    collisions.add(
      () => [under],
      () => 0,
      () => 0
    );
    expect([...collisions.placed]).toEqual([over]);
  });

  it('tells labels of the same `id` in different groups apart, drawing only the one placed', async () => {
    // Ex. two of a map style's layers naming the same place, one's text beside it, one's below
    const below = [{ boxes: { ...box, y: 5 }, priority: 0, id: 'poi|12th Street' }];
    let beside = $state.raw([{ boxes: box, priority: 0, id: 'poi|12th Street' }]);
    const collisions = new LabelCollisions({ fadeDuration: 100 });
    const cleanup = $effect.root(() => {
      collisions.add(() => below);
      collisions.add(() => beside);
    });
    flushSync();
    expect([...collisions.placed]).toEqual(beside);
    // Without the one on top, the other fades in
    beside = [];
    await expect.poll(() => [...collisions.placed]).toEqual(below);
    cleanup();
  });

  it('places a label another way where the first overlaps, keeping it while that fits', () => {
    const blocker = { boxes: box, priority: 2 };
    const right = { ...box, x: 10 };
    const left = { ...box, x: -40 };
    const label = { boxes: right, others: [{ boxes: [left] }], priority: 1, id: 'a' };
    let candidates = $state.raw<LabelCandidate[]>([blocker, label]);
    const collisions = new LabelCollisions({ fadeDuration: 0 });
    const cleanup = $effect.root(() => {
      collisions.add(() => candidates);
    });
    flushSync();
    expect(collisions.shown(label)).toEqual([[1, 1]]);
    // The first fits again: still on the other side, rather than jumping back
    candidates = [label];
    flushSync();
    expect(collisions.shown(label)).toEqual([[1, 1]]);
    // Overlapped there, back to the first
    candidates = [{ boxes: left, priority: 2 }, label];
    flushSync();
    expect(collisions.shown(label)).toEqual([[0, 1]]);
    cleanup();
  });

  it('places part of a label where the whole overlaps, and the whole again once it fits', () => {
    const icon = { x: 0, y: 0, width: 10, height: 10 };
    const text = { x: 12, y: 0, width: 40, height: 10 };
    const label = {
      boxes: [icon, text],
      others: [{ boxes: [icon], part: true }],
      priority: 1,
      id: 'a',
    };
    let candidates = $state.raw<LabelCandidate[]>([
      { boxes: { ...text, x: 30 }, priority: 2 },
      label,
    ]);
    const collisions = new LabelCollisions({ fadeDuration: 0 });
    const cleanup = $effect.root(() => {
      collisions.add(() => candidates);
    });
    flushSync();
    expect(collisions.shown(label)).toEqual([[1, 1]]);
    candidates = [label];
    flushSync();
    expect(collisions.shown(label)).toEqual([[0, 1]]);
    cleanup();
  });

  it('places a box that may `overlap` over others, still keeping later ones from it', () => {
    const first = { boxes: box, priority: 3 };
    const over = { boxes: { ...box, x: 5, overlap: true }, priority: 2 };
    const later = { boxes: { ...box, x: 22 }, priority: 1 };
    expect(placedOf([first, over, later])).toEqual([first, over]);
  });

  it("keeps a box's own `padding` around it", () => {
    const first = { boxes: box, priority: 2 };
    const second = { boxes: { ...box, x: 25 }, priority: 1 };
    expect(placedOf([first, second])).toHaveLength(2);
    expect(placedOf([first, { ...second, boxes: { ...second.boxes, padding: 10 } }])).toEqual([
      first,
    ]);
  });

  it('keeps those placed last time over ties, so a chain of overlapping ones stays put', () => {
    // a < b < c by id, each overlapping the next: a and c placed
    const at = (x: number, id: string) => ({ boxes: { ...box, x }, priority: 1, id });
    let candidates = $state.raw([at(0, 'a'), at(15, 'b'), at(30, 'c')]);
    const collisions = new LabelCollisions({ fadeDuration: 0 });
    const cleanup = $effect.root(() => {
      collisions.add(() => candidates);
    });
    flushSync();
    const ids = () => [...collisions.placed].map((c) => c.id);
    expect(ids()).toEqual(['a', 'c']);
    // Without `a` (ex. moved off the map), `b` would win over `c`: `c` is kept instead
    candidates = [at(15, 'b'), at(30, 'c')];
    flushSync();
    expect(ids()).toEqual(['c']);
    // A higher priority one still wins
    candidates = [{ ...at(15, 'b'), priority: 2 }, at(30, 'c')];
    flushSync();
    expect(ids()).toEqual(['b']);
    cleanup();
  });

  it('places them again only so often as they move, fading those changed in and out', async () => {
    const at = (x: number, id: string, priority = 1) => ({ boxes: { ...box, x }, priority, id });
    let candidates = $state.raw([at(0, 'a'), at(15, 'b')]);
    const collisions = new LabelCollisions({ fadeDuration: 100 });
    const cleanup = $effect.root(() => {
      collisions.add(() => candidates);
    });
    flushSync();
    const ids = () => [...collisions.placed].map((c) => c.id);
    // The first time, shown at once
    expect(ids()).toEqual(['a']);
    expect(collisions.opacity(candidates[0])).toBe(1);
    // `b` now first: still `a` (moved along) until it's placed again
    candidates = [at(5, 'a'), at(15, 'b', 2)];
    flushSync();
    expect(ids()).toEqual(['a']);
    await new Promise((resolve) => setTimeout(resolve, 150));
    flushSync();
    // Then `b` fading in, `a` out
    await expect.poll(ids).toEqual(['a', 'b']);
    const [a, b] = candidates;
    expect(collisions.opacity(b)).toBeLessThan(1);
    expect(collisions.opacity(a)).toBeGreaterThan(0);
    await expect.poll(ids).toEqual(['b']);
    expect(collisions.opacity(b)).toBe(1);
    cleanup();
  });

  it('places them again sooner once zoomed out', async () => {
    const at = (x: number, id: string, priority = 1) => ({ boxes: { ...box, x }, priority, id });
    let candidates = $state.raw([at(0, 'a'), at(15, 'b')]);
    let zoom = $state(10);
    // (Long enough not to be due on its own)
    const collisions = new LabelCollisions({ fadeDuration: 10_000, zoom: () => zoom });
    const cleanup = $effect.root(() => {
      collisions.add(() => candidates);
    });
    flushSync();
    const ids = () => [...collisions.placed].map((c) => c.id);
    expect(ids()).toEqual(['a']);
    // Zooming out a level: not yet, while it's zooming
    candidates = [at(5, 'a'), at(15, 'b', 2)];
    zoom = 9;
    flushSync();
    expect(ids()).toEqual(['a']);
    // Then 1.5 levels out, settled there: placed again at once (on the next frame), `b` fading in
    zoom = 8.5;
    flushSync();
    await expect.poll(ids, { timeout: 500 }).toEqual(['a', 'b']);
    cleanup();
  });

  it('keeps those shown while zooming in, and adds none zooming out, till the zoom stops', async () => {
    const at = (x: number, id: string, priority = 1) => ({ boxes: { ...box, x }, priority, id });
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    let candidates = $state.raw([at(0, 'a')]);
    let zoom = $state(10);
    const collisions = new LabelCollisions({ fadeDuration: 50, zoom: () => zoom });
    const cleanup = $effect.root(() => {
      collisions.add(() => candidates);
    });
    flushSync();
    const ids = () => [...collisions.placed].map((c) => c.id).sort();
    expect(ids()).toEqual(['a']);
    // Zooming in, `b` comes over `a`: `a` kept, though `b` is placed first otherwise
    candidates = [at(0, 'a'), at(5, 'b', 2)];
    zoom = 10.5;
    flushSync();
    await wait(80);
    expect(ids()).toEqual(['a']);
    // Once it stops, `b` placed and `a` left out
    await expect.poll(ids).toEqual(['b']);
    // Zooming out, `c` comes clear of `b`: not added till it stops
    candidates = [at(5, 'b', 2), at(40, 'c')];
    zoom = 10;
    flushSync();
    await wait(80);
    expect(ids()).toEqual(['b']);
    await expect.poll(ids).toEqual(['b', 'c']);
    cleanup();
  });

  it('fades out a label `leaving`, never placing it or keeping others from its spot', async () => {
    const at = (x: number, id: string, priority = 1) => ({ boxes: { ...box, x }, priority, id });
    let candidates = $state.raw<LabelCandidate[]>([at(0, 'a', 2), at(15, 'b')]);
    const collisions = new LabelCollisions({ fadeDuration: 100 });
    const cleanup = $effect.root(() => {
      collisions.add(() => candidates);
    });
    flushSync();
    const ids = () => [...collisions.placed].map((c) => c.id);
    expect(ids()).toEqual(['a']);
    // `a` gone from its tile, kept while it fades: drawn still, at first fully
    candidates = [{ ...at(0, 'a', 2), leaving: true }, at(15, 'b')];
    flushSync();
    expect(ids()).toEqual(['a']);
    expect(collisions.opacity(candidates[0])).toBe(1);
    // Then fading out, `b` placed in its spot, fading in
    await expect.poll(ids).toEqual(['a', 'b']);
    await expect.poll(() => collisions.opacity(candidates[0])).toBeLessThan(1);
    await expect.poll(ids).toEqual(['b']);
    cleanup();
  });
});
