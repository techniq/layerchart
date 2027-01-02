import { describe, expect, it } from 'vitest';
import {
  evaluateStyle,
  isZoomOnly,
  styleBackground,
  styleFilter,
  styleGeometryType,
  styleLayers,
  styleText,
  styleValue,
  styleVectorSource,
  type MapStyle,
} from './mapStyle.js';
import type { VectorTileFeature } from './vectorTile.js';

const road = (properties: VectorTileFeature['properties'], parts = 1): VectorTileFeature => ({
  layer: 'transportation',
  type: 'LineString',
  properties,
  geometry: Array.from({ length: parts }, () => [0, 0, 10, 10]),
});

const square = (x: number, clockwise = true) =>
  clockwise
    ? [x, 0, x + 10, 0, x + 10, 10, x, 10, x, 0]
    : [x, 0, x, 10, x + 10, 10, x + 10, 0, x, 0];

describe('evaluateStyle', () => {
  const motorway = road({ class: 'motorway', name: 'I-80', layer: 1 });

  it('reads properties, and compares them', () => {
    const context = { zoom: 10, feature: motorway };
    expect(evaluateStyle(['get', 'class'], context)).toBe('motorway');
    expect(evaluateStyle(['==', ['get', 'class'], 'motorway'], context)).toBe(true);
    expect(evaluateStyle(['has', 'brunnel'], context)).toBe(false);
    expect(evaluateStyle(['!', ['has', 'brunnel']], context)).toBe(true);
    expect(
      evaluateStyle(['in', ['get', 'class'], ['literal', ['primary', 'motorway']]], context)
    ).toBe(true);
  });

  it('matches, with lists of labels and a fallback', () => {
    const expression = [
      'match',
      ['get', 'class'],
      ['motorway', 'trunk'],
      '#f00',
      'minor',
      '#0f0',
      '#000',
    ];
    expect(evaluateStyle(expression, { zoom: 0, feature: motorway })).toBe('#f00');
    expect(evaluateStyle(expression, { zoom: 0, feature: road({ class: 'minor' }) })).toBe('#0f0');
    expect(evaluateStyle(expression, { zoom: 0, feature: road({ class: 'path' }) })).toBe('#000');
  });

  it('interpolates by zoom: numbers, exponentially, and colors', () => {
    const width = ['interpolate', ['exponential', 2], ['zoom'], 10, 1, 12, 5];
    expect(evaluateStyle(width, { zoom: 9 })).toBe(1);
    expect(evaluateStyle(width, { zoom: 11 })).toBeCloseTo(1 + 4 * (1 / 3));
    expect(evaluateStyle(width, { zoom: 14 })).toBe(5);
    const color = ['interpolate', ['linear'], ['zoom'], 0, 'rgb(0, 0, 0)', 10, 'rgb(100, 200, 0)'];
    expect(evaluateStyle(color, { zoom: 5 })).toBe('rgb(50, 100, 0)');
  });

  it('steps by zoom', () => {
    const size = ['step', ['zoom'], 10, 8, 12, 14, 14];
    expect(evaluateStyle(size, { zoom: 5 })).toBe(10);
    expect(evaluateStyle(size, { zoom: 8 })).toBe(12);
    expect(evaluateStyle(size, { zoom: 15 })).toBe(14);
  });

  it('reads text: coalesce, concat, case', () => {
    const feature = road({ name: 'Main', 'name:latin': null, ref: 12 });
    const context = { zoom: 0, feature };
    expect(evaluateStyle(['coalesce', ['get', 'name:latin'], ['get', 'name']], context)).toBe(
      'Main'
    );
    expect(
      evaluateStyle(['concat', ['get', 'name'], ' ', ['to-string', ['get', 'ref']]], context)
    ).toBe('Main 12');
    expect(evaluateStyle(['case', ['has', 'ref'], 'ref', 'none'], context)).toBe('ref');
  });

  it('reads geometry types, multi ones too', () => {
    expect(evaluateStyle(['geometry-type'], { zoom: 0, feature: road({}) })).toBe('LineString');
    expect(evaluateStyle(['geometry-type'], { zoom: 0, feature: road({}, 2) })).toBe(
      'MultiLineString'
    );
    const area = (geometry: number[][]): VectorTileFeature => ({
      layer: 'water',
      type: 'Polygon',
      properties: {},
      geometry,
    });
    // A hole (wound the other way) doesn't make it more than one area
    expect(styleGeometryType(area([square(0), square(2, false)]))).toBe('Polygon');
    expect(styleGeometryType(area([square(0), square(20)]))).toBe('MultiPolygon');
  });
});

