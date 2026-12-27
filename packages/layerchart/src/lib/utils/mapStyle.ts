/**
 * Reading a MapLibre (or Mapbox) style's expressions and filters, for the subset of the style spec
 * `GeoTile`'s `style` draws: https://maplibre.org/maplibre-style-spec/expressions/
 */
import { interpolateHcl, interpolateLab, interpolateNumber, interpolateRgb } from 'd3-interpolate';
import type { Placement } from '$lib/components/types.js';
import type { LabelPartOcclusion, PointLabelIcon } from './pointLabel.js';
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

/** An expression made into a function of the zoom and feature (and what `let` binds) */
type Compiled = (context: StyleContext, scope: Record<string, unknown>) => unknown;

/**
 * Each expression as a function, made once: expressions are read for every feature of every
 * tile, so read once into functions rather than at each
 */
const compiledExpressions = new WeakMap<unknown[], Compiled>();

function compile(expression: unknown): Compiled {
  if (!isStyleExpression(expression)) return () => expression;
  let compiled = compiledExpressions.get(expression);
  if (!compiled) compiledExpressions.set(expression, (compiled = build(expression)));
  return compiled;
}

/** Numbers' function: `f` of each argument read as a number */
function numeric(args: Compiled[], f: (...n: number[]) => number): Compiled {
  if (args.length === 1) {
    const [a] = args;
    return (c, s) => f(Number(a(c, s)));
  }
  const [a, b] = args;
  return (c, s) => f(Number(a(c, s)), Number(b(c, s)));
}

/** The first of `args` not `null` (or `undefined`) */
function firstOf(args: Compiled[]): Compiled {
  return (c, s) => {
    for (const arg of args) {
      const v = arg(c, s);
      if (v != null) return v;
    }
    return null;
  };
}

