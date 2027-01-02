import { flushSync } from 'svelte';
import { describe, expect, it } from 'vitest';
import { SceneState, type SceneLabel } from './scene.svelte.js';

const label = (key: string): SceneLabel => ({ key, text: key, x: 0, y: 0, z: 0 });

describe('SceneState.addLabels', () => {
  it("keeps a mark's labels in their place as its effect adds them anew", async () => {
    const scene = new SceneState();
    let a = $state([label('a1')]);
    let b = $state([label('b1')]);
    const cleanup = $effect.root(() => {
      $effect(() => scene.addLabels(a));
      $effect(() => scene.addLabels(b));
    });
    flushSync();
    const keys = () => scene.labelSets.map((set) => set.map((l) => l.key));
    expect(keys()).toEqual([['a1'], ['b1']]);

    // `a` changes: in its place, not after `b` (so the sets drawn aren't all made anew)
    a = [label('a2')];
    flushSync();
    await Promise.resolve();
    expect(keys()).toEqual([['a2'], ['b1']]);

    // Gone with its effect
    cleanup();
    await Promise.resolve();
    expect(keys()).toEqual([]);
  });
});

describe('SceneState.addLabels, reading them', () => {
  it('keeps up with labels read by a function, added once, until its cleanup runs', async () => {
    const scene = new SceneState();
    let a = $state([label('a1')]);
    let asked = 0;
    let added = 0;
    const cleanup = $effect.root(() => {
      $effect(() => {
        added++;
        return scene.addLabels(() => (asked++, a));
      });
    });
    flushSync();
    const keys = () => scene.labelSets.map((set) => set.map((l) => l.key));
    expect(keys()).toEqual([['a1']]);
    a = [label('a2')];
    flushSync();
    expect(keys()).toEqual([['a2']]);
    expect(added).toBe(1);

    // Gone with its effect, and not read again
    cleanup();
    const before = asked;
    await Promise.resolve();
    expect(keys()).toEqual([]);
    expect(asked).toBe(before);
  });
});

describe('SceneState.addGround', () => {
  it('asks a ground no more once its cleanup runs, before it leaves the list', async () => {
    const scene = new SceneState();
    let asked = 0;
    const remove = scene.addGround(() => (asked++, 10));
    expect(scene.groundAt(0, 0)).toBe(10);

    // Its mark gone: not read in the moment before it's taken off the list
    remove();
    expect(scene.groundAt(0, 0)).toBeNull();
    await Promise.resolve();
    expect(scene.groundAt(0, 0)).toBeNull();
    expect(asked).toBe(1);
  });
});
