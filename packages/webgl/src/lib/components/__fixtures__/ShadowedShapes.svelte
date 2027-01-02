<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import type { Feature } from 'geojson';
  import { geoEquirectangular } from 'd3-geo';
  import type { ChartState } from 'layerchart';
  import { Chart, GeoPath, Light, WebGL, perspective } from '../../index.js';
  import type { SceneState } from '../../contexts/scene.svelte.js';
  import Probe from './Probe.svelte';
  import ThrelteProbe from './ThrelteProbe.svelte';

  /** A tower between two low blocks, seen from above, lit from the west: so its shadow is on one */
  let {
    geopath,
    shadow = true,
    onScene,
    onThrelte,
  }: {
    geopath?: Partial<ComponentProps<typeof GeoPath>>;
    shadow?: boolean;
    onScene: (scene: SceneState, chart: ChartState<any>) => void;
    onThrelte: ComponentProps<typeof ThrelteProbe>['onThrelte'];
  } = $props();

  const block = (x0: number, x1: number, y: number, height: number): Feature => ({
    type: 'Feature',
    properties: { height },
    geometry: {
      type: 'Polygon',
      // prettier-ignore
      coordinates: [[[x0, -y], [x0, y], [x1, y], [x1, -y], [x0, -y]]],
    },
  });
  const geojson = {
    type: 'FeatureCollection' as const,
    features: [block(-9, -5, 3, 1), block(-1, 1, 5, 100), block(3, 5, 3, 1)],
  };
</script>

<!-- (In white text, as on a dark page) -->
<div style="width: 400px; height: 300px; color: white">
  <Chart
    view={perspective({ rotate: 0, tilt: 0 })}
    geo={{
      projection: geoEquirectangular,
      // prettier-ignore
      domain: [[-10, -7.5], [10, 7.5]],
    }}
    zDomain={[0, 100]}
    zRange={[0, 100]}
  >
    <WebGL>
      <Light azimuth={270} altitude={30} {shadow} />
      <Light type="ambient" intensity={0.3} />
      <GeoPath
        {geojson}
        z={(d) => d.properties!.height}
        fill="rgb(0, 0, 200)"
        stroke="white"
        strokeWidth={8}
        {...geopath}
      />
      <Probe {onScene} />
      <ThrelteProbe {onThrelte} />
    </WebGL>
  </Chart>
</div>
