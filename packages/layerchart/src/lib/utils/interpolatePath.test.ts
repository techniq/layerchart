import { describe, expect, it } from 'vitest';
import { randomLcg } from 'd3-random';
import {
  arc,
  area,
  curveBasis,
  curveBumpX,
  curveCatmullRom,
  curveLinear,
  curveLinearClosed,
  curveMonotoneX,
  curveNatural,
  curveStep,
  line,
} from 'd3-shape';

import { interpolatePath } from './interpolatePath.js';

const curves = [
  curveBasis,
  curveBumpX,
  curveCatmullRom,
  curveLinear,
  curveLinearClosed,
  curveMonotoneX,
  curveNatural,
  curveStep,
];

/** A random line, area or arc, some empty, short, closed or broken by gaps */
function randomPath(random: () => number) {
  const points = Array.from({ length: Math.floor(random() * 30) }, (_, i): [number, number] => [
    i * 7 + random(),
    random() * 300,
  ]);
  const curve = curves[Math.floor(random() * curves.length)];
  const kind = random();
  if (kind < 0.3) return line().curve(curve)(points);
  if (kind < 0.55) return line().curve(curve).defined(() => random() > 0.05)(points); // prettier-ignore
  if (kind < 0.8) return area().curve(curve === curveLinearClosed ? curveLinear : curve).y0(300)(points); // prettier-ignore
  if (kind < 0.95) {
    return arc()({ innerRadius: random() * 50, outerRadius: 100, startAngle: 0, endAngle: random() * 6 }); // prettier-ignore
  }
  return null;
}

describe('interpolatePath', () => {
  // As `d3-interpolate-path` draws them
  it.each<[string, string | null, string, number, string]>([
    ['the same commands', 'M0,0L10,10', 'M0,10L20,30', 0.5, 'M0,5L15,20'],
    [
      'fewer points',
      'M0,0L8,8L16,0L24,8',
      'M0,0L24,24',
      0.5,
      'M0,0L8,8L16,7.999999999999999L24,16',
    ],
    [
      'a split curve',
      'M0,0C0,8,8,8,8,0',
      'M0,0C0,4,4,4,4,0C4,8,8,8,8,0',
      0.5,
      'M0,0C0,4,3,5,4,3C5,7,8,6,8,0',
    ],
    ['a line to a curve', 'M0,0L8,8', 'M0,0C0,8,8,8,8,0', 0.5, 'M0,0C4,8,8,8,8,4'],
    ['a closed area', 'M0,0L8,0L8,8L0,8Z', 'M0,4L8,4L8,8L0,8Z', 0.5, 'M0,2L8,2L8,8L0,8Z'],
    ['a path no longer closed', 'M0,0L8,0L8,8Z', 'M0,0L8,0L8,8', 0.5, 'M0,0L8,0L8,8'],
    ['steps', 'M0,0H8V8', 'M0,0H16V4', 0.5, 'M0,0H12V6'],
    [
      'arc flags, kept whole',
      'M0,0A10,10,0,0,1,8,8',
      'M0,0A10,10,0,1,1,16,0',
      0.25,
      'M0,0A10,10,0,0,1,10,6',
    ],
    ['a new gap', 'M0,0L8,8L16,0', 'M0,0L8,0M16,8', 0.5, 'M0,0L8,4L16,4'],
    ['a lone point', 'M4,4Z', 'M0,0L8,0L8,8', 0.5, 'M2,2L6,2L6,6'],
    ['growing out of nothing', null, 'M4,4L8,8', 0.5, 'M4,4L6,6'],
    ['shrinking to nothing', 'M4,4L8,8', '', 0.5, 'M4,4L6,6'],
  ])('interpolates %s', (_, from, to, t, expected) => {
    expect(interpolatePath(from, to)(t)).toBe(expected);
  });

  it('ends on the path itself', () => {
    expect(interpolatePath('M0,0L8,8L16,0', 'M0,0L16,16')(1)).toBe('M0,0L16,16');
    expect(interpolatePath('M0,0L8,8', null)(1)).toBe('');
    expect(interpolatePath(null, null)(0.5)).toBe('');
  });

  it('grows added points out of the line', () => {
    expect(interpolatePath('M0,0L10,10', 'M0,0L10,20L20,0')(0.5)).toBe('M0,0L7.5,12.5L15,5');
  });

  it('draws a curve closing in on a gap', () => {
    const from = 'M0,0C1,1,2,2,3,3C4,4,5,5,6,6';
    const to = 'M0,0C1,1,2,2,3,3M8,8';
    expect(interpolatePath(from, to)(0.5)).toBe('M0,0C1,1,2,2,3,3C6,6,6.5,6.5,7,7');
  });

  it('never draws an invalid path', () => {
    const random = randomLcg(2);
    for (let i = 0; i < 2000; i++) {
      const path = interpolatePath(randomPath(random), randomPath(random))(0.4);
      expect(path).not.toMatch(/NaN|undefined/);
    }
  });
});
