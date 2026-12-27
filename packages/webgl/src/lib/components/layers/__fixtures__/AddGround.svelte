<script lang="ts">
  import { getSceneContext } from '../../../contexts/scene.svelte.js';

  let { height }: { height: () => number } = $props();

  const scene = getSceneContext();
  $effect(() => {
    const ground = height();
    return scene.addGround(() => ground);
  });
</script>
