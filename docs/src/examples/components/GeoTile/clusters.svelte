<script lang="ts">
	import { rollup } from 'd3-array';
	import { geoMercator } from 'd3-geo';
	import { scaleSqrt } from 'd3-scale';
	import { cubicInOut } from 'svelte/easing';
	import { feature } from 'topojson-client';
	import { Chart, Circle, Layer, Text, Tooltip } from 'layerchart';
	import { GeoPath, GeoTile, GeoTileLabels, GeoTileLayer } from 'layerchart/geo';
	import MapAttribution from '$lib/components/controls/MapAttribution.svelte';
	import TransformControls from '$lib/components/controls/TransformContextControls.svelte';
	import { getUsStatesTopology, getWalmarts } from '$lib/geo.remote';

	const [topology, data] = await Promise.all([getUsStatesTopology(), getWalmarts()]);

	/** Postal abbreviations (the stores' `state`) by FIPS code (the states' `id`) */
	// prettier-ignore
	const abbreviations: Record<string, string> = {
		'01': 'AL', '04': 'AZ', '05': 'AR', '06': 'CA', '08': 'CO', '09': 'CT', '10': 'DE', '12': 'FL',
		'13': 'GA', '16': 'ID', '17': 'IL', '18': 'IN', '19': 'IA', '20': 'KS', '21': 'KY', '22': 'LA',
		'23': 'ME', '24': 'MD', '25': 'MA', '26': 'MI', '27': 'MN', '28': 'MS', '29': 'MO', '30': 'MT',
		'31': 'NE', '32': 'NV', '33': 'NH', '34': 'NJ', '35': 'NM', '36': 'NY', '37': 'NC', '38': 'ND',
		'39': 'OH', '40': 'OK', '41': 'OR', '42': 'PA', '44': 'RI', '45': 'SC', '46': 'SD', '47': 'TN',
		'48': 'TX', '49': 'UT', '50': 'VT', '51': 'VA', '53': 'WA', '54': 'WV', '55': 'WI', '56': 'WY'
	};

	const counts = rollup(
		data,
		(stores) => stores.length,
		(d) => d.state
	);
	const states = feature(topology, topology.objects.states)
		.features.map((state) => ({
			state,
			name: state.properties.name,
			stores: counts.get(abbreviations[state.id as string]) ?? 0
		}))
		.filter((d) => d.stores > 0)
		// Smaller counts over larger ones, where they overlap
		.sort((a, b) => b.stores - a.stores);
	const radius = scaleSqrt([0, Math.max(...counts.values())], [6, 30]);

	const fitGeojson = {
		type: 'FeatureCollection' as const,
		features: states.map((d) => d.state)
	};

	export { data };
</script>

<!-- How many stores each state has, and once zoomed in on one (click it), the stores -->
<Chart
	{data}
	geo={{ projection: geoMercator, fitGeojson }}
	transform={{
		mode: 'projection',
		scrollMode: 'scale',
		motion: { type: 'tween', duration: 1000, easing: cubicInOut }
	}}
	clip
	height={600}
>
	{#snippet children({ context })}
		{@const projection = context.geo.projection}
		<!-- The map's zoom, as its tiles' (for a `tileSize` of 512) -->
		{@const zoom = Math.log2(((projection?.scale() ?? 1) * 2 * Math.PI) / 512)}
		<!-- Fading from one to the other -->
		{@const zoomedIn = Math.min(1, Math.max(0, (zoom - 4) / 0.5))}
		<Layer>
			<GeoTile url="https://tiles.openfreemap.org/planet" format="mvt" tileSize={512}>
				<GeoTileLayer layer={['landcover', 'park']} class="fill-green-500/15" />
				<GeoTileLayer layer="water" filter={(f) => f.type === 'Polygon'} class="fill-sky-400/40" />
				<GeoTileLayer layer="transportation" class="stroke-surface-content/15" />
				<!-- The map's names, once they're not beneath the counts -->
				{#if zoomedIn === 1}
					<GeoTileLabels layer="place" />
				{/if}
			</GeoTile>

			{#each states as d (d.state.id)}
				<GeoPath
					geojson={d.state}
					class="fill-primary/10 stroke-primary/40 hover:fill-primary/25"
					onpointermove={(e) => context.tooltip.show(e, d)}
					onpointerleave={() => context.tooltip.hide()}
					onclick={() => context.transform.zoomTo(d.state)}
				/>
			{/each}

			{#if zoomedIn > 0}
				<Circle
					cx="longitude"
					cy="latitude"
					r={4}
					opacity={zoomedIn}
					class="fill-primary stroke-surface-100 pointer-events-none"
				/>
			{/if}

			{#if zoomedIn < 1}
				{#each states as d (d.state.id)}
					<GeoPath geojson={d.state}>
						{#snippet children({ geoPath })}
							{@const [x, y] = geoPath?.centroid(d.state) ?? [0, 0]}
							<Circle
								cx={x}
								cy={y}
								r={radius(d.stores)}
								opacity={1 - zoomedIn}
								class="fill-primary stroke-primary/30 stroke-[6px] pointer-events-none"
							/>
							<Text
								{x}
								{y}
								value={d.stores}
								textAnchor="middle"
								verticalAnchor="middle"
								opacity={1 - zoomedIn}
								class="fill-primary-content text-[10px] font-semibold pointer-events-none"
							/>
						{/snippet}
					</GeoPath>
				{/each}
			{/if}
		</Layer>

		<TransformControls />
		<MapAttribution>
			<a href="https://openfreemap.org">OpenFreeMap</a>,
			<a href="https://www.openmaptiles.org/">© OpenMapTiles</a>,
			<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
		</MapAttribution>

		<Tooltip.Root>
			{#snippet children({ data })}
				<Tooltip.Header>{data.name}</Tooltip.Header>
				<Tooltip.List>
					<Tooltip.Item label="Stores" value={data.stores} format="integer" />
				</Tooltip.List>
			{/snippet}
		</Tooltip.Root>
	{/snippet}
</Chart>
