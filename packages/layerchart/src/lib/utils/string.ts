import memoize, { memoizeClear } from 'memoize';

const MEASUREMENT_ELEMENT_ID = '__text_measurement_id';

function _getStringWidth(str: string, style?: CSSStyleDeclaration) {
  try {
    // Calculate length of each word to be used to determine number of words per line
    let textEl = document.getElementById(
      MEASUREMENT_ELEMENT_ID
    ) as unknown as SVGTextElement | null;
    if (!textEl) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.style.width = '0';
      svg.style.height = '0';
      svg.style.position = 'absolute';
      svg.style.top = '-100%';
      svg.style.left = '-100%';
      textEl = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      textEl.setAttribute('id', MEASUREMENT_ELEMENT_ID);
      svg.appendChild(textEl);
      document.body.appendChild(svg);
    }

    Object.assign(textEl.style, style);
    textEl.textContent = str;
    return textEl.getComputedTextLength();
  } catch (e) {
    return null;
  }
}

export const getStringWidth = memoize(_getStringWidth, {
  cacheKey: ([str, style]) => `${str}_${JSON.stringify(style)}`,
});

/** A font as measured at 100px, whatever size and spacing it's asked for in */
type FontAtHundred = {
  /** Its style, for the page to measure in */
  style: CSSStyleDeclaration;
  /** As a canvas's `font`, where it can be (else the page measures it) */
  font: string | null;
  /** Widths measured so far, shared by every style of the font */
  widths: Map<string, number>;
};

const atHundred = new WeakMap<object, FontAtHundred>();
const widthsByFont = new Map<string, Map<string, number>>();
let measuring: CanvasRenderingContext2D | null | undefined;
let measuringFont: string | undefined;

function fontAtHundred(style: Partial<CSSStyleDeclaration>): FontAtHundred {
  const { fontFamily, fontStyle, fontWeight, fontStretch, fontVariant, textTransform } = style;
  const plain = (value: string | undefined, ...values: string[]) =>
    !value || values.includes(value);
  const font =
    fontFamily &&
    plain(fontVariant, 'normal') &&
    plain(fontStretch, 'normal', '100%') &&
    plain(textTransform, 'none')
      ? `${fontStyle || 'normal'} ${fontWeight || 'normal'} 100px ${fontFamily}`
      : null;
  const base = {
    ...style,
    fontSize: '100px',
    letterSpacing: 'normal',
    wordSpacing: '0px',
  } as CSSStyleDeclaration;
  const key = font ?? JSON.stringify(base);
  let widths = widthsByFont.get(key);
  if (!widths) widthsByFont.set(key, (widths = new Map()));
  return { style: base, font, widths };
}

/** A line's width in a font at 100px: on a canvas, which (unlike the page) needn't be laid out for it */
function widthAtHundred(str: string, { style, font, widths }: FontAtHundred) {
  let width: number | null | undefined = widths.get(str);
  if (width != null) return width;
  if (font && measuring === undefined && typeof document !== 'undefined')
    measuring = document.createElement('canvas').getContext('2d');
  if (font && measuring) {
    // (Told apart by what it was set to, as it's read back in a form of its own)
    if (measuringFont !== font) measuring.font = measuringFont = font;
    // (Spaces as the page has them: as one, and none at the ends.  Words kerned each on its own, so
    // a hair wider than the page has a few, ex. `A T`)
    width = measuring.measureText(str.replace(/[ \t\r\n]+/g, ' ').replace(/^ | $/g, '')).width;
  } else {
    width = getStringWidth(str, style);
  }
  if (width != null) widths.set(str, width);
  return width;
}

/**
 * How wide a line of text measures in `style`, as `getStringWidth`, but measured once for every
 * size and scaled (text's width follows its font size), and without laying out the page: for many
 * texts, or ones whose size keeps changing (ex. map labels sized by the zoom).  As
 * `getStringWidth` without a font size in pixels.
 */
export function getStringWidthAtAnySize(str: string, style: Partial<CSSStyleDeclaration>) {
  const size = style.fontSize?.endsWith('px') ? Number.parseFloat(style.fontSize) : NaN;
  if (!(size > 0)) return getStringWidth(str, style as CSSStyleDeclaration);
  let font = atHundred.get(style);
  if (!font) atHundred.set(style, (font = fontAtHundred(style)));
  const width = widthAtHundred(str, font);
  if (width == null) return null;
  const pixels = (value: string | undefined) =>
    value?.endsWith('px') ? Number.parseFloat(value) : 0;
  // (Letter spacing after each character, word spacing at each space)
  const letters = [...str].length;
  const spaces = str.match(/[ \u00a0]/g)?.length ?? 0;
  return (
    (width * size) / 100 +
    pixels(style.letterSpacing) * letters +
    pixels(style.wordSpacing) * spaces
  );
}

