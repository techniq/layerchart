<script lang="ts">
  import type { SceneState } from '../../../contexts/scene.svelte.js';
  import { Chart, Circle, Points, WebGL, perspective } from '../../../index.js';
  import Probe from '../../__fixtures__/Probe.svelte';
  import AddGround from './AddGround.svelte';

  /**
   * A point (`Points`, `r` 4) and a circle (`Circle`, `r` 5) over ground `height` high, in a
   * perspective view (or `flat`), the point `raised` by the chart's `z` (40) if asked
   */
  let {
    height,
    flat = false,
    raised = false,
    onScene,
  }: {
    height: () => number;
    flat?: boolean;
    raised?: boolean;
    onScene: (scene: SceneState) => void;
  } = $props();
</script>

<div style="width: 400px; height: 300px">
  <Chart
    data={[{ x: 5, y: 5, z: 40 }]}
    x="x"
    y="y"
    z={raised ? 'z' : undefined}
    xDomain={[0, 10]}
    yDomain={[0, 10]}
    zDomain={[0, 100]}
    zRange={[0, 100]}
    view={flat ? undefined : perspective({ rotate: -45, tilt: 60 })}
  >
    <WebGL>
      <Points r={4} />
      <Circle cx={100} cy={100} r={5} />
      <AddGround {height} />
      <Probe {onScene} />
    </WebGL>
  </Chart>
</div>
