<script lang="ts">
	import { geoMercator } from 'd3-geo';
	import { Chart, Group, Labels, Layer, Tooltip } from 'layerchart';
	import { GeoTile, GeoTileLayer } from 'layerchart/geo';
	import { Field, ToggleGroup, ToggleOption } from 'svelte-ux';
	import LucideStar from '~icons/lucide/star';
	import MapAttribution from '$lib/components/controls/MapAttribution.svelte';
	import TransformControls from '$lib/components/controls/TransformContextControls.svelte';
	import { getUsCapitals } from '$lib/geo.remote';

	const data = await getUsCapitals();

	/** Names stay above their stars, or are on whichever side of them is most open as the map moves */
	let placement = $state<'fixed' | 'smart'>('fixed');

	export { data };
</script>

<Field label="Label placement" class="mb-2 w-fit">
	<ToggleGroup bind:value={placement} variant="outline" size="sm" inset>
		<ToggleOption value="fixed">Fixed</ToggleOption>
		<ToggleOption value="smart">Smart</ToggleOption>
	</ToggleGroup>
</Field>

<!-- OpenFreeMap's vector tiles (free, no key), without their names to leave room for the capitals' -->
<Chart
	{data}
	x="longitude"
	y="latitude"
	geo={{
		projection: geoMercator,
		domain: [
			[-124.8, 24.5],
			[-66.9, 49.4]
		]
	}}
	transform={{ mode: 'projection', scrollMode: 'scale' }}
	clip
	height={600}
>
	{#snippet children({ context })}
		<Layer>
			<GeoTile url="https://tiles.openfreemap.org/planet" format="mvt" tileSize={512}>
				<GeoTileLayer layer={['landcover', 'park']} class="fill-green-500/15" />
				<GeoTileLayer layer="water" filter={(f) => f.type === 'Polygon'} class="fill-sky-400/40" />
				<GeoTileLayer layer="transportation" class="stroke-surface-content/15" />
				<GeoTileLayer
					layer="boundary"
					filter={(f) => Number(f.properties.admin_level) <= 4 && !f.properties.maritime}
					class="stroke-surface-content/30"
				/>
			</GeoTile>

			<!-- Kept clear of one another and of the stars; more show as zooming in makes room for them -->
			<Labels
				layout={placement === 'smart' ? 'voronoi' : undefined}
				value="description"
				offset={11}
				occlude={{ padding: 6, pointRadius: 9 }}
				class="fill-surface-content stroke-surface-100 stroke-[3px] [paint-order:stroke] font-medium"
			/>
		</Layer>

		<!-- Markers as elements, for any markup, styles, and events -->
		<Layer type="html" pointerEvents={false}>
			<Group x="longitude" y="latitude">
				{#snippet children({ data: capital })}
					<button
						aria-label="{capital.description}, {capital.name}"
						class="absolute -translate-1/2 pointer-events-auto p-0.5 text-xs transition-transform hover:scale-150"
						onpointermove={(e) => context.tooltip.show(e, capital)}
						onpointerleave={() => context.tooltip.hide()}
					>
						<LucideStar
							class="overflow-visible [&_path]:fill-danger [&_path]:stroke-danger-800 [&_path]:stroke-[4px] [&_path]:[paint-order:stroke]"
						/>
					</button>
				{/snippet}
			</Group>
		</Layer>

		<TransformControls />
		<MapAttribution>
			<a href="https://openfreemap.org">OpenFreeMap</a>,
			<a href="https://www.openmaptiles.org/">© OpenMapTiles</a>,
			<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
		</MapAttribution>

		<Tooltip.Root>
			{#snippet children({ data })}
				<Tooltip.Header>{data.description}</Tooltip.Header>
				<Tooltip.List>
					<Tooltip.Item label="Capital of" value={data.name} />
				</Tooltip.List>
			{/snippet}
		</Tooltip.Root>
	{/snippet}
</Chart>
