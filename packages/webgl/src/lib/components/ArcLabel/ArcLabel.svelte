<script lang="ts" module>
  export type { ArcLabelProps } from 'layerchart';
</script>

<script lang="ts">
  import { getChartContext } from 'layerchart';
  import { ArcLabelBase, setLayerIsometric } from 'layerchart/base';
  import type { ArcLabelProps } from 'layerchart';
  import Path from '../Path/Path.svelte';
  import Text from '../Text/Text.svelte';
  import { hasSceneContext } from '../../contexts/scene.svelte.js';

  let props: ArcLabelProps = $props();

  // In a scene, the view its callouts lay out for (which side, and on the floor or a slice's top),
  // as a core layer gives them: the `isometric` view, or how a camera lays the floor on screen
  if (hasSceneContext()) {
    const ctx = getChartContext();
    setLayerIsometric(() => ctx.isometricMatrix ?? ctx._viewFloorMatrix);
  }
</script>

<!-- LayerChart's `ArcLabel`, drawn with the marks here -->
<ArcLabelBase {Path} {Text} {...props} />
