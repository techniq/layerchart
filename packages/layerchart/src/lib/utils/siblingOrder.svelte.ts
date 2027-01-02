import { untrack } from 'svelte';

/**
 * Where a parent's children are declared, for what draws them itself (ex. a canvas) to go in that
 * order as the DOM would, rather than in the order they mounted: a child mounted later (ex. inside
 * an `{#if}` that turned on) belongs where it's declared, not on top.  Each child reads `version`
 * in an effect, which Svelte runs in declaration order, so bumping it renumbers them all.  Only a
 * child mounting after its siblings bumps it.
 */
export class SiblingOrder {
  version = $state(0);
  /** Whether the first children have mounted, so any after them mounted late */
  settled = false;
  #pass = -1;
  #next = 0;
  #requested = false;

  constructor() {
    queueMicrotask(() => (this.settled = true));
  }

  /** The next child's position in this pass */
  position() {
    if (this.#pass !== this.version) {
      this.#pass = this.version;
      this.#next = 0;
    }
    return this.#next++;
  }

  /** Renumber the children (once, after this tick's mounts), then have `onOrder` sort them */
  request(onOrder?: () => void) {
    if (this.#requested) return;
    this.#requested = true;
    queueMicrotask(() => {
      this.#requested = false;
      this.version++;
      onOrder?.();
    });
  }
}

/** Where a component is declared among its siblings, kept up to date: call it as it's created */
export function siblingPosition(siblings: SiblingOrder): () => number {
  let position = $state(untrack(() => siblings.position()));
  $effect.pre(() => {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    siblings.version;
    position = untrack(() => siblings.position());
  });
  if (siblings.settled) siblings.request();
  return () => position;
}
