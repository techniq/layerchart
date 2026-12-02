<script lang="ts">
  import Chart from '$lib/components/Chart/Chart.svelte';
  import Layer from '$lib/components/layers/Layer.svelte';
  import LinearGradient from '../LinearGradient.svelte';

  let {
    layer = 'html',
    gradientProps = {},
    onGradient,
  }: {
    layer?: 'svg' | 'canvas' | 'html';
    gradientProps?: Record<string, any>;
    onGradient: (gradient: string) => void;
  } = $props();
</script>

<div style="width: 300px; height: 200px">
  <Chart>
    <Layer type={layer}>
      <LinearGradient stops={['red', 'blue']} {...gradientProps}>
        {#snippet children({ gradient })}
          {onGradient(gradient)}
        {/snippet}
      </LinearGradient>
    </Layer>
  </Chart>
</div>
