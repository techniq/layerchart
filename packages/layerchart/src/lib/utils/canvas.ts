import type { ClassValue } from 'svelte/elements';
import memoize from 'memoize';
import { clsx } from 'clsx';
import type { PatternShape } from '$lib/components/Pattern/Pattern.svelte';
import { roundedRectPath } from './path.js';

/** @deprecated - use `isTransparentFill` instead */
export const DEFAULT_FILL = 'rgb(0, 0, 0)';

/**
 * Returns true if the fill color is effectively invisible (none, transparent, or alpha=0).
 * Used to skip canvas fill rendering for invisible fills.
 */
function isTransparentFill(fill: string): boolean {
  if (!fill || fill === 'none' || fill === 'transparent') return true;
  // Match rgba(..., 0) - alpha channel is 0 (fully transparent)
  return /rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*0\s*\)/.test(fill);
}

/**
 * Returns true if a style value cannot be assigned directly to a canvas
 * context and must first be resolved through the hidden `<svg>` helper —
 * specifically `var(...)` references and the `currentColor` keyword.
 */
function needsCSSResolution(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  return value.includes('var(') || value.toLowerCase() === 'currentcolor';
}

const CANVAS_STYLES_ELEMENT_ID = '__layerchart_canvas_styles_id';

/**
 * Parse an inline CSS style string into a StyleOptions object.
 * Converts kebab-case properties to camelCase (e.g., 'stroke-dasharray' -> 'strokeDasharray')
 */
export function parseStyleString(styleString: string | null | undefined): StyleOptions {
  if (!styleString) return {};

  const styles: Record<string, string> = {};

  // Split by semicolons and process each declaration
  const declarations = styleString.split(';').filter((s) => s.trim());

  for (const declaration of declarations) {
    const colonIndex = declaration.indexOf(':');
    if (colonIndex === -1) continue;

    const property = declaration.slice(0, colonIndex).trim();
    const value = declaration.slice(colonIndex + 1).trim();

    if (!property || !value) continue;

    // Convert kebab-case to camelCase (e.g., 'stroke-dasharray' -> 'strokeDasharray')
    const camelProperty = property.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());

    styles[camelProperty] = value;
  }

  return styles as StyleOptions;
}

type StyleOptions = Partial<
  Omit<CSSStyleDeclaration, 'fillOpacity' | 'strokeOpacity' | 'strokeWidth' | 'opacity'> & {
    fillOpacity?: number | string;
    strokeOpacity?: number | string;
    strokeWidth?: number | string;
    opacity?: number | string;
  }
>;

export type ComputedStylesOptions = {
  styles?: StyleOptions;
  classes?: ClassValue | null;
  /** Inline style string (e.g., 'stroke-dasharray: 6 4') - will be parsed and merged with styles */
  style?: string | null;
};

const supportedStyles = [
  'fill',
  'fillOpacity',
  'stroke',
  'strokeOpacity',
  'strokeWidth',
  'strokeDasharray',
  'opacity',
  'fontStyle',
  'fontWeight',
  'fontSize',
  'fontFamily',
  'letterSpacing',
  'textAnchor',
  'textAlign',
  'paintOrder',
] as const;

/**
 * Appends or reuses `<svg>` element below `<canvas>` to resolve CSS variables and classes (ex. `stroke: var(--color-primary)` => `stroke: rgb(...)` )
 */
