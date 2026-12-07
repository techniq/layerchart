/**
 * Reading a MapLibre (or Mapbox) style's expressions and filters, for the subset of the style spec
 * `GeoTile`'s `style` draws: https://maplibre.org/maplibre-style-spec/expressions/
 */
import { interpolateHcl, interpolateLab, interpolateNumber, interpolateRgb } from 'd3-interpolate';
import type { VectorTileFeature } from './vectorTile.js';
import { resolveTemplate, type TileUrl } from './tile.svelte.js';

/** What an expression is read for: the map's zoom, and the feature (for data expressions) */
export type StyleContext = { zoom: number; feature?: VectorTileFeature };

/** Each feature's geometry type, read once (styles' filters ask it of every feature) */
const geometryTypes = new WeakMap<VectorTileFeature, ReturnType<typeof readGeometryType>>();

/** A feature's geometry type as a style reads it (`'MultiPolygon'` for more than one area, …) */
export function styleGeometryType(feature: VectorTileFeature) {
  let type = geometryTypes.get(feature);
  if (!type) geometryTypes.set(feature, (type = readGeometryType(feature)));
  return type;
}

function readGeometryType(feature: VectorTileFeature) {
  const parts = feature.geometry.length;
  if (feature.type === 'Point') {
    const points = feature.geometry.reduce((sum, part) => sum + part.length / 2, 0);
    return points > 1 ? 'MultiPoint' : 'Point';
  }
  if (feature.type === 'LineString') return parts > 1 ? 'MultiLineString' : 'LineString';
  // Outer rings wind one way, holes the other (by their signed area, the first ring's sign outer)
  let outer = 0;
  let sign = 0;
  for (const ring of feature.geometry) {
    let area = 0;
    for (let i = 0; i + 3 < ring.length; i += 2)
      area += ring[i] * ring[i + 3] - ring[i + 2] * ring[i + 1];
    if (!area) continue;
    sign ||= Math.sign(area);
    if (Math.sign(area) === sign) outer++;
  }
  return outer > 1 ? 'MultiPolygon' : 'Polygon';
}

const operators = new Set([
  'literal',
  'get',
  'has',
  'at',
  'in',
  'index-of',
  'length',
  '!',
  '==',
  '!=',
  '<',
  '<=',
  '>',
  '>=',
  'all',
  'any',
  'case',
  'match',
  'coalesce',
  'step',
  'interpolate',
  'interpolate-hcl',
  'interpolate-lab',
  'zoom',
  'geometry-type',
  'id',
  'properties',
  'concat',
  'upcase',
  'downcase',
  'to-string',
  'to-number',
  'to-boolean',
  'to-color',
  'typeof',
  'string',
  'number',
  'boolean',
  'format',
  'image',
  'number-format',
  'rgb',
  'rgba',
  '+',
  '-',
  '*',
  '/',
  '%',
  '^',
  'min',
  'max',
  'abs',
  'round',
  'floor',
  'ceil',
  'sqrt',
  'let',
  'var',
]);

/** Whether a style value is an expression (ex. `['get', 'name']`), rather than a value as is */
export function isStyleExpression(value: unknown): value is unknown[] {
  return Array.isArray(value) && typeof value[0] === 'string' && operators.has(value[0]);
}

function compare(op: string, a: unknown, b: unknown) {
  switch (op) {
    case '==':
      return a === b;
    case '!=':
      return a !== b;
    case '<':
      return (a as number) < (b as number);
    case '<=':
      return (a as number) <= (b as number);
    case '>':
      return (a as number) > (b as number);
    case '>=':
      return (a as number) >= (b as number);
  }
  return false;
}

