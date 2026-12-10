<script lang="ts">
	import type { Component } from 'svelte';

	let { Example, onerror }: { Example: Component; onerror: (error: unknown) => void } = $props();
</script>

<!-- Contains an example's errors, and tears down what it built, so it can't break the next one -->
<svelte:boundary {onerror}>
	<Example />
	{#snippet failed()}{/snippet}
</svelte:boundary>
