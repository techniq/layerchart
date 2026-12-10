import { flushSync, mount, unmount, type Component } from 'svelte';

import { presentationDefaults, type Theme } from './defaults.ts';
import renderer from './renderer.ts';
import {
  createRoot,
  serialize,
  type SerializeOptions,
  type TreeNode,
  type Viewport,
} from './tree.ts';

export type RenderOptions<Props extends Record<string, any>> = {
  props?: Props;
  context?: Map<any, any>;
  /**
   * Colors for LayerChart's defaults (see `presentationDefaults`), or `false` to leave elements as
   * the components render them.  Defaults to `'light'`
   */
  theme?: Theme | 'light' | 'dark' | false;
  /** Called synchronously after anything in the tree changes (ex. to schedule a redraw) */
  onchange?: (node: TreeNode) => void;
  /**
   * The size of the space the component renders into.  Charts without a `width`/`height` of their
   * own fill it, as they would their container in the browser.
   */
  viewport?: Viewport;
} & Omit<SerializeOptions, 'defaults'>;

/**
 * A component mounted into a live tree.  It updates as its state changes; `toSVG()` serializes
 * the current tree, rebuilding only the elements that changed since the last call.
 */
export class View {
  readonly root: TreeNode;
  #instance: Record<string, any>;

  constructor(component: Component<any>, options: RenderOptions<any> = {}) {
    const { props, context, theme = 'light', onchange, viewport, ...serialize } = options;
    this.root = createRoot({
      ...serialize,
      onchange,
      viewport,
      defaults: theme === false ? undefined : presentationDefaults(theme),
    });
    this.#instance = mount(component, {
      target: this.root as any,
      props,
      context,
      renderer,
    } as any);
    flushSync();
  }

  /** The tree as markup.  Pending updates are flushed first */
  toSVG(): string {
    flushSync();
    return serialize(this.root);
  }

  /** Elements named `name` (ex. a host's own `<key>` elements), in document order */
  find(name: string): TreeNode[] {
    return [...this.root.elements()].filter((el) => el.name === name);
  }

  destroy(): void {
    unmount(this.#instance);
  }
}

/** Mount a component, keeping it live (see `View`) */
export function render<Props extends Record<string, any>>(
  component: Component<Props>,
  options: RenderOptions<Props> = {}
): View {
  return new View(component, options);
}

/** Render a component once to SVG markup */
export function renderToSVG<Props extends Record<string, any>>(
  component: Component<Props>,
  options: RenderOptions<Props> = {}
): string {
  const view = new View(component, options);
  try {
    return view.toSVG();
  } finally {
    view.destroy();
  }
}