/** Forget measured widths, ex. once a web font has loaded and the same text measures wider */
export function clearStringWidths() {
  memoizeClear(getStringWidth);
  for (const widths of widthsByFont.values()) widths.clear();
}

/** What decides how wide a line of text measures */
const FONT_STYLES = [
  'fontFamily',
  'fontSize',
  'fontStyle',
  'fontWeight',
  'fontStretch',
  'fontVariant',
  'letterSpacing',
  'wordSpacing',
  'textTransform',
] as const;

const textStyleProbes = new WeakMap<Element, SVGTextElement>();

/**
 * The font a `<text class={className} font-size={fontSize}>` renders in inside `container`, for `getTextRect()` to
 * measure with: classes, the font it inherits and CSS scoped to the chart all apply.  `fontSize`
 * is set as an attribute, as `<Text>` does, so a class still overrides it.  `style` is inline CSS
 * the text would inherit from where it renders (ex. a custom property a class reads, like
 * `Labels`' `--labels-font-size`).
 *
 * `undefined` without a DOM to ask (ex. SSR, or before the chart mounts).
 */
export function getTextStyle(
  container: Element | undefined,
  className: unknown,
  fontSize?: unknown,
  style?: string
): Partial<CSSStyleDeclaration> | undefined {
  if (!container || typeof window === 'undefined') return undefined;

  let text = textStyleProbes.get(container);
  if (!text?.isConnected) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText =
      'position:absolute;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none';
    text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    svg.appendChild(text);
    container.appendChild(svg);
    textStyleProbes.set(container, text);
  }

  // A per-datum (function) class or size can't apply to a probe — it measures without one
  text.setAttribute('class', typeof className === 'string' ? className : '');
  if (typeof fontSize === 'number' || typeof fontSize === 'string') {
    text.setAttribute('font-size', String(fontSize));
  } else text.removeAttribute('font-size');
  text.style.cssText = style ?? '';

  const computed = getComputedStyle(text);
  const font: Partial<CSSStyleDeclaration> = {};
  for (const key of FONT_STYLES) font[key] = computed[key];

  // Read, so stop posing as one: anything selecting the class (ex. `.lc-axis-tick-label`) would
  // find the probe too
  text.removeAttribute('class');
  text.removeAttribute('font-size');
  text.removeAttribute('style');
  return font;
}

type Rect = { x: number; y: number; width: number; height: number };

/**
 * Axis-aligned box enclosing `rect` after rotating it `degrees` about (`originX`, `originY`) —
 * the same rotation SVG's `rotate(deg, x, y)` applies.
 *
 * A rotated label still has to be compared as an axis-aligned box (that is all `occlude()` tests),
 * so it is widened to the box that contains it.  At 45° a long label takes far less horizontal
 * room than it does flat, and measuring it unrotated would drop neighbours that actually fit.
 */
function rotateRect(rect: Rect, degrees: number, originX: number, originY: number): Rect {
  if (!degrees) return rect;

  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);

  const corners = [
    [rect.x, rect.y],
    [rect.x + rect.width, rect.y],
    [rect.x, rect.y + rect.height],
    [rect.x + rect.width, rect.y + rect.height],
  ].map(([cx, cy]) => {
    const dx = cx - originX;
    const dy = cy - originY;
    return [originX + dx * cos - dy * sin, originY + dx * sin + dy * cos];
  });

  const xs = corners.map(([cx]) => cx);
  const ys = corners.map(([, cy]) => cy);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);

  return { x: minX, y: minY, width: Math.max(...xs) - minX, height: Math.max(...ys) - minY };
}

