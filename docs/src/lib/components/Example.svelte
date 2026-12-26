<script lang="ts" module>
	import type { ComponentCatalog } from '@layerstack/docs/catalog';

	/** Each component's example catalog, loaded on demand (as a component's page loads its own) */
	const catalogs = import.meta.glob<ComponentCatalog>('/src/examples/catalog/**/*.json', {
		import: 'default'
	});
</script>

<script lang="ts">
	import type { SvelteComponent } from 'svelte';
	import { slide } from 'svelte/transition';
	import {
		Button,
		CopyButton,
		Dialog,
		Field,
		Menu,
		MenuItem,
		Notification,
		Toggle,
		ToggleGroup,
		ToggleOption,
		Tooltip
	} from 'svelte-ux';
	import { cls } from '@layerstack/tailwind';

	import { examples } from '@layerstack/docs/context';
	import { resolveExamplePath } from '@layerstack/docs/content';
	import { exampleViewTransitionName } from '@layerstack/docs/utils';
	import { untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { Json } from '@layerstack/docs/components';
	import CodePanel from '$lib/sandbox/CodePanel.svelte';
	import PreviewError from '$lib/sandbox/PreviewError.svelte';
	import { createSandbox } from '$lib/sandbox/state.svelte';
	import { exposeData } from '$lib/utils/exampleSource';

	import LucideCode from '~icons/lucide/code';
	import LucideFullscreen from '~icons/lucide/fullscreen';
	import LucideTable from '~icons/lucide/table';
	import LucideGripVertical from '~icons/lucide/grip-vertical';
	import LucideImageDown from '~icons/lucide/image-down';
	import LucideCopy from '~icons/lucide/copy';

	import { page } from '$app/state';
	import { openInStackBlitz } from '$lib/utils/stackblitz.svelte';
	import {
		downloadImage,
		downloadSvg,
		getChartImageBlob,
		getChartSvgString,
		getSettings
	} from 'layerchart';

	const settings = getSettings();
	import { movable } from '$lib/attachments/movable';
	import { nativeWebGLExamples, webglExamples } from 'virtual:webgl-examples';

	let {
		// The page's component: its folder under `src/examples/components` (ex. `Points`)
		component = (page.data.componentName as string | undefined) ?? page.params.name!,
		name,
		path,
		showCode = false,
		showLineNumbers = false,
		highlight,
		variant = 'default',
		noResize = false,
		clip = false,
		class: className
	}: {
		component?: string;
		name?: string;
		path?: string;
		showCode?: boolean;
		showLineNumbers?: boolean;
		highlight?: string;
		variant?: 'default' | 'basic';
		noResize?: boolean;
		clip?: boolean;
		class?: string;
	} = $props();

	// Get example from context (eagerly loaded by layout)
	// Cache context at init time — getContext() must be called during component initialization
	const examplesCtx = examples.get();

	const loadedExample = $derived.by((): { component: any; source: string } | undefined => {
		const current = examplesCtx?.current;
		if (path) {
			// Path-based example
			const resolvedPath = resolveExamplePath(
				path,
				page.url.pathname,
				page.url.pathname.startsWith('/docs/guides/') ? 'guides' : 'components'
			);
			return current?.['__path__']?.[resolvedPath];
		} else if (component && name) {
			// Component/name-based example
			return current?.[component]?.[name];
		}
		return undefined;
	});

	/**
	 * With the layer toggle on `WebGL`, this example's WebGL version (its components imported from
	 * `@layerchart/webgl`), if it has one.  Examples without one draw with Canvas, as LayerChart's
	 * `Layer` would.
	 */
	const loadWebGL = $derived(
		settings.layer === 'webgl' && component && name && !path
			? webglExamples[`${component}/${name}`]
			: undefined
	);
	let webglExample = $state<{ component: any; source: string } | undefined>(undefined);
	/** The WebGL version didn't load: show LayerChart's instead (drawn with Canvas) */
	let webglFailed = $state(false);
	$effect(() => {
		const load = loadWebGL;
		webglExample = undefined;
		webglFailed = false;
		if (!load) return;
		let current = true;
		load().then(
			(loaded) => {
				if (current) webglExample = loaded;
			},
			(error) => {
				console.error(`Couldn't load the WebGL version of ${component}/${name}`, error);
				if (current) webglFailed = true;
			}
		);
		return () => {
			current = false;
		};
	});
	const example = $derived(webglExample ?? loadedExample);
	/** Written with `@layerchart/webgl`, so drawn with WebGL whatever the layer */
	const nativeWebGL = $derived(
		!!component && !!name && !path && nativeWebGLExamples.has(`${component}/${name}`)
	);
	/**
	 * Waiting on this example's WebGL version: draw nothing until it's here, rather than LayerChart's
	 * version that it replaces (built twice, and drawn with Canvas in between)
	 */
	const loadingWebGL = $derived(!!loadWebGL && !webglExample && !webglFailed);

	/**
	 * The example's height from its component's catalog (measured by `generate:screenshots`), to hold
	 * its space while its WebGL version loads so the page doesn't jump when it arrives.  Only read
	 * while one's loading.  On a component's page its catalog is already loaded, so this lands before
	 * the first paint.
	 */
	let heldHeight = $state<number>();
	$effect(() => {
		heldHeight = undefined;
		if (!loadingWebGL || !component || !name) return;
		const catalogPath = [
			`/src/examples/catalog/${component}.json`,
			`/src/examples/catalog/webgl/${component}.json`
		].find((path) => path in catalogs);
		if (!catalogPath) return;
		let current = true;
		catalogs[catalogPath]().then((catalog) => {
			if (current) heldHeight = catalog.examples.find((e) => e.name === name)?.height;
		});
		return () => {
			current = false;
		};
	});

	/**
	 * Code beside the preview rather than below it. Only offered with room for both, and
	 * only while the code is showing; the toggle is in the code panel's menu.
	 */
	let splitPreferred = $state(false);
	const wide = new MediaQuery('min-width: 768px');
	const split = $derived(splitPreferred && showCode && wide.current);

	/** Loaded on first use, and only then switched to, so there's no half-loaded state. */
	let SplitLayout = $state<typeof import('$lib/sandbox/SplitLayout.svelte').default | null>(null);
	async function setSplit(next: boolean) {
		if (next) SplitLayout ??= (await import('$lib/sandbox/SplitLayout.svelte')).default;
		splitPreferred = next;
	}

	/** Kept here, not in `CodePanel`, so it survives the panel remounting on a layout change. */
	let lineNumbers = $state(untrack(() => showLineNumbers));

	let containerEl = $state<HTMLElement | null>(null);
	let containerWidth = $state<number | undefined>(undefined);
	const minWidth = 200;

	/**
	 * Custom JSON replacer (to use with JSON.stringify()) to convert `Date` instances to `new Date()`
	 */
	function replacer(this: any, key: string, value: any): any {
		// TODO: Improve handling of circular structures and handle other data types (Map, Set, etc)
		if (this[key] instanceof Date) {
			return `new Date('${this[key].toISOString()}')`;
		}

		return value;
	}

	function getDataAsString(_data: any) {
		try {
			// Regular expression to match quoted instantiation (ex. `"new Date(...)"`) and stripe the quotes  (`new Date(...)`)
			const datePattern = /"(new \w+\([^)]*\))"/g;
			return JSON.stringify(_data, replacer, 2).replace(datePattern, '$1');
		} catch (e) {
			console.error('Error capturing value to copy', e);
			return '';
		}
	}

	let ref = $state<SvelteComponent | null>(null);

	/**
	 * In-page editing. `example.source` resolves asynchronously, so the sandbox seeds
	 * itself from the getter rather than a constructor argument.
	 */
	const sandbox = createSandbox(() => example?.source ?? '', {
		transform: exposeData,
		base: () => (component ? `/src/examples/components/${component}/` : undefined)
	});

	let data = $derived.by(() => {
		try {
			// Once edited, the chart on screen is the sandbox's, so `Data` must read from it.
			return sandbox.showing ? sandbox.instance?.data : ref?.data;
		} catch {
			return undefined;
		}
	});

	// Ensure component name is always resolved consistently
	const resolvedComponent = $derived(
		component ?? (page.data.componentName as string | undefined) ?? page.params.name ?? ''
	);
	// Only set view-transition-name on detail pages (when page.params.example matches)
	// This prevents conflicts with ExampleScreenshot on listing pages
	const isDetailPage = $derived(page.params.example === name);
	const viewTransitionName = $derived(
		isDetailPage && resolvedComponent && name
			? exampleViewTransitionName(resolvedComponent, name)
			: undefined
	);

	let canResize = $derived.by(() => {
		// Prop
		if (typeof noResize === 'boolean') {
			return !noResize;
		}

		// Page setting
		if (page.data.metadata?.resize !== undefined) {
			return page.data.metadata.resize;
		}

		// Check if source has any Chart component has explicit width in
		if (example?.source) {
			const hasExplicitWidth = /<\w*Chart[^>]*[\s\n]+width=\{[^}]+\}/.test(example.source);
			return !hasExplicitWidth;
		}

		return true;
	});

	let svgUnavailable = $state(false);
	let svgUnavailableTimer: ReturnType<typeof setTimeout>;

	function handleSvgDownload() {
		const downloaded = downloadSvg(containerEl!, { filename: name ?? component });
		if (!downloaded) {
			clearTimeout(svgUnavailableTimer);
			svgUnavailable = true;
			svgUnavailableTimer = setTimeout(() => (svgUnavailable = false), 3000);
		}
	}

	async function handleSvgCopy() {
		const svg = getChartSvgString(containerEl!);
		if (!svg) {
			clearTimeout(svgUnavailableTimer);
			svgUnavailable = true;
			svgUnavailableTimer = setTimeout(() => (svgUnavailable = false), 3000);
			return;
		}
		await navigator.clipboard.writeText(svg);
	}

	// PNG capture options dialog — used by both Copy as PNG and Export as PNG.
	let pngDialogOpen = $state(false);
	let pngAction = $state<'copy' | 'export'>('copy');
	let pngPixelRatio = $state(1);
	let pngBackground = $state<'transparent' | 'white' | 'black' | 'surface'>('transparent');

	function openPngDialog(action: 'copy' | 'export') {
		pngAction = action;
		pngDialogOpen = true;
	}

	function resolveBackground(): string | undefined {
		if (pngBackground === 'transparent') return undefined;
		// Resolve `surface` to the actual rendered background color so the PNG
		// matches the on-page chrome (and follows the active light/dark theme).
		if (pngBackground === 'surface') {
			return containerEl
				? window.getComputedStyle(containerEl).backgroundColor || undefined
				: undefined;
		}
		return pngBackground;
	}

	async function runPngCapture() {
		const options = {
			pixelRatio: pngPixelRatio,
			background: resolveBackground()
		};
		if (pngAction === 'copy') {
			const blob = await getChartImageBlob(containerEl!, options);
			await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
		} else {
			await downloadImage(containerEl!, { ...options, filename: name ?? component });
		}
		pngDialogOpen = false;
	}
