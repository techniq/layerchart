---
'layerchart': patch
---

fix(Axis): Measure tick labels and titles with the `lc-text` class they're drawn with, so `padding="auto"` and `tickOcclusion` fit labels sized through `.lc-text` (ex. shadcn-svelte's chart container) (#1038)
