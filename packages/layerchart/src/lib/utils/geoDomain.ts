import type { GeoPermissibleObjects } from 'd3-geo';

/** An area of a map, to fit it to (`geo.domain`) or bring into view (`transform.zoomTo()`) */
export type GeoDomain =
  /** GeoJSON, ex. a feature or a collection of them */
  | GeoPermissibleObjects
  /**
   * By its corners: `[[west, south], [east, north]]`.  With `east` less than `west`, it crosses the
   * antimeridian.
   */
  | [southWest: [number, number], northEast: [number, number]]
  /** Around a point (`[longitude, latitude]`), `radius` in degrees (about 111 km each) */
  | { center: [number, number]; radius: number };

/** A domain as GeoJSON to fit a projection to */
export function geoDomainObject(domain: GeoDomain): GeoPermissibleObjects {
  // Points along it rather than a `Polygon`, whose sides would be great arcs (not its parallels) and
  // whose winding would matter.  All along its sides, as a projection can curve them.
  if (Array.isArray(domain)) {
    const [[west, south], [to, north]] = domain;
    const east = to < west ? to + 360 : to;
    const points: [number, number][] = [];
    for (let i = 0; i <= 20; i++) {
      const longitude = west + ((east - west) * i) / 20;
      const latitude = south + ((north - south) * i) / 20;
      points.push([longitude, south], [longitude, north], [west, latitude], [east, latitude]);
    }
    return { type: 'MultiPoint', coordinates: points };
  }
  return 'radius' in domain ? circlePoints(domain) : domain;
}

/** Points around the circle `radius` degrees from `center` (`geoCircle`, without bringing it in) */
function circlePoints({ center, radius }: { center: [number, number]; radius: number }) {
  const [longitude, latitude, r] = [...center, radius].map((degrees) => (degrees * Math.PI) / 180);
  const points = Array.from({ length: 72 }, (_, i) => {
    const bearing = (i / 36) * Math.PI;
    const y = Math.asin(
      Math.sin(latitude) * Math.cos(r) + Math.cos(latitude) * Math.sin(r) * Math.cos(bearing)
    );
    const x = Math.atan2(
      Math.sin(bearing) * Math.sin(r) * Math.cos(latitude),
      Math.cos(r) - Math.sin(latitude) * Math.sin(y)
    );
    return [((longitude + x) * 180) / Math.PI, (y * 180) / Math.PI];
  });
  return { type: 'MultiPoint' as const, coordinates: points };
}
