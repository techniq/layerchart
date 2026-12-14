<!--
	@component
	A map's credits (its tiles' services and their data), tucked behind an info button in a corner
	of the chart and shown beside it while open.  Place it in a `Chart`, as its other controls.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import LucideInfo from '~icons/lucide/info';

	let {
		placement = 'bottom-right',
		open = $bindable(false),
		class: className,
		credits,
		children
	}: {
		/** @default 'bottom-right' */
		placement?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
		/** Whether the credits are showing */
		open?: boolean;
		class?: string;
		/** The credits, as links (ex. a `GeoTileControls`' `credits`), in place of `children` */
		credits?: { label: string; href: string }[];
		/** The credits (ex. `Map: <a href="…">© OpenStreetMap contributors</a>`) */
		children?: Snippet;
	} = $props();

	const id = $props.id();
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class={['map-attribution screenshot-hidden', className]}
	data-placement={placement}
	data-open={open || undefined}
	ondblclick={(e) => {
		// Not a zoom of the map beneath
		e.stopPropagation();
	}}
>
	<button
		type="button"
		aria-label={open ? 'Hide attribution' : 'Show attribution'}
		aria-expanded={open}
		aria-controls={id}
		title="Attribution"
		onclick={() => (open = !open)}
	>
		<LucideInfo />
	</button>
	{#if open}
		<div {id} class="credits">
			{#if children}
				{@render children()}
			{:else}
				{#each credits ?? [] as { label, href }, i}
					{i ? ', ' : ''}<a {href}>{label}</a>
				{/each}
			{/if}
		</div>
	{/if}
</div>

<style>
	.map-attribution {
		position: absolute;
		z-index: 10;
		margin: 4px;
		display: flex;
		align-items: center;
		gap: 2px;
		max-width: calc(100% - 8px);
		padding: 2px;
		font-size: var(--text-xs, 0.75rem);
		line-height: 1.4;
		color: color-mix(in oklab, var(--color-surface-content, currentColor) 80%, transparent);
		background: color-mix(
			in oklab,
			var(--color-surface-300, light-dark(white, black)) 50%,
			transparent
		);
		border: 1px solid
			color-mix(in oklab, var(--color-surface-content, currentColor) 20%, transparent);
		border-radius: 9999px;
		backdrop-filter: blur(8px);

		&[data-open] {
			border-radius: 12px;
		}
		&[data-placement^='top'] {
			top: 0;
		}
		&[data-placement^='bottom'] {
			bottom: 0;
		}
		&[data-placement$='left'] {
			left: 0;
		}
		/* The button in the corner, the credits opening away from it */
		&[data-placement$='right'] {
			right: 0;
			flex-direction: row-reverse;
		}
	}

	button {
		flex: none;
		display: grid;
		place-items: center;
		width: 24px;
		height: 24px;
		border-radius: 9999px;
		cursor: pointer;
		color: var(--color-surface-content, currentColor);

		&:hover {
			background: color-mix(in oklab, var(--color-surface-content, currentColor) 10%, transparent);
		}
		&:focus-visible {
			outline: 2px solid var(--color-primary, currentColor);
		}
		:global(svg) {
			width: 16px;
			height: 16px;
		}
	}

	.credits {
		padding: 0 8px;

		:global(a) {
			text-decoration: underline;
			text-underline-offset: 2px;
		}
		:global(a:hover) {
			color: var(--color-surface-content, currentColor);
		}
	}
</style>
