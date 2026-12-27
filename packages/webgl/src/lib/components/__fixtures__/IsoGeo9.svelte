<script lang="ts">
  import { geoIdentity } from 'd3-geo';
  import { isometric, type ChartState } from 'layerchart';
  import {
    Arc,
    ArcLabel,
    Chart,
    Contour,
    GeoPath,
    GeoProjection,
    Rect,
    WebGL,
  } from '../../index.js';
  import type { SceneState } from '../../contexts/scene.svelte.js';
  import Probe from './Probe.svelte';

  let {
    mark,
    ignoreTransform = false,
    onScene,
  }: {
    mark: 'iso-floor' | 'arc-label' | 'geo-projection' | 'ignore-transform' | 'contour-lines';
    ignoreTransform?: boolean | 'x' | 'y';
    onScene: (scene: SceneState, chart: ChartState<any>) => void;
  } = $props();

  const data = [
    { x: 0, y: 0 },
    { x: 10, y: 10 },
  ];
</script>

<div style="width: 400px; height: 300px">
  {#if mark === 'iso-floor'}
    <!-- A wide plot area, the floor no larger than its height (so not filling its width): drawn
         at its own size -->
    <Chart
      {data}
      x="x"
      y="y"
      view={isometric({ rotate: 10, tilt: 55 })}
      padding={{ top: 20, bottom: 20, left: 10, right: 10 }}
    >
      <WebGL>
        <Rect x={0} y={0} width={10} height={10} />
        <Probe {onScene} />
      </WebGL>
    </Chart>
  {:else if mark === 'arc-label'}
    <Chart {data} x="x" zRange={[0, 40]} view={isometric({ rotate: 10, tilt: 55 })}>
      <WebGL>
        <!-- A slice at the bottom, facing the viewer: its callout on the floor below its side -->
        <Arc startAngle={Math.PI * 0.9} endAngle={Math.PI * 1.1} z={40} fill="red">
          {#snippet children({ startAngle, endAngle, innerRadius, outerRadius })}
            <ArcLabel
              {startAngle}
              {endAngle}
              {innerRadius}
              {outerRadius}
              placement="callout"
              value="Near"
              z={40}
              viewport
            />
          {/snippet}
        </Arc>
        <Probe {onScene} />
      </WebGL>
    </Chart>
  {:else if mark === 'geo-projection'}
    <Chart geo={{ projection: geoIdentity as any }}>
      <WebGL>
        <!-- Its own projection: 10 times larger, moved to (100, 50) -->
        <GeoProjection projection={geoIdentity as any} scale={10} translate={[100, 50]}>
          <GeoPath
            geojson={{
              type: 'LineString',
              coordinates: [
                [0, 0],
                [10, 0],
              ],
            }}
            stroke="red"
          />
        </GeoProjection>
        <Probe {onScene} />
      </WebGL>
    </Chart>
  {:else if mark === 'contour-lines'}
    <Chart zRange={[0, 40]} view={isometric}>
      <WebGL>
        <!-- Raised lines: their grid's bounds set the chart's domains, as the core `Contour`'s -->
        <Contour
          data={[0, 1, 2, 3, 1, 2, 3, 4]}
          width={4}
          height={2}
          thresholds={3}
          z="value"
          fill="none"
        />
        <Probe {onScene} />
      </WebGL>
    </Chart>
  {:else}
    <Chart {data} x="x" y="y" transform={{ mode: 'canvas', initialScale: 3 }}>
      <WebGL {ignoreTransform}>
        <Rect x={0} y={0} width={10} height={10} />
        <Probe {onScene} />
      </WebGL>
    </Chart>
  {/if}
</div>
