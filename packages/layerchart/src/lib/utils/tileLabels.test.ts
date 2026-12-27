import { describe, expect, it } from 'vitest';
import { tileLabelGroup, tileLabelKey, tileLabelPieces, type TileLabelLine } from './tileLabels.js';

const sizeOf = () => ({ width: 40, height: 10 });

function line(points: number[], text = 'Main Street', icon: TileLabelLine['icon'] = null) {
  const feature = { type: 'LineString', layer: 'roads', properties: {}, geometry: [points] };
  return { name: 'roads', text, icon, points, feature } as unknown as TileLabelLine;
}

describe('tileLabelPieces', () => {
  it('should label each of the lines starting at the same point', () => {
    const pieces = tileLabelPieces(
      [line([0.5, 0.5, 0.9, 0.5]), line([0.5, 0.5, 0.5, 0.9])],
      sizeOf,
      { spacing: 250, tileSize: 1024 }
    );
    expect(pieces.map(({ anchors }) => anchors)).toEqual([[0.5], [0.5]]);
  });

  it('should leave out those of a name nearer than half the spacing to another', () => {
    const near = [line([0.1, 0.5, 0.9, 0.5]), line([0.1, 0.51, 0.9, 0.51])];
    const options = { spacing: 250, tileSize: 512 };
    expect(tileLabelPieces(near, sizeOf, options)).toHaveLength(1);
    const other = [near[0], { ...near[1], text: 'Side Street' }];
    expect(tileLabelPieces(other, sizeOf, options)).toHaveLength(2);
  });

  it('should label only the part of a line in the square drawn', () => {
    const [piece] = tileLabelPieces([line([0, 0.25, 1, 0.25])], sizeOf, {
      spacing: 250,
      tileSize: 1024,
      square: [0.5, 0, 0.5],
    });
    expect(piece.piece).toEqual([0.5, 0.25, 1, 0.25]);
  });
});

describe('tileLabelKey', () => {
  it('should tell places a few pixels apart from one another, zoomed in', () => {
    const pixel = 1 / (512 * 2 ** 18);
    const at = (x: number) => tileLabelKey('poi|Parking', x, 0.4);
    expect(at(0.16)).not.toBe(at(0.16 + 3 * pixel));
    expect(at(0.16)).toBe(at(0.16));
  });

  it('should tell icons without text by their image, and lines from points', () => {
    const icon = (href: string) => ({ href, width: 10, height: 10 });
    expect(tileLabelGroup('poi', '', icon('a.png'))).not.toBe(
      tileLabelGroup('poi', '', icon('b.png'))
    );
    expect(tileLabelGroup('road', 'A1', null, true)).not.toBe(tileLabelGroup('road', 'A1', null));
  });
});
