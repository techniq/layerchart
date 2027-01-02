<script lang="ts">
  import type { ChartState } from 'layerchart';
  import type { SceneState } from '../../contexts/scene.svelte.js';
  import { Camera, Chart, Points, WebGL, type ChartProps, type CameraProps } from '../../index.js';
  import Probe from './Probe.svelte';
  import AddGround from '../layers/__fixtures__/AddGround.svelte';

  let {
    camera,
    ground,
    onScene,
    ...props
  }: Omit<ChartProps<any>, 'children'> & {
    camera?: CameraProps | null;
    /** How high the ground is all over */
    ground?: number;
    onScene: (scene: SceneState, chart: ChartState<any>) => void;
  } = $props();
</script>

<Chart
  data={[{ x: 1, y: 1 }]}
  x="x"
  y="y"
  transform={{ mode: 'canvas', drag: 'rotate' }}
  height={300}
  {...props}
>
  <WebGL>
    <Probe {onScene} />
    <Points />
    {#if ground != null}
      <AddGround height={() => ground} />
    {/if}
    {#if camera}
      <Camera {...camera} />
    {/if}
  </WebGL>
</Chart>
