<script lang="ts" module>
  export type { BlurProps } from 'layerchart';
</script>

<script lang="ts">
  import { Blur as BlurCore, type BlurProps } from 'layerchart';
  import BlurWebGL from './Blur.webgl.svelte';
  import { hasSceneContext } from '../../contexts/scene.svelte.js';

  let props: BlurProps = $props();

  // The WebGL version inside a `<WebGL>` scene, LayerChart's in an `Svg`, `Canvas`, or `Html` layer
  const inScene = hasSceneContext();
</script>

{#if inScene}
  <BlurWebGL {...props} />
{:else}
  <BlurCore {...props} />
{/if}
