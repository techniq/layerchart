---
title: Layers
order: 2
---

<script lang="ts">
	import FeatureTable from './layers/FeatureTable.svelte';

	import { graphics, styles, gradient, text, other } from './layers/features';
</script>

LayerChart provides first-class support for different types of layers including [Svg](/docs/components/Svg), [Html](/docs/components/Html), and [Canvas](/docs/components/Canvas) via [Layer](/docs/components/Layer) and [Primitive](/docs/guides/primitives) components.

Each layer type provides unique and overlapping feature sets. LayerChart supports using layers of different types within the same chart to leverage a type's strengths or workaround a weakness.

[Layer](/docs/components/Layer) is a convenient wrapper component over [Svg](/docs/components/Svg), [Html](/docs/components/Html), and [Canvas](/docs/components/Canvas) components to simplify imports (ex. `<Layer type="svg">`) as awell as integrates with context `settings` for default type (ex. `<Layer>`).

## Types

### Svg

`Svg` is the the most common and well rounded layer type.

While it can struggle with large data sets and complex paths due to the overhead of DOM elements, `Svg` layers are typically the first to consider due to it's robust graphical capabilities, interactivity, and styling support.

`Svg` also provides some unique features including writing text along a path and adding point markers along a path (with orientation).

This layer is also easier to inspect compared to Canavs or WebGL through its use of DOM elements, although this also comes at a performance cost.

- **Stengths:** graphical capabilities, interactivity, introspection, text on path/arc, path markers
- **Weaknesses:** performance, multiline text, some styling

### Html

While `Html` has limited graphical capabilities, it can still be used to render many basic shapes such as lines, rects, circles, ellipses, and text, although not paths / arcs.

`Html` provides some unique capabilities such as layout (flexbox, grid), native word wrapping / truncation and some styling use cases.

Like `Svg`, `Html` layers are DOM-driven and thus provide browser-native elements and events, and are easier to inspect.

- **Stengths:** text (multiline, truncating), styling, layout, interactivity, introspection
- **Weaknesses:** limited graphical capabilities, performance

### Canvas

`Canvas` provides better performance than DOM-driven `Svg` and `Html` elements and has many of the same graphical capabilities as `Svg`.

While LayerChart enables pointer-level events within Canvas layers to enable hover, click, etc via an invisible hit canvas, it can require additional setup to have similar features as Svg (ex. hover styling).

LayerChart also support CSS classes and styling for the `Canvas` layer.

- **Stengths:** performance, graphical capabilities
- **Weaknesses:** styling, interactivity, introspection, text

### WebGL

WebGL layers are drawn by the separate `@layerchart/webgl` package, whose `WebGL` layer and marks are rendered on the GPU. With a `perspective` or `orthographic` chart `view` they're true 3D (lit, shadowed, and orbited); without one they're flat, for charts with far more marks than `Svg` or `Canvas` handle well. See [WebGL](/docs/guides/webgl).

Its marks share their core namesakes' props, and its `Layer` adds `type="webgl"`, so a chart imported from `@layerchart/webgl` moves between all four layers (see [Switching layers](/docs/guides/webgl#switching-layers)). Compound marks (`Pie`, `Labels`, `Calendar`, `BoxPlot`, ...) are LayerChart's own, drawn with its WebGL marks. Examples on these pages draw with WebGL from the layer toggle; the few that don't use something WebGL doesn't draw yet (`Threshold`, `RadialGradient`, `MotionPath`).

> An `Image` (or a WebGL `Points`' `image`) in a `WebGL` layer is drawn from a texture, which a browser only makes from an image another site serves with [CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS) headers (`Access-Control-Allow-Origin`). Images from a server that doesn't send them draw in `Svg`, `Canvas`, and `Html` layers, but not in `WebGL`: serve them from your own site, or through a proxy that adds the headers.

> Most browsers limit the number of concurrent WebGL contexts by page/domain (references: [Chromium](https://issues.chromium.org/issues/40543269), [Rive](https://rive.app/docs/runtimes/web/canvas-vs-webgl)) and is why some libraries such as [μPlot](https://github.com/leeoniya/uPlot) do not leverage it. A `WebGL` layer gives up its context when it's scrolled well off screen, so a page can have more of them than the limit, just not all on screen at once.

- **Stengths:** performance (hundreds of thousands of marks), true 3D, lighting and shadows
- **Weaknesses:**
  - nothing rendered on the server (SSR); the layer draws once it's hydrated
  - not accessible to screen readers, and text can't be selected
  - increased bundle size
  - concurrency limits
  - text (labels are drawn as HTML over the layer)
  - styling (no CSS on marks), interactivity, introspection

## Comparison

### Graphics

<FeatureTable data={graphics} />

### Styles

<FeatureTable data={styles} />

### Text

<FeatureTable data={text} />

### Gradient

<FeatureTable data={gradient} />

### Other

<FeatureTable data={other} />
