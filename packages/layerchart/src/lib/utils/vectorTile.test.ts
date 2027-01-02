import { describe, expect, it } from 'vitest';
import { decodeMvt, vectorTilePath, type VectorTileFeature } from './vectorTile.js';

// A small protobuf writer, to build tiles as the spec lays them out
const varint = (n: number) => {
  const out: number[] = [];
  while (n >= 0x80) {
    out.push((n % 128) | 0x80);
    n = Math.floor(n / 128);
  }
  out.push(n);
  return out;
};
const key = (field: number, wire: number) => varint((field << 3) | wire);
const message = (field: number, data: number[]) => [
  ...key(field, 2),
  ...varint(data.length),
  ...data,
];
const string = (field: number, s: string) => message(field, [...new TextEncoder().encode(s)]);
const uint = (field: number, n: number) => [...key(field, 0), ...varint(n)];
const packed = (field: number, values: number[]) => message(field, values.flatMap(varint));
const zigzag = (n: number) => (n << 1) ^ (n >> 31);
const command = (id: number, count: number) => (count << 3) | id;
const double = (field: number, n: number) => {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setFloat64(0, n, true);
  return [...key(field, 1), ...bytes];
};
const float = (field: number, n: number) => {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setFloat32(0, n, true);
  return [...key(field, 5), ...bytes];
};

function feature({
  id,
  type,
  tags = [],
  geometry,
}: {
  id?: number;
  type: number;
  tags?: number[];
  geometry: number[];
}) {
  return message(2, [
    ...(id == null ? [] : uint(1, id)),
    ...(tags.length ? packed(2, tags) : []),
    ...uint(3, type),
    ...packed(4, geometry),
    // A field the spec doesn't have, to be skipped
    ...uint(99, 7),
  ]);
}

/** A 10 × 10 square at `[10, 10]`, then a hole, as move / line / close commands */
const square = [
  command(1, 1),
  zigzag(10),
  zigzag(10),
  command(2, 3),
  zigzag(10),
  zigzag(0),
  zigzag(0),
  zigzag(10),
  zigzag(-10),
  zigzag(0),
  command(7, 1),
];

const tile = new Uint8Array([
  ...message(3, [
    ...uint(15, 2),
    ...string(1, 'water'),
    // Features before the keys and values they refer to
    ...feature({ id: 1, type: 3, tags: [0, 0, 1, 1], geometry: square }),
    ...feature({
      id: 2,
      type: 2,
      tags: [0, 2],
      // Two lines: [0,0]→[5,5], then [10,10]→[20,10]
      geometry: [
        command(1, 1),
        zigzag(0),
        zigzag(0),
        command(2, 1),
        zigzag(5),
        zigzag(5),
        command(1, 1),
        zigzag(5),
        zigzag(5),
        command(2, 1),
        zigzag(10),
        zigzag(0),
      ],
    }),
    ...feature({
      type: 1,
      tags: [2, 3, 3, 4, 4, 5],
      // A multi-point: one part
      geometry: [command(1, 2), zigzag(1), zigzag(2), zigzag(3), zigzag(-1)],
    }),
    ...string(3, 'class'),
    ...string(3, 'depth'),
    ...string(3, 'ratio'),
    ...string(3, 'rank'),
    ...string(3, 'deep'),
    ...message(4, string(1, 'lake')),
    ...message(4, double(3, 12.5)),
    ...message(4, string(1, 'river')),
    ...message(4, float(2, 0.5)),
    ...message(4, [...key(6, 0), ...varint(zigzag(-3))]),
    ...message(4, uint(7, 1)),
    ...uint(5, 512),
  ]),
  ...message(3, [...string(1, 'empty'), ...uint(15, 2)]),
]);

describe('decodeMvt', () => {
  const layers = decodeMvt(tile);

  it('reads layers by name, with their extent', () => {
    expect(Object.keys(layers)).toEqual(['water', 'empty']);
    expect(layers.water.extent).toBe(512);
    // The spec's default
    expect(layers.empty.extent).toBe(4096);
    expect(layers.empty.features).toEqual([]);
  });

  it('reads polygons, closing their rings', () => {
    expect(layers.water.features[0]).toEqual({
      id: 1,
      layer: 'water',
      type: 'Polygon',
      properties: { class: 'lake', depth: 12.5 },
      geometry: [[10, 10, 20, 10, 20, 20, 10, 20, 10, 10]],
    } satisfies VectorTileFeature);
  });

  it('reads lines, each move starting another', () => {
    const f = layers.water.features[1];
    expect(f.type).toBe('LineString');
    expect(f.properties).toEqual({ class: 'river' });
    expect(f.geometry).toEqual([
      [0, 0, 5, 5],
      [10, 10, 20, 10],
    ]);
  });

  it('reads multi-points as one part, and every value type', () => {
    const f = layers.water.features[2];
    expect(f.id).toBeUndefined();
    expect(f.type).toBe('Point');
    expect(f.geometry).toEqual([[1, 2, 4, 1]]);
    expect(f.properties).toEqual({ ratio: 0.5, rank: -3, deep: true });
  });
});

describe('vectorTilePath', () => {
  it('draws polygons closed and lines open, leaving out points', () => {
    const layers = decodeMvt(tile);
    expect(vectorTilePath(layers.water.features)).toBe(
      'M10,10L20,10L20,20L10,20Z' + 'M0,0L5,5M10,10L20,10'
    );
  });

  it('closes rings that don’t repeat their first point', () => {
    expect(
      vectorTilePath([
        { layer: 'a', type: 'Polygon', properties: {}, geometry: [[0, 0, 4, 0, 4, 4]] },
      ])
    ).toBe('M0,0L4,0L4,4Z');
  });
});
