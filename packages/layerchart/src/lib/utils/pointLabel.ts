/**
 * A label at a point (ex. a map's place): its text placed about the point, and an icon drawn at
 * it, as offsets from the point on screen.
 */
import type { Placement } from '$lib/components/types.js';
import type { LabelBox, LabelCandidate } from './labelCollisions.svelte.js';

/** An image drawn at a label's point: where it's from, and its size in pixels */
export type PointLabelIcon = {
  href: string;
  width: number;
  height: number;
  /** Pixels its middle is across and down from the point (ex. above it, its bottom at it) */
  dx?: number;
  dy?: number;
  /** How opaque it is (0 to 1), in place of the label's `opacity` */
  opacity?: number;
  /** Keep text beside, above or below it clear of it, though `dx` / `dy` would have it nearer */
  clear?: boolean;
};

/** How a label's text (or its icon) is kept from overlapping others */
export type LabelPartOcclusion = {
  /** Left out where it overlaps one placed before, the rest of its label kept if that fits */
  optional?: boolean;
  /** Placed though it overlaps one placed before (and still keeping those after it from it) */
  overlap?: boolean;
  /** Pixels of room kept around it */
  padding?: number;
};

/**
 * Where a label's text is from its point: `x` the side of it its lines are aligned on (`anchor`,
 * ex. `'start'`, its left), or its middle, and `y` its middle
 */
export type PointLabelText = { x: number; y: number; anchor: 'start' | 'middle' | 'end' };

/** Pixels kept between a label's text and its icon: beside it, and above or below it (as a line has room of its own there) */
const iconGap = { x: 4, y: 1 };

/** Where a label's text and icon are about its point, as offsets from it */
export type PointLabelLayout = {
  /** Its text (none if it's left out) */
  text?: PointLabelText;
  /** The icon's box (none if it's left out) */
  icon?: LabelBox;
  /** What it takes up, to keep other labels from: its text's box, and its icon's */
  boxes: LabelBox[];
  /** Whether it's only its text, or its icon, of the two */
  part?: boolean;
};

/**
 * The ways to lay a label out about its point, the first of them to fit drawn: its text (`width` ×
 * `height`, none if `0` across) on the side of the point `placement` says (ex. `'bottom'`, its top
 * at the point) moved by `dx` / `dy`, or on each side of a list in turn, out from the point by
 * them; and its `icon` at the point, the text clear of it where they aren't given.  Then without
 * its text, or its icon, if that's `optional`.  Its lines are aligned on the side of the text
 * `textAnchor` names, else the one nearest the point.
 */
export function pointLabelLayouts(
  width: number,
  height: number,
  {
    placement = 'center',
    dx,
    dy,
    textAnchor,
    icon,
    occlude: { text: textOcclusion, icon: iconOcclusion } = {},
  }: {
    placement?: Placement | Placement[];
    dx?: number;
    dy?: number;
    textAnchor?: PointLabelText['anchor'];
    icon?: PointLabelIcon | null;
    occlude?: { text?: LabelPartOcclusion; icon?: LabelPartOcclusion };
  } = {}
): PointLabelLayout[] {
  const iconBox: LabelBox | undefined = icon
    ? {
        x: (icon.dx ?? 0) - icon.width / 2,
        y: (icon.dy ?? 0) - icon.height / 2,
        width: icon.width,
        height: icon.height,
        ...boxOptions(iconOcclusion),
      }
    : undefined;
  if (!(width > 0)) return [{ icon: iconBox, boxes: iconBox ? [iconBox] : [] }];

  const texts = (Array.isArray(placement) ? placement : [placement]).map((side) => {
    const across = side.includes('left') ? -1 : side.includes('right') ? 1 : 0;
    const down = side.startsWith('top') ? -1 : side.startsWith('bottom') ? 1 : 0;
    // (Of a list, out from the point whichever side it's on)
    const out = Array.isArray(placement);
    const x = (across * width) / 2 + (out ? across * Math.abs(dx ?? 0) : (dx ?? 0));
    const y = (down * height) / 2 + (out ? down * Math.abs(dy ?? 0) : (dy ?? 0));
    const box: LabelBox = {
      x: x - width / 2,
      y: y - height / 2,
      width,
      height,
      ...boxOptions(textOcclusion),
    };
    if (iconBox) {
      // (The ways it isn't moved by hand)
      const clear = icon?.clear;
      clearOf(box, iconBox, clear || dx == null ? across : 0, clear || dy == null ? down : 0);
    }
    const anchor = textAnchor ?? (across > 0 ? 'start' : across < 0 ? 'end' : 'middle');
    const text: PointLabelText = {
      x: box.x + (anchor === 'start' ? 0 : anchor === 'end' ? width : width / 2),
      y: box.y + height / 2,
      anchor,
    };
    return { text, box };
  });
  const layouts: PointLabelLayout[] = texts.map(({ text, box }) => ({
    text,
    icon: iconBox,
    boxes: iconBox ? [box, iconBox] : [box],
  }));
  if (iconBox && textOcclusion?.optional) {
    layouts.push({ icon: iconBox, boxes: [iconBox], part: true });
  }
  if (iconBox && iconOcclusion?.optional) {
    layouts.push(...texts.map(({ text, box }) => ({ text, boxes: [box], part: true })));
  }
  return layouts;
}

