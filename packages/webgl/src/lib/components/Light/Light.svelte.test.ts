import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { ChartState } from 'layerchart';
import type { DirectionalLight } from 'three';
import type { SceneState } from '../../contexts/scene.svelte.js';
import LightShadow from '../__fixtures__/LightShadow.svelte';

describe('Light', () => {
  it('fits its shadows to the ground in view, finer as the view zooms in', async () => {
    let scene: SceneState | undefined;
    let chart: ChartState<any> | undefined;
    render(LightShadow, {
      onScene: (s: SceneState, c: ChartState<any>) => {
        scene = s;
        chart = c;
      },
    });
    const light = () => {
      let found: DirectionalLight | undefined;
      scene?.root.traverse((object: any) => {
        if (object.isDirectionalLight && object.castShadow) found = object;
      });
      return found;
    };
    /** How wide its shadow map reaches, in the chart's pixels */
    const reach = () => {
      const camera = light()?.shadow.camera;
      return camera ? camera.right - camera.left : 0;
    };
    // Fitted, rather than three.js's own 10 across to begin with
    await expect.poll(reach, { timeout: 5000 }).toBeGreaterThan(10);
    const before = reach();
    chart!.transform.setScale(8);
    scene!.invalidate();
    // (Its texels a quarter the size, or less)
    await expect.poll(reach, { timeout: 5000 }).toBeLessThanOrEqual(before / 4);
  });

  it('shows shadows on the floor, unless what covers it takes them', async () => {
    let scene: SceneState | undefined;
    render(LightShadow, { onScene: (s: SceneState) => (scene = s) });
    const floors = () => {
      let count = 0;
      scene?.root.traverse((object: any) => (count += object.material?.isShadowMaterial ? 1 : 0));
      return count;
    };
    await expect.poll(floors, { timeout: 5000 }).toBe(1);
    const uncover = scene!.coverFloor();
    await expect.poll(floors).toBe(0);
    uncover();
    await expect.poll(floors).toBe(1);
  });
});
