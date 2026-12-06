---
'layerchart': minor
'@layerchart/webgl': minor
---

feat(GeoTile): Accept an XYZ URL template (ex. `https://tile.openstreetmap.org/{z}/{x}/{y}.png`, with `{-y}` for TMS rows) or a TileJSON URL (its `maxzoom` the default `maxZoom`) for `url`, as well as a function
