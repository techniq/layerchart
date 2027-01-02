<script lang="ts" module>
  import type { GeoRasterProps } from './GeoRaster.shared.svelte.js';
</script>

<script lang="ts">
  import {
    BufferGeometry,
    DoubleSide,
    Float32BufferAttribute,
    LinearFilter,
    LinearMipmapLinearFilter,
    Mesh,
    MeshBasicMaterial,
    MeshLambertMaterial,
    NearestFilter,
  } from 'three';
  import { getChartContext } from 'layerchart';

  import { getSceneContext } from '../../contexts/scene.svelte.js';
  import { getSphere } from '../../utils/globe.js';
  import { gridExtent } from '../../utils/grid.js';
  import { sphereMesh, sphereSegments, sphereValues } from '../../utils/sphere-surface.js';
  import { loadTexture } from '../../utils/texture.js';
  import { mapGrid } from './mapGrid.js';

  let {
    image,
    sourceProjection,
    interpolate = 'bilinear',
    pixelated = false,
    crossOrigin = 'anonymous',
    resolution = 1,
    elevation,
    pixelSize: pixelSizeProp = 4,
    opacity = 1,
    tooltip = false,
  }: GeoRasterProps = $props();

  /** Pixels between the points the image is laid over, `resolution` times as many */
  const pixelSize = $derived(pixelSizeProp / (resolution > 0 ? resolution : 1));

  /** The image's size once loaded, for `sourceProjection` to map into */
  let imageSize = $state<{ width: number; height: number } | null>(null);
  /** Where longitude / latitude falls on the image, `[0, 1]` across and up */
  const uvOf = $derived.by(() => {
    const source = sourceProjection?.();
    const size = imageSize;
    if (!source) return (lon: number, lat: number) => [(lon + 180) / 360, (lat + 90) / 180];
    return (lon: number, lat: number) => {
      const p = size ? source([lon, lat]) : null;
      return p ? [p[0] / size!.width, 1 - p[1] / size!.height] : [NaN, NaN];
    };
  });

  const ctx = getChartContext();
  const scene = getSceneContext();
  /** Its objects, stacked with other marks' in the order they're declared */
  const layer = scene.layer();

  /** On a `globe`, a sphere wrapped in the image */
  const sphere = $derived(getSphere(ctx));
  const sphereSamples = $derived(
    sphere
      ? sphereValues(
          sphere,
          { value: elevation ?? ((_lon: number, _lat: number) => 0) },
          sphereSegments(sphere.radius, pixelSize)
        )
      : null
  );

  /** The plot sampled every `pixelSize` pixels: where each point is on the globe, and its height */
  const samples = $derived.by(() => {
    const projection = ctx.geo.projection;
    if (sphere) return null;
    const width = ctx.width;
    const height = ctx.height;
    if (!projection?.invert || !width || !height) return null;
    const grid = mapGrid({ projection, uvOf, width, height, pixelSize });
    const values = Float64Array.from({ length: grid.columns * grid.rows }, (_, k) => {
      const longitude = grid.lonLat[k * 2];
      if (Number.isNaN(longitude)) return NaN;
      return elevation ? elevation(longitude, grid.lonLat[k * 2 + 1]) : 0;
    });
    return { ...grid, values };
  });

  const extent = $derived(elevation ? gridExtent((sphereSamples ?? samples)?.values ?? []) : null);

  ctx.registerComponent({
    name: 'GeoRaster',
    kind: 'mark',
    markInfo: () => ({ zExtent: extent ?? [0, 0] }),
  });

  const flat = new MeshBasicMaterial({ side: DoubleSide, transparent: true });
  const lit = new MeshLambertMaterial({ side: DoubleSide, transparent: true });
  const mesh = new Mesh<BufferGeometry, MeshBasicMaterial | MeshLambertMaterial>(
    new BufferGeometry(),
    flat
  );
  mesh.castShadow = mesh.receiveShadow = true;
  layer.add(mesh);

  $effect(() => {
    const s = samples;
    let geometry = new BufferGeometry();
    if (sphere && sphereSamples) {
      // Raised out from the sphere by the elevation's height above zero
      const zero = Number(ctx.zScale(0));
      geometry = sphereMesh(sphere, sphereSamples.grid, (k) => {
        const value = sphereSamples.values[k];
        return elevation ? Number(ctx.zScale(value)) - zero : 0;
      });
    } else if (s) {
      const { columns, rows, points, values } = s;
      const positions: number[] = [];
      const uvs = [...s.uvs];
      for (let k = 0; k < columns * rows; k++) {
        const z = elevation && Number.isFinite(values[k]) ? Number(ctx.zScale(values[k])) : 0;
        positions.push(points[k * 2], z, points[k * 2 + 1]);
      }
      // An image of the whole globe goes on from its right edge to its left, as the map does at the
      // antimeridian: a point past it again, where it would be if the image repeated
      const around = Math.abs(uvOf(180, 0)[0] - uvOf(-180, 0)[0] - 1) < 0.01;
      const repeats = new Map<number, number>();
      const repeat = (k: number) => {
        let r = repeats.get(k);
        if (r === undefined) {
          r = positions.length / 3;
          positions.push(...positions.slice(k * 3, k * 3 + 3));
          uvs.push(uvs[k * 2] + 1, uvs[k * 2 + 1]);
          repeats.set(k, r);
        }
        return r;
      };
      // Two triangles a cell, where every corner is on the map (and has an elevation, when given one)
      const index: number[] = [];
      for (let j = 0; j < rows - 1; j++) {
        for (let i = 0; i < columns - 1; i++) {
          const k = j * columns + i;
          let corners = [k, k + 1, k + columns, k + columns + 1];
          if (!corners.every((k) => Number.isFinite(values[k]))) continue;
          const us = corners.map((k) => uvs[k * 2]);
          if (Math.max(...us) - Math.min(...us) > 0.5) {
            if (!around) continue;
            corners = corners.map((k) => (uvs[k * 2] < 0.5 ? repeat(k) : k));
          }
          const [a, b, c, d] = corners;
          index.push(a, c, b, b, c, d);
        }
      }
      geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
      geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
      geometry.setIndex(index);
      if (elevation) geometry.computeVertexNormals();
    }
    mesh.geometry.dispose();
    mesh.geometry = geometry;
    // Terrain (and a globe) is lit, so its slopes and roundness show; a flat image shows in its
    // own colors
    mesh.material = elevation || sphere ? lit : flat;
    scene.invalidate();
  });

  $effect(() => {
    // An image's own size, not as laid out on the page
    const sizeOf = (source: any) => ({
      width: source.naturalWidth || source.width,
      height: source.naturalHeight || source.height,
    });
    const texture = loadTexture(
      image,
      () => {
        imageSize = sizeOf(texture.image);
        scene.invalidate();
      },
      { crossOrigin }
    );
    imageSize = typeof image === 'string' ? null : sizeOf(image);
    const crisp = pixelated || interpolate === 'nearest';
    texture.magFilter = crisp ? NearestFilter : LinearFilter;
    texture.minFilter = crisp ? NearestFilter : LinearMipmapLinearFilter;
    flat.map = lit.map = texture;
    flat.needsUpdate = lit.needsUpdate = true;
    scene.invalidate();
    return () => texture.dispose();
  });

  // Tooltips: the longitude / latitude under the pointer
  $effect(() => {
    if (!tooltip) return;
    return scene.addPickable({
      object: mesh,
      datum: (hit) => {
        const point = scene.toChart(hit.point);
        const [longitude, latitude] = sphere
          ? sphere.fromScene([point.x, point.z, point.y])
          : (ctx.geo.projection?.invert?.([point.x, point.y]) ?? [NaN, NaN]);
        if (!Number.isFinite(longitude)) return undefined;
        return { longitude, latitude, value: elevation?.(longitude, latitude) };
      },
    });
  });

  $effect(() => {
    flat.opacity = lit.opacity = opacity;
    scene.invalidate();
  });

  $effect(() => {
    return () => {
      layer.remove(mesh);
      mesh.geometry.dispose();
      flat.dispose();
      lit.dispose();
      scene.invalidate();
    };
  });
</script>