export function _getComputedStyles(
  canvas: HTMLCanvasElement,
  { styles, classes }: ComputedStylesOptions = {}
) {
  // Server-side: no DOM available, return styles with sensible defaults
  if (typeof document === 'undefined') {
    const merged = { ...styles } as CSSStyleDeclaration;
    if (!merged.fontSize) merged.fontSize = '10px';
    if (!merged.fontFamily) merged.fontFamily = 'sans-serif';
    return merged;
  }

  // console.count(`getComputedStyles: ${getComputedStylesKey(canvas, { styles, classes })}`);
  try {
    // Get or create `<svg>` below `<canvas>`
    let svg = document.getElementById(CANVAS_STYLES_ELEMENT_ID) as SVGElement | null;

    if (!svg) {
      svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('id', CANVAS_STYLES_ELEMENT_ID);
      svg.style.display = 'none';
      // Add `<svg>` next to `<canvas>` to allow same scope resolution for CSS variables
      canvas.after(svg);
    }
    svg = svg!; // guarantee SVG is set

    // Remove any previously set styles or classes.  Not able to do as part of cleanup below as `window.getComputedStyles()` appearing to be lazily read and removing `style` results in incorrect values, and copying result is very slow
    svg.removeAttribute('style');
    svg.removeAttribute('class');

    // Add styles and class to svg element
    if (styles) {
      Object.assign(svg.style, styles);
    }
    // Make sure `<svg>` is not visible
    svg.style.display = 'none';

    if (classes) {
      svg.setAttribute(
        'class',
        clsx(classes)
          .split(' ')
          .filter((s) => !s.startsWith('transition-'))
          .join(' ')
      );
    }

    // Capture copy to enable memoization and avoid capturing all styles (which is very slow)
    const computedStyles = supportedStyles.reduce((acc, style) => {
      acc[style] = window.getComputedStyle(svg)[style];
      return acc;
    }, {} as CSSStyleDeclaration);

    return computedStyles;
  } catch (e) {
    console.error('Unable to get computed styles', e);
    return {} as CSSStyleDeclaration;
  }
}

function getComputedStylesKey(
  canvas: HTMLCanvasElement,
  { styles, classes }: ComputedStylesOptions = {}
) {
  return JSON.stringify({ canvasId: canvas.id, styles, classes });
}

export const getComputedStyles = memoize(_getComputedStyles, {
  cacheKey: ([canvas, styleOptions]) => {
    return getComputedStylesKey(canvas, styleOptions);
  },
});

/** Set the font (and letter spacing) text is drawn, and measured, in */
export function setTextFont(
  ctx: CanvasRenderingContext2D,
  {
    fontStyle,
    fontWeight,
    fontSize,
    fontFamily,
    letterSpacing,
  }: Pick<
    StyleOptions,
    'fontStyle' | 'fontWeight' | 'fontSize' | 'fontFamily' | 'letterSpacing'
  > = {}
) {
  // Built rather than using `computedStyles.font`, to fix/workaround `tabular-nums` returning `null`
  ctx.font = [
    fontStyle === 'normal' ? '' : fontStyle,
    fontWeight,
    fontSize || '10px',
    fontFamily || 'sans-serif',
  ]
    .filter(Boolean)
    .join(' ');
  // (After the font, as an `em` is its size.  Not in every browser, nor on the server)
  if ('letterSpacing' in ctx) {
    const spacing = !letterSpacing || letterSpacing === 'normal' ? '0px' : letterSpacing;
    if (ctx.letterSpacing !== spacing) ctx.letterSpacing = spacing;
  }
}