function build(expression: unknown[]): Compiled {
  const op = expression[0] as string;
  const raw = expression.slice(1);
  const arg = (i: number) => compile(raw[i]);
  const args = () => raw.map(compile);
  switch (op) {
    case 'literal': {
      const value = raw[0];
      return () => value;
    }
    case 'get': {
      const key = arg(0);
      if (raw.length > 1) {
        const object = arg(1);
        return (c, s) =>
          (object(c, s) as Record<string, unknown> | null)?.[key(c, s) as string] ?? null;
      }
      if (typeof raw[0] === 'string') {
        const name = raw[0];
        return (c) => c.feature?.properties[name] ?? null;
      }
      return (c, s) => c.feature?.properties[key(c, s) as string] ?? null;
    }
    case 'has': {
      const key = arg(0);
      return (c, s) => (c.feature ? (key(c, s) as string) in c.feature.properties : false);
    }
    case 'properties':
      return (c) => c.feature?.properties ?? {};
    case 'id':
      return (c) => c.feature?.id ?? null;
    case 'geometry-type':
      return (c) => (c.feature ? styleGeometryType(c.feature) : null);
    case 'zoom':
      return (c) => c.zoom;
    case 'at': {
      const [index, array] = [arg(0), arg(1)];
      return (c, s) => (array(c, s) as unknown[] | null)?.[index(c, s) as number] ?? null;
    }
    case 'length': {
      const a = arg(0);
      return (c, s) => {
        const v = a(c, s);
        return typeof v === 'string' || Array.isArray(v) ? v.length : 0;
      };
    }
    case 'in': {
      const [needle, haystack] = [arg(0), arg(1)];
      return (c, s) => {
        const h = haystack(c, s);
        const n = needle(c, s);
        if (typeof h === 'string') return h.includes(toString(n));
        return Array.isArray(h) ? h.includes(n) : false;
      };
    }
    case 'index-of': {
      const [needle, haystack] = [arg(0), arg(1)];
      return (c, s) => {
        const h = haystack(c, s);
        if (typeof h === 'string') return h.indexOf(toString(needle(c, s)));
        return Array.isArray(h) ? h.indexOf(needle(c, s)) : -1;
      };
    }
    case '!': {
      const a = arg(0);
      return (c, s) => !a(c, s);
    }
    case '==':
    case '!=':
    case '<':
    case '<=':
    case '>':
    case '>=': {
      const [a, b] = [arg(0), arg(1)];
      // (A constant compared against, as a filter's mostly are, read once)
      if (!isStyleExpression(raw[1])) {
        const value = raw[1];
        if (op === '==') return (c, s) => a(c, s) === value;
        if (op === '!=') return (c, s) => a(c, s) !== value;
        return (c, s) => compare(op, a(c, s), value);
      }
      return (c, s) => compare(op, a(c, s), b(c, s));
    }
    case 'all': {
      const all = args();
      return (c, s) => {
        for (const a of all) if (!a(c, s)) return false;
        return true;
      };
    }
    case 'any': {
      const any = args();
      return (c, s) => {
        for (const a of any) if (a(c, s)) return true;
        return false;
      };
    }
    case 'case': {
      const all = args();
      const fallback = all[all.length - 1];
      return (c, s) => {
        for (let i = 0; i + 1 < all.length; i += 2) if (all[i](c, s)) return all[i + 1](c, s);
        return fallback(c, s);
      };
    }
    case 'match': {
      const input = arg(0);
      // Each label's output (the first given it)
      const outputs = new Map<unknown, Compiled>();
      for (let i = 1; i + 1 < raw.length; i += 2) {
        const output = arg(i + 1);
        for (const label of Array.isArray(raw[i]) ? (raw[i] as unknown[]) : [raw[i]]) {
          if (!outputs.has(label)) outputs.set(label, output);
        }
      }
      const fallback = arg(raw.length - 1);
      return (c, s) => (outputs.get(input(c, s)) ?? fallback)(c, s);
    }
    case 'coalesce':
    case 'string':
    case 'number':
    case 'boolean':
    case 'to-color':
      return firstOf(args());
    case 'step': {
      const input = arg(0);
      const first = arg(1);
      const stops: [number, Compiled][] = [];
      for (let i = 2; i + 1 < raw.length; i += 2) stops.push([Number(raw[i]), arg(i + 1)]);
      return (c, s) => {
        const n = Number(input(c, s));
        let result = first;
        for (const [stop, output] of stops) {
          if (n >= stop) result = output;
          else break;
        }
        return result(c, s);
      };
    }
    case 'interpolate':
    case 'interpolate-hcl':
    case 'interpolate-lab': {
      const type = raw[0] as unknown[];
      const input = arg(1);
      const stops: { at: number; output: Compiled; constant: boolean }[] = [];
      for (let i = 2; i + 1 < raw.length; i += 2) {
        stops.push({
          at: Number(raw[i]),
          output: arg(i + 1),
          constant: !isStyleExpression(raw[i + 1]),
        });
      }
      if (!stops.length) return () => null;
      // Between two stops of values as they are, made once
      const between = stops.map((stop, k) =>
        k && stop.constant && stops[k - 1].constant
          ? interpolator(op, raw[2 * k + 1], raw[2 * k + 3])
          : null
      );
      const first = stops[0];
      const last = stops[stops.length - 1];
      return (c, s) => {
        const n = Number(input(c, s));
        if (n <= first.at) return first.output(c, s);
        if (n >= last.at) return last.output(c, s);
        for (let k = 1; k < stops.length; k++) {
          const upper = stops[k];
          if (n > upper.at) continue;
          const lower = stops[k - 1];
          const t = progress(type, n, lower.at, upper.at);
          const f = between[k] ?? interpolator(op, lower.output(c, s), upper.output(c, s));
          return f(t);
        }
        return last.output(c, s);
      };
    }
    case 'concat': {
      const all = args();
      return (c, s) => {
        let text = '';
        for (const a of all) text += toString(a(c, s));
        return text;
      };
    }
    case 'format': {
      // Its text sections, without their formatting
      const sections = raw
        .filter((a) => !(a && typeof a === 'object' && !Array.isArray(a)))
        .map(compile);
      return (c, s) => {
        let text = '';
        for (const a of sections) text += toString(a(c, s));
        return text;
      };
    }
    case 'upcase': {
      const a = arg(0);
      return (c, s) => toString(a(c, s)).toUpperCase();
    }
    case 'downcase': {
      const a = arg(0);
      return (c, s) => toString(a(c, s)).toLowerCase();
    }
    case 'to-string':
    case 'number-format': {
      const a = arg(0);
      return (c, s) => toString(a(c, s));
    }
    case 'to-number': {
      const all = args();
      return (c, s) => {
        for (const a of all) {
          const n = Number(a(c, s));
          if (!Number.isNaN(n)) return n;
        }
        return 0;
      };
    }
    case 'to-boolean': {
      const a = arg(0);
      return (c, s) => {
        const v = a(c, s);
        return !!v && v !== '';
      };
    }
    case 'typeof': {
      const a = arg(0);
      return (c, s) => {
        const v = a(c, s);
        if (v == null) return 'null';
        if (Array.isArray(v)) return 'array';
        return typeof v === 'object' ? 'object' : typeof v;
      };
    }
    case 'image':
      return () => null;
    case 'rgb': {
      const [r, g, b] = [arg(0), arg(1), arg(2)];
      return (c, s) => `rgb(${r(c, s)}, ${g(c, s)}, ${b(c, s)})`;
    }
    case 'rgba': {
      const [r, g, b, a] = [arg(0), arg(1), arg(2), arg(3)];
      return (c, s) => `rgba(${r(c, s)}, ${g(c, s)}, ${b(c, s)}, ${a(c, s)})`;
    }
    case '+': {
      const all = args();
      return (c, s) => {
        let sum = 0;
        for (const a of all) sum += Number(a(c, s));
        return sum;
      };
    }
    case '*': {
      const all = args();
      return (c, s) => {
        let product = 1;
        for (const a of all) product *= Number(a(c, s));
        return product;
      };
    }
    case '-':
      return raw.length === 1
        ? numeric([arg(0)], (a) => -a)
        : numeric([arg(0), arg(1)], (a, b) => a - b);
    case '/':
      return numeric([arg(0), arg(1)], (a, b) => a / b);
    case '%':
      return numeric([arg(0), arg(1)], (a, b) => a % b);
    case '^':
      return numeric([arg(0), arg(1)], Math.pow);
    case 'min':
    case 'max': {
      const all = args();
      const f = op === 'min' ? Math.min : Math.max;
      return (c, s) => f(...all.map((a) => Number(a(c, s))));
    }
    case 'abs':
      return numeric([arg(0)], Math.abs);
    case 'round':
      return numeric([arg(0)], Math.round);
    case 'floor':
      return numeric([arg(0)], Math.floor);
    case 'ceil':
      return numeric([arg(0)], Math.ceil);
    case 'sqrt':
      return numeric([arg(0)], Math.sqrt);
    case 'let': {
      const bindings: [string, Compiled][] = [];
      for (let i = 0; i + 1 < raw.length - 1; i += 2) bindings.push([raw[i] as string, arg(i + 1)]);
      const body = arg(raw.length - 1);
      return (c, s) => {
        const inner = { ...s };
        for (const [name, value] of bindings) inner[name] = value(c, s);
        return body(c, inner);
      };
    }
    case 'var': {
      const name = raw[0] as string;
      return (_, s) => s[name] ?? null;
    }
  }
  return () => null;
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
  return compile(expression)(context, scope);
}

