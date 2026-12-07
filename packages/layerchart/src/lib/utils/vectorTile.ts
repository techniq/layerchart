/**
 * Vector tiles: reading Mapbox Vector Tiles (MVT, spec 2.x), loading and caching them, and
 * turning their features into paths.  Loaded only by charts drawing vector tiles.
 */

/** A tile, as `[x, y, z]` */
export type VectorTileCoords = [x: number, y: number, z: number];

/** A feature of a vector tile, its geometry in the tile's own units (`0` to its layer's `extent`) */
export type VectorTileFeature = {
  id?: number;
  /** The source layer it's from (ex. `water`) */
  layer: string;
  type: 'Point' | 'LineString' | 'Polygon';
  properties: Record<string, string | number | boolean | null>;
  /**
   * Its points, lines, or polygon rings (holes after the ring they cut into), each as flat
   * `[x0, y0, x1, y1, ...]`.  Rings end where they start.
   */
  geometry: number[][];
};

/** A source layer of a vector tile */
export type VectorTileLayer = {
  name: string;
  /** Units across the tile (and down), its features' geometry measured in them */
  extent: number;
  features: VectorTileFeature[];
};

/** A vector tile's layers, by name */
export type VectorTileData = Record<string, VectorTileLayer>;

/** Turns a tile's bytes into its layers, for a format other than MVT (ex. MapLibre Tiles) */
export type VectorTileDecode = (
  data: Uint8Array,
  tile: VectorTileCoords
) => VectorTileData | Promise<VectorTileData>;

const featureTypes = [undefined, 'Point', 'LineString', 'Polygon'] as const;

/** Read a Mapbox Vector Tile (spec 2.x): its layers, by name */
export function decodeMvt(buf: Uint8Array): VectorTileData {
  let pos = 0;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const text = new TextDecoder();

  function varint() {
    let byte: number;
    let value = 0;
    let shift = 1;
    do {
      byte = buf[pos++];
      value += (byte & 0x7f) * shift;
      shift *= 128;
    } while (byte & 0x80);
    return value;
  }
  const zigzag = (n: number) => (n % 2 ? -(n + 1) / 2 : n / 2);
  function skip(wire: number) {
    if (wire === 0) varint();
    else if (wire === 1) pos += 8;
    else if (wire === 2) pos += varint();
    else if (wire === 5) pos += 4;
    else throw new Error(`Unknown protobuf wire type ${wire}`);
  }
  function string() {
    const end = varint() + pos;
    const value = text.decode(buf.subarray(pos, end));
    pos = end;
    return value;
  }

  function value(end: number) {
    let v: string | number | boolean | null = null;
    while (pos < end) {
      const tag = varint();
      switch (tag >> 3) {
        case 1:
          v = string();
          break;
        case 2:
          v = view.getFloat32(pos, true);
          pos += 4;
          break;
        case 3:
          v = view.getFloat64(pos, true);
          pos += 8;
          break;
        case 4:
        case 5:
          v = varint();
          break;
        case 6:
          v = zigzag(varint());
          break;
        case 7:
          v = varint() !== 0;
          break;
        default:
          skip(tag & 7);
      }
    }
    return v;
  }

  /** Commands (move to, line to, close) of zigzagged deltas, as flat point arrays */
  function geometry(start: number, end: number, type: number) {
    pos = start;
    const parts: number[][] = [];
    let part: number[] | null = null;
    let x = 0;
    let y = 0;
    while (pos < end) {
      const command = varint();
      const id = command & 7;
      const count = command >> 3;
      if (id === 7) {
        // Close the ring: back to where it started
        if (part) part.push(part[0], part[1]);
        continue;
      }
      for (let i = 0; i < count; i++) {
        x += zigzag(varint());
        y += zigzag(varint());
        // A move starts a line or ring, though a multi-point's points are all one part
        if (id === 1 && (type !== 1 || !part)) parts.push((part = []));
        part!.push(x, y);
      }
    }
    return parts;
  }

  function feature(end: number, layer: string, keys: string[], values: unknown[]) {
    const f: VectorTileFeature = { layer, type: 'Point', properties: {}, geometry: [] };
    let type = 0;
    let geometryStart = -1;
    let geometryEnd = -1;
    while (pos < end) {
      const tag = varint();
      switch (tag >> 3) {
        case 1:
          f.id = varint();
          break;
        case 2: {
          const tagsEnd = varint() + pos;
          while (pos < tagsEnd) {
            const key = keys[varint()];
            f.properties[key] = values[varint()] as VectorTileFeature['properties'][string];
          }
          break;
        }
        case 3:
          type = varint();
          break;
        case 4:
          geometryEnd = varint() + pos;
          geometryStart = pos;
          pos = geometryEnd;
          break;
        default:
          skip(tag & 7);
      }
    }
    const name = featureTypes[type];
    if (!name) return null;
    f.type = name;
    if (geometryStart >= 0) f.geometry = geometry(geometryStart, geometryEnd, type);
    pos = end;
    return f;
  }

  function layer(end: number): VectorTileLayer {
    const result: VectorTileLayer = { name: '', extent: 4096, features: [] };
    const keys: string[] = [];
    const values: unknown[] = [];
    // Features may come before the keys and values they refer to: read them last
    const spans: number[] = [];
    while (pos < end) {
      const tag = varint();
      switch (tag >> 3) {
        case 1:
          result.name = string();
          break;
        case 2: {
          const featureEnd = varint() + pos;
          spans.push(pos, featureEnd);
          pos = featureEnd;
          break;
        }
        case 3:
          keys.push(string());
          break;
        case 4:
          values.push(value(varint() + pos));
          break;
        case 5:
          result.extent = varint();
          break;
        default:
          skip(tag & 7);
      }
    }
    for (let i = 0; i < spans.length; i += 2) {
      pos = spans[i];
      const f = feature(spans[i + 1], result.name, keys, values);
      if (f) result.features.push(f);
    }
    pos = end;
    return result;
  }

  const layers: VectorTileData = {};
  while (pos < buf.length) {
    const tag = varint();
    if (tag >> 3 === 3) {
      const l = layer(varint() + pos);
      layers[l.name] = l;
    } else {
      skip(tag & 7);
    }
  }
  return layers;
}