/** Render onto canvas context.  Supports CSS variables and classes by tranferring to hidden `<svg>` element before retrieval) */
function render(
  ctx: CanvasRenderingContext2D,
  render: {
    stroke: (ctx: CanvasRenderingContext2D) => void;
    fill: (ctx: CanvasRenderingContext2D) => void;
    /** The shape's bounding box, as a matrix from the unit square to it (for box paints) */
    box?: () => DOMMatrix | null;
    /** Fill the shape with the context transformed by `box`'s matrix, the shape kept in place */
    fillBox?: (ctx: CanvasRenderingContext2D, box: DOMMatrix) => void;
  },
  styleOptions: ComputedStylesOptions = {},
  {
    applyText,
  }: {
    applyText?: boolean;
  } = {}
) {
  // console.count('render');

  // Parse inline style string and merge with styles object
  const parsedInlineStyles = parseStyleString(styleOptions.style);
  const mergedStyles = { ...styleOptions.styles, ...parsedInlineStyles };

  // TODO: Consider memoizing?  How about reactiving to CSS variable changes (light/dark mode toggle)
  let resolvedStyles: StyleOptions;
  if (
    typeof document === 'undefined' ||
    (styleOptions.classes == null && !Object.values(mergedStyles).some(needsCSSResolution))
  ) {
    // Skip resolving styles if running on server (no DOM), or no classes are provided and no styles need CSS resolution (`var(...)` / `currentColor`)
    resolvedStyles = mergedStyles;

    // On server, provide sensible defaults for styles that would normally come from CSS
    if (typeof document === 'undefined') {
      if (!resolvedStyles.stroke && !resolvedStyles.fill) {
        resolvedStyles = { ...resolvedStyles, stroke: 'black' };
      }
    }
  } else {
    // Remove constant non-css variable properties (ex. `strokeWidth: 0.5`, `fill: #123456`) as not needed and improves memoization cache hit
    const { constantStyles, variableStyles } = Object.entries(mergedStyles).reduce<{
      constantStyles: StyleOptions;
      variableStyles: StyleOptions;
    }>(
      (acc, [key, value]) => {
        if (needsCSSResolution(value)) {
          (acc.variableStyles as any)[key] = value;
        } else if (typeof value === 'number' || typeof value === 'string') {
          (acc.constantStyles as any)[key] = value;
        }
        return acc;
      },
      { constantStyles: {} as StyleOptions, variableStyles: {} as StyleOptions }
    );

    const computedStyles = getComputedStyles(ctx.canvas, {
      styles: variableStyles,
      classes: styleOptions.classes,
    });
    resolvedStyles = { ...computedStyles, ...constantStyles };
  }

  // Adhere to CSS paint order: https://developer.mozilla.org/en-US/docs/Web/CSS/paint-order
  const paintOrder =
    resolvedStyles?.paintOrder === 'stroke' ? ['stroke', 'fill'] : ['fill', 'stroke'];

  // (`0` too, ex. a label about to fade in, but not an empty one: a class's that sets none)
  const opacity = resolvedStyles?.opacity;
  if (opacity != null && String(opacity) !== '') {
    ctx.globalAlpha *= Number(opacity);
  }

  // font/text properties can be expensive to set (not sure why), so only apply if needed (renderText())
  if (applyText) {
    // Text properties — use defaults for server-side rendering where computed styles aren't available
    setTextFont(ctx, resolvedStyles);

    if (resolvedStyles.textAnchor === 'middle') {
      ctx.textAlign = 'center';
    } else if (resolvedStyles.textAnchor === 'end') {
      ctx.textAlign = 'right';
    } else if (resolvedStyles.textAnchor === 'start') {
      ctx.textAlign = 'left';
    } else if (resolvedStyles.textAlign) {
      ctx.textAlign = resolvedStyles.textAlign as CanvasTextAlign;
    }
    // If textAnchor/textAlign are unset, ctx.textAlign retains its pre-set value (e.g. from Text.svelte)

    // TODO: Handle `textBaseline` / `verticalAnchor` (Text)
    // ctx.textBaseline = 'top';
    // ctx.textBaseline = 'middle';
    // ctx.textBaseline = 'bottom';
    // ctx.textBaseline = 'alphabetic';
    // ctx.textBaseline = 'hanging';
    // ctx.textBaseline = 'ideographic';
  }

  // Dashed lines (supports both comma and space separators, e.g., "2,2" or "2 2")
  if (resolvedStyles.strokeDasharray && resolvedStyles.strokeDasharray !== 'none') {
    const dashArray = resolvedStyles.strokeDasharray
      .split(/[\s,]+/)
      .filter((s) => s.length > 0)
      .map((s) => Number(s.replace('px', '')));
    if (dashArray.length > 0 && dashArray.every((n) => !isNaN(n))) {
      ctx.setLineDash(dashArray);
    }
  }

  for (const attr of paintOrder) {
    if (attr === 'fill') {
      const fill =
        styleOptions.styles?.fill &&
        ((typeof CanvasGradient !== 'undefined' &&
          (styleOptions.styles?.fill as any) instanceof CanvasGradient) ||
          (typeof CanvasPattern !== 'undefined' &&
            (styleOptions.styles?.fill as any) instanceof CanvasPattern) ||
          !needsCSSResolution(styleOptions.styles?.fill))
          ? styleOptions.styles.fill
          : resolvedStyles?.fill;

      if (fill && !isTransparentFill(fill)) {
        const currentGlobalAlpha = ctx.globalAlpha;

        const fillOpacity = Number(resolvedStyles?.fillOpacity);
        ctx.globalAlpha *= isNaN(fillOpacity) ? 1 : fillOpacity;

        // A gradient laid out in the shape's bounding box (see `setBoxPaint`)
        const paint = boxPaints.get(fill as unknown as object);
        const box = paint ? (render.box?.() ?? canvasBox(ctx)) : null;
        if (paint && box && render.fillBox) {
          ctx.fillStyle = fill;
          render.fillBox(ctx, box);
        } else {
          ctx.fillStyle = paint && box ? boxGradient(ctx, paint, box) : fill;
          render.fill(ctx);
        }

        // Restore in case it was modified by `fillOpacity`
        ctx.globalAlpha = currentGlobalAlpha;
      }
    } else if (attr === 'stroke') {
      const stroke =
        styleOptions.styles?.stroke &&
        ((typeof CanvasGradient !== 'undefined' &&
          (styleOptions.styles?.stroke as any) instanceof CanvasGradient) ||
          !needsCSSResolution(styleOptions.styles?.stroke))
          ? styleOptions.styles?.stroke
          : resolvedStyles?.stroke;

      if (stroke && !['none'].includes(stroke)) {
        const currentGlobalAlpha = ctx.globalAlpha;

        const strokeOpacity = Number(resolvedStyles?.strokeOpacity);
        if (!isNaN(strokeOpacity) && strokeOpacity !== 1) {
          ctx.globalAlpha *= strokeOpacity;
        }

        ctx.lineWidth =
          typeof resolvedStyles?.strokeWidth === 'string'
            ? Number(resolvedStyles?.strokeWidth?.replace('px', ''))
            : (resolvedStyles?.strokeWidth ?? 1);

        // A box paint along the shape's bounding box, its ends placed there (exact for its fill)
        const paint = boxPaints.get(stroke as unknown as object);
        const box = paint ? (render.box?.() ?? canvasBox(ctx)) : null;
        ctx.strokeStyle = paint && box ? boxGradient(ctx, paint, box) : stroke;
        render.stroke(ctx);

        // Restore in case it was modified by `strokeOpacity`
        ctx.globalAlpha = currentGlobalAlpha;
      }
    }
  }
}

