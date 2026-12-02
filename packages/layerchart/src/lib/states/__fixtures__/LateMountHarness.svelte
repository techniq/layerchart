<script lang="ts">
  import Chart from '$lib/components/Chart/Chart.svelte';
  import Layer from '$lib/components/layers/Layer.svelte';
  import Rect from '$lib/components/Rect/Rect.svelte';

  let { show = false }: { show?: boolean } = $props();
</script>

<div style="width: 200px; height: 100px; pointer-events: none">
  <Chart>
    <Layer type="canvas">
      {#if show}
        <!-- Declared first, so under the blue one, though it mounts after it -->
        <Rect x={0} y={0} width={150} height={100} fill="rgb(255, 0, 0)" />
      {/if}
      <Rect x={50} y={0} width={150} height={100} fill="rgb(0, 0, 255)" />
    </Layer>
  </Chart>
</div>
