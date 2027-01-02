<!--
  Tiles on a flat map of another projection than Web Mercator (ex. a flat `geoNaturalEarth1`):
  drawn as a `Canvas` layer draws them, bent to it, on a canvas laid over the map.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import {
    CanvasTexture,
    DoubleSide,
    LinearFilter,
    Mesh,
    MeshBasicMaterial,
    PlaneGeometry,
    SRGBColorSpace,
  } from 'three';
  import { getChartContext } from 'layerchart';
  import { GeoTile } from 'layerchart/geo';
  import { MarkCanvas } from 'layerchart/utils/markCanvas';

  import { getSceneContext, groupOpacity, setSceneContext } from '../../contexts/scene.svelte.js';
  import type { GeoTileProps } from './GeoTile.shared.svelte.js';

  let {
    opacity: opacityProp = 1,
    tooltip = false,
    ...props
  }: Omit<GeoTileProps, 'group' | 'elevation'> = $props();

  const ctx = getChartContext();
  const scene = getSceneContext();
  const inGroup = groupOpacity();

  /** Its objects, stacked with other marks' in the order they're declared */
  const layer = scene.layer();

  // Its marks (ex. `GeoTileLayer`s) are the `Canvas` layer's, though within the scene
  setSceneContext(undefined);
  let stale = true;
  const marks = new MarkCanvas(ctx, () => {
    stale = true;
    scene.invalidate();
  });

  const material = new MeshBasicMaterial({ transparent: true, side: DoubleSide });
  const mesh = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material);
  layer.add(mesh);

  $effect(() => {
    const { containerWidth: width, containerHeight: height, padding } = ctx;
    mesh.visible = width > 0 && height > 0;
    if (mesh.visible) mesh.scale.set(width, 1, height);
    mesh.position.set(width / 2 - padding.left, 0, height / 2 - padding.top);
    stale = true;
    scene.invalidate();
  });

  $effect(() => {
    material.opacity = opacityProp * inGroup();
    scene.invalidate();
  });

  // Its colors come from CSS, so drawn again with a new theme
  $effect(() => {
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    scene.themeVersion;
    stale = true;
    scene.invalidate();
  });

  onMount(() => {
    const canvas = document.createElement('canvas');
    // On the page, unseen, for the marks' classes and CSS variables to resolve against
    canvas.style.display = 'none';
    ctx.containerRef?.append(canvas);
    const context = canvas.getContext('2d')!;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = LinearFilter;
    texture.generateMipmaps = false;
    texture.anisotropy = 8;
    material.map = texture;
    material.needsUpdate = true;

    // Drawn with the frame it's for, so it keeps up with the marks over it as the map moves
    const remove = scene.onBeforeRender(() => {
      if (!stale) return;
      stale = false;
      const { width, height } = canvas;
      marks.draw(context);
      // (A texture can't change size)
      if (canvas.width !== width || canvas.height !== height) texture.dispose();
      texture.needsUpdate = true;
    });
    return () => {
      remove();
      canvas.remove();
      texture.dispose();
      material.dispose();
      mesh.geometry.dispose();
      layer.remove(mesh);
      scene.invalidate();
    };
  });

  // The pointer picks a `GeoTileLayer`'s feature, or for `tooltip`, the longitude / latitude
  const picks = new WeakMap<object, ReturnType<MarkCanvas['pick']>>();
  $effect(() =>
    scene.addPickable({
      object: mesh,
      datum: (hit) => {
        const { x, y } = scene.toChart(hit.point);
        const picked = marks.pick(x, y);
        if (picked) {
          picks.set(picked.datum, picked);
          over = picked;
          return picked.datum;
        }
        over = undefined;
        if (!tooltip) return undefined;
        const place = ctx.geo.projection?.invert?.([x, y]);
        if (!place || !Number.isFinite(place[0])) return undefined;
        return { longitude: place[0], latitude: place[1] };
      },
      tooltip: () => (over ? over.tooltip : tooltip),
      events: () =>
        over?.onclick ? { onclick: (e, { data }) => picks.get(data)?.onclick?.(e) } : undefined,
    })
  );
  /** What the pointer picked last */
  let over: ReturnType<MarkCanvas['pick']>;
</script>

<GeoTile {...props} />
