<script lang="ts">
  import { Chart, Svg, Arc, Text } from 'layerchart';

  let { value }: { value: number } = $props();
</script>

<Chart width={120} height={120}>
  <Svg center>
    <Arc
      {value}
      domain={[0, 100]}
      innerRadius={-10}
      track={{ fill: '#71717a', fillOpacity: 0.3 }}
      fill="#22c55e"
    />
    <Text value="{value}%" textAnchor="middle" verticalAnchor="middle" />
  </Svg>
</Chart>
