import { describe, expect, it } from 'vitest';
import type { VectorTileData } from 'layerchart/utils/vectorTile';
import { drawVectorTile, vectorTileLines, type VectorTileStyle } from './vectorTileImage.js';

/** A tile of a road across its top half, and a square area in its middle */
const data: VectorTileData = {
  roads: {
    name: 'roads',
    extent: 100,
    features: [
      {
        layer: 'roads',
        type: 'LineString',
        properties: {},
        geometry: [[-10, 25, 50, 25, 110, 25]],
      },
    ],
  },
  areas: {
    name: 'areas',
    extent: 100,
    features: [
      {
        layer: 'areas',
        type: 'Polygon',
        properties: {},
        // (Not repeating its first point last)
        geometry: [[40, 40, 60, 40, 60, 60, 40, 60]],
      },
    ],
  },
};

const styleOf = (stroke: string | null, fill: string | null = null): VectorTileStyle => ({
  order: 0,
  layers: null,
  paint: (_, kind) => ({ fill: kind === 'fill' ? fill : null, stroke }),
  strokeWidth: 2,
  dash: null,
  fillOpacity: 1,
  strokeOpacity: 1,
});

/** Its segments as `[[u0, v0, u1, v1], ...]`, rounded */
const segmentsOf = (segments: Float32Array) =>
  Array.from({ length: segments.length / 4 }, (_, i) =>
    [...segments.slice(i * 4, i * 4 + 4)].map((v) => Math.round(v * 1000) / 1000)
  );

describe('vectorTileLines', () => {
  const whole = { u0: 0, v0: 0, size: 1 };

  it("draws lines' segments, cut at the tile's edge, and areas' rings closed", () => {
    const lines = vectorTileLines(data, styleOf('rgb(255 0 0 / 1)'), whole)!;
    expect(segmentsOf(lines.segments)).toEqual([
      [0, 0.25, 0.5, 0.25],
      [0.5, 0.25, 1, 0.25],
      [0.4, 0.4, 0.6, 0.4],
      [0.6, 0.4, 0.6, 0.6],
      [0.6, 0.6, 0.4, 0.6],
      [0.4, 0.6, 0.4, 0.4],
    ]);
  });

  it('draws as much of them as is in part of the tile, as shares of the part', () => {
    // Its top left quarter: the road along the middle, and the area's corner
    const lines = vectorTileLines(data, styleOf('rgb(255 0 0 / 1)'), {
      u0: 0,
      v0: 0,
      size: 0.5,
    })!;
    expect(segmentsOf(lines.segments)).toEqual([
      [0, 0.5, 1, 0.5],
      [0.8, 0.8, 1, 0.8],
      [0.8, 1, 0.8, 0.8],
    ]);
  });

  it("colors each segment's ends in its stroke, linear, with its alpha", () => {
    const lines = vectorTileLines(data, styleOf('rgb(255 128 0 / 0.5)'), whole)!;
    const [r, g, b] = lines.colors;
    expect(r).toBeCloseTo(1);
    // (sRGB 128 is about 0.22 linear)
    expect(g).toBeCloseTo(0.216, 2);
    expect(b).toBe(0);
    expect([...lines.alphas.slice(0, 2)]).toEqual([0.5, 0.5]);
  });

  it("ends lines as the style's `cap`: not where their segments join, or they're cut", () => {
    // Its start in the tile, its end past it
    const line = (geometry: number[]): VectorTileData => ({
      roads: {
        ...data.roads,
        features: [{ ...data.roads.features[0], geometry: [geometry] }],
      },
    });
    const road = line([10, 25, 50, 25, 110, 25]);
    const red = styleOf('rgb(255 0 0 / 1)');
    expect(vectorTileLines(road, red, whole)!.caps).toBeNull();
    const butt = vectorTileLines(road, { ...red, cap: 'butt' }, whole)!;
    expect([...butt.caps!]).toEqual([1, 0, 0, 0]);
    // One segment, both its ends
    const short = vectorTileLines(line([10, 25, 50, 25]), { ...red, cap: 'square' }, whole)!;
    expect([...short.caps!]).toEqual([2, 2]);
    // An area's outline has none
    const area = vectorTileLines({ areas: data.areas }, { ...red, cap: 'butt' }, whole)!;
    expect([...area.caps!].every((cap) => cap === 0)).toBe(true);
  });

  it("measures dashes from each line's own start, wherever the part starts", () => {
    const dashed = { ...styleOf('rgb(255 0 0 / 1)'), dash: [4, 2] };
    const road = { roads: data.roads };
    const distances = (part: typeof whole) => {
      const lines = vectorTileLines(road, dashed, part)!;
      return [...lines.distances!].map((d) => Math.round(d * part.size * 1000) / 1000);
    };
    // Starting a tenth of the tile before it
    expect(distances(whole)).toEqual([0.1, 0.6, 0.6, 1.1]);
    expect(distances({ u0: 0.5, v0: 0, size: 0.5 })).toEqual([0.6, 1.1]);
    expect(vectorTileLines(road, styleOf('rgb(255 0 0 / 1)'), whole)!.distances).toBeNull();
  });

  it('is null for a style without strokes', () => {
    expect(vectorTileLines(data, styleOf(null, 'rgb(0 0 255 / 1)'), whole)).toBeNull();
  });
});

