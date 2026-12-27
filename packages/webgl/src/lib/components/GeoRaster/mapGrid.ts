import type { GeoProjection } from 'd3-geo';

const radians = Math.PI / 180;

/** A place on the map: its longitude and latitude, and where that is on the image, `[0, 1]` */
type Place = [longitude: number, latitude: number, u: number, v: number];

export type MapGrid = {
  columns: number;
  rows: number;
  /** Where each point is on the plot: `x` and `y` in pixels */
  points: Float64Array;
  /** Each point's longitude and latitude, `NaN` off the map */
  lonLat: Float64Array;
  /** Where each point falls on the image, across and up, `NaN` off the map */
  uvs: Float64Array;
};

/**
 * The plot in points `pixelSize` apart, each with where it is on the globe and on the image.
 * Those just off the map (or the image) are moved onto its edge, so cells between points end where
 * it does rather than in steps.
 */
export function mapGrid({
  projection,
  uvOf,
  width,
  height,
  pixelSize,
}: {
  projection: GeoProjection;
  uvOf: (longitude: number, latitude: number) => number[];
  width: number;
  height: number;
  pixelSize: number;
}): MapGrid {
  const columns = Math.ceil(width / pixelSize) + 1;
  const rows = Math.ceil(height / pixelSize) + 1;
  const points = new Float64Array(columns * rows * 2);
  const lonLat = new Float64Array(columns * rows * 2).fill(NaN);
  const uvs = new Float64Array(columns * rows * 2).fill(NaN);
  const onMap = new Uint8Array(columns * rows);

  // How far around the globe it shows (ex. a stereographic's 142°).  Composites have neither
  const clipAngle = projection.clipAngle?.();
  const [λ, φ] = projection.rotate?.() ?? [0, 0];
  const sinCenter = Math.sin(-φ * radians);
  const cosCenter = Math.cos(-φ * radians);
  const reach = clipAngle ? Math.cos(clipAngle * radians) - 1e-6 : -Infinity;
  const inReach = ([longitude, latitude]: [number, number]) =>
    reach <= -1 ||
    sinCenter * Math.sin(latitude * radians) +
      cosCenter * Math.cos(latitude * radians) * Math.cos((longitude + λ) * radians) >=
      reach;

  const locate = (x: number, y: number): Place | null => {
    const place = projection.invert!([x, y]);
    // Past some projections' edges (ex. Natural Earth's), the inverse still answers, off the globe
    if (!place || !(Math.abs(place[0]) <= 180 && Math.abs(place[1]) <= 90)) return null;
    // or somewhere on it that isn't drawn here (ex. beyond an Albers USA inset)
    const back = projection(place);
    if (!back || !(Math.hypot(back[0] - x, back[1] - y) < 0.1)) return null;
    if (!inReach(place)) return null;
    const [u, v] = uvOf(place[0], place[1]);
    if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) return null;
    return [place[0], place[1], u, v];
  };
  const set = (k: number, x: number, y: number, place: Place) => {
    points[k * 2] = x;
    points[k * 2 + 1] = y;
    lonLat[k * 2] = place[0];
    lonLat[k * 2 + 1] = place[1];
    uvs[k * 2] = place[2];
    uvs[k * 2 + 1] = place[3];
  };

  for (let k = 0; k < columns * rows; k++) {
    const x = Math.min(width, (k % columns) * pixelSize);
    const y = Math.min(height, Math.floor(k / columns) * pixelSize);
    points[k * 2] = x;
    points[k * 2 + 1] = y;
    const place = locate(x, y);
    if (!place) continue;
    set(k, x, y, place);
    onMap[k] = 1;
  }

  // Beside it, then diagonally
  const neighbors = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ];
  for (let k = 0; k < columns * rows; k++) {
    if (onMap[k]) continue;
    const i = k % columns;
    const j = Math.floor(k / columns);
    const neighbor = neighbors.find(
      ([di, dj]) =>
        i + di >= 0 &&
        i + di < columns &&
        j + dj >= 0 &&
        j + dj < rows &&
        onMap[(j + dj) * columns + i + di]
    );
    if (!neighbor) continue;
    // Halving in on the edge between them, to within a tenth of a pixel
    const n = (j + neighbor[1]) * columns + i + neighbor[0];
    let [x, y] = [points[n * 2], points[n * 2 + 1]];
    let [offX, offY] = [points[k * 2], points[k * 2 + 1]];
    let place: Place = [lonLat[n * 2], lonLat[n * 2 + 1], uvs[n * 2], uvs[n * 2 + 1]];
    while (Math.hypot(offX - x, offY - y) > 0.1) {
      const [midX, midY] = [(x + offX) / 2, (y + offY) / 2];
      const found = locate(midX, midY);
      if (found) [x, y, place] = [midX, midY, found];
      else [offX, offY] = [midX, midY];
    }
    set(k, x, y, place);
  }
  return { columns, rows, points, lonLat, uvs };
}
