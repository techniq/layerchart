import { describe, expect, it } from 'vitest';
import { clearStringWidths, getStringWidth, getStringWidthAtAnySize } from './string.js';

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

  it('measures as the page does in other weights, slants and spaces', () => {
    // (Each in full, as the page measures in what's left of the one before otherwise)
    const plain = {
      fontWeight: '400',
      fontStyle: 'normal',
      fontVariant: 'normal',
      letterSpacing: 'normal',
      wordSpacing: '0px',
    };
    for (const more of [
      plain,
      { fontWeight: '700' },
      { fontStyle: 'italic' },
      { fontVariant: 'small-caps' },
    ]) {
      const style = font('100px', { ...plain, ...more });
      for (const text of ['West Grand Avenue', ' Le  Bourg ', 'São João — 東京', 'office fi']) {
        const ratio = getStringWidthAtAnySize(text, style)! / getStringWidth(text, style)!;
        expect(Math.abs(ratio - 1), `${text} ${JSON.stringify(more)}`).toBeLessThan(0.01);
      }
    }
  });

  it('measures again once its widths are forgotten', () => {
    const style = font('16px');
    const width = getStringWidthAtAnySize('Aime', style);
    clearStringWidths();
    expect(getStringWidthAtAnySize('Aime', style)).toBe(width);
  });

  it('measures without a size in pixels as `getStringWidth` does', () => {
    const style = font('1.5em');
    expect(getStringWidthAtAnySize('Aime', style)).toBe(getStringWidth('Aime', style));
  });
});
