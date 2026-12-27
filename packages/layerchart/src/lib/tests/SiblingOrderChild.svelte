<script lang="ts">
  import { siblingPosition, type SiblingOrder } from '$lib/utils/siblingOrder.svelte.js';

  let {
    name,
    siblings,
    positions,
  }: { name: string; siblings: SiblingOrder; positions: Record<string, () => number> } = $props();

  // svelte-ignore state_referenced_locally
  const position = siblingPosition(siblings);
  $effect(() => {
    positions[name] = position;
    return () => delete positions[name];
  });
</script>