/** `value` as a string, as `to-string` makes one */
function toString(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/** The interpolator between two stops' outputs: numbers, colors, or arrays of numbers */
function interpolator(kind: string, a: unknown, b: unknown): (t: number) => unknown {
  if (typeof a === 'number' && typeof b === 'number') return interpolateNumber(a, b);
  if (Array.isArray(a) && Array.isArray(b))
    return (t) => a.map((v, i) => (v as number) + ((b[i] as number) - (v as number)) * t);
  if (typeof a === 'string' && typeof b === 'string') {
    if (kind === 'interpolate-hcl') return interpolateHcl(a, b);
    if (kind === 'interpolate-lab') return interpolateLab(a, b);
    return interpolateRgb(a, b);
  }
  return (t) => (t < 1 ? a : b);
}

/** How far between two stops `input` is, by an interpolation type (`['linear']`, `['exponential', base]`, …) */
function progress(type: unknown[], input: number, lower: number, upper: number) {
  const span = upper - lower;
  if (!span) return 0;
  const t = (input - lower) / span;
  if (type[0] === 'exponential') {
    const base = Number(type[1]) || 1;
    return base === 1 ? t : (Math.pow(base, input - lower) - 1) / (Math.pow(base, span) - 1);
  }
  // (`cubic-bezier` read as linear)
  return t;
}

/** Bound by no `let` */
const noScope: Record<string, unknown> = Object.freeze({});

/** Each expression's arguments, split off once (expressions are read for every feature) */
const expressionArgs = new WeakMap<unknown[], unknown[]>();
function argsOf(expression: unknown[]) {
  let args = expressionArgs.get(expression);
  if (!args) expressionArgs.set(expression, (args = expression.slice(1)));
  return args;
}

/**
 * A style expression's value: for the map's zoom and (data expressions) a feature.  Values that
 * aren't expressions are returned as they are, and what isn't read (ex. `image`) as `null`.
 */
export function evaluateStyle(
  expression: unknown,
  context: StyleContext,
  scope: Record<string, unknown> = noScope
): unknown {
  if (!Array.isArray(expression)) return expression;
  if (!isStyleExpression(expression)) return expression;
  const op = expression[0];
  const args = argsOf(expression);
  const value = (i: number) => evaluateStyle(args[i], context, scope);
  const feature = context.feature;
  switch (op) {
    case 'literal':
      return args[0];
    case 'get': {
      if (args.length > 1) {
        const object = value(1) as Record<string, unknown> | null;
        return object?.[value(0) as string] ?? null;
      }
      return feature?.properties[value(0) as string] ?? null;
    }
    case 'has':
      return feature ? (value(0) as string) in feature.properties : false;
    case 'properties':
      return feature?.properties ?? {};
    case 'id':
      return feature?.id ?? null;
    case 'geometry-type':
      return feature ? styleGeometryType(feature) : null;
    case 'zoom':
      return context.zoom;
    case 'at':
      return (value(1) as unknown[] | null)?.[value(0) as number] ?? null;
    case 'length': {
      const v = value(0);
      return typeof v === 'string' || Array.isArray(v) ? v.length : 0;
    }
    case 'in': {
      const haystack = value(1);
      const needle = value(0);
      if (typeof haystack === 'string') return haystack.includes(toString(needle));
      return Array.isArray(haystack) ? haystack.includes(needle) : false;
    }
    case 'index-of': {
      const haystack = value(1);
      if (typeof haystack === 'string') return haystack.indexOf(toString(value(0)));
      return Array.isArray(haystack) ? haystack.indexOf(value(0)) : -1;
    }
    case '!':
      return !value(0);
    case '==':
    case '!=':
    case '<':
    case '<=':
    case '>':
    case '>=':
      return compare(op, value(0), value(1));
    case 'all':
      return args.every((_, i) => value(i));
    case 'any':
      return args.some((_, i) => value(i));
    case 'case': {
      for (let i = 0; i + 1 < args.length; i += 2) if (value(i)) return value(i + 1);
      return value(args.length - 1);
    }
    case 'match': {
      const input = value(0);
      for (let i = 1; i + 1 < args.length; i += 2) {
        const labels = args[i];
        const hit = Array.isArray(labels) ? labels.includes(input) : labels === input;
        if (hit) return value(i + 1);
      }
      return value(args.length - 1);
    }
    case 'coalesce': {
      for (let i = 0; i < args.length; i++) {
        const v = value(i);
        if (v != null) return v;
      }
      return null;
    }
    case 'step': {
      const input = Number(value(0));
      let result = value(1);
      for (let i = 2; i + 1 < args.length; i += 2) {
        if (input >= Number(args[i])) result = value(i + 1);
        else break;
      }
      return result;
    }
    case 'interpolate':
    case 'interpolate-hcl':
    case 'interpolate-lab': {
      const type = args[0] as unknown[];
      const input = Number(value(1));
      const stops: [number, number][] = [];
      for (let i = 2; i + 1 < args.length; i += 2) stops.push([Number(args[i]), i + 1]);
      if (!stops.length) return null;
      if (input <= stops[0][0]) return value(stops[0][1]);
      const last = stops[stops.length - 1];
      if (input >= last[0]) return value(last[1]);
      for (let k = 1; k < stops.length; k++) {
        const [upper, upperIndex] = stops[k];
        if (input > upper) continue;
        const [lower, lowerIndex] = stops[k - 1];
        const t = progress(type, input, lower, upper);
        return interpolator(op, value(lowerIndex), value(upperIndex))(t);
      }
      return value(last[1]);
    }
    case 'concat':
      return args.map((_, i) => toString(value(i))).join('');
    case 'format': {
      // Its text sections, without their formatting
      let text = '';
      for (const arg of args) {
        if (arg && typeof arg === 'object' && !Array.isArray(arg)) continue;
        text += toString(evaluateStyle(arg, context, scope));
      }
      return text;
    }
    case 'upcase':
      return toString(value(0)).toUpperCase();
    case 'downcase':
      return toString(value(0)).toLowerCase();
    case 'to-string':
      return toString(value(0));
    case 'to-number': {
      for (let i = 0; i < args.length; i++) {
        const n = Number(value(i));
        if (!Number.isNaN(n)) return n;
      }
      return 0;
    }
    case 'to-boolean': {
      const v = value(0);
      return !!v && v !== '';
    }
    case 'string':
    case 'number':
    case 'boolean':
    case 'to-color': {
      for (let i = 0; i < args.length; i++) {
        const v = value(i);
        if (v != null) return v;
      }
      return null;
    }
    case 'typeof': {
      const v = value(0);
      if (v == null) return 'null';
      if (Array.isArray(v)) return 'array';
      return typeof v === 'object' ? 'object' : typeof v;
    }
    case 'number-format':
      return toString(value(0));
    case 'image':
      return null;
    case 'rgb':
      return `rgb(${value(0)}, ${value(1)}, ${value(2)})`;
    case 'rgba':
      return `rgba(${value(0)}, ${value(1)}, ${value(2)}, ${value(3)})`;
    case '+':
      return args.reduce<number>((sum, _, i) => sum + Number(value(i)), 0);
    case '*':
      return args.reduce<number>((product, _, i) => product * Number(value(i)), 1);
    case '-':
      return args.length === 1 ? -Number(value(0)) : Number(value(0)) - Number(value(1));
    case '/':
      return Number(value(0)) / Number(value(1));
    case '%':
      return Number(value(0)) % Number(value(1));
    case '^':
      return Math.pow(Number(value(0)), Number(value(1)));
    case 'min':
      return Math.min(...args.map((_, i) => Number(value(i))));
    case 'max':
      return Math.max(...args.map((_, i) => Number(value(i))));
    case 'abs':
      return Math.abs(Number(value(0)));
    case 'round':
      return Math.round(Number(value(0)));
    case 'floor':
      return Math.floor(Number(value(0)));
    case 'ceil':
      return Math.ceil(Number(value(0)));
    case 'sqrt':
      return Math.sqrt(Number(value(0)));
    case 'let': {
      const inner = { ...scope };
      for (let i = 0; i + 1 < args.length - 1; i += 2)
        inner[args[i] as string] = evaluateStyle(args[i + 1], context, scope);
      return evaluateStyle(args[args.length - 1], context, inner);
    }
    case 'var':
      return scope[args[0] as string] ?? null;
  }
  return null;
}

/**
 * A style property's value: an expression, a legacy function (`{ stops, base, property }`), or a
 * value as is
 */
export function styleValue(value: unknown, context: StyleContext): unknown {
  if (value && typeof value === 'object' && !Array.isArray(value) && 'stops' in value) {
    const {
      stops,
      base = 1,
      property,
      type,
    } = value as {
      stops: [unknown, unknown][];
      base?: number;
      property?: string;
      type?: string;
    };
    const input = property ? context.feature?.properties[property] : context.zoom;
    if (type === 'categorical' || (property && typeof input !== 'number')) {
      return stops.find(([stop]) => stop === input)?.[1] ?? null;
    }
    const n = Number(input);
    // Zoom-and-property stops (`{ zoom, value }`) read by zoom
    const stopOf = (stop: unknown) =>
      typeof stop === 'object' && stop ? Number((stop as { zoom: number }).zoom) : Number(stop);
    if (n <= stopOf(stops[0][0])) return stops[0][1];
    for (let k = 1; k < stops.length; k++) {
      const upper = stopOf(stops[k][0]);
      if (n > upper) continue;
      const lower = stopOf(stops[k - 1][0]);
      if (type === 'interval') return stops[k - 1][1];
      const t = progress(['exponential', base], n, lower, upper);
      return interpolator('interpolate', stops[k - 1][1], stops[k][1])(t);
    }
    return stops[stops.length - 1][1];
  }
  return evaluateStyle(value, context);
}

/** A legacy filter's key's value: `$type` (geometry type), `$id`, or a property */
function legacyValue(feature: VectorTileFeature, key: string) {
  if (key === '$type') {
    const type = styleGeometryType(feature);
    return type.startsWith('Multi') ? type.slice(5) : type;
  }
  if (key === '$id') return feature.id ?? null;
  return feature.properties[key] ?? null;
}

/** Whether each filter (or part of one) is the legacy kind, read once */
const legacyFilters = new WeakMap<unknown[], boolean>();

/** Whether a filter is the legacy kind (ex. `['==', 'class', 'motorway']`) */
function isLegacyFilter(filter: unknown[]): boolean {
  let legacy = legacyFilters.get(filter);
  if (legacy == null) legacyFilters.set(filter, (legacy = readLegacyFilter(filter)));
  return legacy;
}

function readLegacyFilter(filter: unknown[]): boolean {
  const [op, a, b] = filter;
  switch (op) {
    case 'has':
    case '!has':
    case '!in':
    case 'none':
      return op !== 'has' || typeof a === 'string';
    case 'in':
      return typeof a === 'string' && (filter.length > 3 || !Array.isArray(b));
    case '==':
    case '!=':
    case '<':
    case '<=':
    case '>':
    case '>=':
      return typeof a === 'string' && !Array.isArray(b);
    case 'all':
    case 'any':
      return filter.slice(1).some((f) => Array.isArray(f) && isLegacyFilter(f));
  }
  return false;
}

/** A legacy filter's test of a feature */
function legacyFilter(filter: unknown[], feature: VectorTileFeature, zoom: number): boolean {
  const [op, key, ...values] = filter as [string, string, ...unknown[]];
  switch (op) {
    case 'has':
      return legacyValue(feature, key) != null;
    case '!has':
      return legacyValue(feature, key) == null;
    case 'in':
      return values.includes(legacyValue(feature, key));
    case '!in':
      return !values.includes(legacyValue(feature, key));
    case 'all':
      return filter.slice(1).every((f) => styleFilterTest(f, feature, zoom));
    case 'any':
      return filter.slice(1).some((f) => styleFilterTest(f, feature, zoom));
    case 'none':
      return !filter.slice(1).some((f) => styleFilterTest(f, feature, zoom));
  }
  return compare(op, legacyValue(feature, key), values[0]);
}

/** Whether a style layer's `filter` (an expression, or the legacy kind) keeps a feature */
function styleFilterTest(filter: unknown, feature: VectorTileFeature, zoom: number): boolean {
  if (!Array.isArray(filter)) return filter !== false;
  if (isLegacyFilter(filter)) return legacyFilter(filter, feature, zoom);
  return !!evaluateStyle(filter, { zoom, feature });
}

/** A style layer's `filter` as a test of a feature (at a zoom), all kept without one */
export function styleFilter(
  filter: unknown
): (feature: VectorTileFeature, zoom?: number) => boolean {
  if (filter == null) return () => true;
  return (feature, zoom = 0) => styleFilterTest(filter, feature, zoom);
}

/** A `text-field`: an expression, or a string with `{property}` tokens */
export function styleText(field: unknown, context: StyleContext): string {
  const value = styleValue(field, context);
  if (value == null) return '';
  if (typeof value !== 'string') return toString(value);
  return value.replace(/\{([^}]+)\}/g, (_, key: string) =>
    toString(context.feature?.properties[key] ?? '')
  );
}

