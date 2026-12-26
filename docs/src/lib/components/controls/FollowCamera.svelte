<!--
	@component
	Rides along a route in a 3D map: the camera flies in behind `target`, turned to face the way it's
	heading, follows it as it moves, and flies back out to where it was once there's none.  Goes
	inside a `<WebGL>` layer, whose camera it moves.

	It places the camera itself rather than through the chart's transform, which pans along the
	screen: following a point "up" a tilted view would lift the camera with every step.  Paused, the
	transform is set to match, so turning or zooming by hand carries on from there.
-->
<script lang="ts" module>
	/** A spot on the route, and the way it's heading there (degrees clockwise from north) */
	export type FollowTarget = { long: number; lat: number; heading: number };
</script>

<script lang="ts">
	import { getSceneContext } from '@layerchart/webgl';
	import { getChartContext } from 'layerchart';
	import { untrack } from 'svelte';
	import { Euler, MathUtils, PerspectiveCamera, Vector3 } from 'three';
	import { pixelsPerMeter } from '$lib/utils/elevation.js';

	let {
		target,
		upcoming = [],
		playing,
		span = 3000,
		tilt = 60,
		ahead = $bindable(null)
	}: {
		/** What to follow, or `null` to leave the camera to the chart */
		target: FollowTarget | null;
		/** Where `target` is about to be, to place the `ahead` cameras behind */
		upcoming?: FollowTarget[];
		/** Whether it's moving: paused, the map can be turned and zoomed by hand again */
		playing: boolean;
		/** Meters of ground across the view */
		span?: number;
		/** Degrees the camera tips from overhead */
		tilt?: number;
		/** While playing, the cameras for `upcoming` (see `GeoTile`'s `ahead`) */
		ahead?: PerspectiveCamera[] | null;
	} = $props();

	const chart = getChartContext();
	const scene = getSceneContext();

	type View = { position: Vector3; at: Vector3 };

	/** Seconds to fly in and back out, and to settle most of a turn */
	const FLY = 1.6;
	const TURN = 1.2;
	/** Seconds to settle on the ground's height, so sharper terrain loading beneath doesn't jolt it */
	const SETTLE = 0.25;
	/** The most seconds a frame moves on: one held up slows the flight rather than jumping it */
	const MAX_STEP = 1 / 30;

	/** The chart's own view, to fly back out to */
	let home: (View & { near: number; zoom: number; targetDistance: number }) | null = null;
	/** The view last placed, while this has the camera */
	let placed: (View & { near: number }) | null = null;
	/** Where it's flying in from, and the seconds since it set off */
	let from: View | null = null;
	let flown = 0;
	let heading = 0;
	/** How high the ground it follows along is, settled */
	let ground: number | null = null;
	let last = 0;
	let frame = 0;

	const camera = () => (scene.camera instanceof PerspectiveCamera ? scene.camera : null);

	function heightAt({ long, lat }: FollowTarget) {
		const spot = chart.geo.projection?.([long, lat]);
		// As it was while there's none to know (ex. other tiles just taking the map's place)
		return (spot && scene.groundAt(spot[0], spot[1])) ?? ground ?? 0;
	}

	/** The view from behind `target` */
	function behind(
		cam: PerspectiveCamera,
		target: FollowTarget,
		heading: number,
		height = heightAt(target)
	): View | null {
		const { projection } = chart.geo;
		const spot = projection?.([target.long, target.lat]);
		if (!projection || !spot) return null;
		const [x, y] = spot;
		const at = new Vector3(x, height, y).add(scene.root.position);
		const across = span * pixelsPerMeter(projection, [target.long, target.lat]);
		const distance = across / (2 * Math.tan(MathUtils.degToRad(cam.fov) / 2) * cam.aspect);
		// Tipped from straight up towards the south (the scene's +z), then turned with the heading
		const out = new Vector3(0, distance, 0).applyEuler(
			new Euler(MathUtils.degToRad(tilt), MathUtils.degToRad(-heading), 0, 'YXZ')
		);
		return { position: out.add(at), at };
	}

	/** What `cam` looks at now, as far off as `point` */
	function viewOf(cam: PerspectiveCamera, point: Vector3): View {
		const forward = cam.getWorldDirection(new Vector3());
		const distance = cam.position.distanceTo(point);
		return {
			position: cam.position.clone(),
			at: cam.position.clone().addScaledVector(forward, distance)
		};
	}

	/**
	 * Part way from one view to another.  Its distance changes by the same factor each moment, so the
	 * zoom looks steady, and what it looks at slides over with it, keeping the near one in sight
	 */
	function between(a: View, b: View, t: number): View {
		const s = MathUtils.smoothstep(t, 0, 1);
		const outA = a.position.clone().sub(a.at);
		const outB = b.position.clone().sub(b.at);
		const [lengthA, lengthB] = [outA.length(), outB.length()];
		const distance = lengthA ** (1 - s) * lengthB ** s;
		const even = Math.abs(lengthA - lengthB) < 1e-6 * lengthA;
		const at = a.at.clone().lerp(b.at, even ? s : (distance - lengthA) / (lengthB - lengthA));
		const out = outA.normalize().lerp(outB.normalize(), s).normalize();
		return { position: out.multiplyScalar(distance).add(at), at };
	}

	function look(cam: PerspectiveCamera, { position, at }: View, near?: number) {
		cam.position.copy(position);
		cam.up.set(0, 1, 0);
		cam.lookAt(at);
		cam.near = near ?? Math.max(0.01, position.distanceTo(at) / 100);
		cam.updateProjectionMatrix();
		cam.updateMatrixWorld();
	}

	/** Place the scene's camera, and say it moved (its tiles and labels follow) */
	function place(cam: PerspectiveCamera, view: View, near?: number) {
		look(cam, view, near);
		placed = { ...view, near: cam.near };
		// Labels sized as they are from here, rather than as if this near the chart's own view
		scene.zoom = 1;
		scene.targetDistance = view.position.distanceTo(view.at);
		scene.cameraVersion += 1;
		scene.invalidate();
	}

	/** The chart's transform, as `handOver` last set it */
	let given: string | null = null;
	function transformed() {
		const { scale, translate, rotation } = chart.transform;
		return [scale, translate.x, translate.y, rotation?.x, rotation?.y].join();
	}

	/** Have the chart's transform match the view last placed, to be turned or zoomed on from it */
	function handOver() {
		if (!placed) return;
		scene.adoptCamera(placed.at);
		given = transformed();
	}

	/** Leave the camera where it is, for the chart to move (it's still to fly home at the end) */
	function letGo() {
		cancelAnimationFrame(frame);
		placed = from = null;
		ground = null;
	}

	/** Give the camera back to the chart, back where it was */
	function release() {
		if (home) {
			scene.zoom = home.zoom;
			scene.targetDistance = home.targetDistance;
		}
		letGo();
		home = given = null;
	}

	/** Call `step` with the seconds since the last frame, until it returns `false` */
	function animate(step: (seconds: number) => boolean) {
		cancelAnimationFrame(frame);
		let previous = performance.now();
		frame = requestAnimationFrame(function run(now) {
			const seconds = MathUtils.clamp((now - previous) / 1000, 0, MAX_STEP);
			previous = now;
			if (step(seconds)) frame = requestAnimationFrame(run);
		});
	}

	function follow(cam: PerspectiveCamera, target: FollowTarget, seconds: number) {
		if (!from) {
			const to = behind(cam, target, target.heading);
			if (!to) return;
			from = viewOf(cam, to.at);
			const { zoom, targetDistance } = scene;
			// (Looking as far off as the chart does, for its transform to come back the same)
			const { position } = from;
			const at = cam.getWorldDirection(new Vector3()).setLength(targetDistance).add(position);
			home ??= { position, at, near: cam.near, zoom, targetDistance };
			heading = target.heading;
			ground = heightAt(target);
			flown = 0;
		}
		const turn = ((target.heading - heading + 540) % 360) - 180;
		heading += turn * (1 - Math.exp(-seconds / TURN));
		const height = heightAt(target);
		ground ??= height;
		ground += (height - ground) * (1 - Math.exp(-seconds / SETTLE));
		flown += seconds;
		const to = behind(cam, target, heading, ground);
		if (to) place(cam, between(from, to, Math.min(1, flown / FLY)));
	}

	$effect(() => {
		const to = target;
		const next = upcoming;
		const moving = playing;
		untrack(() => {
			const cam = camera();
			if (!cam) return;
			cancelAnimationFrame(frame);
			if (to && (moving || placed)) {
				const now = performance.now();
				follow(cam, to, last && moving ? Math.min((now - last) / 1000, MAX_STEP) : 0);
				last = moving ? now : 0;
				ahead = moving
					? next.flatMap((spot) => {
							const view = behind(cam, spot, spot.heading);
							const there = cam.clone();
							if (view) look(there, view);
							return view ? [there] : [];
						})
					: null;
				if (moving) return;
				handOver();
				// Paused on its way in, the rest of the way (or until it's grabbed)
				if (flown < FLY) {
					animate((seconds) => {
						if (chart.transform.pointerDown) return false;
						follow(cam, to, seconds);
						handOver();
						return flown < FLY;
					});
				}
				return;
			}
			last = 0;
			ahead = null;
			// Let go of while paused, it stays where it's been moved to
			if (to || !home) return;
			const back = home;
			const start = viewOf(cam, placed?.at ?? back.at);
			let out = 0;
			animate((seconds) => {
				// Grabbed on its way, it's left there
				if (chart.transform.pointerDown) {
					letGo();
					home = null;
					return false;
				}
				out += seconds;
				if (out < FLY) place(cam, between(start, back, out / FLY));
				else place(cam, back, back.near);
				handOver();
				if (out >= FLY) release();
				return out < FLY;
			});
		});
	});

	// Turned or zoomed by hand while paused, the camera's the chart's again
	$effect(() => {
		const now = transformed();
		untrack(() => {
			if (!playing && placed && now !== given) letGo();
		});
	});

	// The chart places the camera too (ex. clear of terrain loading beneath it): put back at once
	$effect(() => {
		void scene.cameraVersion;
		untrack(() => {
			const cam = camera();
			if (cam && placed && cam.position.distanceToSquared(placed.position) > 1e-12) {
				place(cam, placed, placed.near);
				if (!playing) handOver();
			}
		});
	});

	$effect(() => release);
</script>
