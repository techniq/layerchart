import { geoOrthographic, type GeoProjection } from 'd3-geo';

const GLOBE = Symbol.for('layerchart.3d.globe');

/**
 * A projection onto a sphere, for a `Chart`'s `geo` in a 3D layer (`WebGL` from
 * `@layerchart/webgl`): `geo={{ projection: globe }}`.  Marks lay longitude and latitude on a globe
 * you can orbit, with heights measured out from it.
 * To anything flat it's an orthographic projection, so fitting (`domain`), `scale`,
 * `translate`, and `rotate` work as they do for a flat globe: the globe is the size and place the
 * orthographic disk would be, standing on the floor, and `rotate` turns it.
 */
export function globe(): GeoProjection {
  const projection = geoOrthographic();
  (projection as any)[GLOBE] = true;
  return projection;
}

/** Whether a projection is `globe` */
export function isGlobe(projection: GeoProjection | undefined) {
  return !!(projection as any)?.[GLOBE];
}
