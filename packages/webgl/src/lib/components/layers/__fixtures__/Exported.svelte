<script lang="ts">
  import type { SceneLabel } from '../../../contexts/scene.svelte.js';
  import { Chart, Layer, Points, WebGL } from '../../../index.js';
  import AddLabels from './AddLabels.svelte';

  /** A red point in the middle of a scene, with `labels` over it, and a layer above it */
  let { labels = [], top = 0 }: { labels?: SceneLabel[]; top?: number } = $props();
</script>

<div style="position: absolute; top: {top}px; left: 0; width: 400px; height: 300px">
  <Chart data={[{ x: 5, y: 5 }]} x="x" y="y" xDomain={[0, 10]} yDomain={[0, 10]}>
    <WebGL>
      <Points r={40} fill="rgb(255, 0, 0)" />
      <AddLabels {labels} />
    </WebGL>
    <Layer type="svg">
      <rect x="180" y="130" width="40" height="40" fill="rgb(0, 200, 0)" />
    </Layer>
  </Chart>
</div>
