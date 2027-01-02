import { describe, expect, it } from 'vitest';

import { expandBandBrushDomain } from './brush.js';

describe('expandBandBrushDomain', () => {
  const baseDomain = ['A', 'B', 'C', 'D', 'E'];

  it('should expand [first, last] to full category subarray', () => {
    expect(expandBandBrushDomain(['B', 'D'], baseDomain)).toEqual(['B', 'C', 'D']);
  });

  it('should return full domain for [first, last] matching full extent', () => {
    expect(expandBandBrushDomain(['A', 'E'], baseDomain)).toEqual(['A', 'B', 'C', 'D', 'E']);
  });

  it('should return single category when first equals last', () => {
    expect(expandBandBrushDomain(['C', 'C'], baseDomain)).toEqual(['C']);
  });

  it('should pass through numeric domains unchanged', () => {
    expect(expandBandBrushDomain([10, 50], [0, 100])).toEqual([10, 50]);
  });

  it('should pass through null domains unchanged', () => {
    expect(expandBandBrushDomain([null, null], baseDomain)).toEqual([null, null]);
  });

  it('should pass through Date domains unchanged', () => {
    const d1 = new Date('2024-01-01');
    const d2 = new Date('2024-06-01');
    expect(expandBandBrushDomain([d1, d2], [d1, d2])).toEqual([d1, d2]);
  });

  it('should return unchanged if category not found in domain', () => {
    expect(expandBandBrushDomain(['X', 'Y'], baseDomain)).toEqual(['X', 'Y']);
  });
});
