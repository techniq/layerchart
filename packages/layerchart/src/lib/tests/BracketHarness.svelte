<script lang="ts">
  import Chart from '$lib/components/Chart/Chart.svelte';
  import Bracket from '$lib/components/hierarchy/Bracket.svelte';
  import type { BracketLayout } from '$lib/utils/bracket.js';

  let {
    bracketProps = {},
    onlayout,
    onwidth,
  }: {
    bracketProps?: Record<string, any>;
    onlayout: (layout: BracketLayout<any>) => void;
    onwidth: (width: number) => void;
  } = $props();

  const data = [
    { id: 1, next: 3, round: 1 },
    { id: 2, next: 3, round: 1 },
    { id: 3, round: 2 },
  ];
</script>

<!-- Sized by its container, which a test resizes -->
<div class="bracket-container" style="width: 400px; height: 300px">
  <Chart>
    {#snippet children({ context })}
      {onwidth(context.width)}
      <Bracket {data} id="id" next="next" round="round" {...bracketProps}>
        {#snippet children(layout)}
          {onlayout(layout)}
        {/snippet}
      </Bracket>
    {/snippet}
  </Chart>
</div>
