<!--
	@component
	A spot on a 3D map as a pin: a thin stem up from the terrain to a ball, the same size on screen
	however near the camera is.  Raised, it shows over a hill in front of the spot that would hide a
	dot on the ground, and its stem says where it stands.  Goes inside a `<WebGL>` layer.
-->
<script lang="ts">
	import { Circle, Line, getSceneContext } from '@layerchart/webgl';
	import { getChartContext } from 'layerchart';
	import { MathUtils, PerspectiveCamera, Vector3 } from 'three';

	let {
		long,
		lat,
		fill = 'var(--color-danger)',
		r = 6,
		height = 24
	}: {
		long: number;
		lat: number;
		/** The ball's color */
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

	/** How far a `Line` raises itself off the floor: taken back off, as it's a lot from up close */
	const LIFT = 0.3;
</script>

{#if point}
	{@const [x, y] = point}
	{@const top = ground + height * pixel}
	<Line
		x1={x}
		y1={y}
		z1={ground + pixel - LIFT}
		x2={x}
		y2={y}
		z2={top - LIFT}
		stroke={fill}
		strokeWidth={2}
	/>
	<Circle cx={x} cy={y} z={top} r={r * pixel} {fill} />
{/if}
