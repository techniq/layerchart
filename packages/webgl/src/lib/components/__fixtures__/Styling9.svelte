<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import { Area, Bars, Chart, Points, Spline, Voronoi, WebGL } from '../../index.js';
  import ThrelteProbe from './ThrelteProbe.svelte';

  let {
    chart = {},
    area,
    spline,
    voronoi,
    points,
    bars,
    onThrelte,
  }: {
    chart?: Partial<ComponentProps<typeof Chart>>;
    area?: ComponentProps<typeof Area>;
    spline?: ComponentProps<typeof Spline>;
    voronoi?: ComponentProps<typeof Voronoi>;
    points?: ComponentProps<typeof Points>;
    bars?: ComponentProps<typeof Bars>;
    onThrelte: ComponentProps<typeof ThrelteProbe>['onThrelte'];
  } = $props();
</script>

<div style="width: 400px; height: 300px; pointer-events: none">
  <Chart padding={0} {...chart as any}>
    <WebGL>
      {#if area}
        <Area {...area} />
      {/if}
      {#if spline}
        <Spline {...spline} />
      {/if}
      {#if voronoi}
        <Voronoi {...voronoi} />
      {/if}
      {#if points}
        <Points {...points} />
      {/if}
      {#if bars}
        <Bars {...bars} />
      {/if}
      <ThrelteProbe {onThrelte} />
    </WebGL>
  </Chart>
</div>

<style>
  /* As the docs' Tailwind classes, in its `utilities` layer */
  @layer utilities {
    :global(.test-first:first-child) {
      fill: rgb(255, 0, 0);
    }
    :global(.test-fill-blue) {
      fill: rgb(0, 0, 255);
    }
    :global(.test-text-current) {
      color: currentColor;
    }
    :global(.test-text-green) {
      color: rgb(0, 128, 0);
    }
    :global(.test-fill-current) {
      fill: currentColor;
    }
  }
</style>
