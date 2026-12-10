<script lang="ts">
  import { Chart, Light, Points, WebGL, perspective } from '../../index.js';
  import type { SceneState } from '../../contexts/scene.svelte.js';
  import Probe from './Probe.svelte';

  /** A light casting shadows over a few points, in a 3D view that pans and zooms */
  let { onScene }: { onScene: Parameters<typeof Probe>[1]['onScene'] } = $props();
  const data = [
    { x: 0, y: 0, z: 1 },
    { x: 10, y: 10, z: 5 },
  ];
</script>

<div style="width: 400px; height: 300px">
  <Chart {data} x="x" y="y" z="z" view={perspective({ tilt: 50 })} transform={{ mode: 'canvas' }}>
    <WebGL>
      <Light shadow />
      <Points r={4} />
      <Probe {onScene} />
    </WebGL>
  </Chart>
</div>