/** Bytes still gzipped (ex. served from an MBTiles archive without `Content-Encoding`) */
function isGzip(buf: Uint8Array) {
  return buf[0] === 0x1f && buf[1] === 0x8b;
}

async function gunzip(buf: Uint8Array) {
  const stream = new Blob([buf as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Fetch a tile and decode it; an empty tile where the service has none (ex. `404`) */
export async function loadVectorTile(
  url: string,
  tile: VectorTileCoords,
  decode: VectorTileDecode = decodeMvt,
  { signal }: { signal?: AbortSignal } = {}
): Promise<VectorTileData> {
  const response = await fetch(url, { signal });
  if (!response.ok) {
    if (response.status === 404 || response.status === 204) return {};
    throw new Error(`Unable to load vector tile ${url} (${response.status})`);
  }
  let buf = new Uint8Array(await response.arrayBuffer());
  if (!buf.length) return {};
  if (isGzip(buf)) buf = await gunzip(buf);
  const data = await decode(buf, tile);
  // Decoders other than ours may leave out which layer a feature is from
  for (const [name, layer] of Object.entries(data)) {
    for (const f of layer.features) f.layer ??= name;
  }
  return data;
}

/**
 * Loaded tiles, by URL, shared across the page: the most recently used kept (decoded tiles are
 * large), the least dropped.
 */
const cache = new Map<string, VectorTileData>();
const cacheLimit = 128;

export function getCachedVectorTile(url: string) {
  const data = cache.get(url);
  if (data) {
    // Most recently used last
    cache.delete(url);
    cache.set(url, data);
  }
  return data;
}

export function setCachedVectorTile(url: string, data: VectorTileData) {
  cache.delete(url);
  cache.set(url, data);
  while (cache.size > cacheLimit) cache.delete(cache.keys().next().value!);
}

/**
 * SVG path data for features' lines or polygons, in their tile's units (points are left out):
 * many features as one path.
 */
export function vectorTilePath(features: VectorTileFeature[]) {
  let d = '';
  for (const f of features) {
    if (f.type === 'Point') continue;
    const closed = f.type === 'Polygon';
    for (const part of f.geometry) {
      // A ring repeating its first point last: `Z` instead
      const repeats =
        closed &&
        part.length > 4 &&
        part[0] === part[part.length - 2] &&
        part[1] === part[part.length - 1];
      const n = repeats ? part.length - 2 : part.length;
      if (n < 4) continue;
      d += `M${part[0]},${part[1]}`;
      for (let i = 2; i < n; i += 2) d += `L${part[i]},${part[i + 1]}`;
      if (closed) d += 'Z';
    }
  }
  return d;
}

/** Roads' classes (OpenMapTiles' `class`, Shortbread's `kind`), the most important first */
const roadClasses = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'];

/**
 * How much a feature's label matters, to place it before others where they'd overlap (as
 * `GeoTileLabels` does by default): points before lines.  Points by OpenMapTiles' `rank` (lower
 * first), else Shortbread's `population` (larger first); lines by their road class (major roads
 * first).
 */
export function vectorTileLabelPriority(feature: VectorTileFeature) {
  const { rank, population } = feature.properties;
  if (feature.type !== 'Point') {
    const kind = feature.properties.class ?? feature.properties.kind;
    const index = roadClasses.indexOf(kind as string);
    return -1e12 - (index < 0 ? roadClasses.length : index);
  }
  if (typeof rank === 'number') return -rank;
  if (typeof population === 'number') return population;
  return 0;
}

/** Whether a point is inside a feature's rings (holes and all, by the even-odd rule) */
function insideRings(rings: number[][], x: number, y: number) {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const [xi, yi, xj, yj] = [ring[i], ring[i + 1], ring[j], ring[j + 1]];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/** Whether a point is within `reach` of a feature's lines (or rings) */
function nearLines(parts: number[][], x: number, y: number, reach: number) {
  for (const part of parts) {
    for (let i = 2; i < part.length; i += 2) {
      const [ax, ay, bx, by] = [part[i - 2], part[i - 1], part[i], part[i + 1]];
      const dx = bx - ax;
      const dy = by - ay;
      const t = Math.max(
        0,
        Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))
      );
      if (Math.hypot(x - (ax + t * dx), y - (ay + t * dy)) <= reach) return true;
    }
  }
  return false;
}

/**
 * The feature of a tile's layer at a point of the tile (in its units): the last drawn there (on
 * top), an area it's inside, or a line within `reach`.  Points aren't found.
 */
export function vectorTileFeatureAt(
  layer: VectorTileLayer,
  x: number,
  y: number,
  reach: number,
  filter?: (feature: VectorTileFeature) => boolean
): VectorTileFeature | undefined {
  const { features } = layer;
  for (let i = features.length - 1; i >= 0; i--) {
    const f = features[i];
    if (f.type === 'Point' || (filter && !filter(f))) continue;
    if (f.type === 'Polygon' && insideRings(f.geometry, x, y)) return f;
    if (f.type === 'LineString' && nearLines(f.geometry, x, y, reach)) return f;
  }
  return undefined;
}
