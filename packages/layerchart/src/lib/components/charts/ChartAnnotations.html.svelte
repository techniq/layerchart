<script lang="ts">
  import type { ChartAnnotations } from './types.js';
  import ChartAnnotationsBase from './ChartAnnotations.base.svelte';
  import AnnotationLine from '../AnnotationLine/AnnotationLine.html.svelte';
  import AnnotationPoint from '../AnnotationPoint/AnnotationPoint.html.svelte';
  import AnnotationRange from '../AnnotationRange/AnnotationRange.html.svelte';

  let props: { annotations: ChartAnnotations; layer: 'below' | 'above' } = $props();
</script>

<ChartAnnotationsBase {AnnotationLine} {AnnotationPoint} {AnnotationRange} {...props} />
