<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import { Chart, Rect, WebGL } from '../../index.js';
  import ThrelteProbe from './ThrelteProbe.svelte';

  let {
    show = false,
    onThrelte,
  }: { show?: boolean; onThrelte: ComponentProps<typeof ThrelteProbe>['onThrelte'] } = $props();
</script>

<div style="width: 400px; height: 300px; pointer-events: none">
  <Chart>
    <WebGL>
      {#if show}
        <!-- Declared first, so under the blue one, though it mounts after it -->
        <Rect x={0} y={0} width={250} height={300} fill="rgb(255, 0, 0)" />
      {/if}
      <Rect x={150} y={0} width={250} height={300} fill="rgb(0, 0, 255)" />
      <ThrelteProbe {onThrelte} />
    </WebGL>
  </Chart>
</div>
