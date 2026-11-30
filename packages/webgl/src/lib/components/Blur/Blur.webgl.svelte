<script lang="ts" module>
  export type { BlurProps } from 'layerchart';
</script>

<script lang="ts">
  import { Group } from 'three';
  import { useThrelte } from '@threlte/core';
  import { getChartContext, type BlurProps } from 'layerchart';

  import { getParent, getSceneContext, setParent } from '../../contexts/scene.svelte.js';
  import { SceneBlur } from '../../utils/blur.js';

  let { stdDeviation = 5, children }: BlurProps = $props();

  const ctx = getChartContext();
  const scene = getSceneContext();
  const { renderer } = useThrelte();
  const outer = getParent();

  // Shown where it's declared (what's before it beneath, what's after over it), by a sheet in a
  // layer of its own
  const layer = scene.layer();

  // The marks inside go in a group of their own, drawn only to be blurred
  const content = new Group();
  (outer?.object ?? scene.root).add(content);
  setParent({
    object: content,
    get x() {
      return outer?.x ?? 0;
    },
    get y() {
      return outer?.y ?? 0;
    },
    get opacity() {
      return outer?.opacity;
    },
  });

  const blur = new SceneBlur(content);
  layer.add(blur.composite);

  $effect(() => {
    blur.fit(ctx.width, ctx.height);
    scene.invalidate();
  });

  $effect(() => {
    // `stdDeviation` is in chart pixels, the blur in the canvas' (device) pixels
    blur.sigma = (stdDeviation * renderer.getPixelRatio()) / (scene.unit || 1);
    scene.invalidate();
  });

  $effect(() => () => {
    layer.remove(blur.composite);
    content.parent?.remove(content);
    blur.dispose();
    scene.invalidate();
  });
</script>

{@render children?.()}
