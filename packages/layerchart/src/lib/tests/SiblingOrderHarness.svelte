<script lang="ts">
  /** Children declared `a`, `b`, `c` and `d` (`a` and `c` in an `{#if}`), and where each says it is */
  import { SiblingOrder } from '$lib/utils/siblingOrder.svelte.js';
  import SiblingOrderChild from './SiblingOrderChild.svelte';

  let {
    a = true,
    c = true,
    names = ['x', 'y'],
  }: { a?: boolean; c?: boolean; names?: string[] } = $props();

  const siblings = new SiblingOrder();
  const positions = $state<Record<string, () => number>>({});
  const order = $derived(
    Object.entries(positions)
      .sort((a, b) => a[1]() - b[1]())
      .map(([name]) => name)
  );
</script>

<output>{order.join('')}</output>
{#if a}<SiblingOrderChild name="a" {siblings} {positions} />{/if}
<SiblingOrderChild name="b" {siblings} {positions} />
{#if c}<SiblingOrderChild name="c" {siblings} {positions} />{/if}
<SiblingOrderChild name="d" {siblings} {positions} />
{#each names as name (name)}
  <SiblingOrderChild {name} {siblings} {positions} />
{/each}
