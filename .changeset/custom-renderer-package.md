---
'@layerchart/custom-renderer': minor
---

feat: New `@layerchart/custom-renderer` package to render LayerChart outside the DOM with Svelte custom renderers. Includes a node tree renderer, SVG serialization with LayerChart's presentation defaults, a Node loader (`@layerchart/custom-renderer/register`) that compiles `.svelte` files for the custom renderer, and a preprocessor that strips DOM-only directives (transitions, element bindings, `on:`)
