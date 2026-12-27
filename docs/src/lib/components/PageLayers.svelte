<script lang="ts">
	import type { Snippet } from 'svelte';
	import { untrack } from 'svelte';
	import { getSettings, setSettings, type SettingsOptions } from 'layerchart';

	let { layers, children }: { layers: string[]; children: Snippet } = $props();

	/** The docs' settings, as the layer toggle sets them */
	const settings = getSettings();
	/** The layer this page's examples draw in: the one chosen, where the page has it, else its first */
	const layer = $derived(
		(layers.length && !layers.includes(settings.layer) ? layers[0] : settings.layer) as NonNullable<
			SettingsOptions['layer']
		>
	);

	// The page's own settings: the docs', but in a layer its examples can draw in.  Kept apart, so
	// another page goes on in the layer chosen (ex. Svg, after a page with only Html)
	const own = untrack(() =>
		setSettings({ layer, debug: settings.debug, view: settings.view, lazy: settings.lazy })
	);
	$effect.pre(() => {
		own.layer = layer;
		own.debug = settings.debug;
		own.view = settings.view;
		own.lazy = settings.lazy;
	});

	// An example can choose the layer too (ex. a button to draw in WebGL), which the toggle follows
	$effect(() => {
		const chosen = own.layer;
		untrack(() => {
			if (chosen !== layer && layers.includes(chosen)) settings.layer = chosen;
		});
	});
</script>

{@render children()}
