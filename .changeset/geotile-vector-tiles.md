---
'layerchart': minor
---

feat(GeoTile): Draw vector tiles with `format="mvt"` (Mapbox Vector Tiles, or a decode function for other formats), with a default look or styled per source layer with the new `GeoTileLayer` (`layer`, `filter`, `fill`, `stroke`, `strokeDasharray`, `class`, and `tooltip` / `onclick` with the feature under the pointer), on Svg and Canvas layers, loaded only by charts using them
