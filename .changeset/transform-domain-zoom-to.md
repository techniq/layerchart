---
'layerchart': patch
---

fix(Chart): `transform.zoomTo()` and `initial`'s `fit()` center what's drawn at a point with a `domain` transform, rather than measuring `y` from the bottom and ignoring the current zoom
