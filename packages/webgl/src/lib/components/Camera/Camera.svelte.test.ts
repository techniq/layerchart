import { tick } from 'svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { orthographic, perspective, type ChartState } from 'layerchart';
import { Vector3, type PerspectiveCamera } from 'three';
import type { SceneState } from '../../contexts/scene.svelte.js';
import { cameraPanZoom } from '../../utils/camera.js';
import CameraView from '../__fixtures__/CameraView.svelte';

let scene: SceneState;
let chart: ChartState<any>;

/** Render, and wait for the chart to load its transform (remounting its layers) and fit its camera */
async function view(props: Record<string, any>) {
  const result = render(CameraView, {
    view: perspective({ rotate: -20, tilt: 55 }),
    ...props,
    onScene: (s: SceneState, c: ChartState<any>) => {
      scene = s;
      chart = c;
    },
  });
  await expect.poll(() => !!chart?.transformState && scene?.fitted).toBe(true);
  await expect.poll(() => scene.root.children.length).toBeGreaterThan(0);
  return result;
}

/** What the camera looks at, in the chart's coordinates */
const lookedAt = () => {
  const { x, y, z } = scene.toChart(scene.target);
  return [x, y, z].map((v) => Math.round(v * 1000) / 1000 + 0);
};
const spot = { x: 40, y: 60, rotate: 100, tilt: 40, span: 50 };

beforeEach(() => {
  [scene, chart] = [undefined, undefined] as any;
});

