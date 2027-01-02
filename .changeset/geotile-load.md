---
'layerchart': minor
'@layerchart/webgl': minor
---

feat(GeoTile): Load each tile's bytes yourself with `load` (ex. from a PMTiles archive), in place of fetching `url`, and `elevation` tiles' with `elevation.load` in WebGL
