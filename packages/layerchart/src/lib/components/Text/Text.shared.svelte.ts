import { untrack } from 'svelte';
import type { SVGAttributes } from 'svelte/elements';

import type { Without } from '$lib/utils/types.js';
import type { DataDrivenStyleProps } from '$lib/utils/dataProp.js';
import { resolveDataProp, resolveGeoDataPair } from '$lib/utils/dataProp.js';
import { createMotion, createDataMotionMap, type MotionProp } from '$lib/utils/motion.svelte.js';
import { get } from '@layerstack/utils';
import { format as formatValue, type FormatType, type FormatConfig } from '@layerstack/utils';
import { clsx } from 'clsx';

import {
  getStringWidth,
  getTextStyle,
  truncateText,
  type TruncateTextOptions,
} from '$lib/utils/string.js';
import { fontsLoaded } from '$lib/utils/fonts.svelte.js';
import { getChartContext } from '$lib/contexts/chart.js';
import { getMarkData } from '$lib/contexts/facet.js';
import { getGeoContext } from '$lib/contexts/geo.js';
import type { ChartState } from '$lib/states/chart.svelte.js';
import type { GeoState } from '$lib/states/geo.svelte.js';
import { getLayerIsometric } from '$lib/contexts/isometric.js';
import { getLayerStretch } from '$lib/contexts/layer.js';
import { markLift, matrixToString, viewportMatrix as cancelView } from '$lib/utils/isometric.js';

/**
 * Check if a string looks like a CSS/SVG value (percentage, em, px, etc.)
 * rather than a data property accessor.
 */
function isCSSValue(value: string): boolean {
  return /^-?[\d.]+(%|em|rem|px|pt|cm|mm|in)?$/.test(value);
}

/**
 * Check if a Text prop value is a data-space prop.
 * Functions are always data props.
 * Strings are data props unless they look like CSS values (e.g. "50%", "1em").
 */
export function isTextDataProp(value: any): boolean {
  if (typeof value === 'function') return true;
  if (typeof value === 'string' && !isCSSValue(value)) return true;
  return false;
}

export type TextSegment = {
  value: string | number;
  class?: string;
};

