<script lang="ts" module>
  /** Where a camera looks from.  What's left out stays as the view has it. */
  export type CameraView = {
    /** What it looks at across the plot, in pixels (as `Light`'s `x`) */
    x?: number;
    /** What it looks at down the plot, in pixels */
    y?: number;
    /**
     * How high what it looks at is off the floor, in pixels.
     *
     * @default the ground there (ex. a `GeoTile`'s terrain) given an `x` or `y`, else as it is
     */
    z?: number;
    /** Degrees the view's turned clockwise, as `perspective`'s `rotate` (not without a `view`) */
    rotate?: number;
    /** Degrees the view's tipped from directly above, as `perspective`'s `tilt` (not without a `view`) */
    tilt?: number;
    /** How much of the plot it sees across at what it looks at, in pixels: less is nearer */
    span?: number;
  };

  export type CameraProps = CameraView & {
    /**
     * Milliseconds to fly there, when the view's elsewhere: as it's first added, or once it's been
     * moved by hand.  Moving on from where it last put the view, it keeps up at once.
     *
     * @default 0
     */
    duration?: number;
    /**
     * Where it's about to be (ex. a moment further along a route), for what loads as it's seen to
     * load beforehand (ex. a `GeoTile`'s tiles)
     */
    ahead?: CameraView[];
  };
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import { MathUtils, OrthographicCamera, Vector3, type Camera as SceneCamera } from 'three';
  import { getChartContext } from 'layerchart';

  import { getSceneContext, type SceneView } from '../../contexts/scene.svelte.js';
  import { panTo, panZoomCamera, viewDirection } from '../../utils/camera.js';

  let { x, y, z, rotate, tilt, span, duration = 0, ahead }: CameraProps = $props();

  const ctx = getChartContext();
  const scene = getSceneContext();

  /** Milliseconds to settle on the ground's height, so sharper terrain loading doesn't jolt it */
  const settling = 250;
  /** The most milliseconds a frame moves on: one held up slows a flight rather than jumping it */
  const longestStep = 1000 / 30;

  /** The chart's transform as last put here, to tell when it's been moved by hand since */
  let put: string | null = null;
  /** The view it's flying from, and for how long it has been */
  let from: SceneView | null = null;
  let flown = 0;
  /** The ground's height where it looks, settled */
  let ground: number | null = null;
  /** The props last followed */
  let followed = '';
  let last = 0;
  let frame = 0;
  /** Added along with the chart, it starts there rather than flying in */
  let starting = !scene.fitted;

  const transformed = () => {
    const { scale, translate, rotation } = ctx.transform;
    return [scale, translate.x, translate.y, rotation?.x, rotation?.y].join();
  };

  const current = (): SceneView => ({
    target: scene.target.clone(),
    ...ctx.viewRotation,
    scale: ctx.transform.scale,
  });

  /** A view in the scene, what's left out as it is `now`, its target on the ground at `height` */
  function viewOf(view: CameraView, now: SceneView, height?: number | null): SceneView {
    const root = scene.root.position;
    const at = now.target.clone().sub(root);
    if (view.x != null) at.x = view.x;
    if (view.y != null) at.z = view.y;
    if (view.z != null) at.y = view.z;
    else if (view.x != null || view.y != null) at.y = height ?? scene.groundAt(at.x, at.z) ?? 0;
    return {
      target: at.add(root),
      rotate: view.rotate ?? now.rotate,
      tilt: view.tilt ?? now.tilt,
      scale: view.span ? (scene.unit * ctx.box.width) / view.span : now.scale,
    };
  }

  /**
   * Part way from one view to another.  Its distance changes by the same factor each moment, so the
   * zoom looks steady, and what it looks at slides over with it, keeping the near one in sight.
   */
  function between(a: SceneView, b: SceneView, t: number): SceneView {
    const s = MathUtils.smoothstep(t, 0, 1);
    const [farA, farB] = [1 / a.scale, 1 / b.scale];
    const far = farA ** (1 - s) * farB ** s;
    const even = Math.abs(farA - farB) < 1e-6 * farA;
    const turn = MathUtils.euclideanModulo(b.rotate - a.rotate + 180, 360) - 180;
    return {
      target: a.target.clone().lerp(b.target, even ? s : (far - farA) / (farB - farA)),
      rotate: a.rotate + turn * s,
      tilt: MathUtils.lerp(a.tilt, b.tilt, s),
      scale: 1 / far,
    };
  }

  /** Move the view on to where it's to be */
  function step() {
    cancelAnimationFrame(frame);
    if (!scene.fitted) return;
    const view = { x, y, z, rotate, tilt, span };
    const key = Object.values(view).join();
    const changed = key !== followed;
    // Held by hand, it's left to it: and once it's let go of, until there's somewhere new to be
    if (ctx.transform.pointerDown) {
      put = null;
      return;
    }
    // (The frame's time, so stepping again within one goes no further)
    const now = Number(document.timeline.currentTime);
    const passed = MathUtils.clamp(now - last, 0, longestStep);
    if (put !== transformed()) {
      if (!changed) return;
      from = starting ? null : current();
      flown = 0;
      ground = null;
    }
    followed = key;
    last = now;
    starting = false;

    const is = current();
    const height = viewOf(view, is).target.y - scene.root.position.y;
    ground ??= height;
    ground += (height - ground) * (1 - Math.exp(-passed / settling));
    const settled = Math.abs(height - ground) < 0.1 * scene.unit;
    if (settled) ground = height;
    const to = viewOf(view, is, ground);
    flown += passed;
    if (flown >= duration) from = null;
    scene.lookAt(from ? between(from, to, flown / duration) : to);
    put = transformed();
    if (from || !settled) frame = requestAnimationFrame(step);
  }

  $effect(() => {
    // Followed as it changes, and what it's placed by: the chart's size, and the ground
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    [x, y, z, rotate, tilt, span, scene.fitted, scene.unit, ctx.box.width, ctx.width, ctx.height];
    if (z == null && x != null && y != null) scene.groundAt(x, y);
    untrack(step);
  });
  $effect(() => () => cancelAnimationFrame(frame));

  /** The cameras `ahead`, moved in place as it does */
  let cameras: SceneCamera[] = [];
  $effect(() => {
    const views = ahead ?? [];
    if (!scene.fitted) return;
    untrack(() => {
      const { camera } = scene;
      if (!camera) return;
      const now = current();
      const kept = cameras.length === views.length && cameras[0]?.type === camera.type;
      if (!kept) cameras = views.map(() => camera.clone());
      const distance = scene.targetDistance * now.scale;
      for (const [i, view] of views.entries()) {
        const { target, scale, ...angles } = viewOf(view, now);
        const there = cameras[i];
        if (!ctx.view && there instanceof OrthographicCamera) {
          panZoomCamera(there, panTo(target, scale, ctx.box), scene, ctx.padding);
          continue;
        }
        viewDirection(angles.rotate, angles.tilt, there.position);
        there.position.multiplyScalar(distance / scale).add(target);
        there.up.set(0, 1, 0);
        there.lookAt(target);
        if (there instanceof OrthographicCamera) {
          there.zoom = scale;
          there.updateProjectionMatrix();
        }
        there.updateMatrixWorld();
      }
      if (!kept) scene.ahead = cameras;
    });
  });
  $effect(() => () => (scene.ahead = []));
</script>
