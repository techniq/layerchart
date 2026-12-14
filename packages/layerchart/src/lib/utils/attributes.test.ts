import { describe, expect, it } from 'vitest';

import { elementAttributes, isAttribute } from './attributes.js';

describe('isAttribute', () => {
  it('keeps hyphenated, event handler and listed attribute names', () => {
    for (const name of [
      'data-testid',
      'aria-label',
      'stroke-width',
      'onclick',
      'onpointermove',
      'id',
      'class',
      'style',
      'title',
      'tabindex',
      'fill',
      'transform',
      'viewBox',
      'clipPathUnits',
    ]) {
      expect(isAttribute(name), name).toBe(true);
    }
  });

  it('drops component options', () => {
    for (const name of [
      'data',
      'x',
      'y',
      'yDomain',
      'padding',
      'series',
      'layer',
      'debug',
      'value',
      'textAnchor',
      'strokeWidth',
      'corners',
      'onResize',
      'onTooltipClick',
    ]) {
      expect(isAttribute(name), name).toBe(false);
    }
  });
});

describe('elementAttributes', () => {
  it('keeps attributes and symbol keys, drops options', () => {
    const attachment = Symbol('attachment');
    const onclick = () => {};
    const attachFn = () => {};
    const result = elementAttributes({
      data: [{ x: 1 }],
      x: 'x',
      id: 'chart',
      'data-testid': 'chart',
      onclick,
      [attachment]: attachFn,
    });

    expect(result).toEqual({
      id: 'chart',
      'data-testid': 'chart',
      onclick,
      [attachment]: attachFn,
    });
  });
});
