<!--
  @component
  Draws the cells of `TooltipContext`'s quadtrees, for `debug`
-->
<script lang="ts">
  import type { Quadtree } from 'd3-quadtree';

  import { getChartContext } from '$lib/contexts/chart.js';
  import { quadtreeRects } from '$lib/utils/quadtree.js';
  import ChartClipPath from '../ChartClipPath/ChartClipPath.svg.svelte';
  import Svg from '../layers/Svg.svelte';
  import type { TooltipMode } from './TooltipContext.svelte';

  const ctx = getChartContext<any>();

  let { mode, trees }: { mode: TooltipMode; trees: Iterable<Quadtree<[number, number]>> } =
    $props();
</script>

<!-- A 2D tree on an `isometric` chart is already laid out on the floor -->
<Svg pointerEvents={false} ignoreTransform={mode === 'quadtree' && !!ctx.isometricMatrix}>
  <ChartClipPath>
    <g class="lc-tooltip-quadtree-g">
      {#each trees as tree}
        {#each quadtreeRects(tree, false) as rect}
          <rect
            x={rect.x}
            y={rect.y}
            width={rect.width}
            height={rect.height}
            class="lc-tooltip-quadtree-rect debug"
          />
        {/each}
      {/each}
    </g>
  </ChartClipPath>
</Svg>

<style>
  @layer components {
    :where(.lc-tooltip-quadtree-rect) {
      stroke: var(--color-danger);
      fill: color-mix(in oklab, var(--color-danger) 10%, transparent);
    }
  }
</style>
