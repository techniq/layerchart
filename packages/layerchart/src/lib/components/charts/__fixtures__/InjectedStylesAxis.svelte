<script lang="ts">
  /**
   * An `Axis` mounting beside `InjectedStyles`, which sizes its labels to `fontSize` only once
   * the axis has first measured them — as `Axis`' own styles land when injected.
   */
  import Chart from '$lib/components/Chart/Chart.svelte';
  import Layer from '$lib/components/layers/Layer.svelte';
  import Axis from '$lib/components/Axis/Axis.svelte';
  import type { AxisProps } from '$lib/components/Axis/Axis.shared.svelte.js';
  import type { ChartState } from '$lib/states/chart.svelte.js';
  import InjectedStyles from './InjectedStyles.svelte';

  let {
    fontSize,
    axis,
    onbind,
    ...chartProps
  }: {
    fontSize: string;
    axis: AxisProps;
    onbind?: (context: ChartState<any, any, any> | undefined) => void;
  } & Record<string, any> = $props();

  let context = $state<ChartState<any, any, any>>();
  $effect(() => {
    onbind?.(context);
  });
</script>

<div
  class="injected-styles"
  style:--injected-font-size={fontSize}
  style:width="400px"
  style:height="300px"
>
  <Chart {...chartProps} bind:context>
    <Layer type="svg">
      <InjectedStyles />
      <Axis {...axis} />
    </Layer>
  </Chart>
</div>
