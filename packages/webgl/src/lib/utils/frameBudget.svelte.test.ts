import { describe, expect, it } from 'vitest';
import { nextTurn, TurnDropped } from './frameBudget.js';

/** Keep the page busy */
const work = (ms: number) => {
  const until = performance.now() + ms;
  while (performance.now() < until);
};

describe('nextTurn', () => {
  it('leaves a frame between long pieces of work, one waited for after another', async () => {
    let frames = 0;
    let frame = requestAnimationFrame(function count() {
      frames++;
      frame = requestAnimationFrame(count);
    });
    const at: number[] = [];
    for (let i = 0; i < 4; i++) {
      await nextTurn();
      at.push(frames);
      work(30);
    }
    cancelAnimationFrame(frame);
    expect(new Set(at).size).toBe(4);
  });

  it('fits short pieces in one frame, `later` ones last, and drops those no longer wanted', async () => {
    const order: string[] = [];
    const turn = (name: string, ...args: Parameters<typeof nextTurn>) =>
      nextTurn(...args).then(() => order.push(name));
    const dropped = nextTurn(() => false);
    await Promise.all([
      turn('later', undefined, { later: true }),
      turn('a'),
      turn('b'),
      expect(dropped).rejects.toBeInstanceOf(TurnDropped),
    ]);
    expect(order).toEqual(['a', 'b', 'later']);
  });
});
