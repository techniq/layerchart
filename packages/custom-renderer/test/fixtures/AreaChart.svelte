<script lang="ts">
  import { Chart, Svg, Area, Spline, Axis, Points } from 'layerchart';

  let { data }: { data: { x: number; y: number }[] } = $props();
</script>

<Chart {data} x="x" y="y" yDomain={[0, null]} width={200} height={100} padding={{ bottom: 20 }}>
  <Svg>
    <Area fill="#38bdf8" fillOpacity={0.2} />
    <Spline class="stroke-2" stroke="#38bdf8" strokeWidth={2} />
    <Points r={2} fill="#38bdf8" />
    <Axis placement="bottom" ticks={4} />
  </Svg>
</Chart>