/** A legacy function (`{ stops, base, property, type }`) */
type LegacyFunction = {
  stops: [unknown, unknown][];
  base?: number;
  property?: string;
  type?: string;
};

/** Each legacy function as a function of the zoom and feature, made once */
const compiledFunctions = new WeakMap<LegacyFunction, (context: StyleContext) => unknown>();

function legacyFunction(fn: LegacyFunction): (context: StyleContext) => unknown {
  let compiled = compiledFunctions.get(fn);
  if (compiled) return compiled;
  const { stops, base = 1, property, type } = fn;
  // Zoom-and-property stops (`{ zoom, value }`) read by zoom
  const ats = stops.map(([stop]) =>
    typeof stop === 'object' && stop ? Number((stop as { zoom: number }).zoom) : Number(stop)
  );
  const curve = ['exponential', base];
  const between = stops.map((stop, k) =>
    k ? interpolator('interpolate', stops[k - 1][1], stop[1]) : null
  );
  compiled = (context) => {
    const input = property ? context.feature?.properties[property] : context.zoom;
    if (type === 'categorical' || (property && typeof input !== 'number')) {
      return stops.find(([stop]) => stop === input)?.[1] ?? null;
    }
    const n = Number(input);
    if (n <= ats[0]) return stops[0][1];
    for (let k = 1; k < stops.length; k++) {
      if (n > ats[k]) continue;
      if (type === 'interval') return stops[k - 1][1];
      return between[k]!(progress(curve, n, ats[k - 1], ats[k]));
    }
    return stops[stops.length - 1][1];
  };
  compiledFunctions.set(fn, compiled);
  return compiled;
}