describe('styleFilter', () => {
  it('reads legacy filters', () => {
    const filter = styleFilter([
      'all',
      ['==', '$type', 'LineString'],
      ['in', 'class', 'motorway', 'trunk'],
      ['!has', 'brunnel'],
    ]);
    expect(filter(road({ class: 'motorway' }))).toBe(true);
    expect(filter(road({ class: 'motorway' }, 2))).toBe(true);
    expect(filter(road({ class: 'minor' }))).toBe(false);
    expect(filter(road({ class: 'trunk', brunnel: 'bridge' }))).toBe(false);
  });

  it('reads expression filters, by zoom too', () => {
    const filter = styleFilter([
      'all',
      ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false],
      ['>=', ['zoom'], 12],
    ]);
    expect(filter(road({}), 13)).toBe(true);
    expect(filter(road({}), 11)).toBe(false);
  });

  it('keeps everything without one', () => {
    expect(styleFilter(undefined)(road({}))).toBe(true);
  });
});

describe('styleValue', () => {
  it('reads legacy zoom functions', () => {
    const width = {
      base: 1.2,
      stops: [
        [10, 1],
        [20, 10],
      ],
    };
    expect(styleValue(width, { zoom: 5 })).toBe(1);
    expect(styleValue(width, { zoom: 25 })).toBe(10);
    const middle = styleValue(width, { zoom: 15 }) as number;
    expect(middle).toBeGreaterThan(1);
    expect(middle).toBeLessThan(5.5);
  });

  it('reads legacy property functions', () => {
    const color = {
      property: 'class',
      type: 'categorical',
      stops: [
        ['motorway', 'red'],
        ['minor', 'gray'],
      ],
    };
    expect(styleValue(color, { zoom: 0, feature: road({ class: 'minor' }) })).toBe('gray');
  });
});

describe('styleText', () => {
  it('fills `{property}` tokens', () => {
    const feature = road({ name: 'Main', ref: 'A1' });
    expect(styleText('{name} ({ref})', { zoom: 0, feature })).toBe('Main (A1)');
    expect(styleText(['get', 'name'], { zoom: 0, feature })).toBe('Main');
  });
});

describe('isZoomOnly', () => {
  it('tells whether a value reads features', () => {
    expect(isZoomOnly(3)).toBe(true);
    expect(isZoomOnly(['interpolate', ['linear'], ['zoom'], 0, 1, 10, 2])).toBe(true);
    expect(isZoomOnly(['match', ['get', 'class'], 'a', 1, 2])).toBe(false);
    expect(isZoomOnly({ stops: [[0, 1]] })).toBe(true);
    expect(isZoomOnly({ property: 'x', stops: [[0, 1]] })).toBe(false);
  });
});