</script>

<div class={cls('example relative', clip && 'overflow-clip', className)}>
	{#if example}
		{#snippet previewBlock()}
			<div
				class={cls(
					variant === 'default' && 'bg-surface-300',
					// Beside the code, the pane group draws the border and the preview fills its pane.
					split
						? 'h-full'
						: variant === 'default' && ['border rounded-t-sm', !showCode && 'rounded-b-sm']
				)}
			>
				<div
					class={cls(
						'relative max-w-full',
						variant === 'default' && 'p-4 rounded bg-surface-100 dark:bg-surface-200 shadow-lg'
					)}
					bind:this={containerEl}
					style:width={!split && containerWidth ? `${containerWidth}px` : undefined}
					style:view-transition-name={viewTransitionName}
				>
					<svelte:boundary>
						{#if sandbox.live}
							<!--
									Edited: render the user's source instead of the shipped component. Each
									build mounts hidden in here and is swapped in once it has rendered, so
									the shipped component stays up until the first one is ready.
								-->
							<div
								class={cls('relative', sandbox.error && 'opacity-40')}
								{@attach sandbox.preview}
							></div>
						{/if}
						{#if !sandbox.showing && example}
							{#if loadingWebGL}
								<!-- Its space, until its WebGL version is here -->
								<div style:height={heldHeight ? `${heldHeight}px` : undefined}></div>
							{:else}
								<example.component bind:this={ref} />
							{/if}
						{/if}
						{#snippet failed(error, reset)}
							<div class="border border-danger rounded-md bg-danger/5 p-4 text-sm">
								<div class="font-semibold text-danger mb-2">
									Example error{#if component && name}: {component}/{name}{/if}
								</div>
								<pre
									class="text-danger/80 whitespace-pre-wrap break-words overflow-auto max-h-60">{error}</pre>
								<Button variant="outline" color="danger" size="sm" class="mt-2" on:click={reset}
									>Retry</Button
								>
							</div>
						{/snippet}
						{#snippet pending()}
							<div class="min-h-80 flex items-center justify-center text-surface-content/30">
								Loading...
							</div>
						{/snippet}
					</svelte:boundary>

					<!-- Beside the code, the pane divider sets the width instead. -->
					{#if canResize && !split}
						<div
							class="absolute top-0 right-0 bottom-0 flex items-center w-3 cursor-ew-resize select-none hover:bg-surface-content/5 transition-opacity screenshot-hidden"
							title="Drag to resize"
							{@attach movable({
								axis: 'x',
								onMove: ({ dx }) => {
									const newWidth = (containerWidth ?? containerEl?.offsetWidth ?? 0) + dx;
									if (newWidth >= minWidth) {
										containerWidth = newWidth;
									}
								}
							})}
						>
							<LucideGripVertical class="text-surface-content/50" />
						</div>
					{/if}

					{#if sandbox.error}
						<PreviewError {...sandbox.error} />
					{/if}
				</div>
			</div>
		{/snippet}

		{#snippet codeBlock()}
			<CodePanel
				{sandbox}
				bind:lineNumbers
				{highlight}
				onopenstackblitz={component && name
					? () =>
							openInStackBlitz(
								component,
								name,
								sandbox.dirty ? sandbox.source : webglExample?.source
							)
					: undefined}
				{split}
				onsplitchange={wide.current ? setSplit : undefined}
			/>
		{/snippet}

		{#if split && SplitLayout}
			<SplitLayout>
				{#snippet code()}{@render codeBlock()}{/snippet}
				{#snippet preview()}{@render previewBlock()}{/snippet}
			</SplitLayout>
		{:else}
			{@render previewBlock()}

			{#if showCode}
				<div transition:slide class={cls('border border-t-0', showCode && 'rounded-b-sm')}>
					{@render codeBlock()}
				</div>
			{/if}
		{/if}

		{#if variant === 'default'}
			<div class="mt-0.5">
				{#if example.source}
					<Button
						icon={LucideCode}
						class="text-surface-content/70 py-1"
						on:click={() => (showCode = !showCode)}
					>
						{showCode ? 'Hide' : ''} Code
					</Button>
				{/if}

				{#if data}
					<Toggle let:on={open} let:toggle let:toggleOff>
						<Button icon={LucideTable} class="text-surface-content/70 py-1" on:click={toggle}>
							Data
						</Button>

						<Dialog
							{open}
							on:close={toggleOff}
							class="max-h-[98dvh] md:max-h-[90dvh] w-160 max-w-[98vw] md:max-w-[90vw] grid grid-rows-[auto_1fr_auto]"
						>
							<div class="grid grid-cols-[1fr_auto] gap-3 items-center p-4">
								<div class="overflow-auto">
									<div class="text-lg font-semibold">Chart data</div>
								</div>

								<Tooltip title="Copy">
									<CopyButton
										value={() => getDataAsString(data)}
										variant="fill-light"
										color="primary"
									/>
								</Tooltip>
							</div>

							<Json value={data} class="border-t" />

							<div slot="actions">
								<Button variant="fill" color="primary">Close</Button>
							</div>
						</Dialog>
					</Toggle>
				{/if}

				{#if page.params.example == null && component && name}
					<!-- Only show View if not already viewing specific example -->
					<Button
						href="/docs/components/{component}/{name}"
						icon={LucideFullscreen}
						class="text-surface-content/70 py-1"
					>
						View
					</Button>
				{/if}

				<Toggle let:on={open} let:toggle let:toggleOff>
					<Button icon={LucideImageDown} class="text-surface-content/70 py-1" on:click={toggle}>
						Export
						<Menu {open} on:close={toggleOff} placement="bottom-start" classes={{ menu: 'p-1' }}>
							<MenuItem icon={LucideCopy} on:click={() => openPngDialog('copy')}>
								Copy as PNG
							</MenuItem>
							<MenuItem icon={LucideImageDown} on:click={() => openPngDialog('export')}>
								Export as PNG
							</MenuItem>
							{#if settings.layer !== 'canvas' && settings.layer !== 'webgl' && !nativeWebGL}
								<MenuItem icon={LucideCopy} on:click={handleSvgCopy}>Copy as SVG</MenuItem>
								<MenuItem icon={LucideImageDown} on:click={handleSvgDownload}>
									Export as SVG
								</MenuItem>
							{/if}
						</Menu>
					</Button>
				</Toggle>

				{#if settings.layer === 'webgl' && !loadWebGL && !nativeWebGL}
					<span class="text-xs text-surface-content/50 ml-2"
						>No WebGL version: drawn with Canvas</span
					>
				{/if}
			</div>
		{/if}
	{:else}
		<div class="border border-danger bg-danger/5 text-danger px-4 py-2 rounded-md">
			Example <span class="font-bold">`{path ?? name}`</span>
			{#if component && !path}
				for <span class="font-bold">`{component}`</span>
			{/if}
			not found.
		</div>
	{/if}
</div>

{#if svgUnavailable}
	<div class="fixed bottom-4 right-4 z-50">
		<Notification
			description="SVG is not available for Canvas-only charts"
			color="warning"
			closeIcon
			on:close={() => (svgUnavailable = false)}
		/>
	</div>
{/if}

<Dialog bind:open={pngDialogOpen} on:close={() => (pngDialogOpen = false)} class="max-w-md">
	<div slot="title">{pngAction === 'copy' ? 'Copy as PNG' : 'Export as PNG'}</div>

	<div class="grid gap-4 p-4">
		<Field label="Resolution" dense>
			<ToggleGroup bind:value={pngPixelRatio} variant="outline" size="sm">
				<ToggleOption value={1}>1×</ToggleOption>
				<ToggleOption value={2}>2×</ToggleOption>
				<ToggleOption value={3}>3×</ToggleOption>
			</ToggleGroup>
		</Field>

		<Field label="Background" dense>
			<ToggleGroup bind:value={pngBackground} variant="outline" size="sm">
				<ToggleOption value="transparent">Transparent</ToggleOption>
				<ToggleOption value="surface">Surface</ToggleOption>
				<ToggleOption value="white">White</ToggleOption>
				<ToggleOption value="black">Black</ToggleOption>
			</ToggleGroup>
		</Field>
	</div>

	<div slot="actions">
		<Button variant="fill" color="primary" on:click={runPngCapture}>
			{pngAction === 'copy' ? 'Copy' : 'Export'}
		</Button>
		<Button on:click={() => (pngDialogOpen = false)}>Cancel</Button>
	</div>
</Dialog>
