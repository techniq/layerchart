---
'layerchart': patch
'@layerchart/webgl': patch
---

fix(GeoTile): Carry tiles on across 180° on a map centered elsewhere (ex. `geoMercator().rotate([180, 0])`, on the Pacific), rather than ending there