/** Whether a style property is the same for every feature (reading only the zoom, if anything) */
export function isZoomOnly(value: unknown): boolean {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return !('property' in value);
  }
  if (!Array.isArray(value)) return true;
  if (!isStyleExpression(value)) return true;
  const [op] = value;
  if (op === 'get' || op === 'has' || op === 'properties' || op === 'id' || op === 'geometry-type')
    return false;
  if (op === 'literal') return true;
  return value.slice(1).every(isZoomOnly);
}

/** A MapLibre style's source, as `GeoTile` reads it */
export type MapStyleSource = {
  type: string;
  /** A TileJSON URL */
  url?: string;
  tiles?: string[];
  maxzoom?: number;
  [key: string]: unknown;
};

/** A MapLibre style's layer, as `GeoTile` reads it */
export type MapStyleLayer = {
  id: string;
  type: string;
  source?: string;
  'source-layer'?: string;
  filter?: unknown;
  minzoom?: number;
  maxzoom?: number;
  layout?: Record<string, unknown>;
  paint?: Record<string, unknown>;
};

/** A MapLibre (or Mapbox) style document: https://maplibre.org/maplibre-style-spec/ */
export type MapStyle = {
  version?: number;
  name?: string;
  sources: Record<string, MapStyleSource>;
  layers: MapStyleLayer[];
  [key: string]: unknown;
};

