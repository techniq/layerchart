<script lang="ts" module>
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';

  /**
   * A 3D layer: draws the marks inside it with WebGL, through the chart's `view`
   * (`perspective`, `orthographic`), turned, panned, and zoomed by its `transform`.
   */
  export type WebGLPropsWithoutHTML = {
    /**
     * The device pixel ratio to render at, or a `[min, max]` to clamp the device's to.
     *
     * @default window.devicePixelRatio
     */
    dpr?: number | [min: number, max: number];

    /**
     * The scene's z-index.
     */
    zIndex?: number;

    /**
     * Set this to `false` to set `pointer-events: none;` on the entire scene.
     *
     * @default true
     */
    pointerEvents?: boolean;

    /**
     * Clip marks to the plot box, as `Svg` clips them.  On by default when the chart's transform
     * zooms its domain (`mode: 'domain'`), carrying marks past the plot's edges; other transforms
     * move the camera instead.
     */
    clip?: boolean;

    /**
     * Draw unmoved by the chart's `canvas` pan and zoom, as the core layers' `ignoreTransform`
     * (ex. marks laid out by a `GeoProjection` of their own, already scaled by the transform).
     * `'x'` or `'y'` pins it along that axis only, following the pan and zoom along the other (ex.
     * headers along the top); turned in a `view`, it's drawn unmoved.
     */
    ignoreTransform?: boolean | 'x' | 'y';

    children?: Snippet;
  };

  export type WebGLProps = WebGLPropsWithoutHTML &
    Omit<HTMLAttributes<HTMLDivElement>, keyof WebGLPropsWithoutHTML>;
</script>

<script lang="ts">
  import { onMount } from 'svelte';
  import { Canvas } from '@threlte/core';
  import { NoToneMapping, PCFShadowMap, WebGLRenderer } from 'three';
  import { getChartContext } from 'layerchart';
  import { elementAttributes } from 'layerchart/utils/attributes';

  import {
    SceneState,
    setSceneContext,
    type SceneLabel,
    type SceneMarker,
  } from '../../contexts/scene.svelte.js';
  import { ColorResolver } from '../../utils/color.js';
  import PathLabel from './PathLabel.svelte';
  import WebGLSetup from './WebGLSetup.svelte';

  /**
   * Threlte's renderer, with a stencil buffer: marks layer by it (ex. `GeoTile`'s tiles, sharpest
   * over coarser).  Usually stored with the depth buffer, so it costs nothing more.
   */
  const createRenderer = (canvas: HTMLCanvasElement) =>
    new WebGLRenderer({
      canvas,
      powerPreference: 'high-performance',
      antialias: true,
      alpha: true,
      stencil: true,
    });

  let {
    dpr,
    zIndex = 0,
    pointerEvents = true,
    clip,
    ignoreTransform = false,
    class: className,
    children,
    ...restProps
  }: WebGLProps = $props();

  const sceneState = setSceneContext(new SceneState());

  const along = (label: SceneLabel) => label.path != null;
  /** Its labels' sets, those along a path apart (a set without any as it is) */
  const pathLabels = $derived(
    sceneState.labelSets.filter((set) => set.some(along)).map((set) => set.filter(along))
  );
  const pointLabels = $derived(
    sceneState.labelSets.map((set) => (set.some(along) ? set.filter((l) => !along(l)) : set))
  );

  /** `color` at `opacity` (a label's letters or halo), as it is without one */
  function alpha(color: string, opacity: number | undefined) {
    return opacity == null ? color : `color-mix(in srgb, ${color} ${opacity * 100}%, transparent)`;
  }

  /** Whether a marker takes the pointer: only one with handlers does, while the scene takes it */
  const takesPointer = (marker: SceneMarker) =>
    pointerEvents !== false && !!(marker.onclick || marker.onpointerenter || marker.onpointerleave);

  /**
   * Pass a pointer's move over a marker on to the scene beneath, so what's under it is still
   * hovered (ex. a tooltip from the marks), and its leaving when it leaves for outside the scene
   * rather than for the scene itself (which the scene sees for itself)
   */
  function toScene(e: PointerEvent) {
    const canvas = element?.querySelector('canvas');
    const to = e.relatedTarget as Element | null;
    if (
      !canvas ||
      (e.type === 'pointerleave' && (to === canvas || to?.closest?.('.lc-webgl-markers')))
    )
      return;
    canvas.dispatchEvent(
      new PointerEvent(e.type, {
        clientX: e.clientX,
        clientY: e.clientY,
        buttons: e.buttons,
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        relatedTarget: to,
      })
    );
  }
  const ctx = getChartContext();
  $effect.pre(() => {
    sceneState.clip = clip ?? ctx.props.transform?.mode === 'domain';
  });

  let probe = $state<HTMLElement>();
  let element = $state<HTMLDivElement>();

  /**
   * Whether the scene is on screen, or nearly.  Off it, the scene gives up its WebGL context:
   * browsers only allow a page so many at once (16 in Chromium), and a page of charts can have more.
   */
  let onScreen = $state(false);

  /**
   * A chart with a `transform` lays its layers out again once the transform loads (it's loaded
   * lazily), so a canvas made before then would be thrown away a moment later, blanking the chart
   */
  const transformReady = $derived(!ctx.props.transform || !!ctx.transformState);
  $effect(() => {
    if (!element) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        onScreen = entry.isIntersecting;
      },
      { rootMargin: '50%' }
    );
    observer.observe(element);
    return () => observer.disconnect();
  });

  onMount(() => {
    if (!probe) return;
    sceneState.colors = new ColorResolver(probe);
    sceneState.themeVersion += 1;

    // Colors come from CSS, so a theme switch has to repaint them.  Themes switch by a class,
    // attribute, or inline custom property on any ancestor (`<html>`, `<body>`, a wrapper), or by
    // the OS color scheme.  Plenty else changes those attributes too (ex. a scroll lock's inline
    // `overflow`), so re-resolve the colors in use and repaint only if one of them changed.
    const rethemed = () => {
      if (!sceneState.colors?.refresh()) return;
      sceneState.themeVersion += 1;
      sceneState.invalidate();
    };
    const observer = new MutationObserver(rethemed);
    for (let element = probe.parentElement; element; element = element.parentElement) {
      observer.observe(element, {
        attributes: true,
        attributeFilter: ['class', 'style', 'data-theme'],
      });
    }
    const scheme = matchMedia('(prefers-color-scheme: dark)');
    scheme.addEventListener('change', rethemed);
    return () => {
      observer.disconnect();
      scheme.removeEventListener('change', rethemed);
    };
  });

  const attributes = $derived(elementAttributes(restProps));
