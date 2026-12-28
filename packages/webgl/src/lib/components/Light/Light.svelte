<script lang="ts" module>
  export type LightProps = {
    /**
     * `'directional'` shines from far away in one direction, like the sun on a map; `'point'`
     * shines every way from a place in the plot, like a star among its planets; `'ambient'`
     * lights everything evenly, from no direction.
     *
     * @default 'directional'
     */
    type?: 'directional' | 'point' | 'ambient';
    /**
     * Where a point light is across the plot, in pixels.
     *
     * @default the plot's center
     */
    x?: number;
    /**
     * Where a point light is down the plot, in pixels.
     *
     * @default the plot's center
     */
    y?: number;
    /**
     * How high a point light is off the floor, in pixels.
     *
     * @default half the `z` range
     */
    z?: number;
    /**
     * Which way a directional light shines from, in degrees clockwise from the plot's top edge (its
     * far edge before the view turns), like a compass bearing on a map.
     *
     * @default 315 (from the top left, as shaded relief is lit)
     */
    azimuth?: number;
    /**
     * How high a directional light is, in degrees above the floor.
     *
     * @default 45
     */
    altitude?: number;
    /**
     * Brightness, where `1` lights a face turned to the light at its own color.
     *
     * @default 1
     */
    intensity?: number;
    /**
     * The light's CSS color.
     *
     * @default 'white'
     */
    color?: string;
    /**
     * Cast shadows, onto the marks and the floor (a directional light's).
     *
     * @default false
     */
    shadow?: boolean;
  };
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import {
    AmbientLight,
    BufferGeometry,
    PointLight,
    DirectionalLight,
    Float32BufferAttribute,
    MathUtils,
    Mesh,
    OrthographicCamera,
    PerspectiveCamera,
    Plane,
    Ray,
    ShadowMaterial,
    Vector3,
  } from 'three';
  import { getChartContext } from 'layerchart';

  import { getSceneContext } from '../../contexts/scene.svelte.js';

  let {
    type = 'directional',
    x,
    y,
    z,
    azimuth = 315,
    altitude = 45,
    intensity = 1,
    color = 'white',
    shadow = false,
  }: LightProps = $props();

  const ctx = getChartContext();
  const scene = getSceneContext();

  // A scene with a light of its own turns off its built-in lights
  scene.lights += 1;

  // Lambert shading divides by π, so this many π light a face head on at its full color
  const light = $derived(
    type === 'ambient'
      ? new AmbientLight()
      : type === 'point'
        ? // Not fading with distance, so it lights near and far alike
          new PointLight(0xffffff, 1, 0, 0)
        : new DirectionalLight()
  );

  /** The shadow map's texels across */
  const mapSize = 2048;

  /**
   * Fit a directional light's shadow map to the ground the camera sees (out to 4 times as far as
   * what it looks at), just before each time it's drawn, rather than to the whole plot box: so
   * zoomed in, its texels stay about as fine as the screen's pixels, and shadows keep their shape
   * rather than jagged edges that crawl as the view moves.  Its bounds snap to whole texels, and
   * grow or shrink by quarter octaves, so a shadow's edge stays put as the camera moves.
   */
  function fitShadow(current: DirectionalLight, radius: number, depth: number) {
    const shadow = current.shadow;
    const shadowCamera = shadow.camera;
    const ground = new Plane(new Vector3(0, 1, 0), 0);
    const ray = new Ray();
    const point = new Vector3();
    const toLight = new Vector3();
    const lightAt = new Vector3();
    const corners = [-1, 0, 1].flatMap((u) => [-1, 0, 1].map((v) => [u, v]));
    shadow.updateMatrices = function (this: typeof shadow, light: DirectionalLight) {
      // Where the shadow camera is (as three places it), to measure the ground from it
      shadowCamera.position.setFromMatrixPosition(light.matrixWorld);
      shadowCamera.lookAt(lightAt.setFromMatrixPosition(light.target.matrixWorld));
      shadowCamera.updateMatrixWorld();
      let [minX, minY, maxX, maxY] = [-radius, -radius, radius, radius];
      let [nearest, farthest] = [radius * 0.5, radius * 3.5];
      const camera = scene.camera;
      if (camera instanceof PerspectiveCamera || camera instanceof OrthographicCamera) {
        camera.updateMatrixWorld();
        const reach = (scene.targetDistance || radius) * 4;
        const floor = scene.root.position.y;
        [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
        [nearest, farthest] = [Infinity, -Infinity];
        for (const [u, v] of corners) {
          if (camera instanceof PerspectiveCamera) {
            ray.origin.setFromMatrixPosition(camera.matrixWorld);
            ray.direction.set(u, v, 0.5).unproject(camera).sub(ray.origin).normalize();
          } else {
            ray.origin.set(u, v, -1).unproject(camera);
            ray.direction.set(0, 0, -1).transformDirection(camera.matrixWorld);
          }
          // Where it meets the ground, and the tops of what stands on it
          for (const height of [0, depth]) {
            ground.constant = -(floor + height);
            const along = ray.distanceToPlane(ground);
            // (Up there, only where it's seen: a camera below it doesn't look down onto it)
            if (height && (along == null || along > reach)) continue;
            ray.at(along == null || along > reach ? reach : along, point);
            point.applyMatrix4(shadowCamera.matrixWorldInverse);
            minX = Math.min(minX, point.x);
            maxX = Math.max(maxX, point.x);
            minY = Math.min(minY, point.y);
            maxY = Math.max(maxY, point.y);
            nearest = Math.min(nearest, -point.z);
            farthest = Math.max(farthest, -point.z);
          }
        }
      }
      // Square, a quarter octave at a time, centered on whole texels
      const size = 2 ** (Math.ceil(Math.log2(Math.max(maxX - minX, maxY - minY, 1e-6)) * 4) / 4);
      const texel = size / mapSize;
      const cx = Math.round((minX + maxX) / 2 / texel) * texel;
      const cy = Math.round((minY + maxY) / 2 / texel) * texel;
      shadowCamera.left = cx - size / 2;
      shadowCamera.right = cx + size / 2;
      shadowCamera.bottom = cy - size / 2;
      shadowCamera.top = cy + size / 2;
      // Back towards the light past the ground in view, for what casts onto it from beside it
      const towards =
        depth / Math.max(0.1, toLight.subVectors(shadowCamera.position, lightAt).normalize().y);
      shadowCamera.near = nearest - towards - size;
      shadowCamera.far = farthest + texel;
      shadowCamera.updateProjectionMatrix();
      // Faces pushed out by a texel or so, so they don't shadow themselves
      shadow.normalBias = texel * 1.5;
      shadow.bias = 0;
      // Then as three does (from the camera, its matrix for the scene)
      Object.getPrototypeOf(shadow).updateMatrices.call(shadow, light);
    };
  }

  /** Shows the shadows falling on the floor, and nothing else */
  const floor = new Mesh(new BufferGeometry(), new ShadowMaterial({ opacity: 0.25 }));
  floor.receiveShadow = true;

  $effect(() => {
    const current = light;
    // The scene's root is offset to center the plot, so lights and their targets go under it
    scene.root.add(current);
    if (current instanceof DirectionalLight) scene.root.add(current.target);
    return () => {
      scene.root.remove(current);
      if (current instanceof DirectionalLight) scene.root.remove(current.target);
      current.dispose();
      scene.invalidate();
    };
  });

  $effect(() => {
    const current = light;
    current.intensity = intensity * Math.PI;
    const resolved = scene.color(color);
    if (resolved) current.color.copy(resolved.color);

    if (current instanceof PointLight) {
      current.position.set(x ?? ctx.width / 2, z ?? ctx.zDepth / 2, y ?? ctx.height / 2);
    }

    if (current instanceof DirectionalLight) {
      const width = ctx.width;
      const height = ctx.height;
      const depth = ctx.zDepth;
      const radius = Math.hypot(width, height, depth) / 2 || 1;
      const a = MathUtils.degToRad(azimuth);
      const h = MathUtils.degToRad(altitude);
      // From the plot's center towards the light, in chart terms: `y` runs down the plot, so
      // "towards the top edge" is `-y`
      const across = Math.sin(a) * Math.cos(h);
      const down = -Math.cos(a) * Math.cos(h);
      const up = Math.sin(h);
      current.target.position.set(width / 2, depth / 2, height / 2);
      current.position.set(
        width / 2 + across * radius * 2,
        depth / 2 + up * radius * 2,
        height / 2 + down * radius * 2
      );

      current.castShadow = shadow;
      if (shadow) {
        current.shadow.mapSize.set(mapSize, mapSize);
        current.shadow.needsUpdate = true;
        fitShadow(current, radius, depth);
      }

      floor.geometry.dispose();
      floor.geometry = new BufferGeometry();
      floor.geometry.setAttribute(
        'position',
        new Float32BufferAttribute([0, 0, 0, width, 0, 0, 0, 0, height, width, 0, height], 3)
      );
      floor.geometry.setIndex([0, 2, 1, 1, 2, 3]);
    }
    scene.invalidate();
  });

  $effect(() => {
    if (type !== 'directional' || !shadow) return;
    untrack(() => scene.shadows++);
    return () => queueMicrotask(() => scene.shadows--);
  });

  // (Unless what covers the floor takes them itself)
  $effect(() => {
    if (type !== 'directional' || !shadow || scene.floorCovered) return;
    scene.root.add(floor);
    scene.invalidate();
    return () => {
      scene.root.remove(floor);
      scene.invalidate();
    };
  });

  $effect(() => {
    return () => {
      scene.lights -= 1;
      floor.geometry.dispose();
      floor.material.dispose();
      scene.invalidate();
    };
  });
</script>
