<script lang="ts">
  import { fade } from 'svelte/transition';

  let width = $state(0);
  let ref = $state<Element>();
</script>

<g in:fade bind:clientWidth={width} bind:this={ref}>
  <rect out:fade transition:fade width={10} height={10} />
</g>