</script>

<div
  bind:this={element}
  class={['lc-layout-webgl', className]}
  class:disablePointerEvents={pointerEvents === false}
  style:z-index={zIndex}
  style:visibility={sceneState.fitted ? undefined : 'hidden'}
  {...attributes}
>
  {#if onScreen && transformReady}
    <Canvas
      renderMode="on-demand"
      toneMapping={NoToneMapping}
      shadows={PCFShadowMap}
      {dpr}
      {createRenderer}
    >
      <WebGLSetup {ignoreTransform}>
        {@render children?.()}
      </WebGLSetup>
    </Canvas>
  {/if}

  <svg class="lc-webgl-markers">
    {#each sceneState.markerSets as markers}
      {#each markers as marker (marker.key)}
        {@const point = sceneState.project(marker.x, marker.y, marker.z)}
        {#if point}
          <!-- As the core marks' elements, which take handlers but no focus -->
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <circle
            cx={point.x}
            cy={point.y}
            r={marker.r}
            fill={marker.fill}
            stroke={marker.stroke}
            stroke-width={marker.strokeWidth}
            opacity={marker.opacity}
            class={marker.class}
            style:pointer-events={takesPointer(marker) ? 'auto' : undefined}
            style:cursor={marker.onclick ? 'pointer' : undefined}
            onclick={marker.onclick}
            onpointerdown={marker.onclick && ((e: PointerEvent) => e.stopPropagation())}
            onpointerenter={marker.onpointerenter}
            onpointermove={takesPointer(marker) ? (e: PointerEvent) => toScene(e) : undefined}
            onpointerleave={takesPointer(marker)
              ? (e: PointerEvent) => {
                  marker.onpointerleave?.(e);
                  toScene(e);
                }
              : undefined}
          />
        {/if}
      {/each}
    {/each}
  </svg>

  {#if pathLabels.length}
    <svg class="lc-webgl-path-labels">
      {#each pathLabels as labels}
        {#each labels as label (label.key)}
          <PathLabel {label} />
        {/each}
      {/each}
    </svg>
  {/if}

  <div class="lc-webgl-labels">
    {#each pointLabels as labels}
      {#each labels as label (label.key)}
        {@const point = label.screen ?? sceneState.project(label.x, label.y, label.z)}
        {#if point && (label.screen || !(label.clip && sceneState.clipped(label.x, label.y)))}
          {@const anchors = { start: 0, middle: -50, end: -100 }}
          {@const shift = sceneState.outwardShift(label) ?? {
            x: anchors[label.textAnchor ?? 'middle'],
            y: anchors[label.verticalAnchor ?? 'middle'],
            dx: 0,
            dy: 0,
          }}
          {@const scale =
            (label.zooms ? sceneState.labelScale(label.x, label.y, label.z) : 1) *
            (label.scale ?? 1)}
          <!-- Grown about its point, offsets and all, as an `Svg` layer's text is -->
          <div
            class={['lc-webgl-label', label.class]}
            style={label.style}
            style:transform="translate({point.x}px, {point.y}px){scale === 1
              ? ''
              : ` scale(${scale})`}{label.rotate ? ` rotate(${label.rotate}deg)` : ''} translate({(label.dx ??
              0) + shift.dx}px, {(label.dy ?? 0) + shift.dy}px) translate({shift.x}%, {shift.y}%)"
            style:max-width={label.width ? `${label.width}px` : undefined}
            style:font-size={typeof label.fontSize === 'number'
              ? `${label.fontSize}px`
              : label.fontSize}
            style:color={label.color}
            style:-webkit-text-stroke={label.stroke
              ? `${label.strokeWidth ?? 1}px ${alpha(label.stroke, label.strokeOpacity)}`
              : undefined}
            style:-webkit-text-fill-color={label.fillOpacity == null
              ? undefined
              : alpha('currentColor', label.fillOpacity)}
            style:opacity={label.opacity}
            style:paint-order={label.stroke ? 'stroke fill' : undefined}
            style:white-space={label.width
              ? 'normal'
              : label.text.includes('\n')
                ? 'pre'
                : undefined}
          >
            {#if label.image}
              <img
                src={label.image.href}
                width={label.image.width}
                height={label.image.height}
                alt=""
              />
            {:else}
              {label.text}
            {/if}
          </div>
        {/if}
      {/each}
    {/each}
  </div>

  <span class="lc-webgl-probe" bind:this={probe}></span>
</div>

<style>
  @layer base {
    :where(.lc-layout-webgl) {
      position: absolute;
      inset: 0;

      &.disablePointerEvents {
        pointer-events: none;
      }
    }

    :where(.lc-webgl-markers) {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      pointer-events: none;
    }

    /* As core's `Highlight` draws its point */
    :where(.lc-webgl-markers .lc-highlight-point) {
      paint-order: stroke;
      filter: drop-shadow(var(--drop-shadow-sm, 0 1px 2px rgb(0 0 0 / 0.15)));
    }

    :where(.lc-webgl-labels) {
      position: absolute;
      inset: 0;
      overflow: hidden;
      pointer-events: none;
    }

    :where(.lc-webgl-path-labels) {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      pointer-events: none;
      /* Halos behind the letters, which are the color of the scene's other labels */
      fill: currentColor;
      stroke-linejoin: round;
      paint-order: stroke;
    }

    :where(.lc-webgl-label img) {
      display: block;
      max-width: none;
    }

    :where(.lc-webgl-label) {
      position: absolute;
      top: 0;
      left: 0;
      /* Grown from its point (the layer's corner, before it's moved there) */
      transform-origin: 0 0;
      /* As core's Axis draws its tick labels */
      font-size: 10px;
      font-weight: 300;
      line-height: 1;
      white-space: nowrap;
      color: var(--color-surface-content, currentColor);
    }

    :where(.lc-webgl-axis-label) {
      font-size: 11px;
      color: var(--color-surface-content, currentColor);
    }

    :where(.lc-webgl-probe) {
      display: none;
    }
  }
</style>