/**
 * Moves a text's box out from its icon's, the way it's placed (`across` / `down`, each -1 to 1),
 * where it's nearer than `iconGap`: the shorter way of the two at a corner.  Not one past the
 * icon's middle, as text over its icon is meant to be.
 */
function clearOf(box: LabelBox, icon: LabelBox, across: number, down: number) {
  const gapX = across ? iconGap.x : 0;
  const gapY = down ? iconGap.y : 0;
  // How far it'd move each way to be clear of it (none, if it is already)
  const right = icon.x + icon.width + gapX - box.x;
  const left = box.x + box.width + gapX - icon.x;
  const below = icon.y + icon.height + gapY - box.y;
  const above = box.y + box.height + gapY - icon.y;
  if (right <= 0 || left <= 0 || below <= 0 || above <= 0) return;
  const x = across > 0 ? right : left;
  const y = down > 0 ? below : above;
  const canX = across !== 0 && x <= icon.width / 2 + gapX;
  const canY = down !== 0 && y <= icon.height / 2 + gapY;
  if (canX && (!canY || x <= y)) box.x += across * x;
  else if (canY) box.y += down * y;
}

function boxOptions(occlusion: LabelPartOcclusion | undefined): Partial<LabelBox> {
  if (!occlusion) return {};
  const { overlap, padding } = occlusion;
  return { ...(overlap && { overlap }), ...(padding != null && { padding }) };
}

/** Boxes moved by `x` / `y` (ex. a layout's, to where its point is on screen), first grown by `scale` */
export function moveBoxes(boxes: LabelBox[], x: number, y: number, scale = 1): LabelBox[] {
  return boxes.map((box) => ({
    ...box,
    x: box.x * scale + x,
    y: box.y * scale + y,
    width: box.width * scale,
    height: box.height * scale,
  }));
}

/** A label's layouts where its point is on screen (`x` / `y`), for `LabelCollisions` to place it by */
export function layoutBoxes(
  layouts: PointLabelLayout[],
  x: number,
  y: number,
  scale = 1
): { boxes: LabelBox[]; others?: LabelCandidate['others'] } {
  const [boxes, ...others] = layouts.map((layout) => moveBoxes(layout.boxes, x, y, scale));
  if (!others.length) return { boxes };
  return { boxes, others: others.map((boxes, i) => ({ boxes, part: layouts[i + 1].part })) };
}

/**
 * What of a label is drawn, from how shown each of its layouts is (`LabelCollisions.shown`): as one
 * fades into another, what both have stays, and what changes (ex. its text moved to another side)
 * fades
 */
export function drawnParts(layouts: PointLabelLayout[], shown: readonly [number, number][]) {
  let icon = 0;
  const texts = new Map<string, PointLabelText & { key: string; opacity: number }>();
  for (const [index, opacity] of shown) {
    const layout = layouts[index];
    if (!layout) continue;
    if (layout.icon) icon += opacity;
    if (!layout.text) continue;
    // (By which of the sides it's on: the same text in a layout without the icon)
    const side = layouts.findIndex(({ text }) => text === layout.text);
    const key = side ? `:${side}` : '';
    const text = texts.get(key);
    if (text) text.opacity = Math.min(1, text.opacity + opacity);
    else texts.set(key, { ...layout.text, key, opacity });
  }
  return { icon: Math.min(1, icon), texts: [...texts.values()] };
}