/**
 * A style property's value: an expression, a legacy function (`{ stops, base, property }`), or a
 * value as is
 */
export function styleValue(value: unknown, context: StyleContext): unknown {
  if (value && typeof value === 'object' && !Array.isArray(value) && 'stops' in value) {
    return legacyFunction(value as LegacyFunction)(context);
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

type FilterTest = (feature: VectorTileFeature, zoom: number) => boolean;

/** A legacy filter's test of a feature */
function legacyFilter(filter: unknown[]): FilterTest {
  const [op, key, ...values] = filter as [string, string, ...unknown[]];
  switch (op) {
    case 'has':
      return (f) => legacyValue(f, key) != null;
    case '!has':
      return (f) => legacyValue(f, key) == null;
    case 'in': {
      const set = new Set(values);
      return (f) => set.has(legacyValue(f, key));
    }
    case '!in': {
      const set = new Set(values);
      return (f) => !set.has(legacyValue(f, key));
    }
    case 'all':
    case 'any':
    case 'none': {
      const tests = filter.slice(1).map(filterTest);
      if (op === 'all') return (f, z) => tests.every((test) => test(f, z));
      if (op === 'any') return (f, z) => tests.some((test) => test(f, z));
      return (f, z) => !tests.some((test) => test(f, z));
    }
  }
  const value = values[0];
  return (f) => compare(op, legacyValue(f, key), value);
}

/** A style layer's `filter` (an expression, or the legacy kind) as a test of a feature */
function filterTest(filter: unknown): FilterTest {
  if (!Array.isArray(filter)) {
    const keep = filter !== false;
    return () => keep;
  }
  if (isLegacyFilter(filter)) return legacyFilter(filter);
  const test = compile(filter);
  return (feature, zoom) => !!test({ zoom, feature }, noScope);
}

/** A style layer's `filter` as a test of a feature (at a zoom), all kept without one */
export function styleFilter(
  filter: unknown
): (feature: VectorTileFeature, zoom?: number) => boolean {
  if (filter == null) return () => true;
  const test = filterTest(filter);
  return (feature, zoom = 0) => test(feature, zoom);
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
  attribution?: string;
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
        strokeGapWidth?: number;
        strokeDasharray?: string;
        strokeLinecap?: 'butt' | 'round' | 'square';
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
      /** The zooms it draws at (a tile of another zoom has none of its names) */
      minzoom?: number;
      maxzoom?: number;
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
        width?: number;
        spacing?: number;
        placement?: Placement | Placement[];
        dx?: number;
        dy?: number;
        textAnchor?: 'start' | 'middle' | 'end';
        occlude?: { text: LabelPartOcclusion; icon: LabelPartOcclusion };
        style?: string;
        icon?: (feature: Feature) => PointLabelIcon | null;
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
 * their place as not `drawn`.  Names' icons are drawn from its `sprite` once loaded.  What isn't
 * drawn: patterns, raster and hillshade layers.
 */
export function styleLayers(
  style: MapStyle,
  source: string,
  zoom: number,
  sprite?: MapStyleSprite | null
): StyledLayer[] {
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
      const gap = number(layer, 'line-gap-width', zoom, 0);
      // Dashes in line widths: as wide as it is at the whole zoom level, then growing with the map
      // until the next, so they stay where they are along it rather than sliding as it zooms
      const level = Math.floor(zoom);
      const dashes = paint(layer, 'line-dasharray', level);
      const dashWidth = Math.max(number(layer, 'line-width', level, 1), 1) * 2 ** (zoom - level);
      const cap = paint(layer, 'line-cap', zoom);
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
          // (Either side of it, `width` each)
          strokeGapWidth: gap > 0 ? gap : undefined,
          strokeDasharray: Array.isArray(dashes)
            ? dashes.map((d) => Number(d) * dashWidth).join(' ')
            : undefined,
          // (Flat unless it says)
          strokeLinecap: cap === 'round' || cap === 'square' ? cap : 'butt',
          strokeOpacity: number(layer, 'line-opacity', zoom, 1),
        },
      });
    } else if (layer.type === 'symbol') {
      const field = layer.layout?.['text-field'];
      const image = layer.layout?.['icon-image'];
      if (field == null && image == null) continue;
      const placement = styleValue(layer.layout?.['symbol-placement'] ?? 'point', { zoom });
      const onLines = placement === 'line' || placement === 'line-center';
      const transform = layer.layout?.['text-transform'];
      const sortKey = layer.layout?.['symbol-sort-key'];
      const halo = number(layer, 'text-halo-width', zoom, 0);
      const fontSize = number(layer, 'text-size', zoom, 16);
      layers.push({
        id: layer.id,
        drawn,
        kind: 'labels',
        minzoom: layer.minzoom,
        maxzoom: layer.maxzoom,
        props: {
          layer: sourceLayer,
          filter: filterOf(layer, zoom, onLines ? ['LineString'] : ['Point']),
          value: byLevel(
            layer,
            'value',
            [field, transform],
            zoom,
            (level) => (feature: Feature) => {
              if (field == null) return '';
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
          fontSize,
          opacity: number(layer, 'text-opacity', zoom, 1),
          // (The style names the side of the text at the point, as `placement` names the other)
          ...textSides(layer, zoom, fontSize),
          textAnchor: textAnchors[String(constant(layer, 'text-justify', zoom, 'auto'))],
          width: number(layer, 'text-max-width', zoom, 10) * fontSize,
          spacing: number(layer, 'symbol-spacing', zoom, 250),
          occlude: occlusion(layer, zoom),
          style: textFont(layer, zoom),
          icon: image == null || !sprite ? undefined : iconOf(layer, sprite, zoom),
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

/** A layout property read without a feature (a feature's, read without one, as `fallback`) */
function constant(layer: MapStyleLayer, name: string, zoom: number, fallback: unknown) {
  const value = paint(layer, name, zoom, fallback);
  return typeof value === 'function' ? fallback : value;
}

/** An `[x, y]` style value as numbers, else `[0, 0]` */
function pair(value: unknown): [number, number] {
  if (!Array.isArray(value)) return [0, 0];
  const [x, y] = value.map(Number);
  return [Number.isFinite(x) ? x : 0, Number.isFinite(y) ? y : 0];
}

/**
 * Where its text is about a point: on its `text-anchor`'s other side, moved by its `text-offset`,
 * or on each side of its `text-variable-anchor` in turn, out from the point by its offset
 */
function textSides(layer: MapStyleLayer, zoom: number, fontSize: number) {
  const sideOf = (anchor: unknown) => textPlacement[String(anchor)] ?? 'center';
  const sized = ([x, y]: [number, number]) => ({ dx: x * fontSize, dy: y * fontSize });
  const offset = pair(constant(layer, 'text-offset', zoom, null));

  // (Each side with its own offset, `[side, [x, y], …]`: the furthest of them)
  const each = constant(layer, 'text-variable-anchor-offset', zoom, null);
  if (Array.isArray(each) && each.length > 1) {
    const offsets = each.filter((_, i) => i % 2).map(pair);
    const furthest = (axis: 0 | 1) => Math.max(...offsets.map((o) => Math.abs(o[axis])));
    return {
      placement: once(layer, `sides@${each}`, () => each.filter((_, i) => i % 2 === 0).map(sideOf)),
      ...sized([furthest(0), furthest(1)]),
    };
  }
  const anchors = constant(layer, 'text-variable-anchor', zoom, null);
  if (Array.isArray(anchors) && anchors.length) {
    const radius = number(layer, 'text-radial-offset', zoom, 0);
    return {
      placement: once(layer, `sides@${anchors}`, () => anchors.map(sideOf)),
      ...sized(radius ? [radius, radius] : offset),
    };
  }
  return { placement: sideOf(constant(layer, 'text-anchor', zoom, 'center')), ...sized(offset) };
}

/** Whether its text and icon may overlap others', or be left out where they would, and the room about each */
function occlusion(layer: MapStyleLayer, zoom: number) {
  const part = (name: 'text' | 'icon') => {
    const padding = constant(layer, `${name}-padding`, zoom, 2);
    const overlap = constant(layer, `${name}-overlap`, zoom, null);
    return {
      // (`cooperative` only with others that are: as `never`)
      overlap:
        overlap != null
          ? overlap === 'always'
          : constant(layer, `${name}-allow-overlap`, zoom, false) === true,
      optional: constant(layer, `${name}-optional`, zoom, false) === true,
      // (An icon's may be each side's own)
      padding: Number(Array.isArray(padding) ? padding[0] : padding) || 0,
    };
  };
  const parts = { text: part('text'), icon: part('icon') };
  return once(layer, `occlude@${JSON.stringify(parts)}`, () => parts);
}

/** Weights by what a font's name says, those naming another within them first */
const fontWeights: [RegExp, number][] = [
  [/(extra|ultra) ?light/, 200],
  [/thin|hairline/, 100],
  [/light/, 300],
  [/(semi|demi) ?bold/, 600],
  [/(extra|ultra) ?bold/, 800],
  [/bold/, 700],
  [/medium/, 500],
  [/black|heavy/, 900],
];

/**
 * The weight and slant its `text-font` names (ex. `'Noto Sans Bold Italic'`), and its letter
 * spacing, as CSS: the chart's own font drawn as the style's is
 */
function textFont(layer: MapStyleLayer, zoom: number) {
  const fonts = constant(layer, 'text-font', zoom, null);
  const spacing = number(layer, 'text-letter-spacing', zoom, 0);
  const css: string[] = [];
  if (Array.isArray(fonts) && fonts.length) {
    const name = String(fonts[0]).toLowerCase().replace(/[-_]/g, ' ');
    css.push(`font-weight: ${fontWeights.find(([test]) => test.test(name))?.[1] ?? 400}`);
    if (/italic|oblique/.test(name)) css.push('font-style: italic');
  }
  if (spacing) css.push(`letter-spacing: ${spacing}em`);
  return css.join('; ') || undefined;
}

/** A `text-anchor` (the side of the text at its point) as a `placement` (where the text is) */
const textPlacement: Record<string, Placement> = {
  center: 'center',
  top: 'bottom',
  bottom: 'top',
  left: 'right',
  right: 'left',
  'top-left': 'bottom-right',
  'top-right': 'bottom-left',
  'bottom-left': 'top-right',
  'bottom-right': 'top-left',
};

/** A `text-justify` as a `textAnchor` (none for `auto`, or by default: the side nearest its point) */
const textAnchors: Record<string, 'start' | 'middle' | 'end' | undefined> = {
  left: 'start',
  center: 'middle',
  right: 'end',
};

/** Where an icon's middle is from its point, for each `icon-anchor`, in its widths / heights */
const iconAnchors: Record<string, [number, number]> = {
  center: [0, 0],
  top: [0, 0.5],
  bottom: [0, -0.5],
  left: [0.5, 0],
  right: [-0.5, 0],
  'top-left': [0.5, 0.5],
  'top-right': [-0.5, 0.5],
  'bottom-left': [0.5, -0.5],
  'bottom-right': [-0.5, -0.5],
};

/** A symbol layer's icons from a sprite, as a function of a feature */
function iconOf(layer: MapStyleLayer, sprite: MapStyleSprite, zoom: number) {
  const layout = layer.layout ?? {};
  const image = layout['icon-image'];
  const size = layout['icon-size'];
  const tint = layer.paint?.['icon-color'];
  const anchor = layout['icon-anchor'];
  const offset = layout['icon-offset'];
  const opacity = layer.paint?.['icon-opacity'];
  return byLevel(
    layer,
    `icon:${sprite.id}`,
    [image, size, tint, anchor, offset, opacity],
    zoom,
    (level) =>
      (feature: Feature): PointLabelIcon | null => {
        const context = { zoom: level, feature };
        const name = styleText(image, context);
        if (!name) return null;
        const scale = Number(styleValue(size, context) ?? 1) || 1;
        const color = styleValue(tint, context);
        const icon = sprite.icon(name, scale, typeof color === 'string' ? color : undefined);
        if (!icon) return null;
        const [ax, ay] = iconAnchors[String(styleValue(anchor, context) ?? 'center')] ?? [0, 0];
        const [ox, oy] = pair(styleValue(offset, context));
        const o = opacity == null ? undefined : Number(styleValue(opacity, context));
        return {
          ...icon,
          opacity: o != null && Number.isFinite(o) ? o : undefined,
          dx: ax * icon.width + ox * scale,
          dy: ay * icon.height + oy * scale,
          // (Styles' offsets often have text touch it)
          clear: true,
        };
      }
  );
}

/** A style's icons (`sprite`), loaded */
export type MapStyleSprite = {
  /** Which sprite it is (its URLs), to tell one loaded from another */
  id: string;
  /**
   * An icon by name (`id:name` for one of several sprites), `size` times its size: an image URL,
   * and its size in pixels.  Tinted `color` if it's a signed-distance one (as `icon-color` does).
   */
  icon(name: string, size?: number, color?: string): PointLabelIcon | null;
};

type SpriteImage = {
  x: number;
  y: number;
  width: number;
  height: number;
  pixelRatio?: number;
  sdf?: boolean;
};

type SpriteSheet = { index: Record<string, SpriteImage>; image: CanvasImageSource };

/** Sprite sheets by URL, loaded once across the page */
const spriteCache = new Map<string, Promise<SpriteSheet>>();

/** A sprite sheet's index and image, at `ratio` (`@2x` for 2) */
function loadSpriteSheet(url: string, ratio: number): Promise<SpriteSheet> {
  const [path, query] = url.split(/(?=\?)/);
  const at = (ext: string) => `${path}${ratio > 1 ? '@2x' : ''}.${ext}${query ?? ''}`;
  const key = at('json');
  let promise = spriteCache.get(key);
  if (!promise) {
    const fetched = (ext: string) =>
      fetch(at(ext)).then((response) => {
        if (!response.ok) throw new Error(`Unable to load sprite ${at(ext)} (${response.status})`);
        return response;
      });
    promise = Promise.all([
      fetched('json').then((r) => r.json()),
      fetched('png')
        .then((r) => r.blob())
        .then((blob) => createImageBitmap(blob)),
    ]).then(([index, image]) => ({ index, image }));
    promise.catch(() => spriteCache.delete(key));
    spriteCache.set(key, promise);
  }
  return promise;
}

/**
 * A style's `sprite` (a URL, or several, each `{ id, url }`), resolved against where the style is,
 * loaded: at twice the size on a high density screen.  `null` without one, or a page to draw on.
 */
export async function loadMapStyleSprite(
  style: MapStyle,
  styleUrl = globalThis.location?.href
): Promise<MapStyleSprite | null> {
  const sprite = style.sprite;
  if (sprite == null || typeof document === 'undefined') return null;
  const entries = (
    typeof sprite === 'string'
      ? [{ id: '', url: sprite }]
      : (sprite as { id: string; url: string }[])
  ).filter((entry) => typeof entry?.url === 'string' && !entry.url.startsWith('mapbox://'));
  if (!entries.length) return null;
  const ratio = (globalThis.devicePixelRatio ?? 1) >= 1.5 ? 2 : 1;
  const urls = entries.map(({ url }) => (styleUrl ? resolveTemplate(url, styleUrl) : url));
  const sheets = await Promise.all(
    urls.map((url) =>
      // (At its own size where it has none at twice it)
      loadSpriteSheet(url, ratio).catch((error) =>
        ratio > 1 ? loadSpriteSheet(url, 1) : Promise.reject(error)
      )
    )
  );
  const prefixes = entries.map(({ id }) => (entries.length > 1 || id !== 'default' ? id : ''));
  const images = new Map<string, string | null>();
  return {
    id: urls.join(' '),
    icon(name, size = 1, color) {
      const colon = name.indexOf(':');
      let index = prefixes.indexOf(colon < 0 ? '' : name.slice(0, colon));
      if (index < 0 || (colon >= 0 && prefixes[index] === '')) index = prefixes.indexOf('');
      const sheet = sheets[index];
      const own = colon >= 0 && prefixes[index] !== '' ? name.slice(colon + 1) : name;
      const entry = sheet?.index[own];
      if (!entry) return null;
      const key = `${index}|${own}|${entry.sdf ? (color ?? '#000') : ''}`;
      let href = images.get(key);
      if (href === undefined) images.set(key, (href = cropIcon(sheet.image, entry, color)));
      if (href == null) return null;
      const pixelRatio = entry.pixelRatio ?? 1;
      return {
        href,
        width: (entry.width / pixelRatio) * size,
        height: (entry.height / pixelRatio) * size,
      };
    },
  };
}

/** An icon cut from its sprite sheet, as an image URL: a signed-distance one tinted `color` */
function cropIcon(image: CanvasImageSource, entry: SpriteImage, color = '#000') {
  const canvas = document.createElement('canvas');
  canvas.width = entry.width;
  canvas.height = entry.height;
  const ctx = canvas.getContext('2d');
  if (!ctx || !entry.width || !entry.height) return null;
  ctx.drawImage(
    image,
    entry.x,
    entry.y,
    entry.width,
    entry.height,
    0,
    0,
    entry.width,
    entry.height
  );
  if (entry.sdf) {
    // Its distance (in alpha) to its edge (at 0.75), as a shape with a smoothed edge, in `color`
    const pixels = ctx.getImageData(0, 0, entry.width, entry.height);
    const data = pixels.data;
    const blur = 0.1 / (entry.pixelRatio ?? 1);
    for (let i = 3; i < data.length; i += 4) {
      const t = Math.min(Math.max((data[i] / 255 - (0.75 - blur)) / (2 * blur), 0), 1);
      data[i] = t * t * (3 - 2 * t) * 255;
    }
    ctx.putImageData(pixels, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, entry.width, entry.height);
  }
  return canvas.toDataURL();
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
  /** Who the source says to credit, if any (as HTML) */
  attribution?: string;
  /** Its icons, loading (`null` without them) */
  sprite: Promise<MapStyleSprite | null>;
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
  // (Started now, alongside the tiles, but not waited for: names are drawn without their icons)
  const sprite = loadMapStyleSprite(doc, styleUrl);
  // (For whoever waits for it to handle, if any)
  sprite.catch(() => {});
  const { id, maxzoom: maxZoom, attribution } = source;
  return { style: doc, source: id, url, maxZoom, attribution, sprite };
}
