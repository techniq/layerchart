import type { GeoProjection } from 'd3-geo';

const radians = Math.PI / 180;

/** Finds where a map's points are on the globe, and which of the globe's the map shows */
export function mapLocator(projection: GeoProjection) {
  // How far around the globe it shows (ex. an orthographic's 90°).  Composites have neither
  const clipAngle = projection.clipAngle?.();
  const [λ, φ] = projection.rotate?.() ?? [0, 0];
  const sinCenter = Math.sin(-φ * radians);
  const cosCenter = Math.cos(-φ * radians);
  const reach = clipAngle ? Math.cos(clipAngle * radians) - 1e-6 : -Infinity;

  /** Whether a place is within the projection's `clipAngle` (ex. on this side of a globe) */
  const inReach = (longitude: number, latitude: number) =>
    reach <= -1 ||
    sinCenter * Math.sin(latitude * radians) +
      cosCenter * Math.cos(latitude * radians) * Math.cos((longitude + λ) * radians) >=
      reach;

  return {
    inReach,
    /** The longitude and latitude drawn at a point of the map (to within `error` pixels), if any */
    locate(x: number, y: number, error = 0.1): [longitude: number, latitude: number] | null {
      const place = projection.invert?.([x, y]);
      // Past some projections' edges (ex. Natural Earth's), the inverse still answers, off the globe
      if (!place || !(Math.abs(place[0]) <= 180 && Math.abs(place[1]) <= 90)) return null;
      // or somewhere on it that isn't drawn here (ex. beyond an Albers USA inset)
      const back = projection(place);
      if (!back || !(Math.hypot(back[0] - x, back[1] - y) < error)) return null;
      return inReach(place[0], place[1]) ? place : null;
    },
  };
}
