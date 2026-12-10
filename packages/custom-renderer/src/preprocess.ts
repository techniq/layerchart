import MagicString from 'magic-string';
import { parse, type PreprocessorGroup } from 'svelte/compiler';

/**
 * Adapt a component written for the DOM so a custom renderer can compile it.  Removes what only
 * means something in the DOM:
 *
 * - transitions and animations (`in:`, `out:`, `transition:`, `animate:`): nothing animates here
 * - element bindings other than `bind:this` (ex. `bind:clientWidth`): there's no layout to measure
 *   and no inputs.  Component bindings (`<Child bind:value>`) are kept.
 * - `<svelte:window>`, `<svelte:document>`, `<svelte:body>`, `<svelte:head>` and `{@html …}`
 *
 * and rewrites legacy `on:event={handler}` as `onevent={handler}` (an event attribute on elements,
 * a callback prop on components), so handlers still attach.  Modifiers and bare forwarding
 * `on:event` are dropped.
 *
 * Returns `undefined` when there's nothing to change.
 */
export function removeDomOnly(
  source: string,
  filename?: string
): { code: string; map: ReturnType<MagicString['generateMap']> } | undefined {
  // Cheap check before parsing: most files have none of these
  if (
    !/\b(in|out|transition|animate|bind|on):|<svelte:(window|document|body|head)|\{@html/.test(
      source
    )
  ) {
    return;
  }

  const ast = parse(source, { modern: true, filename });
  const s = new MagicString(source);
  let removed = false;

  const remove = (node: { start: number; end: number }) => {
    s.remove(node.start, node.end);
    removed = true;
  };

  const visitAttributes = (attributes: any[], component: boolean) => {
    for (const a of attributes) {
      if (component && a.type !== 'OnDirective') continue;
      if (a.type === 'TransitionDirective' || a.type === 'AnimateDirective') remove(a);
      else if (a.type === 'BindDirective' && a.name !== 'this') remove(a);
      else if (a.type === 'OnDirective') {
        if (a.expression) {
          const handler = source.slice(a.expression.start, a.expression.end);
          s.overwrite(a.start, a.end, `on${a.name}={${handler}}`);
          removed = true;
        } else remove(a);
      }
    }
  };

  const DOM_ONLY = new Set([
    'SvelteWindow',
    'SvelteDocument',
    'SvelteBody',
    'SvelteHead',
    'HtmlTag',
  ]);

  const visit = (node: any): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(visit);
    if (DOM_ONLY.has(node.type)) return remove(node);
    const isComponent =
      node.type === 'Component' || node.type === 'SvelteComponent' || node.type === 'SvelteSelf';
    if (Array.isArray(node.attributes)) visitAttributes(node.attributes, isComponent);
    for (const key in node) {
      if (key === 'attributes' || key === 'parent' || key === 'metadata') continue;
      const value = node[key];
      if (value && typeof value === 'object') visit(value);
    }
  };
  visit(ast.fragment);

  if (!removed) return;
  return { code: s.toString(), map: s.generateMap({ hires: true, source: filename }) };
}

/**
 * A Svelte preprocessor applying `removeDomOnly`, for bundlers compiling components with a custom
 * renderer (ex. `vite-plugin-svelte`'s `preprocess` option).
 */
export function customRendererPreprocess(): PreprocessorGroup {
  return {
    name: 'layerchart-custom-renderer',
    markup: ({ content, filename }) => removeDomOnly(content, filename),
  };
}