export type TextPropsWithoutHTML = {
  /**
   * Text value to render.
   * - `number`: direct value
   * - `string`: in data mode, treated as a data property name (e.g. `"label"` → `d.label`);
   *   in pixel mode, used as literal text
   * - `function(d)`: accessor called per data item to get the text value
   *
   * @default 0
   */
  value?: string | number | ((d: any) => string | number);

  /**
   * Array of styled text segments for inline mixed styling.
   * Each segment has its own value and optional class.
   * Mutually exclusive with `value`.
   */
  segments?: TextSegment[];

  /**
   * Maximum width to occupy (approximate as words are not split)
   */
  width?: number;

  /**
   * x position of the text.
   * - `number`: pixel value (direct)
   * - `string` (CSS value like "50%"): SVG position value
   * - `string` (property name like "date"): data property, resolved via xScale
   * - `function(d)`: accessor called per data item, result passed through xScale
   *
   * @default 0
   */
  x?: string | number | ((d: any) => any);

  /**
   * Initial x position of the text (pixel mode only).
   *
   * @default x
   */
  initialX?: string | number;

  /**
   * y position of the text.
   * - `number`: pixel value (direct)
   * - `string` (CSS value like "50%"): SVG position value
   * - `string` (property name like "value"): data property, resolved via yScale
   * - `function(d)`: accessor called per data item, result passed through yScale
   *
   * @default 0
   */
  y?: string | number | ((d: any) => any);

  /**
   * Initial y position of the text (pixel mode only).
   *
   * @default y
   */
  initialY?: string | number;

  /**
   * dx offset of the text
   *
   * @default 0
   */
  dx?: string | number;

  /**
   * dy offset of the text
   *
   * @default 0
   */
  dy?: string | number;

  /**
   * Desired "line height" of the text, implemented as y offsets
   *
   * @default "1em"
   */
  lineHeight?: string;

  /**
   * Font size of the text. A number is treated as pixels; a string passes
   * through (e.g. `'12px'`, `'1.25em'`). When set, vertical centering math
   * derives `capHeight` from this value automatically (as `fontSize * 0.71`),
   * so per-item scaled labels with `verticalAnchor="middle"` align correctly
   * without an explicit `capHeight` override.
   */
  fontSize?: number | string;

  /**
   * Cap height of the text — used by vertical anchor math to align the text
   * to its visual center (as opposed to the font box). Defaults to `0.71em`,
   * but if `fontSize` is set, defaults to `fontSize * 0.71` so centering
   * stays correct as text scales.
   *
   * @default '0.71em' (or `fontSize * 0.71` when `fontSize` is set)
   */
  capHeight?: string;

  /**
   * Whether to scale the fontSize to accommodate the specified width
   *
   * @default false
   */
  scaleToFit?: boolean;

  /**
   * Horizontal text anchor
   *
   * @default 'start'
   */
  textAnchor?: 'start' | 'middle' | 'end' | 'inherit';

  /**
   * Vertical text anchor
   *
   * @default 'end'
   */
  verticalAnchor?: 'start' | 'middle' | 'end' | 'inherit';

  /**
   * The dominant baseline of the text.  Useful for aligning text to the baseline of the axis.
   *
   * @default 'auto'
   */
  dominantBaseline?:
    | 'auto'
    | 'text-before-edge'
    | 'text-after-edge'
    | 'middle'
    | 'hanging'
    | 'ideographic'
    | 'mathematical';

  /**
   * Rotational angle of the text
   */
  rotate?: number;

  /**
   * On an `isometric` chart, keep the text facing the viewer at its natural size rather than lying
   * on the floor.  `rotate` still turns it on screen.
   *
   * @default false
   */
  viewport?: boolean;

  /**
   * Height to raise the text off an `isometric` floor, defaulting to the chart's `z` in data mode.
   * - `string`: data property name, resolved via zScale
   * - `function(d)`: accessor called per data item, result passed through zScale
   * - `number`: pixel height (also in pixel mode)
   */
  z?: string | number | ((d: any) => any);

  /**
   * A bindable reference to the wrapping `<svg>` element.
   *
   * @bindable
   */
  svgRef?: SVGElement;

  /**
   * Props to pass to the wrapping `<svg>` element.
   */
  svgProps?: Omit<SVGAttributes<SVGElement>, 'children'>;

  /**
   * A bindable reference to the inner `<text>` element
   *
   * @bindable
   */
  ref?: SVGTextElement;

  /**
   * Format the displayed value. When set with `motion` and a numeric `value`,
   * the number will tween smoothly and be formatted for display.
   */
  format?: FormatType | FormatConfig;

  /** Motion configuration (pixel mode only). */
  motion?: MotionProp;

  /**
   * Whether to enable text truncation
   */
  truncate?: boolean | TruncateTextOptions;

  /**
   * A unique identifier for the SVG path element.
   * One is generated by default if not provided.
   *
   */
  pathId?: string;

  /**
   * The path to render the text along.
   */
  path?: string | null;

  /**
   * Specify the offset for the start of the text along the path.
   * Can be a percentage ('50%') or a length value.
   *
   * @default '0%'
   */
  startOffset?: string | number;

  /**
   * Data array to iterate over in data mode.
   * Falls back to chart context data when not provided.
   */
  data?: any[];

  /**
   * Key function for keyed {#each} rendering in data mode.
   *
   * @default (d, i) => i
   */
  key?: (d: any, index: number) => any;
} & DataDrivenStyleProps;

export type TextProps = TextPropsWithoutHTML &
  Without<SVGAttributes<SVGTextElement>, TextPropsWithoutHTML>;

const defaultKey = (_: any, i: number) => i;

export function getPathLength(pathRef: SVGPathElement | undefined) {
  if (pathRef && typeof pathRef.getTotalLength === 'function') {
    try {
      return pathRef.getTotalLength();
    } catch (e) {
      console.error('Error getting path length:', e);
      return 0;
    }
  }
  return 0;
}

/**
 * Convert css value to pixel value (ex. 0.71em => 11.36)
 */