describe('styleLayers', () => {
  const style: MapStyle = {
    version: 8,
    sources: {
      land: { type: 'vector', url: 'https://example.com/tiles.json' },
      relief: { type: 'raster-dem', url: 'https://example.com/dem.json' },
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#eee' } },
      {
        id: 'water',
        type: 'fill',
        source: 'land',
        'source-layer': 'water',
        paint: { 'fill-color': 'blue', 'fill-opacity': 0.5 },
      },
      { id: 'hills', type: 'hillshade', source: 'relief' },
      {
        id: 'roads',
        type: 'line',
        source: 'land',
        'source-layer': 'transportation',
        filter: ['==', ['get', 'class'], 'motorway'],
        paint: {
          'line-color': ['match', ['get', 'class'], 'motorway', 'red', 'gray'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1, 20, 11],
          'line-dasharray': [2, 1],
        },
      },
      {
        id: 'paths',
        type: 'line',
        source: 'land',
        'source-layer': 'transportation',
        minzoom: 14,
        layout: { 'line-cap': 'round' },
        paint: { 'line-gap-width': 4 },
      },
      {
        id: 'names',
        type: 'symbol',
        source: 'land',
        'source-layer': 'transportation_name',
        layout: {
          'text-field': '{name}',
          'symbol-placement': 'line',
          'text-transform': 'uppercase',
          'text-size': 12,
          'symbol-sort-key': ['get', 'rank'],
        },
        paint: { 'text-halo-width': 1.5, 'text-halo-color': 'white' },
      },
      {
        id: 'icons',
        type: 'symbol',
        source: 'land',
        'source-layer': 'poi',
        layout: { 'icon-image': 'shop' },
      },
      { id: 'hidden', type: 'fill', source: 'land', layout: { visibility: 'none' } },
    ],
  };

  it("picks the vector source most layers draw, and the background's color", () => {
    expect(styleVectorSource(style)?.id).toBe('land');
    expect(styleBackground(style, 5)).toBe('#eee');
  });

  it('maps fills, lines and names to props, in order', () => {
    const layers = styleLayers(style, 'land', 15);
    expect(layers.map((l) => [l.id, l.kind])).toEqual([
      ['water', 'fill'],
      ['roads', 'line'],
      ['paths', 'line'],
      ['names', 'labels'],
      ['icons', 'labels'],
    ]);
    const [water, roads, paths, names] = layers;
    if (water.kind !== 'fill' || roads.kind !== 'line' || paths.kind !== 'line') throw new Error();
    // Its lines either side of a gap (ex. a tunnel's outline)
    expect(paths.props).toMatchObject({
      strokeWidth: 1,
      strokeGapWidth: 4,
      strokeLinecap: 'round',
    });
    expect(roads.props.strokeGapWidth).toBeUndefined();
    // Flat ends, a style's default
    expect(roads.props.strokeLinecap).toBe('butt');
    expect(water.props).toMatchObject({ layer: 'water', fill: 'blue', fillOpacity: 0.5 });
    expect(water.props.stroke).toBe('none');

    // A width of 6 at zoom 15, dashes in widths
    expect(roads.props).toMatchObject({ strokeWidth: 6, strokeDasharray: '12 6' });
    const stroke = roads.props.stroke as (f: VectorTileFeature) => string;
    expect(stroke(road({ class: 'motorway' }))).toBe('red');
    expect(roads.props.filter(road({ class: 'motorway' }))).toBe(true);
    expect(roads.props.filter(road({ class: 'minor' }))).toBe(false);

    if (names.kind !== 'labels') throw new Error();
    const name = road({ name: 'Main', rank: 3 });
    expect(names.props.value(name)).toBe('MAIN');
    expect(names.props.priority(name)).toBe(-3);
    expect(names.props).toMatchObject({ fontSize: 12, stroke: 'white', strokeWidth: 3 });
    expect(names.props.filter(name)).toBe(true);
    expect(names.props.filter({ ...name, type: 'Point' })).toBe(false);
  });

  it('keeps dashes where they are along the map as it zooms within a level', () => {
    const dashes = (zoom: number) => {
      const roads = styleLayers(style, 'land', zoom)[1];
      if (roads.kind !== 'line') throw new Error();
      return roads.props.strokeDasharray!.split(' ').map(Number);
    };
    // In widths at the level (6 at zoom 15), as much longer as the map is larger since
    for (const zoom of [15, 15.5, 15.99]) {
      const [dash, gap] = dashes(zoom);
      expect(dash / 2 ** (zoom - 15)).toBeCloseTo(12);
      expect(gap / 2 ** (zoom - 15)).toBeCloseTo(6);
    }
    // Then by its width at the next (7)
    expect(dashes(16)).toEqual([14, 7]);
  });

  it('keeps layers off at the zoom in their place, not drawn', () => {
    const layers = styleLayers(style, 'land', 10);
    expect(layers.map((l) => l.id)).toEqual(['water', 'roads', 'paths', 'names', 'icons']);
    expect(layers.find((l) => l.id === 'paths')?.drawn).toBe(false);
    expect(layers.find((l) => l.id === 'roads')?.drawn).toBe(true);
  });

  it('keeps the functions it makes as the zoom changes', () => {
    const [a, b] = [15.2, 15.7].map((zoom) => styleLayers(style, 'land', zoom)[1]);
    if (a.kind !== 'line' || b.kind !== 'line') throw new Error();
    expect(a.props.filter).toBe(b.props.filter);
    expect(a.props.stroke).toBe(b.props.stroke);
  });
});

