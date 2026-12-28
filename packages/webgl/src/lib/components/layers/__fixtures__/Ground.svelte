<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import type { ChartState } from 'layerchart';
  import type { SceneState } from '../../../contexts/scene.svelte.js';
  import { Chart, Points, WebGL, perspective } from '../../../index.js';
  import Probe from '../../__fixtures__/Probe.svelte';
  import AddGround from './AddGround.svelte';

  /** A perspective view tilted low, over ground `height` high */
  let {
    height,
    onScene,
  }: {
    height: ComponentProps<typeof AddGround>['height'];
    onScene: (scene: SceneState, chart: ChartState<any>) => void;
  } = $props();
</script>

<div style="width: 400px; height: 300px">
  <Chart
    data={[{ x: 5, y: 5, z: 5 }]}
    x="x"
    y="y"
    z="z"
    view={perspective({ rotate: -45, tilt: 85 })}
    transform={{ mode: 'canvas', drag: 'rotate' }}
  >
    <WebGL>
      <Points />
      <AddGround {height} />
      <Probe {onScene} />
    </WebGL>
  </Chart>
</div>
