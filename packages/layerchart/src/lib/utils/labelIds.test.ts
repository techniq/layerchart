import { describe, expect, it } from 'vitest';
import { LabelIds } from './labelIds.js';

const spot = (group: string, x: number, id: string, near = 1) => ({ group, x, y: 0, id, near });

describe('LabelIds', () => {
  it("keeps a label's id when another tile's copy of it is a little way off", () => {
    const ids = new LabelIds();
    expect(ids.match([spot('town', 10, 'a'), spot('city', 50, 'b')])).toEqual(['a', 'b']);
    // A deeper tile's copies: near where they were, by other keys
    expect(ids.match([spot('city', 50.5, 'b2'), spot('town', 10.4, 'a2')])).toEqual(['b', 'a']);
    // Too far off, or another text, to be the same
    expect(ids.match([spot('town', 12, 'a3'), spot('village', 50, 'c')])).toEqual(['a3', 'c']);
  });

  it('leaves out a copy near another of its text in the same pass (ex. from two tiles)', () => {
    const ids = new LabelIds();
    expect(
      ids.match([spot('town', 10, 'a'), spot('town', 10.2, 'a2'), spot('town', 30, 'b')])
    ).toEqual(['a', null, 'b']);
  });

  it('finds one kept since it went, coming back', () => {
    const ids = new LabelIds();
    ids.match([spot('town', 10, 'a')]);
    ids.match([]);
    ids.keep([spot('town', 10, 'a')]);
    expect(ids.match([spot('town', 10.5, 'a2')])).toEqual(['a']);
  });
});
