<script module lang="ts">
	import { getUsStatesTopology } from '$lib/geo.remote';
	const topology = await getUsStatesTopology();
</script>

<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import { geoMercator } from 'd3-geo';
	import { feature } from 'topojson-client';

	import { Chart, Layer, Tooltip, getSettings } from 'layerchart';
	import { GeoPath, GeoTile } from 'layerchart/geo';
	import GeoTileControls from '$lib/components/controls/GeoTileControls.svelte';
	import MapAttribution from '$lib/components/controls/MapAttribution.svelte';
	const states = feature(topology, topology.objects.states);

	const filteredStates = {
		...states,
		features: states.features.filter(
			(d) => Number(d.id) < 60 && d.properties.name !== 'Alaska' && d.properties.name !== 'Hawaii'
		)
	};

	let selectedFeature: typeof filteredStates | (typeof filteredStates.features)[0] =
		$state(filteredStates);

	// Simple tile service URL function for OpenStreetMap
	let serviceUrl = $state<ComponentProps<typeof GeoTile>['url']>(
		(x: number, y: number, z: number) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`
	);
	let credits = $state<ComponentProps<typeof MapAttribution>['credits']>([]);

	let zoomDelta = $state(0);
	let settings = getSettings();
</script>

<GeoTileControls bind:serviceUrl bind:credits bind:doubleScale={zoomDelta} class="mb-4" />
<Chart
	geo={{
		projection: geoMercator,
		fitGeojson: selectedFeature
	}}
	clip
	padding={{ left: 20, right: 10 }}
	height={600}
>
	{#snippet children({ context })}
		<Layer>
			<GeoTile url={serviceUrl} {zoomDelta} debug={settings.debug} />
			{#each filteredStates.features as feature}
				<!-- TODO: Renders on canvas if put on separate Layer  -->
				<GeoPath
					geojson={feature}
					tooltip
					class="stroke-black/20 hover:fill-white/30"
					onclick={() => (selectedFeature = selectedFeature === feature ? filteredStates : feature)}
				/>
			{/each}
		</Layer>

		<MapAttribution {credits} />
		<Tooltip.Root>
			{#snippet children({ data })}
				{@const [longitude, latitude] =
					context.geo.projection?.invert?.([context.tooltip.x, context.tooltip.y]) ?? []}
				<Tooltip.Header>{data.properties.name}</Tooltip.Header>
				<Tooltip.List>
					<Tooltip.Item label="longitude" value={longitude} format="decimal" />
					<Tooltip.Item label="latitude" value={latitude} format="decimal" />
				</Tooltip.List>
			{/snippet}
		</Tooltip.Root>
	{/snippet}
</Chart>