describe('Camera', () => {
  it('starts where it looks, as near as sees its `span` across', async () => {
    await view({ camera: spot });
    await expect.poll(lookedAt).toEqual([40, 60, 0]);
    expect(chart.viewRotation.rotate).toBeCloseTo(100);
    expect(chart.viewRotation.tilt).toBeCloseTo(40);
    const camera = scene.camera as PerspectiveCamera;
    const distance = camera.position.distanceTo(scene.target);
    const across =
      2 * distance * Math.tan((camera.fov * Math.PI) / 360) * (chart.box.width / chart.box.height);
    expect(across).toBeCloseTo(50, 3);
    // Looking at it
    const forward = camera.getWorldDirection(new Vector3());
    const to = scene.target.clone().sub(camera.position).normalize();
    expect(forward.distanceTo(to)).toBeCloseTo(0, 5);
  });

  it('keeps up as it moves, leaving the rest as it is', async () => {
    const { rerender } = await view({ camera: { x: 40, y: 60 } });
    await expect.poll(lookedAt).toEqual([40, 60, 0]);
    const { scale } = chart.transform;
    expect(scale).toBeCloseTo(1);
    await rerender({ camera: { x: 50, y: 61, duration: 1000 } });
    await tick();
    expect(lookedAt()).toEqual([50, 61, 0]);
    expect(chart.viewRotation).toEqual({ rotate: -20, tilt: 55 });
    expect(chart.transform.scale).toBe(scale);
  });

  it('flies in from the chart’s view over its `duration`, and `reset()` goes back', async () => {
    const { rerender } = await view({});
    const start = scene.camera!.position.clone();
    await rerender({ camera: { ...spot, duration: 300 } });
    await tick();
    expect(scene.camera!.position.distanceTo(start)).toBeLessThan(start.length() / 10);
    await expect.poll(lookedAt).toEqual([40, 60, 0]);
    // Gone, it leaves the view where it is
    await rerender({ camera: null });
    await tick();
    expect(lookedAt()).toEqual([40, 60, 0]);
    chart.transform.reset({ instant: true });
    await expect.poll(() => scene.camera!.position.distanceTo(start)).toBeLessThan(1e-3);
  });

  it('flies on to somewhere new, drawing back on the way, but keeps up at once with a step', async () => {
    const { rerender } = await view({ camera: { ...spot, span: 10 } });
    await expect.poll(lookedAt).toEqual([40, 60, 0]);
    const near = chart.transform.scale;
    const far = { ...spot, x: 80, span: 10, duration: 400 };
    await rerender({ camera: far });
    await tick();
    expect(lookedAt()[0]).toBeLessThan(45);
    // What it flies by, and where it lands, for what's seen there to load
    expect(scene.landing.length).toBe(2);
    const landing = scene.landing[1].position.clone();
    let furthest = near;
    await expect
      .poll(
        () => {
          furthest = Math.min(furthest, chart.transform.scale);
          return lookedAt();
        },
        { interval: 16 }
      )
      .toEqual([80, 60, 0]);
    expect(furthest).toBeLessThan(near / 2);
    expect(chart.transform.scale).toBeCloseTo(near);
    expect(landing.distanceTo(scene.camera!.position)).toBeLessThan(1e-3);
    await expect.poll(() => scene.landing.length).toBe(0);
    await rerender({ camera: { ...far, x: 81 } });
    await tick();
    expect(lookedAt()).toEqual([81, 60, 0]);
  });

  it('is left where it’s moved by hand until it has somewhere new to be', async () => {
    const { rerender } = await view({ camera: spot });
    await expect.poll(lookedAt).toEqual([40, 60, 0]);
    const before = scene.camera!.position.clone();
    const { x, y } = chart.transform.rotation!;
    chart.transform.setRotation({ x: x + 1, y }, { instant: true } as any);
    await tick();
    // (Turned a little, it moves only a little: round what's in front of it)
    const moved = scene.camera!.position.distanceTo(before);
    expect(moved).toBeGreaterThan(0.1);
    expect(moved).toBeLessThan(3);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(chart.viewRotation.rotate).toBeCloseTo(101);
    // Held, it isn't taken from the hand
    chart.transform.pointerDown = true;
    await rerender({ camera: { ...spot, x: 41 } });
    await tick();
    expect(chart.viewRotation.rotate).toBeCloseTo(101);
    chart.transform.pointerDown = false;
    await rerender({ camera: { ...spot, x: 42 } });
    await expect.poll(lookedAt).toEqual([42, 60, 0]);
    expect(chart.viewRotation.rotate).toBeCloseTo(100);
  });

  it('looks at the ground, settling as it changes', async () => {
    const { rerender } = await view({ camera: spot, ground: 5 });
    await expect.poll(lookedAt).toEqual([40, 60, 5]);
    await rerender({ ground: 9 });
    await tick();
    expect(lookedAt()[2]).toBeLessThan(9);
    await expect.poll(() => lookedAt()[2], { timeout: 3000 }).toBe(9);
    await rerender({ camera: { ...spot, z: 2 } });
    await expect.poll(lookedAt).toEqual([40, 60, 2]);
  });

  it('moves an `orthographic` view too', async () => {
    await view({ view: orthographic({ rotate: -20, tilt: 55 }), camera: spot });
    await expect.poll(lookedAt).toEqual([40, 60, 0]);
    const camera = scene.camera as any;
    expect((camera.right - camera.left) / camera.zoom).toBeCloseTo(50, 3);
  });

  it('has the cameras `ahead` where the view will be, moved in place', async () => {
    const { rerender } = await view({ camera: { ...spot, ahead: [{ ...spot, x: 45 }] } });
    await expect.poll(() => scene.ahead.length).toBe(1);
    const [ahead] = scene.ahead;
    const at = ahead.position.clone();
    const facing = ahead.quaternion.clone();
    await rerender({ camera: { ...spot, x: 45, ahead: [{ ...spot, x: 50 }] } });
    await tick();
    expect(scene.ahead[0]).toBe(ahead);
    expect(at.distanceTo(scene.camera!.position)).toBeLessThan(1e-3);
    expect(facing.angleTo(scene.camera!.quaternion)).toBeLessThan(1e-3);
    await rerender({ camera: null });
    await tick();
    expect(scene.ahead).toEqual([]);
  });

  it('pans and zooms a chart without a `view`, turned no way', async () => {
    const pixel = () => scene.project(spot.x, spot.y, 0)!;
    const { rerender } = await view({ view: undefined, camera: { ...spot, ahead: [spot] } });
    await expect.poll(lookedAt).toEqual([40, 60, 0]);
    const { padding, box } = chart;
    const middle = [padding.left + box.width / 2, padding.top + box.height / 2];
    expect(chart.transform.scale).toBeCloseTo(box.width / 50);
    expect(pixel().x).toBeCloseTo(middle[0], 3);
    expect(pixel().y).toBeCloseTo(middle[1], 3);
    // The camera ahead sees just what the view does, when it's there
    const framed = (camera: any) => cameraPanZoom(camera, padding);
    expect(framed(scene.ahead[0])).toEqual(framed(scene.camera));
    // Panned by hand, it's left there until there's somewhere new to be, then flown back
    const { x, y } = chart.transform.translate;
    chart.transform.setTranslate({ x: x + 30, y }, { instant: true } as any);
    await tick();
    expect(pixel().x).toBeCloseTo(middle[0] + 30, 3);
    await rerender({ camera: { ...spot, y: 61, duration: 200 } });
    await tick();
    expect(pixel().x).toBeGreaterThan(middle[0] + 15);
    await expect.poll(lookedAt).toEqual([40, 61, 0]);
    await rerender({ camera: null });
    chart.transform.reset({ instant: true });
    await expect.poll(lookedAt).toEqual([chart.width / 2, chart.height / 2, 0]);
  });
});
