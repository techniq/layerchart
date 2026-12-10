/**
 * The in-memory tree Svelte renders into (see `renderer.ts`), and its serialization to SVG markup.
 *
 * Each element caches its serialized markup.  A change anywhere clears the caches up to the root
 * and calls the root's `onchange`, so re-serializing after an update only rebuilds what changed.
 */

import type { PresentationDefaults } from './defaults.ts';

export type NodeKind = 'fragment' | 'element' | 'text' | 'comment';

type Handler = (event: any) => void;

export type Viewport = { width: number; height: number };

export type SerializeOptions = {
  /**
   * Attributes to add by class, standing in for a stylesheet (see `presentationDefaults`).  SVG
   * rasterizers can't apply LayerChart's CSS, which supplies defaults such as `fill: none` on
   * lines and `overflow: visible` on text.
   */
  defaults?: PresentationDefaults;
  /** Decimal places numeric attribute values are rounded to.  Defaults to 3 */
  precision?: number;
  /**
   * Custom serializers by element name, for elements that aren't SVG (ex. a host's own `<key>` or
   * `<raw>` elements).  Return the markup to emit in its place.
   */
  elements?: Record<string, (node: TreeNode, children: () => string) => string>;
};

export class TreeNode {
  readonly kind: NodeKind;
  /** Element name, ex. `rect` */
  readonly name: string;
  /** Text or comment content */
  data: string;
  parent: TreeNode | null = null;
  readonly children: TreeNode[] = [];
  readonly attrs = new Map<string, unknown>();
  readonly listeners = new Map<string, Set<Handler>>();
  /** Serialized markup, until something inside changes */
  cache: string | undefined;
  /** Roots only: called synchronously after any change in the tree */
  onchange: ((node: TreeNode) => void) | undefined;
  /** Roots only: how the tree serializes */
  options: SerializeOptions | undefined;
  /** Roots only: the size elements resolve `100%` (or no size) against.  See `clientWidth` */
  viewport: Viewport | undefined;

  constructor(kind: NodeKind, name = '', data = '') {
    this.kind = kind;
    this.name = name;
    this.data = data;
  }

  get nextSibling(): TreeNode | null {
    const siblings = this.parent?.children;
    if (!siblings) return null;
    return siblings[siblings.indexOf(this) + 1] ?? null;
  }

  insertBefore(node: TreeNode, anchor: TreeNode | null): void {
    // Inserting a fragment inserts its children, as in the DOM
    const moving = node.kind === 'fragment' ? node.children.splice(0) : [node];
    for (const n of moving) {
      n.parent?.removeChild(n);
      n.parent = this;
    }
    const i = anchor ? this.children.indexOf(anchor) : -1;
    if (i < 0) this.children.push(...moving);
    else this.children.splice(i, 0, ...moving);
    changed(this);
  }

  removeChild(node: TreeNode): void {
    const i = this.children.indexOf(node);
    if (i >= 0) this.children.splice(i, 1);
    node.parent = null;
    changed(this);
  }

  /**
   * The element's width, for components that measure their container (ex. LayerChart's `Chart`).
   *
   * There's no layout engine, so this is a minimal stand-in: an inline `width: <n>px` is used as
   * is, `<n>%` is a share of the parent's width, and anything else takes the parent's width.  The
   * root's is the viewport given to `createRoot` (zero without one).
   */
  get clientWidth(): number {
    return this.#size('width');
  }

  /** The element's height, resolved like `clientWidth` */
  get clientHeight(): number {
    return this.#size('height');
  }

  #size(dimension: 'width' | 'height'): number {
    if (!this.parent) return this.viewport?.[dimension] ?? 0;
    const style = this.attrs.get('style');
    const match =
      typeof style === 'string'
        ? new RegExp(`(?:^|;)\\s*${dimension}\\s*:\\s*(-?[\\d.]+)(px|%)`).exec(style)
        : null;
    if (match?.[2] === 'px') return Number(match[1]);
    const parent = this.parent.#size(dimension);
    return match ? (parent * Number(match[1])) / 100 : parent;
  }

  /** The DOM's listener methods, for actions and attachments that add their own */
  addEventListener(type: string, handler: Handler): void {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Set()));
    set.add(handler);
  }

  removeEventListener(type: string, handler: Handler): void {
    this.listeners.get(type)?.delete(handler);
  }

  /** Call the element's handlers for `type` (ex. `click` for `onclick={…}`).  Returns whether it had any */
  dispatch(type: string, event: unknown = {}): boolean {
    const handlers = this.listeners.get(type);
    if (!handlers?.size) return false;
    for (const h of handlers) h(event);
    return true;
  }

  /** Elements in document order, this one included */
  *elements(): Generator<TreeNode> {
    if (this.kind === 'element') yield this;
    for (const c of this.children) yield* c.elements();
  }
}