describe('drawVectorTile', () => {
  /** The canvas pixel at shares across and down, as `[r, g, b, a]` */
  const pixel = (canvas: HTMLCanvasElement, u: number, v: number) => [
    ...canvas
      .getContext('2d')!
      .getImageData(Math.floor(u * canvas.width), Math.floor(v * canvas.height), 1, 1).data,
  ];

  it('draws only its areas without `strokes`, for its lines drawn as lines over it', () => {
    const look = { styles: [styleOf('rgb(255 0 0 / 1)', 'rgb(0 0 255 / 1)')], background: null };
    const stroked = drawVectorTile(data, look, { u0: 0, v0: 0, size: 1 }, 100, 1);
    expect(pixel(stroked, 0.3, 0.25)).toEqual([255, 0, 0, 255]);
    const filled = drawVectorTile(data, look, { u0: 0, v0: 0, size: 1 }, 100, 1, false);
    expect(pixel(filled, 0.3, 0.25)[3]).toBe(0);
    // Its area still filled, but not outlined
    expect(pixel(filled, 0.5, 0.5)).toEqual([0, 0, 255, 255]);
    expect(pixel(filled, 0.4, 0.5)).not.toEqual([255, 0, 0, 255]);
  });

  it("ends lines as each style's `cap`, rounded without one", () => {
    const road: VectorTileData = {
      roads: {
        ...data.roads,
        features: [{ ...data.roads.features[0], geometry: [[30, 25, 60, 25]] }],
      },
    };
    const wide = { ...styleOf('rgb(255 0 0 / 1)'), strokeWidth: 20 };
    const draw = (...styles: VectorTileStyle[]) =>
      drawVectorTile(road, { styles, background: null }, { u0: 0, v0: 0, size: 1 }, 100, 1);
    const past = (canvas: HTMLCanvasElement) => pixel(canvas, 0.65, 0.25)[3];
    expect(past(draw(wide))).toBe(255);
    expect(past(draw({ ...wide, cap: 'butt' }))).toBe(0);
    expect(past(draw({ ...wide, cap: 'butt', strokeGap: 4 }))).toBe(0);
    // Each its own, whichever's before it
    expect(past(draw({ ...wide, cap: 'butt' }, wide))).toBe(255);
  });

  it('draws lines with a gap onto the image either side of it, even without `strokes`', () => {
    const style = { ...styleOf('rgb(255 0 0 / 1)'), strokeGap: 6 };
    const look = { styles: [style], background: 'rgb(0 0 255)' };
    for (const strokes of [true, false]) {
      const canvas = drawVectorTile(data, look, { u0: 0, v0: 0, size: 1 }, 100, 1, strokes);
      // Its gap showing the background beneath, 2 pixels of line either side
      expect(pixel(canvas, 0.3, 0.25)).toEqual([0, 0, 255, 255]);
      expect(pixel(canvas, 0.3, 0.21)).toEqual([255, 0, 0, 255]);
      expect(pixel(canvas, 0.3, 0.29)).toEqual([255, 0, 0, 255]);
      expect(pixel(canvas, 0.3, 0.18)).toEqual([0, 0, 255, 255]);
    }
    // Not drawn as lines
    expect(vectorTileLines(data, style, { u0: 0, v0: 0, size: 1 })).toBeNull();
  });
});
