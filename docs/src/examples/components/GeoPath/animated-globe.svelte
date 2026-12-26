<script module lang="ts">
	import { getCountriesTopology } from '$lib/geo.remote.js';
	const topology = await getCountriesTopology();
</script>

<script lang="ts">
	import { geoOrthographic, geoCentroid } from 'd3-geo';
	import { feature } from 'topojson-client';
	import { index } from 'd3-array';

	import {
		Chart,
		getSettings,
		Layer,
		Tooltip,
		defaultChartPadding,
		type ChartState
	} from 'layerchart';
	import { GeoPath, Graticule } from 'layerchart/geo';
	import { Button } from 'svelte-ux';
	import { sortFunc } from '@layerstack/utils';
	import { fromAction } from 'svelte/attachments';
	import { scrollIntoView } from '@layerstack/svelte-actions';
	import { cls } from '@layerstack/tailwind';
	import { TimerState } from '@layerstack/svelte-state';

	import { timings } from './animated-timings.js';
	import AnimatedGlobeControls from '$lib/components/controls/GeoPathGlobeControls.svelte';

	const countries = feature(topology, topology.objects.countries);

	let context = $state<ChartState>(null!);

	let selectedFeature: (typeof countries.features)[0] | null = $state(null);

	$effect.pre(() => {
		if (selectedFeature && context?.transform) {
			const centroid = geoCentroid(selectedFeature);

			context.transform.setTranslate({
				x: -centroid[0],
				y: -centroid[1]
			});
		}
	});

	// Animate to Yakko's song
	// https://animaniacs.fandom.com/wiki/Yakko%27s_World_(song)#New_Updated_Verse
	// https://www.youtube.com/watch?v=BoaLSUKeGWw
	// https://www.youtube.com/watch?v=5pOFKmk7ytU

	const countryFeaturesByName = index(countries.features, (f) => f.properties.name);

	const countryTimings = Object.entries(timings).map(([timing, country], index) => {
		const [hours, minutes, seconds, milli] = timing.split(':');

		return {
			country,
			audioTime: +hours * 60 * 60 + +minutes * 60 + +seconds + +milli / 1000
		};
	});

	// Set to jump to a country
	let currentIndex = $state(-1);
	let isPlaying = $state(false);

	$effect(() => {
		if (
			isPlaying &&
			(audioCurrentTime.current ?? 0) >= countryTimings[currentIndex + 1]?.audioTime
		) {
			const countryName = countryTimings[currentIndex + 1].country;
			selectedFeature = countryFeaturesByName.get(countryName) ?? null;
			currentIndex += 1;
		}
	});

	const audioFile = new Audio('/audio/yakko_world.mp3');
	audioFile.addEventListener('ended', () => stop());

	const audioCurrentTime = new TimerState({
		initial: 0,
		delay: 100,
		tick: () => audioFile.currentTime
	});

	async function play() {
		isPlaying = true;
		audioFile.currentTime = currentIndex !== -1 ? countryTimings[currentIndex].audioTime : 0;
		audioFile.play();
	}

	function stop() {
		isPlaying = false;
		audioFile.pause();
		audioFile.currentTime = 0;
		currentIndex = -1;
		selectedFeature = null;
	}

	let settings = getSettings();
	let layer = $derived(settings.layer);
	let debug = $derived(settings.debug);

	const data = { topology, countries, timings };

	export { data };
</script>

<div class="grid sm:h-[600px] sm:grid-cols-[1fr_224px] gap-3 relative">
	<AnimatedGlobeControls {isPlaying} {selectedFeature} {play} {stop} />

	<Chart
		geo={{
			projection: geoOrthographic,
			fitGeojson: countries
		}}
		transform={{
			mode: 'projection',
			motion: { type: 'spring', stiffness: 0.04 },
			inertia: true
		}}
		tooltipContext={{ touchEvents: 'none' }}
		bind:context
		padding={{ top: 5, bottom: 5, left: 5, right: 5 }}
		height={600}
	>
		{#if debug}
			<div class="absolute bottom-0 right-0 z-10 grid gap-1">
				<!-- Debug components removed for simplified example -->
			</div>
		{/if}

		<Layer {debug}>
			<GeoPath geojson={{ type: 'Sphere' }} class="fill-blue-400/50" />
			<Graticule class="stroke-surface-content/20" />

			{#each countries.features as country (country)}
				<GeoPath
					geojson={country}
					class={cls(
						'stroke-surface-content/50 fill-white cursor-pointer',
						selectedFeature?.properties.name === country.properties.name
							? 'stroke-primary-900 fill-primary'
							: 'hover:fill-gray-200' // Canvas highlight handled below
					)}
					onclick={() => (selectedFeature = country)}
					tooltip
				/>
			{/each}
		</Layer>

		{#if layer === 'canvas'}
			<!-- Provides better performance by rendering tooltip path on separate <Canvas> -->
			<Layer type="canvas" pointerEvents={false}>
				{#if context.tooltip.data}
					<GeoPath geojson={context.tooltip.data} class="fill-surface-content/20" />
				{/if}
			</Layer>
		{/if}

		<Tooltip.Root>
			{context.tooltip.data.properties.name}
		</Tooltip.Root>
	</Chart>

	<div class="h-75 sm:h-full overflow-auto scrollbar-none">
		{#each countries.features.sort(sortFunc('properties.name')) as country (country)}
			{const isSelected = $derived(selectedFeature?.properties.name === country.properties.name)}
			<div {@attach fromAction(scrollIntoView, () => ({ condition: isSelected }))}>
				<Button
					variant={isSelected ? 'fill-light' : 'default'}
					color={isSelected ? 'primary' : 'default'}
					fullWidth
					on:click={() => (selectedFeature = country)}
				>
					{country.properties.name}
				</Button>
			</div>
		{/each}
	</div>
</div>
