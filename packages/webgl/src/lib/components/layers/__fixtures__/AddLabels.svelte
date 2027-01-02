<script lang="ts">
  import { getSceneContext, type SceneLabel } from '../../../contexts/scene.svelte.js';

  let { labels }: { labels: SceneLabel[] } = $props();

  const scene = getSceneContext();
  $effect(() => scene.addLabels(labels));
</script>
