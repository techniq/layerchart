<!--
	@component
	A spot on a 3D map as a pin: a thin stem up from the terrain to a shaded ball, the same size on
	screen however near the camera is.  Raised, it shows over a hill in front of the spot that would
	hide a dot on the ground, and its stem says where it stands.  Goes inside a `<WebGL>` layer.
-->
<script lang="ts">
	import { Image, Line, getSceneContext } from '@layerchart/webgl';
	import { getChartContext } from 'layerchart';
	import { MathUtils, PerspectiveCamera, Vector3 } from 'three';

	let {
		long,
		lat,
		fill = '#ef4444',
		r = 6,
		height = 24
	}: {
		long: number;
		lat: number;
		/** The ball's color (not a CSS variable: it's drawn as an image) */
		fill?: string;
		/** The ball's radius (pixels on screen) */
		r?: number;
		/** How tall it stands (pixels on screen, less as the view looks down on it) */
		height?: number;
	} = $props();

	const chart = getChartContext();
	const scene = getSceneContext();

	const point = $derived(chart.geo.projection?.([long, lat]) ?? null);
	/** The terrain under it, followed as sharper tiles load */
	const ground = $derived(point ? scene.standAt(point[0], point[1]) : 0);
	/** Units of the scene a pixel on screen spans there, by how far in front of the camera it is */
	const pixel = $derived.by(() => {
		void scene.cameraVersion;
		const { camera } = scene;
		const fitted = scene.unit / (chart.transform.scale || 1);
		if (!point || !(camera instanceof PerspectiveCamera) || !scene.height) return fitted;
		const depth = -new Vector3(point[0], ground, point[1])
			.add(scene.root.position)
			.applyMatrix4(camera.matrixWorldInverse).z;
		if (!(depth > 0)) return fitted;
		return (2 * depth * Math.tan(MathUtils.degToRad(camera.fov) / 2)) / scene.height;
	});

	/** The ball, lit from its upper left: an image, to face the camera */
	const ball = $derived.by(() => {
		const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${r * 8}" height="${r * 8}" viewBox="${-r} ${-r} ${2 * r} ${2 * r}">
			<radialGradient id="shade" cx="0.35" cy="0.3" r="0.75">
				<stop offset="0" stop-color="white" stop-opacity="0.55" />
				<stop offset="0.45" stop-color="white" stop-opacity="0" />
				<stop offset="0.55" stop-color="black" stop-opacity="0" />
				<stop offset="1" stop-color="black" stop-opacity="0.35" />
			</radialGradient>
			<circle r="${r}" fill="${fill}" />
			<circle r="${r}" fill="url(#shade)" />
		</svg>`;
		return `data:image/svg+xml,${encodeURIComponent(svg)}`;
	});

	/** How far a `Line` raises itself off the floor: taken back off, as it's a lot from up close */
	const LIFT = 0.3;
</script>

{#if point}
	{@const [x, y] = point}
	{@const top = ground + height * pixel}
	<!-- Up to the ball's underside, darker as that is (so it's seen over a route the ball's color) -->
	<Line
		x1={x}
		y1={y}
		z1={ground + pixel - LIFT}
		x2={x}
		y2={y}
		z2={top - r * pixel - LIFT}
		stroke="color-mix(in srgb, {fill}, black 45%)"
		strokeWidth={2}
	/>
	<Image href={ball} {x} {y} z={top} width={2 * r * pixel} height={2 * r * pixel} />
{/if}
