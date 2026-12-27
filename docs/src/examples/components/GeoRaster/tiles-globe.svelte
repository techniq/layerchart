<script module lang="ts">
	import { getCountriesTopology } from '$lib/geo.remote.js';
	const topology = await getCountriesTopology();
</script>

<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import { geoMercator, geoOrthographic } from 'd3-geo';
	import { feature } from 'topojson-client';

	import { Attribution, Chart, Layer } from 'layerchart';
	import { GeoPath, GeoRaster, Graticule } from 'layerchart/geo';
	import { RangeField } from 'svelte-ux';
	import GeoTileControls from '$lib/components/controls/GeoTileControls.svelte';
	const countries = feature(topology, topology.objects.countries);

	let serviceUrl = $state<(x: number, y: number, z: number) => string>();
	let attribution = $state<ComponentProps<typeof Attribution>['credits']>();
	let zoom = $state(2);

	/** The whole world's tiles at a zoom, stitched into one image */
	async function stitch(url: NonNullable<typeof serviceUrl>, zoom: number) {
		const across = 2 ** zoom;
		const tiles = await Promise.all(
			Array.from({ length: across * across }, async (_, i) => {
				const tile = new Image();
				tile.crossOrigin = 'anonymous';
				tile.src = url(i % across, Math.floor(i / across), zoom);
				await tile.decode().catch(() => {}); // Left blank
				return tile;
			})
		);

		const size = Math.max(...tiles.map((tile) => tile.naturalWidth));
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = across * size;
		const context = canvas.getContext('2d')!;
		tiles.forEach((tile, i) => {
			if (!tile.naturalWidth) return;
			context.drawImage(tile, (i % across) * size, Math.floor(i / across) * size, size, size);
		});
		return canvas;
	}

	let image = $state<HTMLCanvasElement>();
	$effect(() => {
		if (!serviceUrl) return;
		let latest = true;
		stitch(serviceUrl, zoom).then((stitched) => {
			if (latest) image = stitched;
		});
		return () => {
			latest = false;
		};
	});

	/** Where the tiles put each longitude and latitude on the image: Web Mercator, the size of it */
	const sourceProjection = $derived.by(() => {
		const size = image?.width ?? 0;
		return () =>
			geoMercator()
				.scale(size / (2 * Math.PI))
				.translate([size / 2, size / 2]);
	});
</script>

<div class="grid grid-cols-[1fr_auto] gap-3 items-end mb-2 screenshot-hidden">
	<GeoTileControls bind:serviceUrl bind:attribution />
	<RangeField label="Zoom" bind:value={zoom} min={0} max={3} />
</div>

<Chart
	geo={{
		projection: geoOrthographic,
		domain: { type: 'Sphere' }
	}}
	transform={{
		mode: 'projection',
		constrain: ({ scale, translate }) => ({
			scale,
			translate: {
				x: translate.x,
				y: Math.max(-90, Math.min(90, translate.y))
			}
		})
	}}
	padding={{ top: 10, bottom: 10, left: 10, right: 10 }}
	height={500}
>
	<Layer type="canvas">
		{#if image}
			<GeoRaster {image} {sourceProjection} interpolate="bilinear" />
		{/if}
	</Layer>
	<Layer type="svg">
		<GeoPath geojson={{ type: 'Sphere' }} class="fill-none stroke-surface-content/40" />
		<Graticule class="stroke-surface-content/15" />
		{#each countries.features as feature}
			<GeoPath geojson={feature} class="fill-none stroke-surface-content/30" />
		{/each}
	</Layer>
	<Attribution credits={attribution} />
</Chart>
