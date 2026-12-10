---
'layerchart': patch
---

fix(Chart): Render under Svelte custom renderers. Measure the container with an attachment instead of `bind:clientWidth`/`bind:clientHeight` (refused by custom renderers), and tell server rendering apart from client code without a `window` (ex. a custom renderer in Node, or a Web Worker) so charts build and motion stays live there
