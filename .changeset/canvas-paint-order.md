---
'layerchart': patch
---

fix(Canvas): Paints marks mounted after their siblings (ex. inside an `{#if}`) where they're declared (like `Svg`), rather than on top
