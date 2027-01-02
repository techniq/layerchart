<script lang="ts">
  import FacetAxisBase from './FacetAxis.base.svelte';
  import Axis from './Axis/Axis.canvas.svelte';
  import Group from './Group/Group.canvas.svelte';
</script>

<!-- The facet grid's headers, drawn with LayerChart's `Axis` -->
<FacetAxisBase {Axis} {Group} />
