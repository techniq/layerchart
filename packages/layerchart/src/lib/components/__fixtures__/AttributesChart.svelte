<script lang="ts">
  import type { Attachment } from 'svelte/attachments';
  import Chart from './../Chart/Chart.svelte';
  import Layer from './../layers/Layer.svelte';
  import Axis from './../Axis/Axis.svelte';
  import Circle from './../Circle/Circle.svelte';
  import Ellipse from './../Ellipse/Ellipse.svelte';
  import Line from './../Line/Line.svelte';
  import Polygon from './../Polygon/Polygon.svelte';
  import Rect from './../Rect/Rect.svelte';
  import Text from './../Text/Text.svelte';

  let {
    layer,
    data,
    attach = () => () => {},
    ...props
  }: {
    layer: 'svg' | 'html';
    data: any[];
    attach?: (name: string) => Attachment;
    [key: string]: any;
  } = $props();
</script>

<Chart {data} {...props} {@attach attach('chart')}>
  <Layer type={layer} {@attach attach('layer')}>
    {#if layer === 'svg'}
      <Axis placement="left" />
      <Line {data} x1="x" y1="y" x2="x" y2={0} />
      <Polygon {data} cx="x" cy="y" r={3} points={5} />
    {/if}
    <Circle {data} cx="x" cy="y" r={2} {@attach attach('circle')} />
    <Ellipse {data} cx="x" cy="y" rx={2} ry={3} />
    <Rect {data} x="x" y="y" width={2} height={2} />
    <Text {data} x="x" y="y" value="y" {@attach attach('text')} />
  </Layer>
</Chart>