/** Render SVG path data onto canvas context.  Supports CSS variables and classes by tranferring to hidden `<svg>` element before retrieval) */
export function renderPathData(
  ctx: CanvasRenderingContext2D,
  pathData: string | null | undefined,
  styleOptions: ComputedStylesOptions = {}
) {
  renderPath2D(ctx, new Path2D(pathData ?? ''), styleOptions, () => pathBox(pathData));
}

/**
 * Render a `Path2D` onto canvas context, styled as `renderPathData()` does.  `box` is its bounding
 * box, for gradient paints (else the canvas's).  `transform` places the path's own units (ex. a
 * tile's) on the context, without copying the path, its lines' widths and dashes not scaled by it.
 */
export function renderPath2D(
  ctx: CanvasRenderingContext2D,
  path: Path2D,
  styleOptions: ComputedStylesOptions = {},
  box?: () => DOMMatrix | null,
  transform?: DOMMatrix
) {
  // Through `transform`, with its lines as wide (and dashed) as they'd be without it
  const placed = (draw: (ctx: CanvasRenderingContext2D) => void) =>
    transform
      ? (ctx: CanvasRenderingContext2D) => {
          const scale = Math.sqrt(Math.abs(transform.a * transform.d - transform.b * transform.c));
          ctx.save();
          ctx.transform(
            transform.a,
            transform.b,
            transform.c,
            transform.d,
            transform.e,
            transform.f
          );
          if (scale > 0) {
            ctx.lineWidth /= scale;
            ctx.setLineDash(ctx.getLineDash().map((length) => length / scale));
            ctx.lineDashOffset /= scale;
          }
          draw(ctx);
          ctx.restore();
        }
      : draw;
  render(
    ctx,
    {
      fill: placed((ctx) => ctx.fill(path)),
      stroke: placed((ctx) => ctx.stroke(path)),
      box,
      fillBox: (ctx, box) => {
        // The path drawn back where it was through the box's matrix
        const inBox = new Path2D();
        inBox.addPath(path, transform ? box.inverse().multiply(transform) : box.inverse());
        ctx.save();
        ctx.transform(box.a, box.b, box.c, box.d, box.e, box.f);
        ctx.fill(inBox);
        ctx.restore();
      },
    },
    styleOptions
  );
}

