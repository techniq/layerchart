<script module lang="ts">
	import { getUsCountiesTopology } from '$lib/geo.remote.js';
	const geojson = await getUsCountiesTopology();
</script>

<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import { cubicOut } from 'svelte/easing';
	import { geoMercator } from 'd3-geo';
	import { feature } from 'topojson-client';

	import { Chart, Layer, Tooltip, geoFitObjectTransform, getSettings } from 'layerchart';
	import { GeoPath, GeoTile } from 'layerchart/geo';
	import TransformContextControls from '$lib/components/controls/TransformContextControls.svelte';
	import GeoTileControls from '$lib/components/controls/GeoTileControls.svelte';
	import MapAttribution from '$lib/components/controls/MapAttribution.svelte';

	let settings = getSettings();

	const states = $derived(feature(geojson, geojson.objects.states));

	const filteredStates = $derived({
		...states,
		features: states.features.filter((d) => {
			// Contiguous states
			return Number(d.id) < 60 && d.properties.name !== 'Alaska' && d.properties.name !== 'Hawaii';
		})
	});

	let serviceUrl = $state<ComponentProps<typeof GeoTile>['url']>(null!);
	let credits = $state<ComponentProps<typeof MapAttribution>['credits']>([]);
	let zoomDelta = $state(0);

	const data = { geojson, states, filteredStates };

	export { data };
</script>

<GeoTileControls bind:serviceUrl bind:credits bind:doubleScale={zoomDelta} class="mb-4" />

{#if serviceUrl}
	<Chart
		geo={{
			projection: geoMercator,
			fitGeojson: filteredStates
		}}
		transform={{
			mode: 'projection',
			scrollMode: 'scale',
			motion: { type: 'tween', duration: 800, easing: cubicOut },
			inertia: { decay: 0.99, _maxVelocity: 1.4 }
		}}
		clip
		height={600}
	>
		{#snippet children({ context })}
			{#if settings.debug}
				<div class="absolute top-0 left-0 z-10 grid gap-1">
					<!-- Debug component removed for simplified example -->
				</div>
			{/if}

			<TransformContextControls />

			<Layer>
				<!-- technique: https://observablehq.com/@d3/seamless-zoomable-map-tiles -->
				<GeoTile url={serviceUrl} zoomDelta={-100} />
				<GeoTile url={serviceUrl} zoomDelta={-4} />
				<GeoTile url={serviceUrl} zoomDelta={-1} />
				<GeoTile url={serviceUrl} {zoomDelta} debug={settings.debug} />

				{#each filteredStates.features as feature}
					<GeoPath
						geojson={feature}
						class="stroke-none"
						tooltip
						onclick={() => {
							if (!context.geo.projection) return;
							const featureTransform = geoFitObjectTransform(
								context.geo.projection,
								[context.width, context.height],
								feature
							);
							context.transform.setTranslate(featureTransform.translate);
							context.transform.setScale(featureTransform.scale);
						}}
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
{/if}