export function getPixelValue(cssValue: number | string) {
  // TODO: Properly measure pixel values using DOM (handle inherited font size, zoom, etc)
  if (typeof cssValue === 'number') return cssValue;
  const result = cssValue.match(/([\d.]+)(\D+)/);
  const number = Number(result?.[1]);
  switch (result?.[2]) {
    case 'px':
      return number;
    case 'em':
    case 'rem':
      return number * 16;
    default:
      return 0;
  }
}

/**
 * Resolve the cap-height used by vertical-anchor math.
 *
 * Priority:
 *   1. Explicit `capHeight` prop
 *   2. `fontSize * 0.71` when `fontSize` is set (keeps centering correct as
 *      labels scale per-item)
 *   3. `'0.71em'` (legacy default — only correct for ~16px text since
 *      `getPixelValue` resolves `em` against 16, not the actual font-size)
 */
export function resolveCapHeight(
  capHeight: string | undefined,
  fontSize: number | string | undefined
): number | string {
  if (capHeight != null) return capHeight;
  if (fontSize != null) return getPixelValue(fontSize) * 0.71;
  return '0.71em';
}

export function isValidXOrY(xOrY: string | number | undefined) {
  return (typeof xOrY === 'number' && Number.isFinite(xOrY)) || typeof xOrY === 'string';
}

/** Build the standard `markInfo` payload used by every Text variant. */
export function textMarkInfo(props: TextProps, dataMode: boolean) {
  if (!dataMode) return {};
  return {
    data: props.data,
    x: typeof props.x === 'string' ? props.x : undefined,
    y: typeof props.y === 'string' ? props.y : undefined,
    color: typeof props.fill === 'string' ? props.fill : undefined,
  };
}

/**
 * Reactive state shared by every per-layer Text variant. Instantiate from
 * each `Text.svg.svelte` / `Text.canvas.svelte` / `Text.html.svelte`
 * component setup, passing a getter for the props.
 *
 * Per-layer specific bits (SVG `bind:this` refs, canvas's `render` function,
 * canvas-specific style measurement) stay in their respective `.svelte` files.
 */
export class TextState {
  #getProps: () => TextProps = () => ({}) as TextProps;

  /**
   * Memoized props — `#getProps()` allocates a fresh object (it spreads `rest`),
   * so calling it per derived meant ~30 allocations per instance per update.
   */
  #props: TextProps = $derived(this.#getProps());

  // Contexts
  chartCtx: ChartState = getChartContext();
  markData = getMarkData();
  geo: GeoState = getGeoContext();
  #layerIsometric = getLayerIsometric();

  #layerStretch = getLayerStretch();

  /**
   * What to cancel about the text's anchor, or `null` for nothing: the `isometric` view for
   * `viewport`, and a layer's stretch along one axis (`ignoreTransform="y"`), so it keeps its size
   */
  viewportMatrix = $derived.by(() => {
    const stretch = this.#layerStretch();
    if (stretch) return { a: 1 / stretch.x, b: 0, c: 0, d: 1 / stretch.y, e: 0, f: 0 };
    return this.#props.viewport ? cancelView(this.#layerIsometric()) : null;
  });

