<!--
  @component
  One row's group in a Canvas `Group`'s data mode: what's in it is drawn from its place, as an SVG
  `<g>` each has.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { getChartContext } from '$lib/contexts/chart.js';

  let { x, y, children }: { x: number; y: number; children?: Snippet } = $props();

  getChartContext().registerComponent({
    name: 'GroupRow',
    kind: 'group',
    canvasRender: {
      render: (ctx) => ctx.translate(x, y),
      deps: () => [x, y],
    },
  });
</script>

{@render children?.()}