export function renderText(
  ctx: CanvasRenderingContext2D,
  text: string | number | null | undefined,
  coords: { x: number; y: number },
  styleOptions: ComputedStylesOptions = {}
) {
  if (text) {
    render(
      ctx,
      {
        fill: (ctx) => ctx.fillText(text.toString(), coords.x, coords.y),
        stroke: (ctx) => ctx.strokeText(text.toString(), coords.x, coords.y),
        box: () => {
          const m = ctx.measureText(text.toString());
          return boxMatrix(
            coords.x - m.actualBoundingBoxLeft,
            coords.y - m.actualBoundingBoxAscent,
            m.actualBoundingBoxLeft + m.actualBoundingBoxRight,
            m.actualBoundingBoxAscent + m.actualBoundingBoxDescent
          );
        },
      },
      styleOptions,
      { applyText: true }
    );
  }
}

/** A letter of text laid along a path: where its middle is, and the way it's turned (radians) */
export type TextGlyph = { text: string; x: number; y: number; angle: number };

/**
 * Text laid letter by letter along a path (as an SVG `textPath`): each centered at its point and
 * turned, on `baseline`.  Every letter's halo (stroke) is drawn before any letter, so one doesn't
 * cut into the next.
 */
export function renderTextAlong(
  ctx: CanvasRenderingContext2D,
  glyphs: TextGlyph[],
  baseline: CanvasTextBaseline,
  styleOptions: ComputedStylesOptions = {}
) {
  if (!glyphs.length) return;
  const each = (draw: (text: string) => void) => {
    ctx.textAlign = 'center';
    ctx.textBaseline = baseline;
    for (const glyph of glyphs) {
      ctx.save();
      ctx.translate(glyph.x, glyph.y);
      ctx.rotate(glyph.angle);
      draw(glyph.text);
      ctx.restore();
    }
  };
  render(
    ctx,
    {
      fill: (ctx) => each((text) => ctx.fillText(text, 0, 0)),
      stroke: (ctx) => each((text) => ctx.strokeText(text, 0, 0)),
    },
    styleOptions,
    { applyText: true }
  );
}

export function renderRect(
  ctx: CanvasRenderingContext2D,
  coords: {
    x: number;
    y: number;
    width: number;
    height: number;
    rx?: number;
    ry?: number;
    /** Per-corner radii [tl, tr, br, bl]. Takes precedence over `rx`/`ry`. */
    corners?: [number, number, number, number];
  },
  styleOptions: ComputedStylesOptions = {}
) {
  const { x, y, width, height, corners } = coords;
  const rx = coords.rx ?? 0;
  const ry = coords.ry ?? rx; // Default ry to rx if not provided (SVG behavior)
  const perCorner = corners && !corners.every((c) => c === corners[0]);

  // No rounding - use simple rect methods
  if (!perCorner && rx === 0 && ry === 0 && !corners) {
    render(
      ctx,
      {
        fill: (ctx) => ctx.fillRect(x, y, width, height),
        stroke: (ctx) => ctx.strokeRect(x, y, width, height),
        box: () => boxMatrix(x, y, width, height),
        fillBox: (ctx, box) => {
          ctx.beginPath();
          ctx.rect(x, y, width, height);
          fillIn(ctx, box);
        },
      },
      styleOptions
    );
    return;
  }

  // Try native roundRect if available (modern browsers)
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, corners ?? [rx, ry]);
    render(
      ctx,
      {
        fill: (ctx) => ctx.fill(),
        stroke: (ctx) => ctx.stroke(),
        box: () => boxMatrix(x, y, width, height),
        fillBox: fillIn,
      },
      styleOptions
    );
    ctx.closePath();
    return;
  }

  // Fallback: use path rendering for rounded corners
  if (corners) {
    const pathData = roundedRectPath(x, y, width, height, corners);
    renderPathData(ctx, pathData, styleOptions);
    return;
  }

  // Clamp radii to half the width/height
  const clampedRx = Math.min(rx, width / 2);
  const clampedRy = Math.min(ry, height / 2);

  // Build rounded rect path: start at top-left (after corner), go clockwise
  const pathData = [
    `M${x + clampedRx},${y}`, // Move to top-left (after corner)
    `h${width - 2 * clampedRx}`, // Top edge
    `a${clampedRx},${clampedRy} 0 0 1 ${clampedRx},${clampedRy}`, // Top-right corner
    `v${height - 2 * clampedRy}`, // Right edge
    `a${clampedRx},${clampedRy} 0 0 1 ${-clampedRx},${clampedRy}`, // Bottom-right corner
    `h${2 * clampedRx - width}`, // Bottom edge
    `a${clampedRx},${clampedRy} 0 0 1 ${-clampedRx},${-clampedRy}`, // Bottom-left corner
    `v${2 * clampedRy - height}`, // Left edge
    `a${clampedRx},${clampedRy} 0 0 1 ${clampedRx},${-clampedRy}`, // Top-left corner
    'z', // Close path
  ].join(' ');

  renderPathData(ctx, pathData, styleOptions);
}