export type TextRectOptions = {
  /** Horizontal placement of `x` within the text. @default 'start' */
  textAnchor?: 'start' | 'middle' | 'end';
  /** Vertical placement of `y` within the text. @default 'middle' */
  verticalAnchor?: 'start' | 'middle' | 'end';
  /** Font size (px) — measures the width and sets the height. @default 16 */
  fontSize?: number;
  /**
   * The font to measure in, ex. from `getTextStyle()` — its `fontSize` takes the place of the
   * option above.  Without one, text measures in the page's font at `fontSize`.
   */
  style?: Partial<CSSStyleDeclaration>;
  /**
   * Measure the text once for every font size, scaling it (see `getStringWidthAtAnySize`): for
   * text whose size keeps changing.
   */
  anySize?: boolean;
  /** Height of each line when `text` is multiline. @default `fontSize` */
  lineHeight?: number;
  /** Additional offset applied to `x` / `y` (matching `<Text>`'s `dx` / `dy`). */
  dx?: number;
  dy?: number;
  /**
   * Degrees to rotate the text by, matching `<Text>`'s `rotate`.
   *
   * The result stays axis-aligned — it is the box *enclosing* the rotated text, which is what
   * `occlude()` needs.  Rotation is about (`x`, `y`) and deliberately ignores `dx`/`dy`, because
   * `<Text>` emits `rotate(deg, x, y)` and so pivots about the unoffset anchor.
   */
  rotate?: number;
};

/**
 * Bounding box (`{ x, y, width, height }`) of `text` anchored at (`x`, `y`) — matching
 * how `<Text>` positions it for the given `textAnchor`/`verticalAnchor`/`rotate`. Width is
 * measured with the same memoized metrics as `<Text>` (falling back to a character-count estimate
 * when the DOM is unavailable, e.g. during SSR), making it a convenient `bounds` for
 * `occlude()`.
 *
 * Pass an array to measure a multiline `<Text>` value: the box is as wide as the widest line and
 * as tall as the stack.
 */
export function getTextRect(
  text: string | string[],
  x: number,
  y: number,
  options: TextRectOptions = {}
) {
  const {
    style,
    textAnchor = 'start',
    verticalAnchor = 'middle',
    dx = 0,
    dy = 0,
    rotate = 0,
  } = options;
  const fontSize = Number.parseFloat(style?.fontSize ?? '') || options.fontSize || 16;
  const lineHeight = options.lineHeight ?? fontSize;
  const font = (style ?? { fontSize: `${fontSize}px` }) as CSSStyleDeclaration;

  const lines = Array.isArray(text) ? text : [text];
  const width = lines.reduce((widest, line) => {
    const lineWidth =
      (options.anySize ? getStringWidthAtAnySize(line, font) : getStringWidth(line, font)) ??
      line.length * fontSize * 0.6;
    return Math.max(widest, lineWidth);
  }, 0);
  const height = lines.length > 1 ? lineHeight * lines.length : fontSize;

  const ax = x + dx;
  const ay = y + dy;
  const rect = {
    x: textAnchor === 'end' ? ax - width : textAnchor === 'middle' ? ax - width / 2 : ax,
    y: verticalAnchor === 'end' ? ay - height : verticalAnchor === 'middle' ? ay - height / 2 : ay,
    width,
    height,
  };

  return rotateRect(rect, rotate, x, y);
}

export type RasterizeTextOptions = {
  fontSize?: string;
  fontWeight?: number;
  fontFamily?: string;
  textAlign?: CanvasTextAlign;
  textBaseline?: CanvasTextBaseline;
  spacing?: number;
  width?: number;
  height?: number;
  x?: number;
  y?: number;
};

export function rasterizeText(text: string, options: RasterizeTextOptions = {}) {
  const fontSize = options.fontSize ?? '200px';
  const fontWeight = options.fontWeight ?? 600;
  const fontFamily = options.fontFamily ?? 'sans-serif';
  const textAlign = options.textAlign ?? 'center';
  const textBaseline = options.textBaseline ?? 'middle';
  const spacing = options.spacing ?? 20;
  const width = options.width ?? 960;
  const height = options.height ?? 500;
  const x = options.x ?? width / 2;
  const y = options.y ?? height / 2;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext('2d')!;
  context.font = [fontWeight, fontSize, fontFamily].join(' ');
  context.textAlign = textAlign;
  context.textBaseline = textBaseline;

  const dx = context.measureText(text).width;
  const dy = +fontSize.replace('px', '');
  const bBox = [
    [x - dx / 2, y - dy / 2],
    [x + dx / 2, y + dy / 2],
  ];

  context.fillText(text, x, y);

  var imageData = context.getImageData(0, 0, width, height);

  var pixels = [];
  for (let x = bBox[0][0]; x < bBox[1][0]; x += spacing) {
    for (let y = bBox[0][1]; y < bBox[1][1]; y += spacing) {
      const pixel = getPixel(imageData, x, y);
      if (pixel[3] != 0) pixels.push([x, y]);
    }
  }

  return pixels;
}