/** The vector source most of a style's layers draw from (`GeoTile` draws one), and its id */
export function styleVectorSource(style: MapStyle): (MapStyleSource & { id: string }) | null {
  const counts = new Map<string, number>();
  for (const layer of style.layers) {
    if (layer.source && style.sources[layer.source]?.type === 'vector')
      counts.set(layer.source, (counts.get(layer.source) ?? 0) + 1);
  }
  let best: string | null = null;
  for (const [id, count] of counts) if (best == null || count > counts.get(best)!) best = id;
  return best ? { ...style.sources[best], id: best } : null;
}

/** Whether a layer draws at a zoom: shown, and within its `minzoom` / `maxzoom` */
function drawnAt(layer: MapStyleLayer, zoom: number) {
  if (layer.layout?.visibility === 'none') return false;
  if (layer.minzoom != null && zoom < layer.minzoom) return false;
  if (layer.maxzoom != null && zoom >= layer.maxzoom) return false;
  return true;
}

/** A color at an opacity (both as a style gives them), as one CSS color */
function withOpacity(color: unknown, opacity: unknown): string | undefined {
  if (color == null || typeof color !== 'string') return undefined;
  const o = opacity == null ? 1 : Number(opacity);
  return o >= 1 ? color : `color-mix(in srgb, ${color} ${Math.max(0, o) * 100}%, transparent)`;
}

