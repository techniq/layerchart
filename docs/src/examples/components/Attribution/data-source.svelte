<script lang="ts">
	import { sort } from 'd3-array';
	import { Attribution, BarChart } from 'layerchart';
	import { getMonthEarthquakes } from '$lib/geo.remote';

	const earthquakes = await getMonthEarthquakes();
	const data = sort(earthquakes, (d) => -d.magnitude).slice(0, 8);

	export { data };
</script>

<BarChart
	{data}
	x="magnitude"
	y="place"
	orientation="horizontal"
	padding={{ left: 240, bottom: 56, right: 16 }}
	height={360}
>
	{#snippet belowContext()}
		<Attribution credits={'Data: <a href="https://earthquake.usgs.gov">USGS</a>'} />
	{/snippet}
</BarChart>