export function renderCircle(
  ctx: CanvasRenderingContext2D,
  coords: { cx: number; cy: number; r: number },
  styleOptions: ComputedStylesOptions = {}
) {
  ctx.beginPath();
  ctx.arc(coords.cx, coords.cy, coords.r, 0, 2 * Math.PI);
  render(
    ctx,
    {
      fill: (ctx) => {
        ctx.fill();
      },
      stroke: (ctx) => {
        ctx.stroke();
      },
      box: () => boxMatrix(coords.cx - coords.r, coords.cy - coords.r, 2 * coords.r, 2 * coords.r),
      fillBox: fillIn,
    },
    styleOptions
  );
  ctx.closePath();
}

export function renderEllipse(
  ctx: CanvasRenderingContext2D,
  coords: { cx: number; cy: number; rx: number; ry: number; rotate?: number },
  styleOptions: ComputedStylesOptions = {}
) {
  ctx.beginPath();
  const rotation = ((coords.rotate ?? 0) * Math.PI) / 180;
  ctx.ellipse(coords.cx, coords.cy, coords.rx, coords.ry, rotation, 0, 2 * Math.PI);
  render(
    ctx,
    {
      fill: (ctx) => {
        ctx.fill();
      },
      stroke: (ctx) => {
        ctx.stroke();
      },
      // Its own box, turned with it (as an SVG `<ellipse>`'s with a `rotate` transform)
      box: () =>
        new DOMMatrix()
          .translate(coords.cx, coords.cy)
          .rotate(coords.rotate ?? 0)
          .multiply(boxMatrix(-coords.rx, -coords.ry, 2 * coords.rx, 2 * coords.ry)),
      fillBox: fillIn,
    },
    styleOptions
  );
  ctx.closePath();
}

/** Clear canvas accounting for Canvas `context.translate(...)` */
export function clearCanvasContext(
  ctx: CanvasRenderingContext2D,
  options: {
    containerWidth: number;
    containerHeight: number;
    padding: {
      top: number;
      bottom: number;
      left: number;
      right: number;
    };
  }
) {
  // Clear with negative offset due to Canvas `context.translate(...)`
  ctx.clearRect(
    -options.padding.left,
    -options.padding.top,
    options.containerWidth,
    options.containerHeight
  );
}

/**
	Scales a canvas for high DPI / retina displays.
  @see: https://developer.mozilla.org/en-US/docs/Web/API/Window/devicePixelRatio#examples
  @see: https://web.dev/articles/canvas-hidipi
*/
export function scaleCanvas(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const devicePixelRatio = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

  ctx.canvas.width = width * devicePixelRatio;
  ctx.canvas.height = height * devicePixelRatio;

  ctx.canvas.style.width = `${width}px`;
  ctx.canvas.style.height = `${height}px`;

  ctx.scale(devicePixelRatio, devicePixelRatio);
  return { width: ctx.canvas.width, height: ctx.canvas.height };
}

/** Get pixel color (r,g,b,a) at canvas coordinates */
export function getPixelColor(ctx: CanvasRenderingContext2D, x: number, y: number) {
  const dpr = (typeof window !== 'undefined' ? window.devicePixelRatio : null) ?? 1;
  const imageData = ctx.getImageData(x * dpr, y * dpr, 1, 1);
  const [r, g, b, a] = imageData.data;
  return { r, g, b, a };
}

