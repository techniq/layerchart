<script lang="ts">
  import type { ChartAnnotations } from './types.js';
  import ChartAnnotationsBase from './ChartAnnotations.base.svelte';
  import AnnotationLine from '../AnnotationLine/AnnotationLine.canvas.svelte';
  import AnnotationPoint from '../AnnotationPoint/AnnotationPoint.canvas.svelte';
  import AnnotationRange from '../AnnotationRange/AnnotationRange.canvas.svelte';

  let props: { annotations: ChartAnnotations; layer: 'below' | 'above' } = $props();
</script>

<ChartAnnotationsBase {AnnotationLine} {AnnotationPoint} {AnnotationRange} {...props} />
