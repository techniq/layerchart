---
'layerchart': minor
---

feat(Labels): `occlude` works without `layout` (keeping labels at their `placement`), tries the other sides of a point before hiding its label with `layout="voronoi"`, and takes a `pointRadius` to keep labels clear of other points (ex. their markers)
