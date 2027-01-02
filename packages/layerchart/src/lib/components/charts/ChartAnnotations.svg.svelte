<script lang="ts">
  import type { ChartAnnotations } from './types.js';
  import ChartAnnotationsBase from './ChartAnnotations.base.svelte';
  import AnnotationLine from '../AnnotationLine/AnnotationLine.svg.svelte';
  import AnnotationPoint from '../AnnotationPoint/AnnotationPoint.svg.svelte';
  import AnnotationRange from '../AnnotationRange/AnnotationRange.svg.svelte';

  let props: { annotations: ChartAnnotations; layer: 'below' | 'above' } = $props();
</script>

<ChartAnnotationsBase {AnnotationLine} {AnnotationPoint} {AnnotationRange} {...props} />
