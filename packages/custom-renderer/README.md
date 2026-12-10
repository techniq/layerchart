# @layerchart/custom-renderer

Render [LayerChart](https://layerchart.com) outside the DOM with Svelte's [custom renderers](https://svelte.dev/docs/svelte/custom-renderers): to SVG markup, images, or a device's display, with charts that stay live as their data changes.

> Experimental. Requires Svelte 5.60+ (`experimental.customRenderer`).

```svelte
<!-- Gauge.svelte -->
<script lang="ts">
  import { Chart, Svg, Arc, Text } from 'layerchart';
  let { value } = $props();
</script>

<Chart width={120} height={120}>
  <Svg center>
    <Arc
      {value}
      domain={[0, 100]}
      innerRadius={-10}
      track={{ fill: '#71717a', fillOpacity: 0.3 }}
      fill="#22c55e"
    />
    <Text value="{value}%" textAnchor="middle" verticalAnchor="middle" />
  </Svg>
</Chart>
```

```js
// node --import @layerchart/custom-renderer/register gauge.js
import { render, renderToSVG } from '@layerchart/custom-renderer';

const { default: Gauge } = await import('./Gauge.svelte');

// once
const svg = renderToSVG(Gauge, { props: { value: 42 }, theme: 'dark' });

// live: pass reactive props ($state), and re-serialize when the tree changes
const view = render(Gauge, { props: live, onchange: () => schedule(() => send(view.toSVG())) });
```

## What it does

- **A tree renderer** (`@layerchart/custom-renderer/renderer`): components build an in-memory tree that serializes to SVG. Each element caches its markup, so after an update only the changed parts are rebuilt.
- **Compatibility with browser components**: custom renderers refuse transitions (`in:`, `out:`, `transition:`, `animate:`) and element bindings (`bind:clientWidth`, …). They mean nothing without a DOM, so `removeDomOnly` (also as `customRendererPreprocess()`) strips them before compiling, and LayerChart compiles unchanged.
- **LayerChart's CSS as attributes**: rasterizers can't apply LayerChart's stylesheet (`@layer`, `:where()`, custom properties, `color-mix()`), which supplies defaults like `fill: none` on lines and `overflow: visible` on text. `presentationDefaults(theme)` adds them as attributes. Utility classes (ex. Tailwind's `fill-primary/30`) aren't resolved, so style marks with props (`fill`, `stroke`, …).
- **A Node loader** (`--import @layerchart/custom-renderer/register`, or `register({ renderer })` from `@layerchart/custom-renderer/node` for your own renderer): compiles `.svelte` and `.svelte.js`/`.svelte.ts` on import, without a bundler.

Charts need a fixed `width` and `height` (there's no layout to measure), and only the `Svg` layer renders.
