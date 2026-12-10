import { describe, expect, it } from 'vitest';
import { getStringWidth, getStringWidthAtAnySize } from './string.js';

const font = (fontSize: string, more: Partial<CSSStyleDeclaration> = {}) =>
  ({ fontFamily: 'sans-serif', fontSize, ...more }) as CSSStyleDeclaration;

describe('getStringWidthAtAnySize', () => {
  it('measures as wide as text is at its size', () => {
    for (const size of ['11px', '13.7px', '16.834px', '24px']) {
      const width = getStringWidthAtAnySize('Saint-Jean-de-Maurienne', font(size))!;
      const actual = getStringWidth('Saint-Jean-de-Maurienne', font(size))!;
      expect(Math.abs(width / actual - 1)).toBeLessThan(0.005);
    }
  });

  it('adds spacing in pixels at the size asked, rather than scaling it', () => {
    const style = font('15px', { letterSpacing: '2px', wordSpacing: '3px' });
    const width = getStringWidthAtAnySize('Le Bourg', style)!;
    const actual = getStringWidth('Le Bourg', style)!;
    expect(Math.abs(width - actual)).toBeLessThan(1);
  });

  it('measures without a size in pixels as `getStringWidth` does', () => {
    const style = font('1.5em');
    expect(getStringWidthAtAnySize('Aime', style)).toBe(getStringWidth('Aime', style));
  });
});
