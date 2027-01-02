/**
 * Fitting a rect into view: what `zoomTo()` and a transform's `initial` place it with.  Apart from
 * `TransformState` so a chart can paint its opening view before that has loaded.
 */

/** A view's pan and zoom */
export type TransformView = {
  scale: number;
  translate: { x: number; y: number };
};

/** Where `zoomTo()` (and `fit` in `initial`) places what it fits, along one axis */
export type TransformFitAlign = 'start' | 'center' | 'end';

export type TransformFitOptions = {
  /**
   * Room kept clear around what's fitted, in pixels: a number for every side, or per side (ex.
   * `{ right: 48 }` beside zoom controls along the right)
   */
  padding?: number | { top?: number; right?: number; bottom?: number; left?: number };

  /**
   * Which of its sides have to fit: `'width'` fits the width and lets a taller rect run on past
   * the bottom (`align` says which part shows)
   * @default 'both'
   */
  fit?: 'both' | 'width' | 'height';

  /**
   * Where it sits along an axis it doesn't fill (or overflows): the same for both, or `{ x, y }`
   * @default 'center'
   */
  align?: TransformFitAlign | { x?: TransformFitAlign; y?: TransformFitAlign };

  /** Zoom in no further than this to fit (ex. `1`, so a small layout isn't magnified) */
  maxScale?: number;
};

/** What `initial` is handed: the plot's size, and `fit` to place a rect in it */
export type TransformInitialArgs = {
  width: number;
  height: number;
  /**
   * The view with `rect` (top-left `x` / `y`, in the marks' own coordinates) in view, as `zoomTo()`
   * would fit it
   */
  fit: (
    rect: { x?: number; y?: number; width: number; height: number },
    options?: TransformFitOptions
  ) => TransformView;
};

/**
 * The view with `rect` (top-left `x` / `y`, in the marks' own coordinates) placed in a plot of
 * `size`, within `scaleExtent`.  `scale` keeps that zoom rather than fitting (to centre a point).
 */
export function fitTransform(
  rect: { x?: number; y?: number; width: number; height: number },
  size: { width: number; height: number },
  options: TransformFitOptions & { scale?: number; scaleExtent?: [number, number] } = {}
): TransformView {
  const padding = options.padding ?? 0;
  const {
    top = 0,
    right = 0,
    bottom = 0,
    left = 0,
  } = typeof padding === 'number'
    ? { top: padding, right: padding, bottom: padding, left: padding }
    : padding;
  const width = Math.max(size.width - left - right, 0);
  const height = Math.max(size.height - top - bottom, 0);

  let scale = options.scale;
  if (scale == null) {
    const scaleX = rect.width > 0 ? width / rect.width : Infinity;
    const scaleY = rect.height > 0 ? height / rect.height : Infinity;
    const fit = options.fit ?? 'both';
    scale = fit === 'width' ? scaleX : fit === 'height' ? scaleY : Math.min(scaleX, scaleY);
    if (!Number.isFinite(scale) || scale <= 0) scale = 1;
    if (options.maxScale != null) scale = Math.min(scale, options.maxScale);
    if (options.scaleExtent) {
      scale = Math.max(options.scaleExtent[0], Math.min(options.scaleExtent[1], scale));
    }
  }

  const align = options.align ?? 'center';
  const alignX = typeof align === 'string' ? align : (align.x ?? 'center');
  const alignY = typeof align === 'string' ? align : (align.y ?? 'center');
  /** Where the rect's start lands, along an axis with `room` from `start` */
  const place = (at: TransformFitAlign, start: number, room: number, length: number) =>
    at === 'start' ? start : at === 'end' ? start + room - length : start + (room - length) / 2;

  return {
    scale,
    translate: {
      x: place(alignX, left, width, rect.width * scale) - (rect.x ?? 0) * scale,
      y: place(alignY, top, height, rect.height * scale) - (rect.y ?? 0) * scale,
    },
  };
}

/** Which axes a `domain` transform's translate runs back along, from the plot's far edge */
type Reversed = { x: boolean; y: boolean };

/** A view's translate measured from the plot's other edge, along each of `axes` */
function reverseView(
  { scale, translate }: TransformView,
  size: { width: number; height: number },
  axes: Reversed | undefined
): TransformView {
  return {
    scale,
    translate: {
      x: axes?.x ? size.width * (1 - scale) - translate.x : translate.x,
      y: axes?.y ? size.height * (1 - scale) - translate.y : translate.y,
    },
  };
}

/**
 * The view with `target` placed in a plot of `size`, as `fitTransform()`, `target` being where it's
 * drawn at the view `from`.  Its center alone (no size) keeps the zoom at `scale`.
 */
export function fitView(
  center: { x: number; y: number },
  rect: { width: number; height: number } | undefined,
  size: { width: number; height: number },
  {
    from,
    scale,
    scaleExtent,
    reversed,
    ...options
  }: TransformFitOptions & {
    from: TransformView;
    scale: number;
    scaleExtent?: [number, number];
    reversed?: Reversed;
  }
): TransformView {
  const drawn = reverseView(from, size, reversed);
  const { width, height } = rect ?? { width: 0, height: 0 };
  // What fits it goes on top of the view it's drawn at
  const fitted = fitTransform(
    { x: center.x - width / 2, y: center.y - height / 2, width, height },
    size,
    {
      ...options,
      maxScale: options.maxScale != null ? options.maxScale / drawn.scale : undefined,
      scale: rect ? undefined : scale / drawn.scale,
      scaleExtent: scaleExtent && [scaleExtent[0] / drawn.scale, scaleExtent[1] / drawn.scale],
    }
  );
  return reverseView(
    {
      scale: fitted.scale * drawn.scale,
      translate: {
        x: fitted.translate.x + drawn.translate.x * fitted.scale,
        y: fitted.translate.y + drawn.translate.y * fitted.scale,
      },
    },
    size,
    reversed
  );
}

/**
 * The view `initial` opens at, in a plot of `size`, or `null` while there's no size to fit to (ex.
 * the chart is hidden) or it gives none
 */
export function resolveInitialView(
  initial: (args: TransformInitialArgs) => Partial<TransformView> | null | undefined,
  size: { width: number; height: number },
  scaleExtent?: [number, number],
  reversed?: Reversed
): TransformView | null {
  if (!(size.width > 0 && size.height > 0)) return null;
  const view = initial({
    width: size.width,
    height: size.height,
    fit: (rect, options) =>
      reverseView(fitTransform(rect, size, { ...options, scaleExtent }), size, reversed),
  });
  if (!view) return null;
  return { scale: view.scale ?? 1, translate: view.translate ?? { x: 0, y: 0 } };
}
