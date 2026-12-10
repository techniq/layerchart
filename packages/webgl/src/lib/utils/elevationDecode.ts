/**
 * Elevation tiles' colors decoded into meters in a worker, off the main thread (reading an image's
 * pixels back takes a while for each tile), else on it where workers can't be made (ex. a content
 * security policy forbidding them).
 */
import type { ElevationEncoding, ElevationTile } from './tiles.js';

/** How each encoding packs meters into a pixel's red, green, and blue */
export const decoders: Record<ElevationEncoding, (r: number, g: number, b: number) => number> = {
  // Mapzen's Terrarium (ex. AWS's open terrain tiles, Mapterhorn)
  terrarium: (r, g, b) => r * 256 + g + b / 256 - 32768,
  // Mapbox's Terrain-RGB (ex. MapTiler's)
  mapbox: (r, g, b) => -10000 + (r * 65536 + g * 256 + b) * 0.1,
};

/** A tile's image's bytes decoded into meters (as `decoders`, repeated for the worker) */
async function decode(bytes: Uint8Array, encoding: ElevationEncoding): Promise<ElevationTile> {
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart]));
  const { width, height } = bitmap;
  const canvas =
    typeof OffscreenCanvas === 'undefined'
      ? Object.assign(document.createElement('canvas'), { width, height })
      : new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true }) as
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D;
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const pixels = context.getImageData(0, 0, width, height).data;
  const meters = decoders[encoding];
  const data = new Float32Array(width * height);
  for (let i = 0; i < data.length; i++) {
    data[i] = meters(pixels[i * 4], pixels[i * 4 + 1], pixels[i * 4 + 2]);
  }
  return { width, height, data };
}

/** The worker's script: `decode` on its own (a string, so it needs no bundler's help) */
const source = `
const decoders = {
  terrarium: (r, g, b) => r * 256 + g + b / 256 - 32768,
  mapbox: (r, g, b) => -10000 + (r * 65536 + g * 256 + b) * 0.1,
};
onmessage = async ({ data: { id, bytes, encoding } }) => {
  try {
    const bitmap = await createImageBitmap(new Blob([bytes]));
    const { width, height } = bitmap;
    const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const pixels = context.getImageData(0, 0, width, height).data;
    const meters = decoders[encoding];
    const data = new Float32Array(width * height);
    for (let i = 0; i < data.length; i++) {
      data[i] = meters(pixels[i * 4], pixels[i * 4 + 1], pixels[i * 4 + 2]);
    }
    postMessage({ id, width, height, data }, [data.buffer]);
  } catch (error) {
    postMessage({ id, error: String(error) });
  }
};
`;

type Pending = {
  bytes: Uint8Array;
  encoding: ElevationEncoding;
  resolve: (tile: ElevationTile) => void;
  reject: (error: unknown) => void;
};

/** The worker, once made (`null` where it can't be) */
let worker: Worker | null | undefined;
let nextId = 0;
const pending = new Map<number, Pending>();

function workerOf(): Worker | null {
  if (worker !== undefined) return worker;
  worker = null;
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return null;
  try {
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const made = new Worker(url);
    made.onmessage = ({ data }) => {
      const request = pending.get(data.id);
      if (!request) return;
      pending.delete(data.id);
      if (data.error) request.reject(new Error(data.error));
      else request.resolve({ width: data.width, height: data.height, data: data.data });
    };
    // Not allowed after all (ex. by a content security policy): decoded here from now on, those
    // sent to it too
    made.onerror = (event) => {
      event.preventDefault();
      made.terminate();
      worker = null;
      const waiting = [...pending.values()];
      pending.clear();
      for (const { bytes, encoding, resolve, reject } of waiting) {
        decode(bytes, encoding).then(resolve, reject);
      }
    };
    worker = made;
  } catch {
    // (Not allowed: decoded here)
  }
  return worker;
}

/** An elevation tile's image's bytes decoded into meters, in the worker where there is one */
export function decodeElevation(
  bytes: Uint8Array,
  encoding: ElevationEncoding
): Promise<ElevationTile> {
  const to = workerOf();
  if (!to) return decode(bytes, encoding);
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { bytes, encoding, resolve, reject });
    // (Copied, not transferred: the bytes may be a `load`'s own)
    to.postMessage({ id, bytes, encoding });
  });
}