  /** `width` as the text measures it: stretched along with the layer it's in */
  #width = $derived.by(() => {
    const width = this.#props.width;
    const stretch = this.#layerStretch();
    return width != null && stretch ? width * stretch.x : width;
  });

  /** `viewportMatrix` applied about `(x, y)` as an SVG `transform`, or `''` */
  viewportTransform(x: number | string, y: number | string) {
    const m = this.viewportMatrix;
    // A CSS-valued position (ex. `"50%"`) has no pixel anchor to turn about
    if (!m || typeof x !== 'number' || typeof y !== 'number') return '';
    return `translate(${x},${y}) ${matrixToString(m)} translate(${-x},${-y})`;
  }

  /** The chart's `isometricLift` when the text has a height, else `null` */
  #lift = $derived.by(() =>
    markLift(this.chartCtx, this.#layerIsometric, this.#props.z, this.dataMode)
  );

  /** The text's height off the floor, in pixels */
  #resolveZ(d: any) {
    return this.chartCtx.heightOf(d, this.#props.z)[1];
  }

  // Path measurement (only meaningful for SVG layer where the textPath element exists)
  pathRef = $state<SVGPathElement>();

  // Data mode detection
  dataMode = $derived(
    this.#props.data != null || isTextDataProp(this.#props.x) || isTextDataProp(this.#props.y)
  );

  // Data resolution
  #resolvedData: any[] = $derived(this.dataMode ? this.markData(this.#props.data) : []);

  resolvedItems = $derived.by(() => {
    if (!this.dataMode) return [];
    const props = this.#props;
    const keyFn = props.key ?? defaultKey;
    return this.#resolvedData.map((d, i) => {
      const key = keyFn(d, i);
      const resolved = this.resolveTextPosition(d);
      const animated = this.#dataMotionMap?.get(key);
      const z = this.#lift ? this.#resolveZ(d) : 0;
      return {
        d,
        key,
        x: (animated?.x ?? resolved.x) + (this.#lift?.x ?? 0) * z,
        y: (animated?.y ?? resolved.y) + (this.#lift?.y ?? 0) * z,
      };
    });
  });

  resolveTextPosition(d: any): { x: number; y: number } {
    const props = this.#props;
    if (this.geo.projection) {
      const [projX, projY] = resolveGeoDataPair(
        props.x as any,
        props.y as any,
        d,
        this.geo.projection
      );
      return { x: projX, y: projY };
    }
    // When x/y are omitted, fall back to the chart's accessors (xGet/yGet) —
    // mirroring the Circle / Points / Dodge pattern.
    const xDefault =
      typeof props.x === 'number'
        ? props.x
        : props.x == null && this.chartCtx.config.x != null
          ? Number(this.chartCtx.xGet(d)) || 0
          : 0;
    const yDefault =
      typeof props.y === 'number'
        ? props.y
        : props.y == null && this.chartCtx.config.y != null
          ? Number(this.chartCtx.yGet(d)) || 0
          : 0;
    return {
      x: resolveDataProp(props.x as any, d, this.chartCtx.xScale, xDefault),
      y: resolveDataProp(props.y as any, d, this.chartCtx.yScale, yDefault),
    };
  }

  resolveTextValue(d: any): string {
    const value = this.#props.value;
    if (typeof value === 'function') {
      const v = value(d);
      return v != null ? String(v) : '';
    }
    if (typeof value === 'string') {
      const v = get(d, value);
      return v != null ? String(v) : '';
    }
    return value != null ? String(value) : '';
  }

  #dataMotionMap: ReturnType<typeof createDataMotionMap> = null;

  // Pixel-mode motion sources
  #motionX!: ReturnType<typeof createMotion<number | string>>;
  #motionY!: ReturnType<typeof createMotion<number | string>>;
  #motionValue!: ReturnType<typeof createMotion<number>>;

  /** Pixel mode: `(x, y)` raised by `z`; CSS values (ex. `"50%"`) are left as they are */
  #raise<V>(x: V, y: V): { x: V; y: V } {
    const lift = this.#lift;
    const z = this.#props.z;
    if (!lift || typeof z !== 'number' || typeof x !== 'number' || typeof y !== 'number') {
      return { x, y };
    }
    return { x: (x + lift.x * z) as V, y: (y + lift.y * z) as V };
  }

  get motionX() {
    return this.#raise(this.#motionX.current, this.#motionY.current).x;
  }
  get motionY() {
    return this.#raise(this.#motionX.current, this.#motionY.current).y;
  }

  // Resolved width: for path text, defer to the (SVG-bound) pathRef length
  resolvedWidth = $derived(this.#props.path ? getPathLength(this.pathRef) : this.#width);

  /** Whether the text has mounted, and with it any styles its components inject */
  #mounted = $state(false);

  /**
   * The font the text renders in (its class, `fontSize` and what it inherits), to wrap it to
   * `width` and truncate it by: a truncate `style`, when given one, or else measured.  Read again
   * only when the class or size, the chart's width (a responsive class), web fonts or styles
   * injected on mount change.
   */
  #measureStyle = $derived.by(() => {
    const { truncate, width } = this.#props;
    if (typeof truncate === 'object' && truncate.style) return truncate.style;
    if (!truncate && width == null) return undefined;
    fontsLoaded();
    this.chartCtx.containerWidth;
    this.#mounted;
    // `<Text>` adds `lc-text` to what it draws, so CSS sizing chart text by it reaches the probe too
    return getTextStyle(
      this.chartCtx.containerRef,
      clsx('lc-text', this.staticClassName),
      this.#props.fontSize
    ) as CSSStyleDeclaration | undefined;
  });

  #defaultTruncateOptions: TruncateTextOptions = $derived({
    maxChars: undefined,
    position: 'end',
    maxWidth: this.resolvedWidth,
    style: this.#measureStyle,
  });

  truncateConfig: TruncateTextOptions | boolean = $derived.by(() => {
    const truncate = this.#props.truncate;
    if (typeof truncate === 'boolean') {
      if (truncate) return this.#defaultTruncateOptions;
      return false;
    }
    return { ...this.#defaultTruncateOptions, ...(truncate ?? {}) };
  });

  // Numeric value tweening
  rawText = $derived.by(() => {
    const value = this.#props.value;
    const motion = this.#props.motion;
    const format = this.#props.format;
    if (typeof value === 'function' || value == null) return '';
    if (typeof value === 'number' && motion) {
      const v = this.#motionValue.current;
      // @ts-expect-error - improve format types
      return format ? formatValue(v, format) : String(v);
    }
    // @ts-expect-error - improve format types
    const text = format ? formatValue(value, format) : value.toString();
    return text.replace(/\\n/g, '\n');
  });

  textValue = $derived.by(() => {
    const cfg = this.truncateConfig;
    if (!cfg || cfg === true) return this.rawText;
    return truncateText(this.rawText, cfg);
  });

  // Word-wrapping (depends on style measurement; SVG/canvas-only)
  // Note: `style` is a placeholder — never assigned in the original component
  // either, so spaceWidth always falls back to 0. Preserved for behavior parity.
  #spaceWidth = $derived(getStringWidth(' ', undefined as any) || 0);

  wordsByLines = $derived.by(() => {
    const props = this.#props;
    const width = this.#width;
    const scaleToFit = props.scaleToFit ?? false;
    const lines = this.textValue.split('\n');

    return lines.flatMap((line) => {
      const words = line.split(/(?:(?! +)\s+)/);
      if (width == null) {
        return [{ words }];
      }
      return words.reduce((result: { words: string[]; width?: number }[], item) => {
        const currentLine = result[result.length - 1];
        const itemWidth = getStringWidth(item, this.#measureStyle) || 0;

        if (
          currentLine &&
          (width == null ||
            scaleToFit ||
            (currentLine.width || 0) + itemWidth + this.#spaceWidth < width)
        ) {
          currentLine.words.push(item);
          currentLine.width = currentLine.width || 0;
          currentLine.width += itemWidth + this.#spaceWidth;
        } else {
          const newLine = { words: [item], width: itemWidth };
          result.push(newLine);
        }
        return result;
      }, []);
    });
  });

  lineCount = $derived(this.wordsByLines.length);

  // Vertical positioning
  startDy = $derived.by(() => {
    const props = this.#props;
    const verticalAnchor = props.verticalAnchor ?? 'end';
    const lineHeight = props.lineHeight ?? '1em';
    const capHeight = resolveCapHeight(props.capHeight, props.fontSize);
    if (verticalAnchor === 'start') {
      // Align the cap-height top of the first line to `y`.
      return getPixelValue(capHeight);
    } else if (verticalAnchor === 'middle') {
      return ((this.lineCount - 1) / 2) * -getPixelValue(lineHeight) + getPixelValue(capHeight) / 2;
    }
    // `end`: align the baseline (cap-height bottom) of the last line to `y`.
    return (this.lineCount - 1) * -getPixelValue(lineHeight);
  });

  dataModeStartDy = $derived.by(() => {
    const props = this.#props;
    const verticalAnchor = props.verticalAnchor ?? 'end';
    const capHeight = resolveCapHeight(props.capHeight, props.fontSize);
    // Match `startDy`, but single-line (data mode renders one tspan per item):
    // `start` → cap-height top at `y`, `middle` → cap-height center, `end` → baseline.
    if (verticalAnchor === 'start') return getPixelValue(capHeight);
    if (verticalAnchor === 'middle') return getPixelValue(capHeight) / 2;
    return 0;
  });

  scaleTransform = $derived.by(() => {
    const props = this.#props;
    // About where the text is drawn, raised by `z`
    const { x, y } = this.#raise(props.x, props.y);
    const width = this.#width;
    const scaleToFit = props.scaleToFit ?? false;
    if (
      scaleToFit &&
      this.lineCount > 0 &&
      typeof x === 'number' &&
      typeof y === 'number' &&
      typeof width === 'number'
    ) {
      const lineWidth = this.wordsByLines[0].width || 1;
      const sx = width / lineWidth;
      const sy = sx;
      const originX = x - sx * x;
      const originY = y - sy * y;
      return `matrix(${sx}, 0, 0, ${sy}, ${originX}, ${originY})`;
    }
    return '';
  });

  rotateTransform = $derived.by(() => {
    const props = this.#props;
    const { x, y } = this.#raise(props.x, props.y);
    return props.rotate ? `rotate(${props.rotate}, ${x}, ${y})` : '';
  });

  transform = $derived(
    (this.#props.transform as string | undefined) ??
      `${this.scaleTransform} ${this.rotateTransform}`
  );

  // Static (non-data-driven) values
  staticFill = $derived(
    typeof this.#props.fill === 'string' ? (this.#props.fill as string) : undefined
  );
  staticFillOpacity = $derived(
    typeof this.#props.fillOpacity === 'number' ? (this.#props.fillOpacity as number) : undefined
  );
  staticStroke = $derived(
    typeof this.#props.stroke === 'string' ? (this.#props.stroke as string) : undefined
  );
  staticStrokeWidth = $derived(
    typeof this.#props.strokeWidth === 'number' ? (this.#props.strokeWidth as number) : undefined
  );
  staticOpacity = $derived(
    typeof this.#props.opacity === 'number' ? (this.#props.opacity as number) : undefined
  );
  staticClassName = $derived(
    typeof this.#props.class === 'string' ? (this.#props.class as string) : undefined
  );

  constructor(getProps: () => TextProps) {
    this.#getProps = getProps;

    const initial = getProps();
    const _initialX: string | number =
      initial.initialX ?? (typeof initial.x === 'function' ? 0 : (initial.x ?? 0));
    const _initialY: string | number =
      initial.initialY ?? (typeof initial.y === 'function' ? 0 : (initial.y ?? 0));

    this.#motionX = createMotion(
      _initialX,
      () => {
        const x = this.#props.x;
        return typeof x === 'number' || typeof x === 'string' ? x : 0;
      },
      initial.motion
    );
    this.#motionY = createMotion(
      _initialY,
      () => {
        const y = this.#props.y;
        return typeof y === 'number' || typeof y === 'string' ? y : 0;
      },
      initial.motion
    );

    // Tween numeric values when motion is configured
    this.#motionValue = createMotion(
      typeof initial.value === 'number' ? initial.value : 0,
      () => (typeof this.#props.value === 'number' ? (this.#props.value as number) : 0),
      typeof initial.value === 'number' && initial.motion
        ? typeof initial.motion === 'object' && 'type' in initial.motion
          ? initial.motion
          : undefined
        : undefined
    );

    // Styles a component injects itself (`css: 'injected'`, as Vite's dev server pre-bundles
    // layerchart) land in an effect, after the text first measures — measure again once they have
    $effect(() => {
      this.#mounted = true;
    });

    this.#dataMotionMap = createDataMotionMap(initial.motion);
    if (this.#dataMotionMap) {
      const motionMap = this.#dataMotionMap;
      $effect(() => {
        if (!this.dataMode) return;
        const props = this.#props;
        const keyFn = props.key ?? defaultKey;
        const activeKeys = new Set<any>();
        for (let i = 0; i < this.#resolvedData.length; i++) {
          const d = this.#resolvedData[i];
          const key = keyFn(d, i);
          activeKeys.add(key);
          const resolved = this.resolveTextPosition(d);
          untrack(() => motionMap.update(key, resolved));
        }
        untrack(() => motionMap.cleanup(activeKeys));
      });
    }
  }
}

// Re-export for per-layer files that need it
export type { TruncateTextOptions } from '$lib/utils/string.js';
