/** What `GeoTileLabels` finds in a vector tile to label, and how, the same in every layer */
import { anchorsAlongLine, clipLine, joinLines, spaceAnchors } from './lineLabel.js';
import type { PointLabelIcon } from './pointLabel.js';
import { getTextRect } from './string.js';
import type { VectorTileData, VectorTileFeature } from './vectorTile.js';
import { wrapText } from './wrapText.js';

/** Pixels between a line's labels, on a tile at its own zoom, unless `spacing` says */
export const defaultLineSpacing = 250;

/** Lines of text as tall as this, in font sizes */
export const labelLineHeight = 1.2;

/** How wide a point's text is before it wraps, in font sizes, unless `width` says */
const defaultWidth = 10;

/** What picks a tile's labels */
export type TileLabelSource = {
  layer?: string | string[];
  filter?: (feature: VectorTileFeature) => boolean;
  value: string | ((feature: VectorTileFeature) => string | number | null | undefined);
  icon?: (feature: VectorTileFeature) => PointLabelIcon | null | undefined;
};

/** A tile's line to label (those of a name running on from one another joined), as shares of the tile */
export type TileLabelLine = {
  name: string;
  text: string;
  feature: VectorTileFeature;
  /** Its icon, its label placed at spots along it rather than lying along it */
  icon: PointLabelIcon | null;
  points: ArrayLike<number>;
};

/** A feature's text, as a tile label's `value` reads it */
export function tileLabelText(feature: VectorTileFeature, value: TileLabelSource['value']) {
  const raw = typeof value === 'function' ? value(feature) : feature.properties[value];
  return raw == null ? '' : String(raw);
}

/** A tile's lines to label */
export function tileLabelLines(
  data: VectorTileData,
  { layer, filter, value, icon: iconOf }: TileLabelSource
): TileLabelLine[] {
  const names = layer == null ? Object.keys(data) : Array.isArray(layer) ? layer : [layer];
  return names.flatMap((name) => {
    const tileLayer = data[name];
    if (!tileLayer) return [];
    const lines: TileLabelLine[] = [];
    for (const feature of tileLayer.features) {
      if (feature.type !== 'LineString' || (filter && !filter(feature))) continue;
      const text = tileLabelText(feature, value).replace(/\s*\n\s*/g, ' ');
      const icon = iconOf?.(feature) ?? null;
      if (!text && !icon) continue;
      for (const part of feature.geometry) {
        if (part.length < 4) continue;
        lines.push({ name, text, feature, icon, points: part });
      }
    }
    // (Joined in the tile's own whole units, where ends meet exactly)
    return joinLines(lines).map((line) => ({
      ...line,
      points: Array.from(line.points, (n) => n / tileLayer.extent),
    }));
  });
}

/** A part of a tile's line within the square of the tile drawn, to label */
export type TileLabelPiece = TileLabelLine & {
  /** Its points, as shares of the tile */
  piece: number[];
  /** The spots along it its label is tried at (see `spaceAnchors`) */
  anchors: number[];
};

/**
 * Each part of a tile's `lines` in the `square` of it drawn (a corner and size, as shares of it),
 * with the spots along it its label fits at (measured by `sizeOf`): `spacing` pixels apart on a tile
 * `tileSize` pixels across, so fixed as the map zooms, and those of a name no nearer than half that
 * to another in the tile.  Those with none are left out.
 */
