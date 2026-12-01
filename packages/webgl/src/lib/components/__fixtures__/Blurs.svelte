<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import { Blur, Chart, Rect, WebGL } from '../../index.js';
  import ThrelteProbe from './ThrelteProbe.svelte';

  let {
    stdDeviation,
    over = false,
    onThrelte,
  }: {
    stdDeviation?: number;
    /** A mark declared after the blur, over it */
    over?: boolean;
    onThrelte: ComponentProps<typeof ThrelteProbe>['onThrelte'];
  } = $props();
</script>

<div style="width: 400px; height: 300px; pointer-events: none">
  <Chart>
    <WebGL>
      <!-- Beneath it: the plot's left half, blue -->
      <Rect x={0} y={0} width={200} height={300} fill="blue" />
      <Blur {stdDeviation}>
        <!-- A red square in the middle of the plot -->
        <Rect x={150} y={100} width={100} height={100} fill="red" />
      </Blur>
      {#if over}
        <Rect x={190} y={0} width={20} height={300} fill="lime" />
      {/if}
      <ThrelteProbe {onThrelte} />
    </WebGL>
  </Chart>
</div>
