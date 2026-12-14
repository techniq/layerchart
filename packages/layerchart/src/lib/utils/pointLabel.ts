/**
 * A label at a point (ex. a map's place): its text placed about the point, and an icon drawn at
 * it, as offsets from the point on screen.
 */
import type { Placement } from '$lib/components/types.js';
import type { OcclusionRect } from './occlusion.js';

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
};

/** Where a label's text and icon are about its point, as offsets from it */
export type PointLabelLayout = {
  /** The text's middle */
  text: { x: number; y: number };
  /** The icon's box */
  icon?: OcclusionRect;
  /** What it takes up, to keep other labels from: its text's box (if any), and its icon's */
  boxes: OcclusionRect[];
};

/**
 * Lay a label out about its point: its text (`width` × `height`, none if `0` across) on the side
 * of the point `placement` says (ex. `'bottom'`, its top at the point), moved by `dx` / `dy`, and
 * its `icon` at the point
 */
export function pointLabelLayout(
  width: number,
  height: number,
  {
    placement = 'center',
    dx = 0,
    dy = 0,
    icon,
  }: { placement?: Placement; dx?: number; dy?: number; icon?: PointLabelIcon | null } = {}
): PointLabelLayout {
  const x =
    (placement.includes('left') ? -width / 2 : placement.includes('right') ? width / 2 : 0) + dx;
  const y =
    (placement.startsWith('top') ? -height / 2 : placement.startsWith('bottom') ? height / 2 : 0) +
    dy;
  const boxes: OcclusionRect[] = [];
  if (width > 0) boxes.push({ x: x - width / 2, y: y - height / 2, width, height });
  let iconBox: OcclusionRect | undefined;
  if (icon) {
    iconBox = {
      x: (icon.dx ?? 0) - icon.width / 2,
      y: (icon.dy ?? 0) - icon.height / 2,
      width: icon.width,
      height: icon.height,
    };
    boxes.push(iconBox);
  }
  return { text: { x, y }, icon: iconBox, boxes };
}

/** Boxes moved by `x` / `y` (ex. a layout's, to where its point is on screen) */
export function moveBoxes(boxes: OcclusionRect[], x: number, y: number): OcclusionRect[] {
  return boxes.map((box) => ({ ...box, x: box.x + x, y: box.y + y }));
}
