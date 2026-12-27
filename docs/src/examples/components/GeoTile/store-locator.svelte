<script lang="ts">
	import { geoMercator } from 'd3-geo';
	import { cubicInOut } from 'svelte/easing';
	import { scrollIntoView } from '@layerstack/svelte-actions';
	import { TextField, getSettings } from 'svelte-ux';
	import { Chart, Group, Layer, type ChartState } from 'layerchart';
	import { GeoTile } from 'layerchart/geo';
	import LucideClock from '~icons/lucide/clock';
	import LucideCoffee from '~icons/lucide/coffee';
	import LucideMapPin from '~icons/lucide/map-pin';
	import LucideSearch from '~icons/lucide/search';
	import LucideX from '~icons/lucide/x';
	import MapAttribution from '$lib/components/controls/MapAttribution.svelte';
	import TransformControls from '$lib/components/controls/TransformContextControls.svelte';

	// (Made up)
	const data = [
		{ name: 'Ferry Building', address: 'The Embarcadero', long: -122.3933, lat: 37.7955 },
		{ name: 'North Beach', address: 'Columbus Ave', long: -122.4097, lat: 37.8003 },
		{ name: 'Union Square', address: 'Post St', long: -122.4075, lat: 37.788 },
		{ name: 'SoMa', address: 'Folsom St', long: -122.3982, lat: 37.7852, closed: true },
		{ name: 'Hayes Valley', address: 'Hayes St', long: -122.4256, lat: 37.7765 },
		{ name: 'Marina', address: 'Chestnut St', long: -122.4366, lat: 37.8003, closed: true },
		{ name: 'Castro', address: 'Castro St', long: -122.435, lat: 37.7609 },
		{ name: 'Mission', address: 'Mission St', long: -122.4181, lat: 37.7509 }
	];
	type Store = (typeof data)[number];

	const allStores = {
		type: 'MultiPoint' as const,
		coordinates: data.map((d) => [d.long, d.lat])
	};

	// A plain map (free, no key) for the markers to stand out from, light or dark as the page is
	const { currentTheme } = getSettings();
	const style = $derived(
		`https://tiles.openfreemap.org/styles/${$currentTheme.dark ? 'dark' : 'positron'}`
	);

	let context = $state<ChartState<Store>>();
	/** (`TextField` sets it to `null` when it's emptied) */
	let search = $state<string | null>('');
	let selected = $state.raw<Store | null>(null);

	const query = $derived((search ?? '').trim().toLowerCase());
	const found = $derived(
		data.filter((d) => `${d.name} ${d.address}`.toLowerCase().includes(query))
	);

	/** Fly to a store, about 2 km of the city around it, or from the one selected back to them all */
	function toggle(store: Store) {
		selected = store === selected ? null : store;
		if (selected) {
			context?.transform.zoomTo({ center: [store.long, store.lat], radius: 0.01 });
		} else {
			context?.transform.reset();
		}
	}

	export { data };
</script>

{#snippet status(store: Store)}
	<span class="flex items-center gap-1.5 text-xs whitespace-nowrap">
		<span class={['size-1.5 rounded-full', store.closed ? 'bg-surface-content/40' : 'bg-success']}
		></span>
		{store.closed ? 'Closed' : 'Open'}
	</span>
{/snippet}

{#snippet details(store: Store)}
	<span class="grid gap-1 text-xs text-surface-content/60">
		<span class="flex items-center gap-1.5"><LucideMapPin /> {store.address}</span>
		<span class="flex items-center gap-1.5"><LucideClock /> 7:00 AM – 6:00 PM</span>
	</span>
{/snippet}

<div class="grid sm:grid-cols-[16rem_1fr] border rounded-lg overflow-clip">
	<div class="flex flex-col h-64 sm:h-[600px] max-sm:border-b sm:border-r">
		<div class="grid gap-2 p-3 border-b">
			<div>
				<div class="font-semibold">Find a coffee shop</div>
				<div class="text-sm text-surface-content/60">
					{found.length}
					{found.length === 1 ? 'location' : 'locations'}
				</div>
			</div>
			<TextField bind:value={search} placeholder="Name or street" icon={LucideSearch} dense />
		</div>
		<div class="flex-1 overflow-auto p-2">
			{#each found as store (store.name)}
				<button
					use:scrollIntoView={{ condition: store === selected, onlyIfNeeded: true }}
					class={[
						'grid gap-1.5 w-full rounded-md p-2 text-left',
						store === selected ? 'bg-primary/10' : 'hover:bg-surface-content/5'
					]}
					aria-pressed={store === selected}
					onclick={() => toggle(store)}
				>
					<span class="flex items-center justify-between text-sm font-medium">
						{store.name}
						{@render status(store)}
					</span>
					{@render details(store)}
				</button>
			{:else}
				<div class="p-4 text-center text-sm text-surface-content/60">No matches</div>
			{/each}
		</div>
	</div>

	<Chart
		bind:context
		{data}
		geo={{ projection: geoMercator, fitGeojson: allStores }}
		transform={{
			mode: 'projection',
			scrollMode: 'scale',
			motion: { type: 'tween', duration: 800, easing: cubicInOut }
		}}
		padding={48}
		height={600}
	>
		<Layer>
			<GeoTile {style} />
		</Layer>

		<Layer type="html" pointerEvents={false}>
			<Group data={found} x="long" y="lat" key={(d) => d.name}>
				{#snippet children({ data: store })}
					<button
						aria-label={store.name}
						title={store.name}
						class={[
							'absolute -translate-1/2 pointer-events-auto grid place-items-center rounded-full shadow-md ring-2 ring-surface-100 transition-all',
							store === selected
								? 'size-10 text-lg bg-primary text-primary-content'
								: 'size-7 text-sm bg-surface-content text-surface-100 hover:scale-110'
						]}
						onclick={() => toggle(store)}
					>
						<LucideCoffee />
					</button>
				{/snippet}
			</Group>

			<!-- The selected store's details, over every marker -->
			<Group data={found.filter((d) => d === selected)} x="long" y="lat">
				{#snippet children({ data: store })}
					<div
						class="absolute bottom-7 -translate-x-1/2 pointer-events-auto grid gap-1.5 w-52 rounded-lg border bg-surface-100 p-3 shadow-lg"
					>
						<div class="text-sm font-medium">{store.name}</div>
						{@render status(store)}
						{@render details(store)}
						<button
							aria-label="Close"
							class="absolute top-2 right-2 rounded-full p-1 hover:bg-surface-content/10"
							onclick={() => (selected = null)}
						>
							<LucideX />
						</button>
					</div>
				{/snippet}
			</Group>
		</Layer>

		<TransformControls />
		<MapAttribution>
			<a href="https://openfreemap.org">OpenFreeMap</a>,
			<a href="https://www.openmaptiles.org/">© OpenMapTiles</a>,
			<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
		</MapAttribution>
	</Chart>
</div>
