<script lang="ts" module>
	import type { HTMLAttributes } from 'svelte/elements';

	type Actions = 'zoomIn' | 'zoomOut' | 'fit' | 'reset' | 'scrollMode' | 'drag';

	export type Placement =
		| 'top-left'
		| 'top'
		| 'top-right'
		| 'left'
		| 'center'
		| 'right'
		| 'bottom-left'
		| 'bottom'
		| 'bottom-right';

	export type TransformControlsPropsWithoutHTML = {
		/**
		 * @default 'top-right'
		 */
		placement?: Placement;

		/**
		 * @default 'vertical'
		 */
		orientation?: 'horizontal' | 'vertical';

		/**
		 * @default 'md'
		 */
		size?: ComponentProps<Button>['size'];

		/**
		 * `drag` picks what a drag does — pan, or turn the view — where there's a view to turn (ex. an
		 * `isometric` chart)
		 *
		 * @default ['zoomIn', 'zoomOut', 'fit', 'reset', 'scrollMode', 'drag']
		 */
		show?: Actions[];

		/**
		 * What `fit` zooms to show all of, in the marks' own coordinates (top-left `x` / `y`).
		 * Without it, there's no `fit`.
		 */
		bounds?: { x?: number; y?: number; width: number; height: number };
	};

	export type TransformControlsProps = TransformControlsPropsWithoutHTML &
		Without<HTMLAttributes<HTMLElement>, TransformControlsPropsWithoutHTML>;
</script>