export function _createLinearGradient(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  stops: { offset: number; color: string }[]
) {
  const gradient = ctx.createLinearGradient(x0, y0, x1, y1);

  for (const { offset, color } of stops) {
    gradient.addColorStop(offset, color);
  }

  return gradient;
}

/** Create linear gradient and memoize result to fix reactivity */
export const createLinearGradient = memoize(_createLinearGradient, {
  cacheKey: (args) => JSON.stringify(args.slice(1)), // Ignore `ctx` argument
});

export function _createPattern(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  shapes: PatternShape[],
  background?: string
) {
  const patternCanvas = document.createElement('canvas');
  const patternCtx = patternCanvas.getContext('2d')!;

  // Add pattern canvas to DOM to allow computed styles to be read (`getComputedStyles()`)
  ctx.canvas.after(patternCanvas);

  // Render the pattern at the device pixel ratio so the bitmap tile is
  // sharp on high-DPI screens. Chrome samples patterns in the canvas's
  // user (post-transform) coordinate space, so 1 source pixel = 1 user px
  // by default — without DPR-scaling the bitmap, a 12 logical-px tile is
  // sampled from 12 source pixels, leaving each device pixel of fill to
  // be interpolated from a 1/dpr-th of a source pixel (blurry). Drawing
  // at DPR resolution and scaling the pattern back down to user space at
  // fill time keeps tiles sharp.
  const dpr = (typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1;
  patternCanvas.width = Math.max(1, Math.round(width * dpr));
  patternCanvas.height = Math.max(1, Math.round(height * dpr));
  patternCtx.scale(dpr, dpr);

  if (background) {
    patternCtx.fillStyle = background;
    if (boxPaints.has(background as unknown as object)) {
      // A box paint across the tile, as SVG lays out a pattern's background gradient
      patternCtx.beginPath();
      patternCtx.rect(0, 0, width, height);
      fillIn(patternCtx, boxMatrix(0, 0, width, height));
    } else {
      patternCtx.fillRect(0, 0, width, height);
    }
  }

  for (const shape of shapes) {
    patternCtx.save();
    if (shape.type === 'circle') {
      renderCircle(
        patternCtx,
        { cx: shape.cx, cy: shape.cy, r: shape.r },
        { styles: { fill: shape.fill, opacity: shape.opacity } }
      );
    } else if (shape.type === 'line') {
      renderPathData(patternCtx, shape.path, {
        styles: { stroke: shape.stroke, strokeWidth: shape.strokeWidth, opacity: shape.opacity },
      });
    } else if (shape.type === 'rect') {
      const rx = typeof shape.rx === 'string' ? toRectCornerPx(shape.rx, shape.width) : shape.rx;
      const ry =
        typeof shape.ry === 'string' ? toRectCornerPx(shape.ry, shape.height) : (shape.ry ?? rx);
      renderRect(
        patternCtx,
        { x: shape.x, y: shape.y, width: shape.width, height: shape.height, rx, ry },
        { styles: { fill: shape.fill, opacity: shape.opacity } }
      );
    }
    patternCtx.restore();
  }

  const pattern = ctx.createPattern(patternCanvas, 'repeat');

  // Scale-only matrix; no translate so the pattern anchors to the path's
  // local origin at fill time (matches SVG `patternUnits="userSpaceOnUse"`).
  // Use the *actual* bitmap pixel dimensions for the scale so rounding
  // `width * dpr` to an integer doesn't accumulate drift across tiles.
  if (pattern) {
    const sx = width / patternCanvas.width;
    const sy = height / patternCanvas.height;
    pattern.setTransform(new DOMMatrix([sx, 0, 0, sy, 0, 0]));
  }

  // Cleanup
  ctx.canvas.parentElement?.removeChild(patternCanvas);

  return pattern;
}

/** Create pattern and memoize result to fix reactivity */
export const createPattern = memoize(_createPattern, {
  // Ignore `ctx` argument, and tell gradient backgrounds apart (each stringifies as `{}`)
  cacheKey: (args) =>
    JSON.stringify(args.slice(1), (_key, value) =>
      value && typeof value === 'object' && !Array.isArray(value) && !isPlainObject(value)
        ? `paint:${paintId(value)}`
        : value
    ),
});

function toRectCornerPx(value: string, max: number): number {
  if (value.endsWith('%')) {
    const pct = parseFloat(value);
    if (!Number.isFinite(pct)) return 0;
    return (max / 2) * (pct / 100);
  }
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : 0;
}

/** Darken an extruded shape's side faces (see `extrudeRings`), drawn over the sides */
export function renderExtrudedShades(
  ctx: CanvasRenderingContext2D,
  shades: Array<{ d: string; opacity: number }>,
  opacity = 1
) {
  ctx.save();
  ctx.globalAlpha *= opacity;
  for (const side of shades) {
    ctx.fillStyle = `rgba(0,0,0,${side.opacity})`;
    ctx.fill(new Path2D(side.d));
  }
  ctx.restore();
}

/** A gradient laid out in a shape's bounding box: its ends 0 to 1 across and down it */
export type BoxPaint = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stops: { offset: number; color: string }[];
};

