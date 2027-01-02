<script lang="ts">
  import { scaleBand, scaleLinear } from 'd3-scale';

  import * as canvas from '$lib/canvas.js';
  import * as svg from '$lib/svg.js';
  import type { TooltipMode } from '../TooltipContext.svelte';

  let {
    layer,
    mode,
    debug = false,
    radial = false,
    oncontext,
  }: {
    layer: 'svg' | 'canvas';
    mode: TooltipMode;
    debug?: boolean;
    radial?: boolean;
    oncontext?: (context: any) => void;
  } = $props();

  const Chart = $derived((layer === 'svg' ? svg.Chart : canvas.Chart) as typeof svg.Chart);
  const banded = $derived(mode === 'band' || mode === 'bisect-band' || radial);

  let context = $state<any>();
  $effect(() => oncontext?.(context));

  const data = [
    { x: 0, y: 40 },
    { x: 1, y: 10 },
    { x: 2, y: 30 },
    { x: 3, y: 20 },
  ];
</script>

<Chart
  bind:context
  {data}
  x="x"
  xScale={banded ? scaleBand() : scaleLinear()}
  y="y"
  yDomain={[0, 40]}
  width={400}
  height={200}
  padding={0}
  {radial}
  tooltipContext={{ mode, debug }}
/>
