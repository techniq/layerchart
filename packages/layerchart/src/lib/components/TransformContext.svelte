<script lang="ts" module>
  import type { HTMLAttributes } from 'svelte/elements';
  import {
    defaultScrollMode,
    TransformState,
    type TransformStateOptions,
  } from '$lib/states/transform.svelte.js';
  import type { MotionProp } from '$lib/utils/motion.svelte.js';

  type TransformContextPropsWithoutHTML = TransformStateOptions & {
    /**
     * A bindable reference to TransformState.
     *
     * @bindable
     */
    state?: TransformState;

    ref?: HTMLElement;
    children?: Snippet<[{ transformState: TransformState }]>;

    motion?: MotionProp;
  };

  type TransformContextProps = TransformContextPropsWithoutHTML &
    Without<HTMLAttributes<HTMLElement>, TransformContextPropsWithoutHTML>;
</script>

<script lang="ts">
  import { untrack, type Snippet } from 'svelte';
  import type { Without } from '$lib/utils/types.js';
  import { getChartContext } from '$lib/contexts/chart.js';

  let {
    state: stateProp = $bindable(),
    onwheel = () => {},
    onpointerdown = () => {},
    onpointermove = () => {},
    ontouchmove = () => {},
    onpointerup = () => {},
    onpointercancel = () => {},
    ondblclick = () => {},
    onclickcapture = () => {},
    ref: refProp = $bindable(),
    children,
    class: className,
    mode,
    axis,
    motion,
    processTranslate,
    disablePointer,
    scrollMode,
    clickDistance,
    initialTranslate,
    initialScale,
    initial,
    onTransform,
    ondragstart,
    ondragend,
    scaleExtent,
    translateExtent,
    rotationExtent,
    rotateExtent,
    tiltExtent,
    constrain,
    inertia,
    pinch,
    scrollActivationKey,
    initialRotation,
    processRotate,
    pivotRotate,
    drag,
    dragSwitchKey,
    ...restProps
  }: TransformContextProps = $props();

  const options: TransformStateOptions = {
    mode,
    axis,
    motion,
    processTranslate,
    disablePointer,
    scrollMode,
    clickDistance,
    initialTranslate,
    initialScale,
    initial,
    onTransform,
    ondragstart,
    ondragend,
    scaleExtent,
    translateExtent,
    rotationExtent,
    rotateExtent,
    tiltExtent,
    constrain,
    inertia,
    pinch,
    scrollActivationKey,
    initialRotation,
    processRotate,
    pivotRotate,
    drag,
    dragSwitchKey,
  };

  let ref = $state<HTMLElement>();
  $effect.pre(() => {
    refProp = ref;
  });

  const ctx = getChartContext();

  // Create TransformState instance
  const transformState = new TransformState(ctx, options);

  /** Whether there's a size to fit `initial` to — tracked, where the size itself isn't */
  const sized = $derived(!!ctx && ctx.width > 0 && ctx.height > 0);
  /** Whether `initial` has had a size to fit to, so the first fit it gets is at once */
  let fittedBefore = untrack(() => !!transformState.resolveInitial());
  /**
   * Whether pan or zoom was set on the chart before this had loaded, which the first fit leaves
   * where it was set (as any later one would a pan)
   */
  let held = false;

  // Sync initial transform values when they change (e.g., when projection changes for geo transforms)
  $effect.pre(() => {
    transformState.initial = initial;
    // Follows what `initial` reads (ex. the data), and the chart gaining a size, but not resizes
    const fitted = sized ? transformState.resolveInitial() : null;
    const newTranslate = fitted?.translate ?? initialTranslate ?? { x: 0, y: 0 };
    const newScale = fitted?.scale ?? initialScale ?? 1;
    const newMode = mode ?? 'none';
    const modeChanged = newMode !== transformState.mode;
    transformState.mode = newMode;
    const initialChanged =
      newTranslate.x !== transformState.initialTranslate.x ||
      newTranslate.y !== transformState.initialTranslate.y ||
      newScale !== transformState.initialScale;
    transformState.initialTranslate = newTranslate;
    transformState.initialScale = newScale;
    // Fitted for the first time (ex. shown after being hidden): nothing was there to ease from
    const firstFit = !!fitted && !fittedBefore;
    if (fitted) fittedBefore = true;
    if (modeChanged) {
      // A new mode starts over from its initial view, at once
      transformState.reset({ instant: true });
      if (scrollMode === undefined) {
        transformState.scrollMode = defaultScrollMode(newMode);
      }
    } else if (firstFit) {
      if (!held) transformState.reset({ instant: true });
    } else if (initialChanged) {
      transformState.reset();
    }
  });

  // Follow `initialRotation` at once, leaving pan and zoom; whatever sets it (ex. `isometric.motion`)
  // already eases it
  $effect.pre(() => {
    const next = initialRotation ?? null;
    const current = transformState.initialRotation;
    if (next?.x === current?.x && next?.y === current?.y) return;
    transformState.initialRotation = next;
    transformState.resetRotation({ instant: true });
  });

  $effect.pre(() => {
    transformState.processRotate = processRotate;
    transformState.pivotRotate = pivotRotate;
  });

  $effect.pre(() => {
    if (drag !== undefined) transformState.drag = drag;
  });

  $effect.pre(() => {
    transformState.dragSwitchKey = dragSwitchKey ?? 'shift';
  });

  $effect.pre(() => {
    if (scrollMode !== undefined) {
      transformState.scrollMode = scrollMode;
    }
  });

  $effect.pre(() => {
    transformState.processTranslate = processTranslate;
  });

  $effect.pre(() => {
    transformState.disablePointer = disablePointer ?? false;
  });

  $effect.pre(() => {
    transformState.constrain = constrain;
  });

  $effect.pre(() => {
    transformState.scaleExtent = scaleExtent;
  });

  $effect.pre(() => {
    transformState.translateExtent = translateExtent;
  });

  $effect.pre(() => {
    transformState.rotationExtent = rotationExtent;
    transformState.rotateExtent = rotateExtent;
    transformState.tiltExtent = tiltExtent;
  });

  $effect.pre(() => {
    if (inertia === true) {
      transformState.inertia = {
        enabled: true,
        decay: 0.99,
        minVelocity: 0.1,
        maxVelocity: Infinity,
        velocityWindow: 160,
      };
    } else if (typeof inertia === 'object') {
      transformState.inertia = {
        enabled: true,
        decay: inertia.decay ?? 0.99,
        minVelocity: inertia.minVelocity ?? 0.1,
        maxVelocity: inertia.maxVelocity ?? Infinity,
        velocityWindow: inertia.velocityWindow ?? 160,
      };
    } else {
      transformState.inertia = {
        enabled: false,
        decay: 0.99,
        minVelocity: 0.1,
        maxVelocity: Infinity,
        velocityWindow: 160,
      };
    }
  });

  $effect.pre(() => {
    transformState.pinch = pinch ?? true;
  });

  $effect.pre(() => {
    transformState.scrollActivationKey = scrollActivationKey;
  });

  // Bind `state` prop
  stateProp = transformState;

  // Pan and zoom set on the chart before this had loaded (ex. as it mounted), taken up at once
  const pending = ctx?._takePendingTransform();
  if (pending) {
    transformState.jumpTo(pending);
    held = true;
  }

  // Calls from then that need this (ex. `zoomTo()` with GeoJSON), made once there's a size to fit to
  let calls = ctx?._takePendingCalls() ?? [];
  if (calls.length) {
    $effect.pre(() => {
      if (!sized || !calls.length) return;
      untrack(() => {
        // (Set by the chart in an effect, too late for the first of them to move the projection)
        ctx.geo.transformState = transformState;
        // From where it opens at that size, not eased there from none
        if (!held) transformState.reset({ instant: true });
        transformState._replay(calls);
        calls = [];
      });
    });
  }

  function onPointerDown(e: PointerEvent & { currentTarget: HTMLElement }) {
    onpointerdown?.(e);
    transformState.onPointerDown(e);
  }

  function onPointerMove(e: PointerEvent & { currentTarget: HTMLElement }) {
    onpointermove?.(e);
    transformState.onPointerMove(e);
  }

  function onPointerUp(e: PointerEvent & { currentTarget: HTMLElement }) {
    onpointerup?.(e);
    transformState.onPointerUp(e);
  }

  function onPointerCancel(e: PointerEvent & { currentTarget: HTMLElement }) {
    onpointercancel?.(e);
    transformState.onPointerCancel(e);
  }

  function onClick(e: MouseEvent & { currentTarget: HTMLElement }) {
    onclickcapture?.(e);
    transformState.onClickCapture(e);
  }

  function onDoubleClick(e: MouseEvent & { currentTarget: HTMLElement }) {
    ondblclick?.(e);
    transformState.onDoubleClick(e);
  }

  function onWheel(e: WheelEvent & { currentTarget: HTMLElement }) {
    onwheel?.(e);
    transformState.onWheel(e);
  }
</script>

<div
  onwheel={onWheel}
  onpointerdown={onPointerDown}
  onpointermove={onPointerMove}
  ontouchmove={(e) => {
    ontouchmove?.(e);
    // Touch events cause pointer events to be interrupted.
    // Typically `touch-action: none` works, but doesn't appear to with SVG, but `preventDefault()` works here
    // https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events#touch-action_css_property
    if (transformState.mode !== 'none' && !transformState.disablePointer) {
      e.preventDefault();
    }
  }}
  onpointerup={onPointerUp}
  onpointercancel={onPointerCancel}
  ondblclick={onDoubleClick}
  onclickcapture={onClick}
  style:touch-action={mode && mode !== 'none' && !disablePointer ? 'none' : undefined}
  class={['lc-transform-context', className]}
  bind:this={ref}
  {...restProps}
>
  {@render children?.({ transformState })}
</div>

<style>
  @layer base {
    :where(.lc-transform-context) {
      height: 100%;
    }
  }
</style>
