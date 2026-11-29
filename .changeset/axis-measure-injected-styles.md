---
'layerchart': patch
---

fix(Axis): Measure labels again once styles injected on mount land (ex. Vite's dev server pre-bundling layerchart), so `padding="auto"` and `tickOcclusion` no longer fit them at the browser's default font size until a resize