describe('styleLayers icons and text placement', () => {
  const style: MapStyle = {
    version: 8,
    sources: { land: { type: 'vector', tiles: ['https://tiles.test/{z}/{x}/{y}.pbf'] } },
    layers: [
      {
        id: 'stops',
        type: 'symbol',
        source: 'land',
        'source-layer': 'poi',
        layout: {
          'text-field': '{name}',
          'text-size': 10,
          'text-anchor': 'left',
          'text-offset': [0.9, 0],
          'icon-image': '{class}_11',
          'icon-size': 2,
          'icon-anchor': 'bottom',
        },
        paint: { 'icon-color': 'red', 'icon-opacity': 0.5 },
      },
    ],
  };
  const stop: VectorTileFeature = {
    layer: 'poi',
    type: 'Point',
    properties: { name: 'Main St', class: 'bus' },
    geometry: [[0, 0]],
  };
  const asked: unknown[][] = [];
  const sprite = {
    id: 'test',
    icon: (name: string, size = 1, color?: string) => {
      asked.push([name, size, color]);
      return name === 'bus_11' ? { href: 'data:bus', width: 10 * size, height: 12 * size } : null;
    },
  };

  it("names the side of the point its text is on (the style's anchor's other), in text sizes", () => {
    const [stops] = styleLayers(style, 'land', 15);
    if (stops.kind !== 'labels') throw new Error();
    expect(stops.props).toMatchObject({ placement: 'right', dx: 9, dy: 0 });
    // No icons till the sprite's loaded
    expect(stops.props.icon).toBeUndefined();
  });

  it('draws icons from the sprite: named, sized, tinted, anchored and see-through as it says', () => {
    const [stops] = styleLayers(style, 'land', 15, sprite);
    if (stops.kind !== 'labels') throw new Error();
    expect(stops.props.icon?.(stop)).toEqual({
      href: 'data:bus',
      width: 20,
      height: 24,
      // Its bottom at the point
      dx: 0,
      dy: -12,
      opacity: 0.5,
      // Its text kept off it, though its offset may not
      clear: true,
    });
    expect(asked.at(-1)).toEqual(['bus_11', 2, 'red']);
    expect(stops.props.icon?.({ ...stop, properties: { class: 'tram' } })).toBeNull();
  });

  it("reads its font's weight and slant, letter spacing, and widths in text sizes", () => {
    const [stops] = styleLayers(
      {
        ...style,
        layers: [
          {
            ...style.layers[0],
            layout: {
              'text-field': '{name}',
              'text-size': 10,
              'text-font': ['Noto Sans SemiBold Italic'],
              'text-letter-spacing': 0.2,
              'text-max-width': 6,
              'symbol-spacing': 100,
            },
          },
        ],
      },
      'land',
      15
    );
    if (stops.kind !== 'labels') throw new Error();
    expect(stops.props).toMatchObject({
      style: 'font-weight: 600; font-style: italic; letter-spacing: 0.2em',
      width: 60,
      spacing: 100,
    });
  });

  it('aligns its lines as its `text-justify` says, else on the side at its point', () => {
    const anchorOf = (justify?: unknown) => {
      const layout = { ...style.layers[0].layout, 'text-justify': justify };
      const layers = [{ ...style.layers[0], layout }];
      const [stops] = styleLayers({ ...style, layers }, 'land', 15);
      return stops.kind === 'labels' ? stops.props.textAnchor : null;
    };
    expect(anchorOf('left')).toBe('start');
    expect(anchorOf('center')).toBe('middle');
    expect(anchorOf('right')).toBe('end');
    expect(anchorOf(['step', ['zoom'], 'left', 8, 'center'])).toBe('middle');
    expect(anchorOf('auto')).toBeUndefined();
    expect(anchorOf()).toBeUndefined();
  });

  it('reads the sides its text may be on, and how it may overlap', () => {
    const layersAt = (zoom: number) =>
      styleLayers(
        {
          ...style,
          layers: [
            {
              ...style.layers[0],
              layout: {
                'text-field': '{name}',
                'text-size': 10,
                'text-variable-anchor': ['top', 'left'],
                'text-radial-offset': 0.5,
                'text-optional': true,
                'icon-overlap': 'always',
                'icon-padding': [4],
              },
            },
          ],
        },
        'land',
        zoom
      );
    const [a] = layersAt(15);
    if (a.kind !== 'labels') throw new Error();
    expect(a.props).toMatchObject({
      placement: ['bottom', 'right'],
      dx: 5,
      dy: 5,
      occlude: {
        text: { optional: true, overlap: false, padding: 2 },
        icon: { optional: false, overlap: true, padding: 4 },
      },
    });
  });

  it('labels icons without text', () => {
    const [icons] = styleLayers(
      {
        ...style,
        layers: [{ ...style.layers[0], layout: { 'icon-image': 'bus_11' } }],
      },
      'land',
      15,
      sprite
    );
    if (icons.kind !== 'labels') throw new Error();
    expect(icons.props.value(stop)).toBe('');
    expect(icons.props.icon?.(stop)?.href).toBe('data:bus');
  });
});