/** The style's `background` layer's color at a zoom, if it has one drawn */
export function styleBackground(style: MapStyle, zoom: number): string | undefined {
  const layer = style.layers.find((l) => l.type === 'background' && drawnAt(l, zoom));
  if (!layer) return undefined;
  const context = { zoom };
  return withOpacity(
    styleValue(layer.paint?.['background-color'] ?? '#000', context),
    styleValue(layer.paint?.['background-opacity'], context)
  );
}

type Feature = VectorTileFeature;

/** A style layer's props, as `GeoTile` draws it */
export type StyledLayer =
  | {
      id: string;
      /** Whether it draws at the zoom (those that don't are kept, in their place, drawing nothing) */
      drawn: boolean;
      /** Its areas (`fill`) or lines (`line`), drawn as a `GeoTileLayer` */
      kind: 'fill' | 'line';
      props: {
        layer?: string;
        filter: (feature: Feature) => boolean;
        fill?: string | ((feature: Feature) => string | undefined);
        stroke?: string | ((feature: Feature) => string | undefined);
        strokeWidth?: number;
        strokeDasharray?: string;
        fillOpacity?: number;
        strokeOpacity?: number;
      };
    }
  | {
      id: string;
      /** Whether it draws at the zoom (those that don't are kept, in their place, drawing nothing) */
      drawn: boolean;
      /** Its names, drawn as a `GeoTileLabels` */
      kind: 'labels';
      props: {
        layer?: string;
        filter: (feature: Feature) => boolean;
        value: (feature: Feature) => string;
        priority: (feature: Feature) => number;
        fill?: string | ((feature: Feature) => string | undefined);
        stroke?: string | ((feature: Feature) => string | undefined);
        strokeWidth?: number;
        fontSize?: number;
        opacity?: number;
      };
    }
  | {
      id: string;
      /** Whether it draws at the zoom (those that don't are kept, in their place, drawing nothing) */
      drawn: boolean;
      /** Its areas stood up (`fill-extrusion`): in a `WebGL` scene, else seen from above */
      kind: 'extrusion';
      props: {
        layer?: string;
        filter: (feature: Feature) => boolean;
        fill?: string | ((feature: Feature) => string | undefined);
        z: (feature: Feature) => number;
        opacity?: number;
      };
    };

