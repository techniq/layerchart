/**
 * LayerChart's stylesheet, as presentation attributes.
 *
 * In the browser, LayerChart's CSS supplies defaults its SVG relies on: `fill: none` on line paths,
 * `overflow: visible` on text, muted axis ticks, and so on.  SVG rasterizers (resvg, librsvg via
 * sharp, …) can't apply that CSS (`@layer`, `:where()`, custom properties, `color-mix()`), so
 * without these a spline fills black and labels are clipped.
 *
 * It mirrors the CSS's pattern: each mark class sets a `--fill-color` / `--stroke-color` that
 * becomes the element's `fill` / `stroke` when it has none of its own, component classes (axis,
 * grid, rule, …) override those colors, and plain declarations apply as CSS would, over attributes.
 *
 * TODO: generate from LayerChart's component styles instead of mirroring them by hand.
 */

export type Theme = {
  /** Text and default mark color (LayerChart's `--color-surface-content`) */
  content: string;
  /** Background, used for label halos (LayerChart's `--color-surface-100`) */
  surface: string;
  /** Accent for highlights (LayerChart's `--color-primary`) */
  primary: string;
  fontFamily?: string;
};

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export const lightTheme: Theme = {
  content: '#000000',
  surface: '#ffffff',
  primary: '#3b82f6',
  fontFamily: FONT,
};

export const darkTheme: Theme = {
  content: '#ffffff',
  surface: '#000000',
  primary: '#60a5fa',
  fontFamily: FONT,
};

/** `content`, `content/50` (content mixed 50% with transparent), `surface`, `primary`, or a literal */
type Color = string;

type Rule = {
  /** The colors `fill` / `stroke` take when the element sets none (`--fill-color` / `--stroke-color`) */
  vars?: { fill?: Color; stroke?: Color };
  /** Declarations that apply over the element's own attributes, as CSS does */
  set?: Record<string, string>;
  /** Skip the rule when the class attribute contains any of these (`:not([class*=…])`) */
  unless?: string[];
};

/** Marks whose missing `fill` / `stroke` take the color variables (`.lc-path:not([fill])`) */
const FILLS = new Set(['lc-path', 'lc-circle', 'lc-ellipse', 'lc-polygon', 'lc-rect', 'lc-text']);
const STROKES = new Set(['lc-path', 'lc-circle', 'lc-ellipse', 'lc-polygon', 'lc-rect', 'lc-line']);
for (const name of ['lc-trail', 'lc-vector-stroked', 'lc-vector-filled']) FILLS.add(name);
for (const name of ['lc-text', 'lc-vector-stroked', 'lc-vector-filled']) STROKES.add(name);

const label = { 'font-size': '10', stroke: 'surface', 'stroke-width': '2', 'font-weight': '300' };

/** Base layer: marks.  Applied before `COMPONENTS`, which override them */
const MARKS: Record<string, Rule> = {
  'lc-layout-svg': { set: { overflow: 'visible' } },
  'lc-path': { vars: { fill: 'none', stroke: 'content' } },
  'lc-circle': { vars: { fill: 'content' } },
  'lc-ellipse': { vars: { fill: 'content' } },
  'lc-polygon': { vars: { fill: 'content' } },
  'lc-rect': { vars: { fill: 'content' } },
  'lc-line': { vars: { stroke: 'content' } },
  'lc-trail': { vars: { fill: 'content' } },
  'lc-text': { vars: { fill: 'content' } },
  'lc-text-svg': { set: { overflow: 'visible', 'paint-order': 'stroke' } },
  'lc-vector': { set: { 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } },
  'lc-vector-stroked': { vars: { fill: 'none', stroke: 'content' } },
  'lc-vector-filled': { vars: { fill: 'content', stroke: 'none' } },
};

const rule = { vars: { stroke: 'content/50' }, unless: ['lc-axis', 'lc-grid'] };
const grid = { vars: { stroke: 'content/10' } };

