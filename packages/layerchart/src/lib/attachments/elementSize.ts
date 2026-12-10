import { untrack } from 'svelte';
import type { Attachment } from 'svelte/attachments';

/**
 * Whether `node` reports a size: any DOM element, or a custom renderer's node that provides
 * `clientWidth`/`clientHeight` (ex. from a viewport it was given).
 */
export function isMeasurable(node: unknown): node is { clientWidth: number; clientHeight: number } {
  return typeof (node as { clientWidth?: unknown } | null)?.clientWidth === 'number';
}

/**
 * Reports the element's `clientWidth`/`clientHeight` as it attaches and whenever it resizes — what
 * `bind:clientWidth` / `bind:clientHeight` do (same `border-box` observer).
 *
 * An attachment rather than a binding so components using it also compile for Svelte custom
 * renderers, which refuse element bindings.  Under one, the size is reported once if the node
 * provides one (see `isMeasurable`), and never otherwise.
 */
export function elementSize(onSize: (width: number, height: number) => void): Attachment {
  return (node) => {
    if (!isMeasurable(node)) return;
    const report = () => onSize(node.clientWidth, node.clientHeight);
    untrack(report);
    if (typeof ResizeObserver === 'undefined' || !(node instanceof Element)) return;
    const observer = new ResizeObserver(report);
    observer.observe(node, { box: 'border-box' });
    return () => observer.disconnect();
  };
}