/**
 * Each style layer's functions of a feature, made once (so what's built from them is kept as
 * the zoom changes), or once a whole zoom level for a filter reading the zoom
 */
const made = new WeakMap<MapStyleLayer, Map<string, unknown>>();
function once<T>(layer: MapStyleLayer, key: string, make: () => T): T {
  let cache = made.get(layer);
  if (!cache) made.set(layer, (cache = new Map()));
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key) as T;
}

/**
 * A function of a feature made from style values: once, or once a whole zoom level when they read
 * the zoom (given the level to read them at)
 */
function byLevel<T>(
  layer: MapStyleLayer,
  key: string,
  values: unknown[],
  zoom: number,
  make: (level: number) => T
): T {
  const level = Math.floor(zoom);
  return values.some(readsZoom)
    ? once(layer, `${key}@${level}`, () => make(level))
    : once(layer, key, () => make(level));
}

/** Whether a style value reads the zoom */
function readsZoom(value: unknown): boolean {
  if (Array.isArray(value)) return value[0] === 'zoom' || value.some(readsZoom);
  // A legacy function (by zoom, or a property: taken as reading it either way)
  return value != null && typeof value === 'object' && 'stops' in value;
}

/** A paint property: its value at the zoom, or for one reading features, a function of them */
function paint(layer: MapStyleLayer, name: string, zoom: number, fallback?: unknown): unknown {
  const value = layer.paint?.[name] ?? layer.layout?.[name];
  if (value == null) return fallback;
  if (isZoomOnly(value)) return styleValue(value, { zoom }) ?? fallback;
  // (A function per whole zoom level, so it's made again only as the zoom crosses one)
  const level = Math.floor(zoom);
  return once(
    layer,
    `${name}@${level}`,
    () => (feature: Feature) => styleValue(value, { zoom: level, feature }) ?? fallback
  );
}