/** Components layer */
const COMPONENTS: Record<string, Rule> = {
  'lc-axis-rule': { vars: { stroke: 'content/50' } },
  'lc-axis-tick': { vars: { stroke: 'content/50' } },
  'lc-axis-grid': grid,
  'lc-axis-label': { set: label },
  'lc-axis-tick-label': { set: label },

  'lc-grid-x-rule': grid,
  'lc-grid-x-end-rule': grid,
  'lc-grid-x-radial-line': grid,
  'lc-grid-y-rule': grid,
  'lc-grid-y-end-rule': grid,
  'lc-grid-z-rule': grid,
  'lc-grid-y-radial-line': grid,
  'lc-grid-y-radial-circle': { vars: { fill: 'none', stroke: 'content/10' } },

  'lc-rule-x-line': rule,
  'lc-rule-y-line': rule,
  'lc-rule-x-radial-line': rule,
  'lc-rule-y-radial-circle': { ...rule, vars: { fill: 'none', stroke: 'content/50' } },

  'lc-highlight-area': { vars: { fill: 'content/5' } },
  'lc-highlight-bar': { vars: { fill: 'primary' } },
  'lc-highlight-line': {
    vars: { stroke: 'content/20' },
    set: { 'stroke-width': '2', 'stroke-dasharray': '2 2' },
  },
  'lc-highlight-shadow': { vars: { fill: 'content/20', stroke: 'none' } },
  'lc-highlight-point': {
    vars: { fill: 'primary', stroke: '#ffffff' },
    set: { 'paint-order': 'stroke' },
  },

  'lc-annotation-line': { vars: { stroke: 'content' } },
  'lc-annotation-line-label': { set: { 'font-size': '12' } },
  'lc-annotation-range-label': { set: { 'font-size': '12' } },
  'lc-annotation-point-ring': { vars: { fill: 'none', stroke: 'content' } },
  'lc-annotation-point-link': { vars: { stroke: 'content' }, set: { fill: 'none' } },

  'lc-labels-link': { vars: { stroke: 'content' }, set: { fill: 'none', opacity: '0.4' } },

  'lc-bin-cell': { vars: { stroke: 'none' } },
  'lc-bin-side': { vars: { stroke: 'none' } },
  'lc-bin-side-shade': { vars: { stroke: 'none' } },
  'lc-bin-grid': { vars: { fill: 'none', stroke: 'content/10' } },
  'lc-boxplot': { vars: { stroke: 'content' } },
  'lc-boxplot-box': { vars: { fill: 'content/15', stroke: 'content' } },
  'lc-boxplot-outlier': { vars: { fill: 'none', stroke: 'content' } },
  'lc-violin': { vars: { stroke: 'content' } },
  'lc-violin-area': { vars: { fill: 'content/20', stroke: 'content' } },
  'lc-contour-band': { vars: { stroke: 'none' } },
  'lc-density-contour': { vars: { stroke: 'none' } },
  'lc-waffle-cell': { vars: { fill: 'primary', stroke: 'none' } },

  'lc-calendar-cell': { vars: { stroke: 'content/5' } },
  'lc-calendar-month-label': { set: { 'font-size': '12' } },
  'lc-month-cell': { vars: { stroke: 'content/20' }, set: { 'stroke-width': '1' } },
  'lc-month-path': { vars: { stroke: 'content/20' } },
  'lc-month-day-number': {
    set: { 'font-size': '10', stroke: 'surface', 'stroke-width': '1', 'font-weight': '600' },
  },
  'lc-month-month-label': { set: { 'font-size': '16' } },

  'lc-brush-root': { set: { fill: 'transparent' } },
  'lc-brush-selection': { set: { fill: 'content/10' } },
  'lc-hull-path': { set: { fill: 'transparent' } },
  'lc-hull-geo-path': { set: { fill: 'transparent' } },
  'lc-voronoi-path': { set: { fill: 'transparent', stroke: 'transparent' } },
  'lc-voronoi-geo-path': { set: { fill: 'transparent', stroke: 'transparent' } },

  'lc-legend-title': { set: { 'font-size': '10', 'font-weight': '600' } },
  'lc-legend-ramp-svg': { set: { overflow: 'visible' } },
  'lc-legend-tick-text': { set: { 'font-size': '10', fill: 'content' } },
  'lc-legend-tick-line': { set: { stroke: 'content' } },
  'lc-legend-indicator': { set: { fill: 'content' } },
};

/** `#rgb` / `#rrggbb` with `alpha`, as `rgba()`.  Other colors are returned as is */
function withAlpha(color: string, alpha: number): string {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color)?.[1];
  if (!hex) return color;
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  return `rgba(${r},${g},${b},${alpha})`;
}

export type PresentationDefaults = {
  /** Add the defaults for the element's classes to its serialized attributes */
  apply(attrs: Map<string, string>): void;
};

/** Presentation attributes standing in for LayerChart's CSS, in `theme`'s colors */
export function presentationDefaults(
  theme: Theme | 'light' | 'dark' = 'light'
): PresentationDefaults {
  const t = theme === 'light' ? lightTheme : theme === 'dark' ? darkTheme : theme;
  const color = (value: string): string => {
    const [name, pct] = value.split('/');
    const base =
      name === 'content'
        ? t.content
        : name === 'surface'
          ? t.surface
          : name === 'primary'
            ? t.primary
            : undefined;
    if (base === undefined) return value;
    return pct ? withAlpha(base, Number(pct) / 100) : base;
  };

  const root: Record<string, string> = t.fontFamily ? { 'font-family': t.fontFamily } : {};

  return {
    apply(attrs) {
      const cls = attrs.get('class');
      if (!cls) return;
      const tokens = cls.split(/\s+/);
      const applicable = (r: Rule | undefined): r is Rule =>
        !!r && !r.unless?.some((s) => cls.includes(s));

      let fill: string | undefined;
      let stroke: string | undefined;
      let isFill = false;
      let isStroke = false;
      const set: Record<string, string> = {};
      for (const layer of [MARKS, COMPONENTS]) {
        for (const token of tokens) {
          const r = layer[token];
          if (!applicable(r)) continue;
          if (r.vars?.fill !== undefined) fill = r.vars.fill;
          if (r.vars?.stroke !== undefined) stroke = r.vars.stroke;
          if (r.set) Object.assign(set, r.set);
        }
      }
      for (const token of tokens) {
        isFill ||= FILLS.has(token);
        isStroke ||= STROKES.has(token);
      }

      if (isFill && fill !== undefined && !attrs.has('fill')) attrs.set('fill', color(fill));
      if (isStroke && stroke !== undefined && !attrs.has('stroke'))
        attrs.set('stroke', color(stroke));
      for (const [k, v] of Object.entries(set)) attrs.set(k, color(v));
      if (tokens.includes('lc-layout-svg')) {
        for (const [k, v] of Object.entries(root)) if (!attrs.has(k)) attrs.set(k, v);
      }
    },
  };
}
