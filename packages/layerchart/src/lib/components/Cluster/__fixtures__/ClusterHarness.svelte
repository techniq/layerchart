<script lang="ts">
  import Chart from '../../Chart/Chart.svelte';
  import Circle from '../../Circle/Circle.svelte';
  import Layer from '../../layers/Layer.svelte';
  import type { ChartState } from '$lib/states/chart.svelte.js';
  import Cluster from '../Cluster.svelte';
  import type { ClusterItem } from '../Cluster.shared.svelte.js';

  /** A 400 × 300 plot, handing over the clusters drawn */
  let {
    chart,
    cluster = {},
    onclusters,
  }: {
    chart: Record<string, any>;
    cluster?: Record<string, any>;
    onclusters: (
      clusters: ClusterItem[],
      expand: (cluster: ClusterItem) => void,
      context: ChartState<any>
    ) => void;
  } = $props();
</script>

<Chart width={400} height={300} {...chart}>
  {#snippet children({ context })}
    <Layer>
      <Cluster {...cluster}>
        {#snippet children({ clusters, expand })}
          {onclusters(clusters, expand, context as any)}
          {#each clusters as c (c.key)}
            <Circle cx={c.x} cy={c.y} r={c.count > 1 ? 10 : 4} />
          {/each}
        {/snippet}
      </Cluster>
    </Layer>
  {/snippet}
</Chart>