function getPixel(imageData: ImageData, x: number, y: number) {
  var i = 4 * (Math.floor(x) + Math.floor(y) * imageData.width);
  var d = imageData.data;
  return [d[i], d[i + 1], d[i + 2], d[i + 3]];
}

export function toTitleCase(str: string) {
  return str.replace(/^\w/, (d) => d.toUpperCase());
}

const DEFAULT_ELLIPSIS = '…';

export type TruncateTextOptions = {
  /**
   * The maximum pixel width (optional if maxChars is provided).
   */
  maxWidth?: number;

  /**
   * CSS style for width calculation
   */
  style?: CSSStyleDeclaration;

  /**
   * The maximum character count
   */
  maxChars?: number;

  /**
   * Where to place the ellipsis: 'start', 'middle', or 'end'
   *
   * @default 'end'
   */
  position?: 'start' | 'middle' | 'end';

  /**
   * The character(s) to use as the ellipsis
   *
   * @default '…'
   */
  ellipsis?: string;
};

/**
 * Truncates a string to fit within a specified pixel width or character count.
 * If the string's width exceeds the maxWidth, it will be truncated. If the character
 * count exceeds maxChars, it will also be truncated.
 *
 * The ellipsis can be placed at the start, middle, or end of the string.
 */
export function truncateText(
  text: string,
  { position = 'end', ellipsis = DEFAULT_ELLIPSIS, maxWidth, style, maxChars }: TruncateTextOptions
): string {
  if (!text) return '';

  // no constraints, return original text
  if (maxWidth === undefined && maxChars === undefined) return text;

  // apply maxChars constraint first (if provided)
  let workingText = text;
  if (maxChars !== undefined && text.length > maxChars) {
    if (position === 'start') {
      workingText = ellipsis + text.slice(-maxChars);
    } else if (position === 'middle') {
      const half = Math.floor(maxChars / 2);
      workingText = text.slice(0, half) + ellipsis + text.slice(-half);
    } else {
      workingText = text.slice(0, maxChars) + ellipsis;
    }
  }

  // apply maxWidth constraint (if provided)
  if (maxWidth !== undefined) {
    const fullWidth = getStringWidth(workingText, style);
    // if width measurement fails or text fits, return current text
    if (fullWidth === null || fullWidth <= maxWidth) return workingText;

    const ellipsisWidth = getStringWidth(ellipsis, style) ?? 0;
    let availableWidth = maxWidth - ellipsisWidth;

    if (position === 'start') {
      let truncated = workingText.slice(ellipsis.length); // remove initial ellipsis if present
      let truncatedWidth = getStringWidth(truncated, style);
      while (truncatedWidth !== null && truncatedWidth > availableWidth && truncated.length > 0) {
        truncated = truncated.slice(1);
        truncatedWidth = getStringWidth(truncated, style);
      }
      return ellipsis + truncated;
    } else if (position === 'middle') {
      const halfWidth = availableWidth / 2;
      let left = '';
      let right = '';
      let bestLeft = '';
      let bestRight = '';

      for (let i = 0, j = workingText.length - 1; i < workingText.length && j >= 0; i++, j--) {
        const leftTest = workingText.slice(0, i + 1);
        const rightTest = workingText.slice(j);
        const leftWidth = getStringWidth(leftTest, style);
        const rightWidth = getStringWidth(rightTest, style);

        if (leftWidth !== null && leftWidth <= halfWidth) left = leftTest;
        if (rightWidth !== null && rightWidth <= halfWidth) right = rightTest;

        const combinedWidth = getStringWidth(left + ellipsis + right, style);
        if (combinedWidth !== null && combinedWidth <= maxWidth) {
          bestLeft = left; // longest valid left
          bestRight = right; // longest valid right
        } else {
          // we've exceed maxWidth, so break out
          break;
        }
      }
      return bestLeft + ellipsis + bestRight;
    } else {
      let truncated = workingText.slice(0, -ellipsis.length);
      let truncatedWidth = getStringWidth(truncated + ellipsis, style);
      while (truncatedWidth !== null && truncatedWidth > maxWidth && truncated.length > 0) {
        truncated = truncated.slice(0, -1);
        truncatedWidth = getStringWidth(truncated + ellipsis, style);
      }
      return truncated + ellipsis;
    }
  }

  return workingText;
}
