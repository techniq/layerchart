<!--
  @component
  `ChartChildren.base` as exported from `layerchart/base`, with LayerChart's own for what's left out
-->
<script
  lang="ts"
  generics="TData = any, XScale extends AnyScale = AnyScale, YScale extends AnyScale = AnyScale"
>
  import ChartChildrenBase, { type ChartChildrenBaseProps } from './ChartChildren.base.svelte';
  import DefaultFacetAxis from '../FacetAxis.svelte';

  import type { AnyScale } from '$lib/utils/scales.svelte.js';

  let {
    Points,
    Labels,
    ChartAnnotations,
    FacetAxis = DefaultFacetAxis,
    ...props
  }: ChartChildrenBaseProps<TData, XScale, YScale> = $props();
</script>

<ChartChildrenBase
  {...props}
  {FacetAxis}
  loadPoints={() => (Points ? { default: Points } : import('../Points/Points.svelte'))}
  loadLabels={() => (Labels ? { default: Labels } : import('../Labels/Labels.svelte'))}
  loadAnnotations={() =>
    ChartAnnotations ? { default: ChartAnnotations } : import('../charts/ChartAnnotations.svelte')}
/>
