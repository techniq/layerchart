import { createRenderer } from 'svelte/renderer';

import { changed, TreeNode } from './tree.ts';

/**
 * A Svelte custom renderer that builds a `TreeNode` tree, which serializes to SVG markup.
 *
 * Components must be compiled with `experimental.customRenderer` pointing at this module (see
 * `register.ts` for Node, or `customRendererPlugin` for Vite).  Event attributes (`onclick={…}`)
 * become listeners a host calls with `node.dispatch(type, event)`.
 */
export default createRenderer<{
  fragment: TreeNode;
  element: TreeNode;
  text: TreeNode;
  comment: TreeNode;
}>({
  createFragment: () => new TreeNode('fragment'),
  createElement: (name) => new TreeNode('element', name),
  createText: (data) => new TreeNode('text', '', data),
  createComment: (data) => new TreeNode('comment', '', data),

  getNodeType: (node) => node.kind,
  getText: (node) => node.data,
  setText(node, text) {
    if (node.data === text) return;
    node.data = text;
    changed(node);
  },

  getAttribute: (el, name) => {
    const v = el.attrs.get(name);
    return v === undefined || v === null ? null : String(v);
  },
  setAttribute(el, name, value) {
    if (el.attrs.get(name) === value) return;
    el.attrs.set(name, value);
    changed(el);
  },
  removeAttribute(el, name) {
    if (el.attrs.delete(name)) changed(el);
  },
  hasAttribute: (el, name) => el.attrs.has(name),

  getFirstChild: (node) => node.children[0] ?? null,
  getLastChild: (node) => node.children.at(-1) ?? null,
  getNextSibling: (node) => node.nextSibling,
  getParent: (node) => node.parent,

  insert: (parent, node, anchor) => parent.insertBefore(node, anchor),
  remove: (node) => node.parent?.removeChild(node),

  addEventListener: (el, type, handler) => el.addEventListener(type, handler),
  removeEventListener: (el, type, handler) => el.removeEventListener(type, handler),
});