/** Mark `node` and everything above it as changed, and tell the root */
export function changed(node: TreeNode): void {
  let n: TreeNode | null = node;
  let top = node;
  while (n) {
    n.cache = undefined;
    top = n;
    n = n.parent;
  }
  top.onchange?.(node);
}

/** Clear every cached serialization below `node` (ex. after changing the root's `options`) */
export function invalidate(node: TreeNode): void {
  node.cache = undefined;
  for (const c of node.children) invalidate(c);
}

/** A root to mount components into */
export function createRoot(
  options: SerializeOptions & {
    onchange?: (node: TreeNode) => void;
    /** The size of the space components render into (ex. a chart's container), if any */
    viewport?: Viewport;
  } = {}
): TreeNode {
  const { onchange, viewport, ...serialize } = options;
  const root = new TreeNode('element', 'root');
  root.onchange = onchange;
  root.options = serialize;
  root.viewport = viewport;
  return root;
}

/** Escape text or an attribute value for XML */
export function escape(s: string): string {
  return s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
}

/**
 * Wrappers that only exist for the browser (ex. a chart's container `<div>`s).  They serialize as
 * their contents.
 */
const HTML_CONTAINERS = new Set(['div', 'span']);

type Context = { options: SerializeOptions; factor: number };

function context(node: TreeNode): Context {
  let n: TreeNode = node;
  while (n.parent) n = n.parent;
  const options = n.options ?? {};
  return { options, factor: 10 ** (options.precision ?? 3) };
}

function attrValue(v: unknown, factor: number): string | undefined {
  if (v === null || v === undefined || v === false || typeof v === 'function') return undefined;
  if (v === true) return '';
  if (typeof v === 'number') {
    return Number.isFinite(v) ? String(Math.round(v * factor) / factor) : undefined;
  }
  return String(v);
}

function write(node: TreeNode, ctx: Context, inSvg: boolean): string {
  switch (node.kind) {
    case 'text':
      return escape(node.data);
    case 'comment':
      return '';
    case 'fragment':
      return writeChildren(node, ctx, inSvg);
  }
  if (node.cache !== undefined) return node.cache;

  let out: string;
  const custom = ctx.options.elements?.[node.name];
  if (custom) {
    out = custom(node, () => writeChildren(node, ctx, inSvg));
  } else if (HTML_CONTAINERS.has(node.name) || node.name === 'root') {
    out = writeChildren(node, ctx, inSvg);
  } else {
    const outermost = node.name === 'svg' && !inSvg;
    const attrs = new Map<string, string>();
    if (outermost) attrs.set('xmlns', 'http://www.w3.org/2000/svg');
    for (const [k, v] of node.attrs) {
      const s = attrValue(v, ctx.factor);
      if (s !== undefined) attrs.set(k, s);
    }
    ctx.options.defaults?.apply(attrs);

    let open = `<${node.name}`;
    for (const [k, v] of attrs) open += ` ${k}="${escape(v)}"`;
    const body = writeChildren(node, ctx, inSvg || node.name === 'svg');
    out = body ? `${open}>${body}</${node.name}>` : `${open}/>`;
  }
  node.cache = out;
  return out;
}

function writeChildren(node: TreeNode, ctx: Context, inSvg: boolean): string {
  let out = '';
  for (const c of node.children) out += write(c, ctx, inSvg);
  return out;
}

function insideSvg(node: TreeNode): boolean {
  for (let n = node.parent; n; n = n.parent) if (n.name === 'svg') return true;
  return false;
}

/** Serialize a node as markup (comments are dropped) */
export function serialize(node: TreeNode): string {
  return write(node, context(node), insideSvg(node));
}

/** The serialized children of a node */
export function serializeChildren(node: TreeNode): string {
  return writeChildren(node, context(node), node.name === 'svg' || insideSvg(node));
}
