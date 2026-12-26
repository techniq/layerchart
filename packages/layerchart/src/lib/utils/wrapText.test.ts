import { describe, expect, it } from 'vitest';
import { wrapText } from './wrapText.js';

/** Ten pixels a letter */
const wrap = (text: string, width: number) => wrapText(text, width, (t) => t.length * 10);

describe('wrapText', () => {
  it('keeps text that fits on one line', () => {
    expect(wrap('Oakland', 100)).toEqual(['Oakland']);
  });

  it('breaks it into lines about as wide as one another', () => {
    expect(wrap('Samuel Merritt University Bookstore', 200)).toEqual([
      'Samuel Merritt',
      'University Bookstore',
    ]);
    // Not `'City Center Parking'` / `'Lot'`
    expect(wrap('City Center Parking Lot', 190)).toEqual(['City Center', 'Parking Lot']);
  });

  it("breaks at the text's own newlines, and keeps a long word whole", () => {
    expect(wrap('Tokyo\n東京', 100)).toEqual(['Tokyo', '東京']);
    expect(wrap('Llanfairpwllgwyngyll', 100)).toEqual(['Llanfairpwllgwyngyll']);
  });

  it('leaves an `&` or a dash on its own at the end of a line', () => {
    expect(wrap('14th Street & Broadway', 150)).toEqual(['14th Street &', 'Broadway']);
    expect(wrap('City Center - 12th Street', 150)).toEqual(['City Center -', '12th Street']);
  });

  it('breaks after a hyphen or slash, and between characters written without spaces', () => {
    expect(wrap('Hyde-Park/Kenwood', 100)).toEqual(['Hyde-Park/', 'Kenwood']);
    expect(wrap('東京都庁舎前広場', 40)).toEqual(['東京都庁', '舎前広場']);
  });
});