const boxPaints = new WeakMap<object, BoxPaint>();

/**
 * Mark `gradient` (made in the unit square, from `paint`'s ends) as laid out in the bounding box
 * of each shape it paints, as SVG's `objectBoundingBox` gradients are: shapes fill with the context
 * transformed to their box, so its stripes stretch with it as SVG's do
 */
export function setBoxPaint(gradient: CanvasGradient, paint: BoxPaint) {
  boxPaints.set(gradient, paint);
}

/** The matrix taking the unit square to a box (drawn either way round, an empty side a pixel wide) */
function boxMatrix(x: number, y: number, width: number, height: number) {
  if (width < 0) [x, width] = [x + width, -width];
  if (height < 0) [y, height] = [y + height, -height];
  return new DOMMatrix([width || 1, 0, 0, height || 1, x, y]);
}

/** The canvas' own box, for a box paint on a shape whose box isn't known */
function canvasBox(ctx: CanvasRenderingContext2D) {
  return boxMatrix(0, 0, ctx.canvas.clientWidth, ctx.canvas.clientHeight);
}

/** Fill the current path with the context transformed by `box` (the path stays where it is) */
function fillIn(ctx: CanvasRenderingContext2D, box: DOMMatrix) {
  ctx.save();
  ctx.transform(box.a, box.b, box.c, box.d, box.e, box.f);
  ctx.fill();
  ctx.restore();
}

/** A box paint with its ends placed in `box` (for strokes and text, which can't be transformed) */
function boxGradient(ctx: CanvasRenderingContext2D, paint: BoxPaint, box: DOMMatrix) {
  const start = box.transformPoint({ x: paint.x1, y: paint.y1 });
  const end = box.transformPoint({ x: paint.x2, y: paint.y2 });
  return createLinearGradient(ctx, start.x, start.y, end.x, end.y, paint.stops);
}

let measurePath: SVGPathElement | null = null;
const pathBoxes = new Map<string, DOMMatrix | null>();

/** Path data's bounding box (measured by an SVG `<path>`, once per path) */
function pathBox(pathData: string | null | undefined) {
  if (!pathData || typeof document === 'undefined') return null;
  let box = pathBoxes.get(pathData);
  if (box === undefined) {
    if (!measurePath?.isConnected) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('aria-hidden', 'true');
      svg.style.cssText =
        'position:absolute;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none';
      measurePath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      svg.append(measurePath);
      document.body.append(svg);
    }
    measurePath!.setAttribute('d', pathData);
    const { x, y, width, height } = measurePath!.getBBox();
    box = boxMatrix(x, y, width, height);
    if (pathBoxes.size > 500) pathBoxes.clear();
    pathBoxes.set(pathData, box);
  }
  return box;
}

const paintIds = new WeakMap<object, number>();
let nextPaintId = 0;

/** An id for a paint object (ex. a `CanvasGradient`), to tell them apart in a cache key */
function paintId(paint: object) {
  let id = paintIds.get(paint);
  if (id === undefined) paintIds.set(paint, (id = nextPaintId++));
  return id;
}

function isPlainObject(value: object) {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
