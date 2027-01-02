import type { Snippet } from 'svelte';
import type { CircleProps } from '../../Circle/Circle.shared.svelte.js';
import type { Without } from '$lib/utils/types.js';

/** @deprecated Use the props of `Circle` or `Group`, with a longitude and latitude for their `x` / `y` */
export type GeoPointPropsWithoutHTML = {
  lat: number;
  long: number;
  ref?: Element;
  children?: Snippet<[{ x: number; y: number }]>;
};

/** @deprecated Use the props of `Circle` or `Group`, with a longitude and latitude for their `x` / `y` */
export type GeoPointProps = Omit<
  GeoPointPropsWithoutHTML & Without<CircleProps, GeoPointPropsWithoutHTML>,
  'x' | 'y'
>;