/** A color paint property as a `GeoTileLayer` / `GeoTileLabels` color prop */
function color(layer: MapStyleLayer, name: string, zoom: number, fallback?: string) {
  const value = paint(layer, name, zoom, fallback);
  if (typeof value === 'function') return value as (feature: Feature) => string | undefined;
  return typeof value === 'string' ? value : undefined;
}

/** A number paint property at the zoom (a feature's, read without one, as its default) */
function number(layer: MapStyleLayer, name: string, zoom: number, fallback: number) {
  const value = paint(layer, name, zoom, fallback);
  const n = typeof value === 'function' ? fallback : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** Its filter, with the geometry the layer draws, as a test of a feature */
function filterOf(layer: MapStyleLayer, zoom: number, types: Feature['type'][]) {
  const level = readsZoom(layer.filter) ? Math.floor(zoom) : 0;
  return once(layer, `filter@${level}@${types}`, () => {
    const test = styleFilter(layer.filter);
    return (feature: Feature) => types.includes(feature.type) && test(feature, level);
  });
}

/**
 * The layers of a style drawn from `source`, as `GeoTile` draws them at a zoom: areas, lines,
 * and names in order (and areas stood up, as a `WebGL` scene can), those off at the zoom kept in
 * their place as not `drawn`.  What isn't drawn: icons, patterns, raster and hillshade layers, and
 * line casings' gaps.
 */
export function styleLayers(style: MapStyle, source: string, zoom: number): StyledLayer[] {
  const layers: StyledLayer[] = [];
  for (const layer of style.layers) {
    if (layer.source !== source || layer.layout?.visibility === 'none') continue;
    const drawn = drawnAt(layer, zoom);
    const sourceLayer = layer['source-layer'];
    if (layer.type === 'fill') {
      if (layer.paint?.['fill-pattern'] != null && layer.paint?.['fill-color'] == null) continue;
      const outline = color(layer, 'fill-outline-color', zoom);
      layers.push({
        id: layer.id,
        drawn,
        kind: 'fill',
        props: {
          layer: sourceLayer,
          filter: filterOf(layer, zoom, ['Polygon']),
          fill: color(layer, 'fill-color', zoom, '#000'),
          stroke: outline ?? 'none',
          strokeWidth: outline ? 1 : undefined,
          fillOpacity: number(layer, 'fill-opacity', zoom, 1),
          strokeOpacity: number(layer, 'fill-opacity', zoom, 1),
        },
      });
    } else if (layer.type === 'line') {
      if (layer.paint?.['line-pattern'] != null) continue;
      const width = number(layer, 'line-width', zoom, 1);
      const dashes = paint(layer, 'line-dasharray', zoom);
      layers.push({
        id: layer.id,
        drawn,
        kind: 'line',
        props: {
          layer: sourceLayer,
          filter: filterOf(layer, zoom, ['LineString', 'Polygon']),
          fill: 'none',
          stroke: color(layer, 'line-color', zoom, '#000'),
          strokeWidth: width,
          // In line widths
          strokeDasharray: Array.isArray(dashes)
            ? dashes.map((d) => Number(d) * Math.max(width, 1)).join(' ')
            : undefined,
          strokeOpacity: number(layer, 'line-opacity', zoom, 1),
        },
      });
    } else if (layer.type === 'symbol') {
      const field = layer.layout?.['text-field'];
      if (field == null) continue;
      const placement = styleValue(layer.layout?.['symbol-placement'] ?? 'point', { zoom });
      const onLines = placement === 'line' || placement === 'line-center';
      const transform = layer.layout?.['text-transform'];
      const sortKey = layer.layout?.['symbol-sort-key'];
      const halo = number(layer, 'text-halo-width', zoom, 0);
      layers.push({
        id: layer.id,
        drawn,
        kind: 'labels',
        props: {
          layer: sourceLayer,
          filter: filterOf(layer, zoom, onLines ? ['LineString'] : ['Point']),
          value: byLevel(
            layer,
            'value',
            [field, transform],
            zoom,
            (level) => (feature: Feature) => {
              const text = styleText(field, { zoom: level, feature });
              const how = styleValue(transform, { zoom: level, feature });
              return how === 'uppercase'
                ? text.toUpperCase()
                : how === 'lowercase'
                  ? text.toLowerCase()
                  : text;
            }
          ),
          // A lower sort key first, else as the tiles list them
          priority: byLevel(layer, 'priority', [sortKey], zoom, (level) =>
            sortKey == null
              ? () => 0
              : (feature: Feature) => -Number(styleValue(sortKey, { zoom: level, feature }) ?? 0)
          ),
          fill: color(layer, 'text-color', zoom, '#000'),
          stroke: halo > 0 ? color(layer, 'text-halo-color', zoom, 'rgba(0, 0, 0, 0)') : 'none',
          // Its halo's width outside the letters, as half the stroke drawn under them
          strokeWidth: halo * 2,
          fontSize: number(layer, 'text-size', zoom, 16),
          opacity: number(layer, 'text-opacity', zoom, 1),
        },
      });
    } else if (layer.type === 'fill-extrusion') {
      const height = layer.paint?.['fill-extrusion-height'];
      layers.push({
        id: layer.id,
        drawn,
        kind: 'extrusion',
        props: {
          layer: sourceLayer,
          filter: filterOf(layer, zoom, ['Polygon']),
          fill: color(layer, 'fill-extrusion-color', zoom, '#000'),
          z: byLevel(
            layer,
            'z',
            [height],
            zoom,
            (level) => (feature: Feature) =>
              Number(styleValue(height, { zoom: level, feature }) ?? 0)
          ),
          opacity: number(layer, 'fill-extrusion-opacity', zoom, 1),
        },
      });
    }
  }
  return layers;
}

/** Style documents by URL, fetched once across the page */
const styleCache = new Map<string, Promise<MapStyle>>();

/** A style ready to draw: it, the vector source drawn, and that source's tiles */
export type LoadedMapStyle = {
  style: MapStyle;
  /** The vector source drawn (the one most of its layers draw from) */
  source: string;
  /** Its tiles: a template, or a TileJSON URL describing them */
  url: TileUrl;
  /** The deepest zoom the source states, if any */
  maxZoom?: number;
};

/**
 * A style (or its URL, fetched once) with its vector source's tiles, resolved against where the
 * style is.  Mapbox-hosted ones (`mapbox://`) aren't read: they need Mapbox's own access.
 */
export async function loadMapStyle(style: string | MapStyle): Promise<LoadedMapStyle> {
  const styleUrl = typeof style === 'string' ? style : globalThis.location?.href;
  let doc: MapStyle;
  if (typeof style === 'string') {
    let promise = styleCache.get(style);
    if (!promise) {
      promise = fetch(style).then((response) => {
        if (!response.ok) throw new Error(`Unable to load map style ${style} (${response.status})`);
        return response.json();
      });
      // Tried again by the next to ask, rather than failing for good
      promise.catch(() => styleCache.delete(style));
      styleCache.set(style, promise);
    }
    doc = await promise;
  } else {
    doc = style;
  }

  const source = styleVectorSource(doc);
  if (!source) throw new Error('Map style has no vector source to draw');
  const resolve = (url: string) => {
    if (url.startsWith('mapbox://')) {
      throw new Error(`Map style source ${url} needs Mapbox's access: give GeoTile its \`url\``);
    }
    return styleUrl ? resolveTemplate(url, styleUrl) : url;
  };
  let url: TileUrl;
  if (source.tiles?.[0]) {
    const template = resolve(source.tiles[0]);
    url = source.scheme === 'tms' ? template.replace('{y}', '{-y}') : template;
  } else if (source.url) {
    url = resolve(source.url);
  } else {
    throw new Error(`Map style source ${source.id} has no \`url\` or \`tiles\``);
  }
  return { style: doc, source: source.id, url, maxZoom: source.maxzoom };
}