export function tileLabelPieces(
  lines: TileLabelLine[],
  sizeOf: (text: string, along: boolean) => { width: number; height: number },
  {
    spacing: pixels,
    tileSize,
    square: [u, v, size] = [0, 0, 1],
  }: { spacing: number; tileSize: number; square?: [u: number, v: number, size: number] }
): TileLabelPiece[] {
  const spacing = pixels / tileSize;
  const square = [u, v, u + size, v + size] as const;
  const pieces = lines.flatMap((line) => {
    const text = sizeOf(line.text, true);
    const width = Math.max(text.width, line.icon?.width ?? 0) / tileSize;
    const height = Math.max(text.height, line.icon?.height ?? 0) / tileSize;
    return clipLine(line.points, ...square).map((piece) => ({ line, piece, width, height }));
  });
  const anchors = spaceAnchors(
    pieces.map(({ line: { text, icon }, piece, width, height }) => ({
      text: icon ? `${icon.href}|${text}` : text,
      points: piece,
      // (Half of it in from the tile's edge, where the line comes in from the tile beside it)
      anchors: anchorsAlongLine(piece, labelSpacing(spacing, width), comesInto(piece, ...square)),
      width,
      height,
    })),
    // (Other lines of the name, ex. a road's other side, may be half as near)
    spacing / 2
  );
  return pieces
    .map(({ line, piece }, i) => ({ ...line, piece, anchors: anchors[i] }))
    .filter((piece) => piece.anchors.length);
}

/**
 * What tells a label from others near it: its layer, its text (or its icon, with none), and whether
 * it's along a line
 */
export function tileLabelGroup(
  name: string,
  text: string,
  icon: PointLabelIcon | null | undefined,
  along = false
) {
  return `${name}|${text || icon?.href}${along ? '|line' : ''}`;
}

/**
 * A label's key: its group and where it is, as shares of the world (to within a pixel at any zoom,
 * so none near it is taken for it), the same from any tile's copy of it, or layer drawing it
 */
export function tileLabelKey(group: string, x: number, y: number) {
  return `${group}|${x.toFixed(9)},${y.toFixed(9)}`;
}

/** Text as drawn: its lines, and its box about its middle */
export type TileLabelText = { value: string; width: number; height: number };

/** No text (a label of only an icon) */
export const noLabelText: TileLabelText = { value: '', width: 0, height: 0 };

/** The font size a label's text is measured in, in pixels */
export function labelFontSize(style: Partial<CSSStyleDeclaration> | undefined) {
  const size = Number.parseFloat(style?.fontSize ?? '');
  return Number.isFinite(size) ? size : 12;
}

/**
 * Measures labels' text in a font, each once: a point's wrapped to `width`, a line's (`along`) on
 * one line
 */
export function tileLabelSizes(
  style: Partial<CSSStyleDeclaration> | undefined,
  width: number | undefined
) {
  const fontSize = labelFontSize(style);
  const maxWidth = width ?? defaultWidth * fontSize;
  const lineHeight = fontSize * labelLineHeight;
  const sizes = new Map<string, TileLabelText>();
  const measure = (lines: string[]) =>
    // (Measured once for every size: a style's sizes follow the map's zoom)
    getTextRect(lines, 0, 0, {
      style,
      textAnchor: 'middle',
      verticalAnchor: 'middle',
      anySize: true,
      lineHeight,
    });
  return (text: string, along = false): TileLabelText => {
    if (!text || !(fontSize > 0)) return noLabelText;
    const key = along ? `|${text}` : text;
    let size = sizes.get(key);
    if (!size) {
      const lines = along ? [text] : wrapText(text, maxWidth, (part) => measure([part]).width);
      const { width, height } = measure(lines);
      sizes.set(key, (size = { value: lines.join('\n'), width, height }));
    }
    return size;
  };
}

/**
 * How far apart a label is from the next along its line: `spacing`, or for a long one, as leaves a
 * quarter of it between them
 */
function labelSpacing(spacing: number, width: number) {
  return Math.max(spacing, width + spacing / 4);
}

/** Whether a piece of a line starts on an edge of the square it was cut to, so comes in from past it */
function comesInto(piece: ArrayLike<number>, x0: number, y0: number, x1: number, y1: number) {
  const [x, y] = [piece[0], piece[1]];
  return [x - x0, x - x1, y - y0, y - y1].some((gap) => Math.abs(gap) < 1e-6);
}
