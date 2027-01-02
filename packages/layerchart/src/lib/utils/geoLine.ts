import type { GeoProjection } from 'd3-geo';

const round = (value: number) => Math.round(value * 1000) / 1000;
const noop = () => {};

/**
 * Path data of a line through a projection, the same as `geoPath(projection)` draws a `LineString`
 * — without bringing `d3-geo` into every chart with a line on it
 */
export function geoLine(
  projection: Pick<GeoProjection, 'stream'>,
  coordinates: [number, number][]
): string {
  let path = '';
  let command: 'M' | 'L' | null = null;

  // Clipping can break the line in several, each its own `lineStart`, and leave a point between
  // them (ex. `geoAlbersUsa`), drawn as a dot
  const stream = projection.stream({
    point(x, y) {
      path += `${command ?? 'M'}${round(x)},${round(y)}`;
      if (command) command = 'L';
      else path += 'm0,4.5a4.5,4.5 0 1,1 0,-9a4.5,4.5 0 1,1 0,9z';
    },
    lineStart() {
      command = 'M';
    },
    lineEnd() {
      command = null;
    },
    polygonStart: noop,
    polygonEnd: noop,
  });

  stream.lineStart();
  for (const [x, y] of coordinates) stream.point(x, y);
  stream.lineEnd();

  return path;
}
