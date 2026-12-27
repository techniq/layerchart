<script lang="ts" module>
  import type { HierarchyNode } from 'd3-hierarchy';
  import type { Snippet } from 'svelte';
  import type { BracketLayout, BracketOptions } from '$lib/utils/bracket.js';

  export type BracketProps<T> = Omit<BracketOptions<T>, 'size'> & {
    /**
     * Flat rows (games, or series), each pointing by `next` at the node its winner goes on to.
     * Byes take no row: leave them out.
     */
    data?: T[];

    /** In place of `data`: a d3 hierarchy rooted at the final, its children the nodes feeding it */
    hierarchy?: HierarchyNode<T>;

    /**
     * A bindable reference to the laid out bracket: ex. its `width` and `height`, for a transform's
     * `initial` to fit
     *
     * @bindable
     */
    layout?: BracketLayout<T>;

    children?: Snippet<[BracketLayout<T>]>;
  };
</script>

<script lang="ts" generics="T">
  import { bracket } from '$lib/utils/bracket.js';
  import { getChartContext } from '$lib/contexts/chart.js';

  let {
    data,
    hierarchy,
    id,
    next,
    round,
    direction = 'ltr',
    nodeSize,
    layout: layoutProp = $bindable(),
    children,
  }: BracketProps<T> = $props();

  const ctx = getChartContext();

  const layout = $derived(
    bracket<T>(hierarchy ?? data ?? [], {
      id,
      next,
      round,
      direction,
      nodeSize,
      // Read the chart's size only to fit it, so a `nodeSize` layout isn't redone on each resize
      size: nodeSize ? undefined : [ctx.width, ctx.height],
    })
  );

  $effect.pre(() => {
    layoutProp = layout;
  });
</script>

{@render children?.(layout)}
