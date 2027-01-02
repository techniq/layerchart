<script lang="ts">
  import { getSceneContext } from '../../../contexts/scene.svelte.js';

  type HeightAt = (x: number, y: number) => number | null;
  /** How high it is all over, or at a spot of the chart (`null` where it isn't known) */
  let { height }: { height: () => number | HeightAt } = $props();

  const scene = getSceneContext();
  $effect(() => {
    const ground = height();
    return scene.addGround(typeof ground === 'function' ? ground : () => ground);
  });
</script>
