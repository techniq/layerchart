---
'layerchart': patch
---

fix(Chart): Stop zooming in at `domainExtent`'s `minRange` (or a scale returned by `constrain`), rather than shifting the view past it
