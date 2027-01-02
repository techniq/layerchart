---
'@layerchart/webgl': patch
---

fix(GeoRaster): Follow the map's edge smoothly on flat maps, instead of in steps, with no gap at 180° and nothing past the projection's `clipAngle`
