<!--
  @component
  A scene's label laid along a path on screen (ex. a street's name): one `<text>`, as an `Svg`
  layer's is, moved to its spot (so its path, and its letters' layout, stay as they are as it moves)
-->
<script lang="ts">
  import type { SceneLabel } from '../../contexts/scene.svelte.js';

  const uid = $props.id();

  let { label }: { label: SceneLabel } = $props();
</script>

<text
  class={['lc-webgl-label', label.class]}
  style={label.style}
  transform="translate({label.screen?.x ?? 0} {label.screen?.y ?? 0})"
  style:font-size={typeof label.fontSize === 'number' ? `${label.fontSize}px` : label.fontSize}
  style:color={label.color}
  stroke={label.stroke}
  stroke-width={label.strokeWidth}
  opacity={label.opacity}
>
  <path id={uid} d={label.path} />
  <textPath href="#{uid}" startOffset="50%" text-anchor="middle" dominant-baseline="middle"
    >{label.text}</textPath
  >
</text>
