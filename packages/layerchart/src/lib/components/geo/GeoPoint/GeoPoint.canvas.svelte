<script lang="ts" module>
  export type { GeoPointProps, GeoPointPropsWithoutHTML } from './GeoPoint.shared.svelte.js';
</script>

<!--
  @component
  @deprecated Use `Circle` for points, ex. `<Circle data={cities} cx="longitude" cy="latitude" r={4} />`,
  or `Group` for markers of your own, ex. `<Group data={cities} x="longitude" y="latitude">`.
-->
<script lang="ts">
  import GeoPointBase from './GeoPoint.base.svelte';
  import Circle from '../../Circle/Circle.canvas.svelte';
  import Group from '../../Group/Group.canvas.svelte';
  import type { GeoPointProps } from './GeoPoint.shared.svelte.js';

  let props: GeoPointProps = $props();
</script>

<GeoPointBase {Circle} {Group} {...props} />
