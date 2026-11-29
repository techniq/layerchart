---
'layerchart': minor
---

feat(Chart): Add `paddingState` to the chart context, so a custom axis (or any mark drawing outside the plot) can `reserve()` room in `padding="auto"` and `release()` it, and read which sides are `'auto'` from `autoSides` (`autoPaddingSides` is deprecated in its favor)
