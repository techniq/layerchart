import type { SVGAttributes } from 'svelte/elements';
import type { CommonStyleProps, Without } from '$lib/utils/types.js';
import type { Accessor } from '$lib/utils/common.js';

export type DensityPropsWithoutHTML = {
  data?: any[];
  x?: Accessor;
  y?: Accessor;
  weight?: Accessor;
  /** @default 20 */
  bandwidth?: number;
  /**
   * How many contours to draw, evenly spaced up to the greatest density, or each one's density
   * (points, or their `weight`, per square pixel), ex. to keep colors as they are while the map pans
   * and zooms.
   * @default 20
   */
  thresholds?: number | number[];
} & CommonStyleProps;

export type DensityProps = DensityPropsWithoutHTML &
  Without<SVGAttributes<SVGGElement>, DensityPropsWithoutHTML>;
