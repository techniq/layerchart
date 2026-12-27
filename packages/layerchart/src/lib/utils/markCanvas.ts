import { setCanvasContext, type CanvasPick } from '../contexts/canvas.js';
import type { getChartContext } from '../contexts/chart.js';
import { setLayerIsometric } from '../contexts/isometric.js';
import { setLayerContext } from '../contexts/layer.js';
import { paintOrder, renderTree } from '../server/renderTree.js';
import type { ComponentNode } from '../states/chart.svelte.js';
import { scaleCanvas } from './canvas.js';

/**
 * Draws the marks within a component as a `Canvas` layer would, but onto a canvas for another
 * package's layer to show (ex. as a WebGL texture).  Make one during the component's setup, giving
 * what to do when they're to be drawn again.
 */
export class MarkCanvas {
  #ctx: ReturnType<typeof getChartContext>;
  #root: ComponentNode;

  constructor(ctx: ReturnType<typeof getChartContext>, invalidate: () => void) {
    this.#ctx = ctx;
    this.#root = ctx.registerComponent({ name: 'Canvas', kind: 'group' });
    setCanvasContext({ register: () => () => {}, invalidate, getRootNode: () => this.#root });
    setLayerContext('canvas');
    setLayerIsometric(() => null);
  }

  /** Draw them, the canvas covering the whole chart (its padding too) */
  draw(context: CanvasRenderingContext2D) {
    const { containerWidth, containerHeight, padding } = this.#ctx;
    scaleCanvas(context, containerWidth, containerHeight);
    context.clearRect(0, 0, containerWidth, containerHeight);
    context.translate(padding.left, padding.top);
    renderTree(context, this.#root);
  }

  /** What's at a point of the plot area, that drawn last there first */
  pick(x: number, y: number, node = this.#root): CanvasPick | undefined {
    const children = paintOrder(node);
    for (let i = children.length - 1; i >= 0; i--) {
      const picked = children[i].canvasRender?.pick?.(x, y) ?? this.pick(x, y, children[i]);
      if (picked) return picked;
    }
    return undefined;
  }
}
