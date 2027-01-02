import { getRange, type AnyScale } from './scales.svelte.js';

/**
 * An axis a `domain` transform pans and zooms, in pixels along it from where its domain starts (up
 * from the bottom of the plot, for a `y` that runs up it), with the whole domain in view
 */
export type DomainAxis = {
  /** Where a value is */
  position: (value: any) => number;
  /** The value at a position */
  valueAt: (position: number) => any;
  /** Where the domain's ends are: the plot's edges, or within its `xPadding` / `yPadding` */
  start: number;
  end: number;
};

/**
 * `scale` (with the whole domain, padded and rounded as the chart asks) as a `DomainAxis` over
 * `size` pixels, or `null` where values can't be zoomed between (ex. a band scale's, whose range is
 * zoomed instead)
 */
export function domainAxis(
  scale: AnyScale,
  size: number,
  padding: (number | undefined)[] | undefined
): DomainAxis | null {
  if (typeof scale.invert !== 'function' || !(size > 0)) return null;
  const range = getRange(scale);
  const [from, to] = [Number(range[0]), Number(range[range.length - 1])];
  const k = (to - from) / size;
  if (!k || !Number.isFinite(k)) return null;

  const ends = {
    start: (padding?.[0] || 0) / Math.abs(k),
    end: size - (padding?.[1] || 0) / Math.abs(k),
  };

  const domain = (scale as any).domain();
  if (
    domain.length === 2 &&
    !(scale as any).base &&
    !(scale as any).exponent &&
    !(scale as any).constant
  ) {
    // Linear, or over time: worked out from its ends, as inverting a time scale cuts milliseconds
    // short, and a domain shared between charts has to come back the same
    const [first, last] = [+domain[0], +domain[1]];
    const isDate = domain[0] instanceof Date;
    return {
      ...ends,
      position: (value) => ((+value - first) / (last - first)) * size,
      valueAt: (position) => {
        const value = first + (position / size) * (last - first);
        return isDate ? new Date(Math.round(value)) : value;
      },
    };
  }

  // Past its ends too, for a chart panned or zoomed out past them
  const unclamped = (scale as any).clamp?.() ? (scale as any).copy().clamp(false) : scale;
  return {
    ...ends,
    position: (value) => (unclamped(value) - from) / k,
    valueAt: (position) => unclamped.invert(from + position * k),
  };
}
