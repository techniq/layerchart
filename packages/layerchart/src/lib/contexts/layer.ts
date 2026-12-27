import { createContext } from 'svelte';

export type LayerContext = 'svg' | 'canvas' | 'html';

const [_getLayer, _setLayer, _hasLayer] = createContext<LayerContext>();

/**
 * The layer marks here draw in, or `undefined` outside `Svg`, `Canvas`, and `Html` (ex. in a
 * layer of another package's, where a mark of LayerChart's then draws nothing rather than throw)
 */
export function getLayerContext(): LayerContext | undefined {
  return _hasLayer() ? _getLayer() : undefined;
}

export function setLayerContext(context: LayerContext): LayerContext {
  return _setLayer(context);
}

/** How much a layer pinned along one axis stretches what's drawn in it, along each axis */
export type LayerStretch = { x: number; y: number };

const [_getLayerStretch, _setLayerStretch, _hasLayerStretch] =
  createContext<() => LayerStretch | null>();

/**
 * A getter for how much the enclosing layer stretches what's drawn in it along one axis (following
 * the chart's zoom along it only, as `ignoreTransform="x"` / `"y"` does), for text to keep its
 * size: `null` where it scales evenly, or not at all.
 */
export function getLayerStretch(): () => LayerStretch | null {
  return _hasLayerStretch() ? _getLayerStretch() : () => null;
}

export function setLayerStretch(getStretch: () => LayerStretch | null) {
  return _setLayerStretch(getStretch);
}

/** The stretch of a layer `matrix` (scaling, unrotated), or `null` when it scales evenly */
export function stretchOf(
  matrix: { a: number; b: number; c: number; d: number } | null
): LayerStretch | null {
  if (!matrix || matrix.b || matrix.c || matrix.a === matrix.d) return null;
  return { x: matrix.a, y: matrix.d };
}