<script lang="ts">
	import { type ComponentProps } from 'svelte';
	import { Button, Icon, MenuButton, Tooltip } from 'svelte-ux';

	import LucideFocus from '~icons/lucide/focus';
	import LucideShrink from '~icons/lucide/shrink';
	import LucideChevronDown from '~icons/lucide/chevron-down';
	import LucideCircleOff from '~icons/lucide/circle-off';
	import LucideImageUpscale from '~icons/lucide/image-upscale';
	import LucideMove from '~icons/lucide/move';
	import LucideHand from '~icons/lucide/hand';
	import LucideRotate3d from '~icons/lucide/rotate-3d';
	import LucideZoomIn from '~icons/lucide/zoom-in';
	import LucideZoomOut from '~icons/lucide/zoom-out';

	import { getChartContext, type Without } from 'layerchart';

	let {
		placement = 'top-right',
		orientation = 'vertical',
		size = 'md',
		show = ['zoomIn', 'zoomOut', 'fit', 'reset', 'scrollMode', 'drag'],
		bounds,
		class: className
	}: TransformControlsProps = $props();

	const menuPlacementByOrientationAndPlacement = $derived({
		horizontal: {
			'top-left': 'bottom-end',
			top: 'bottom-end',
			'top-right': 'bottom-end',
			left: 'bottom-end',
			center: 'bottom-end',
			right: 'bottom-end',
			'bottom-left': 'top-end',
			bottom: 'top-end',
			'bottom-right': 'top-end'
		},
		vertical: {
			'top-left': 'right-start',
			top: 'right-start',
			'top-right': 'left-start',
			left: 'right-start',
			center: 'right-start',
			right: 'left-start',
			'bottom-left': 'right-end',
			bottom: 'right-end',
			'bottom-right': 'left-end'
		}
	} as const);

	const chart = getChartContext();

	let ref = $state<HTMLElement>();

	/** Air around what's fitted, so it isn't flush with the chart's edge */
	const FIT_PADDING = 8;

	/** All of `bounds` in view, clear of these controls along the side they're on */
	function fit() {
		if (!bounds) return;
		const { x = 0, y = 0, width, height } = bounds;
		const padding = {
			top: FIT_PADDING,
			right: FIT_PADDING,
			bottom: FIT_PADDING,
			left: FIT_PADDING
		};
		if (ref) {
			// With the margin around them
			const { width: w, height: h } = ref.getBoundingClientRect();
			if (orientation === 'vertical') {
				if (placement.includes('left')) padding.left += w + 8;
				if (placement.includes('right')) padding.right += w + 8;
			} else {
				if (placement.includes('top')) padding.top += h + 8;
				if (placement.includes('bottom')) padding.bottom += h + 8;
			}
		}
		chart.transform.zoomTo({ x: x + width / 2, y: y + height / 2 }, { width, height }, { padding });
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	bind:this={ref}
	class={['lc-transform-controls screenshot-hidden', className]}
	data-orientation={orientation}
	data-placement={placement}
	ondblclick={(e) => {
		// Stop from propagating to TransformContext
		e.stopPropagation();
	}}
>
	{#if show.includes('zoomIn')}
		<Tooltip title="Zoom in">
			<Button
				icon={LucideZoomIn}
				on:click={() => chart.transform.zoomIn()}
				{size}
				class="text-surface-content p-2"
			/>
		</Tooltip>
	{/if}

	{#if show.includes('zoomOut')}
		<Tooltip title="Zoom out">
			<Button
				icon={LucideZoomOut}
				on:click={() => chart.transform.zoomOut()}
				{size}
				class="text-surface-content p-2"
			/>
		</Tooltip>
	{/if}

	{#if show.includes('fit') && bounds}
		<Tooltip title="Zoom to fit">
			<Button icon={LucideShrink} on:click={fit} {size} class="text-surface-content p-2" />
		</Tooltip>
	{/if}

	{#if show.includes('reset')}
		<!-- Back to where the chart started — the whole chart, fitted -->
		<Tooltip title="Reset">
			<Button
				icon={LucideFocus}
				on:click={() => chart.transform.reset()}
				{size}
				class="text-surface-content p-2"
			/>
		</Tooltip>
	{/if}

	{#if show.includes('scrollMode')}
		<Tooltip title="Scroll mode">
			<MenuButton
				iconOnly
				options={[
					{ label: 'None', value: 'none', icon: LucideCircleOff },
					{ label: 'Zoom', value: 'scale', icon: LucideImageUpscale },
					{ label: 'Move', value: 'translate', icon: LucideMove }
				]}
				menuProps={{ placement: menuPlacementByOrientationAndPlacement[orientation][placement] }}
				menuIcon={null}
				{size}
				value={chart.transform.scrollMode}
				on:change={(e) => (chart.transform.scrollMode = e.detail.value)}
				class="text-surface-content"
			>
				<svelte:fragment slot="selection" let:value>
					{#key value}
						<Icon data={value?.icon ?? LucideChevronDown} />
					{/key}
				</svelte:fragment>
			</MenuButton>
		</Tooltip>
	{/if}

	{#if show.includes('drag') && chart.transform.rotation}
		<Tooltip
			title={`Drag to ${chart.transform.drag === 'rotate' ? 'rotate' : 'pan'} — hold ${chart.transform.dragSwitchKey} to ${chart.transform.drag === 'rotate' ? 'pan' : 'rotate'}`}
		>
			<MenuButton
				iconOnly
				options={[
					{ label: 'Pan', value: 'translate', icon: LucideHand },
					{ label: 'Rotate', value: 'rotate', icon: LucideRotate3d }
				]}
				menuProps={{ placement: menuPlacementByOrientationAndPlacement[orientation][placement] }}
				menuIcon={null}
				{size}
				value={chart.transform.drag}
				on:change={(e) => (chart.transform.drag = e.detail.value)}
				class="text-surface-content"
			>
				<svelte:fragment slot="selection" let:value>
					{#key value}
						<Icon data={value?.icon ?? LucideChevronDown} />
					{/key}
				</svelte:fragment>
			</MenuButton>
		</Tooltip>
	{/if}
</div>

<style>
	@layer components {
		:where(.lc-transform-controls) {
			display: flex;
			background: color-mix(
				in oklab,
				var(--color-surface-300, light-dark(white, black)) 50%,
				transparent
			);
			border: 1px solid
				color-mix(in oklab, var(--color-surface-content, currentColor) 20%, transparent);
			border-radius: 9999px;
			margin: 4px;
			backdrop-filter: blur(8px);
			z-index: 10;

			&[data-orientation='vertical'] {
				flex-direction: column;
			}

			&[data-placement] {
				position: absolute;
			}

			&[data-placement='top-left'] {
				top: 0;
				left: 0;
			}
			&[data-placement='top'] {
				top: 0;
				left: 50%;
				transform: translateX(-50%);
			}
			&[data-placement='top-right'] {
				top: 0;
				right: 0;
			}
			&[data-placement='left'] {
				top: 50%;
				left: 0;
				transform: translateY(-50%);
			}
			&[data-placement='center'] {
				top: 50%;
				left: 50%;
				transform: translate(-50%, -50%);
			}
			&[data-placement='right'] {
				top: 50%;
				right: 0;
				transform: translateY(-50%);
			}
			&[data-placement='bottom-left'] {
				bottom: 0;
				left: 0;
			}
			&[data-placement='bottom'] {
				bottom: 0;
				left: 50%;
				transform: translateX(-50%);
			}
			&[data-placement='bottom-right'] {
				bottom: 0;
				right: 0;
			}
		}
	}
</style>
