/** Where a layer draws itself for an exported image */
export type LayerImageTarget = {
  /** Scaled to the layer's CSS pixels, its origin at the layer's corner */
  ctx: CanvasRenderingContext2D;
  /** Draw an `<svg>` covering the layer, as the page styles it */
  drawSvg: (svg: SVGSVGElement) => Promise<void>;
};

/**
 * How a layer other than an `<svg>` or a `<canvas>` (ex. `WebGL`) draws itself for
 * `getChartImageBlob`, by its element while it has something to draw
 */
export const layerImages = new WeakMap<Element, (target: LayerImageTarget) => Promise<void>>();
