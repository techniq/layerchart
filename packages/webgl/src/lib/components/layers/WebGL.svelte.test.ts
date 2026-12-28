import { tick } from 'svelte';
import { describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import { InstancedMesh, Matrix4 } from 'three';
import type { ChartState } from 'layerchart';
import type { SceneState } from '../../contexts/scene.svelte.js';

import Ground from './__fixtures__/Ground.svelte';
import Orbit from './__fixtures__/Orbit.svelte';
import Scatter from './__fixtures__/Scatter.svelte';
import StandOnGround from './__fixtures__/StandOnGround.svelte';

describe('WebGL', () => {
  it('draws a canvas, with labels from `Axis` over it', async () => {
    const { container } = render(Scatter, { data: [{ x: 5, y: 5, z: 5, name: 'center' }] });

    await expect.poll(() => container.querySelector('.lc-layout-webgl canvas')).toBeTruthy();
    await expect
      .poll(() => [...container.querySelectorAll('.lc-webgl-label')].map((e) => e.textContent))
      .toEqual(['0', '5', '10']);
  });

  it('shows the tooltip for the row under the pointer', async () => {
    const { container } = render(Scatter, { data: [{ x: 5, y: 5, z: 5, name: 'center' }] });
    await expect.poll(() => container.querySelector('.lc-layout-webgl canvas')).toBeTruthy();

    // Wait for a frame to be fitted before pointing at it
    await expect.poll(() => container.querySelectorAll('.lc-webgl-label').length).toBe(3);
    await page.elementLocator(container.querySelector('.lc-layout-webgl canvas')!).hover();

    await expect.element(page.getByTestId('tooltip')).toHaveTextContent('center');
  });

  it('turns the view with a drag, reporting its angles through `onTransform`', async () => {
    const { container } = render(Orbit);
    const angles = page.getByTestId('angles');
    await expect.poll(() => container.querySelector('.lc-layout-webgl canvas')).toBeTruthy();
    await expect.element(angles).toHaveTextContent('-45,60');

    // The transform loads lazily, remounting the layer inside it
    const selector = '.lc-transform-context .lc-layout-webgl canvas';
    await expect.poll(() => container.querySelector(selector)).toBeTruthy();
    const canvas = container.querySelector<HTMLCanvasElement>(selector)!;
    // Synthetic pointers can't be captured
    canvas.setPointerCapture = () => {};
    const rect = canvas.getBoundingClientRect();
    const at = (dx: number, dy: number) => ({
      clientX: rect.left + rect.width / 2 + dx,
      clientY: rect.top + rect.height / 2 + dy,
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      buttons: 1,
      bubbles: true,
    });
    // A drag across turns the view, and one upwards tips it
    canvas.dispatchEvent(new PointerEvent('pointerdown', at(0, 0)));
    canvas.dispatchEvent(new PointerEvent('pointermove', at(30, -20)));
    canvas.dispatchEvent(new PointerEvent('pointermove', at(60, -40)));
    canvas.dispatchEvent(new PointerEvent('pointerup', at(60, -40)));

    await expect.poll(() => angles.element().textContent).not.toBe('-45,60');
    const [rotate, tilt] = angles.element().textContent!.split(',').map(Number);
    expect(rotate).toBeLessThan(-45);
    expect(tilt).toBeGreaterThan(60);
  });

  it("keeps a perspective camera above the ground under it, as it's said to rise", async () => {
    let ground = $state(0);
    let scene: SceneState | undefined;
    render(Ground, { height: () => ground, onScene: (s: SceneState) => (scene = s) });
    const height = () =>
      scene?.camera ? scene.camera.position.y - scene.root.position.y : -Infinity;
    await expect.poll(() => scene?.fitted).toBe(true);
    // Tilted low, near the floor
    const low = height();
    expect(low).toBeGreaterThan(0);
    // The ground rising past it, it's raised above it
    ground = low * 2;
    await expect.poll(height).toBeGreaterThan(low * 2);
    // And comes back down as it falls
    ground = 0;
    await expect.poll(height).toBeCloseTo(low);
  });

  it("brings a raised camera down as it moves on, rather than dropping it where the ground isn't known", async () => {
    let scene: SceneState | undefined;
    let chart: ChartState<any> | undefined;
    /** Where the ground ends, across the chart */
    let edge = Infinity;
    render(Ground, {
      height: () => (x: number) => (x < edge ? 200 : null),
      onScene: (s: SceneState, c: ChartState<any>) => ([scene, chart] = [s, c]),
    });
    await expect.poll(() => !!chart?.transformState && scene?.fitted).toBe(true);
    const at = () => scene!.toChart(scene!.camera!.position);
    await expect.poll(() => at().z).toBeGreaterThan(200);
    const high = at();
    edge = high.x - 1;
    let last = high;
    let steepest = 0;
    for (let x = -20; x > -2000; x -= 20) {
      chart!.transform.setTranslate({ x, y: 0 }, { instant: true } as any);
      await tick();
      const now = at();
      steepest = Math.max(steepest, (last.z - now.z) / Math.hypot(now.x - last.x, now.y - last.y));
      last = now;
    }
    // Down as low as without any ground
    edge = -Infinity;
    chart!.transform.reset({ instant: true });
    await tick();
    expect(last.z).toBeCloseTo(at().z);
    expect(steepest).toBeLessThan(0.25);
  });

  describe('marks without heights of their own, over ground', () => {
    /** Each sphere's height in the scene, by its radius */
    function heights(scene: SceneState | undefined) {
      const found: Record<number, number> = {};
      const matrix = new Matrix4();
      scene?.root.traverse((object) => {
        if (!(object instanceof InstancedMesh) || !object.count || !object.visible) return;
        object.getMatrixAt(0, matrix);
        found[Math.round(matrix.elements[0])] = matrix.elements[13];
      });
      return found;
    }

    it('stand on it in a 3D view, following it as it changes', async () => {
      let ground = $state(30);
      let scene: SceneState | undefined;
      render(StandOnGround, { height: () => ground, onScene: (s: SceneState) => (scene = s) });
      await expect.poll(() => heights(scene)).toEqual({ 4: 30, 5: 30 });
      ground = 12;
      await expect.poll(() => heights(scene)).toEqual({ 4: 12, 5: 12 });
    });

    it('stay at their own heights when given them, and on the floor when flat', async () => {
      let scene: SceneState | undefined;
      const { unmount } = render(StandOnGround, {
        height: () => 30,
        raised: true,
        onScene: (s: SceneState) => (scene = s),
      });
      // The point at its `z` (40 of 100), the circle on the ground
      await expect.poll(() => heights(scene)).toEqual({ 4: 40, 5: 30 });
      unmount();

      render(StandOnGround, {
        height: () => 30,
        flat: true,
        onScene: (s: SceneState) => (scene = s),
      });
      await expect.poll(() => heights(scene)).toEqual({ 4: 0, 5: 0 });
    });
  });
});
