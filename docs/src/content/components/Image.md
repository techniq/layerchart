---
description: Primitive component which renders an image within a chart, supporting data-driven positioning, circular clipping, and rotation.
category: primitives
layers: [svg, canvas, html]
related: [Circle, Rect]
---

## Usage

:::note
In a `WebGL` layer, images are drawn from textures, which a browser only makes from another site's images when that site sends [CORS](https://developer.mozilla.org/en-US/docs/Web/HTML/How_to/CORS_enabled_image) headers. Images from a server that doesn't send them still draw in `Svg`, `Canvas`, and `Html` layers. In `WebGL`, serve them from your own site, or through a proxy that adds the headers. `crossOrigin` defaults to `'anonymous'` there.
:::

### Country flags

Scatter plot of countries using flag images, with circular clipping via the `r` prop and a function accessor for `href`.

:example{ name="country-flags" showCode }

### US Presidents

President portraits plotted by inauguration date and historical rating, clipped to circles using the `r` prop with `preserveAspectRatio="xMidYMid slice"` for crop-fill.

:example{ name="us-presidents" showCode }

### Planets

Solar system planets on a log scale, with image size driven by planet diameter using function accessors for `width`, `height`, and `r`. Its images' server sends no CORS headers, so they don't draw in a `WebGL` layer.

:example{ name="planets" showCode }

### Sports logos

NFL team logos plotted by wins vs points scored, using rectangular images with fixed pixel dimensions.

:example{ name="sports-logos" showCode }

### Pixel mode

Pass numeric pixel values for `x`, `y`, `width`, and `height` to position and size a single image directly. Images are centered on `(x, y)`.

:example{ name="pixel-mode" showCode }
