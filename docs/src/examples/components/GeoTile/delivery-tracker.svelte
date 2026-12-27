<script lang="ts">
	import { geoDistance, geoInterpolate, geoMercator } from 'd3-geo';
	import { Button, getSettings } from 'svelte-ux';
	import { Chart, Group, Layer } from 'layerchart';
	import { GeoPath, GeoTile } from 'layerchart/geo';
	import LucideHouse from '~icons/lucide/house';
	import LucidePause from '~icons/lucide/pause';
	import LucidePlay from '~icons/lucide/play';
	import LucideStore from '~icons/lucide/store';
	import LucideTruck from '~icons/lucide/truck';
	import MapAttribution from '$lib/components/controls/MapAttribution.svelte';
	import TransformControls from '$lib/components/controls/TransformContextControls.svelte';
	import { getDeliveryRoute } from '$lib/geo.remote';

	const data = await getDeliveryRoute();

	// A plain map (free, no key) for the markers to stand out from, light or dark as the page is
	const { currentTheme } = getSettings();
	const style = $derived(
		`https://tiles.openfreemap.org/styles/${$currentTheme.dark ? 'dark' : 'positron'}`
	);

	const line = (coordinates: [number, number][]) => ({ type: 'LineString' as const, coordinates });

	const stops = [
		{ at: data[0], icon: LucideStore, color: 'bg-emerald-500' },
		{ at: data[data.length - 1], icon: LucideHouse, color: 'bg-rose-500' }
	];

	// How far along the route each of its points is (km)
	const distances = [0];
	for (let i = 1; i < data.length; i++) {
		distances.push(distances[i - 1] + geoDistance(data[i - 1], data[i]) * 6371);
	}
	const length = distances[distances.length - 1];
	const kmPerMinute = 0.35;

	/** How far the courier has driven (km) */
	let driven = $state(length * 0.45);
	let playing = $state(false);

	/** The point the courier has passed, and where they are on the way to the next */
	const passed = $derived(
		Math.max(
			0,
			distances.findLastIndex((km) => km <= driven)
		)
	);
	const courier = $derived.by(() => {
		if (passed === data.length - 1) return data[passed];
		const [from, to] = [distances[passed], distances[passed + 1]];
		return geoInterpolate(data[passed], data[passed + 1])((driven - from) / (to - from || 1));
	});

	const remaining = $derived(length - driven);
	const minutes = $derived(Math.ceil(remaining / kmPerMinute));
	const delivered = $derived(remaining <= 0);

	// The whole drive in 20 seconds
	$effect(() => {
		if (!playing) return;
		let last = performance.now();
		let frame = requestAnimationFrame(function step(now) {
			driven = Math.min(length, driven + (length * Math.max(0, now - last)) / 20_000);
			last = now;
			if (driven < length) frame = requestAnimationFrame(step);
			else playing = false;
		});
		return () => cancelAnimationFrame(frame);
	});

	const steps = $derived([
		{ label: 'Order confirmed', time: '1:32 PM', done: true },
		{ label: 'Picked up', time: '1:48 PM', done: true },
		{ label: 'On the way', time: delivered ? '' : `${minutes} min away`, done: true },
		{ label: 'Delivered', time: '', done: delivered }
	]);

	export { data };
</script>

<div class="grid sm:grid-cols-[16rem_1fr] border rounded-lg overflow-clip">
	<div class="flex flex-col gap-4 p-4 max-sm:border-b sm:border-r">
		<div>
			<div class="text-lg font-semibold">Track delivery</div>
			<div class="text-sm text-surface-content/60">2 pizzas, 1 salad</div>
		</div>

		<div class="grid grid-cols-2 gap-2">
			<div class="rounded-md border p-2">
				<div class="text-xs text-surface-content/60">Arrives in</div>
				<div class="font-semibold tabular-nums">{delivered ? 'Arrived' : `${minutes} min`}</div>
			</div>
			<div class="rounded-md border p-2">
				<div class="text-xs text-surface-content/60">Distance</div>
				<div class="font-semibold tabular-nums">{remaining.toFixed(1)} km</div>
			</div>
		</div>

		<ol class="grid gap-3 text-sm">
			{#each steps as { label, time, done }}
				<li class={['flex items-center gap-2', !done && 'text-surface-content/40']}>
					<span class={['size-2 rounded-full', done ? 'bg-success' : 'bg-surface-content/20']}
					></span>
					{label}
					<span class="ml-auto text-xs text-surface-content/60 tabular-nums">{time}</span>
				</li>
			{/each}
		</ol>

		<!-- (Made again for its icon to change) -->
		{#key playing}
			<Button
				icon={playing ? LucidePause : LucidePlay}
				variant="fill-light"
				color="primary"
				class="mt-auto"
				onclick={() => {
					if (delivered) driven = 0;
					playing = !playing;
				}}
			>
				{playing ? 'Pause' : 'Play'}
			</Button>
		{/key}
	</div>

	<Chart
		geo={{ projection: geoMercator, fitGeojson: line(data) }}
		transform={{ mode: 'projection', scrollMode: 'scale' }}
		padding={64}
		height={600}
	>
		<Layer>
			<GeoTile {style} />
			<!-- What's left of the route, and what's been driven -->
			<GeoPath
				geojson={line([courier, ...data.slice(passed + 1)])}
				class="fill-none stroke-surface-content/50 stroke-[5px] [stroke-linecap:round] [stroke-linejoin:round]"
			/>
			<GeoPath
				geojson={line([...data.slice(0, passed + 1), courier])}
				class="fill-none stroke-primary stroke-[6px] [stroke-linecap:round] [stroke-linejoin:round]"
			/>
		</Layer>

		<Layer type="html" pointerEvents={false}>
			<Group data={stops} x={(d) => d.at[0]} y={(d) => d.at[1]}>
				{#snippet children({ data: { icon: Icon, color } })}
					<div
						class={[
							'absolute -translate-1/2 grid place-items-center size-7 rounded-full text-sm text-white shadow-md ring-2 ring-white',
							color
						]}
					>
						<Icon />
					</div>
				{/snippet}
			</Group>
			<Group data={[courier]} x={(d) => d[0]} y={(d) => d[1]}>
				<div
					class="absolute -translate-1/2 grid place-items-center size-9 rounded-full bg-primary text-primary-content shadow-md ring-2 ring-white"
				>
					<LucideTruck />
				</div>
				<div
					class="absolute bottom-7 -translate-x-1/2 rounded-md border bg-surface-100 px-2 py-1 text-xs font-medium whitespace-nowrap tabular-nums shadow-md"
				>
					{delivered ? 'Delivered' : `${minutes} min away`}
				</div>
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
