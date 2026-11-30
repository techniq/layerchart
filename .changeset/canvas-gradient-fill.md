---
'layerchart': patch
---

fix: Marks in a `Canvas` layer fill and stroke with a `LinearGradient` or `Pattern` again (ex. an `Area`'s gradient fill)
fix: `LinearGradient` in `Canvas` and `Html` layers is laid out across each shape it paints, from `x1` / `y1` to `x2` / `y2` and turned by `rotate`, as in `Svg` (`units="userSpaceOnUse"` across the chart)
fix: `Pattern`s in a `Canvas` layer with different gradient backgrounds no longer all draw the first
