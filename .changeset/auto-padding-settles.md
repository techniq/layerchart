---
'layerchart': patch
---

fix: `padding="auto"` no longer throws `effect_update_depth_exceeded` in a hidden or narrow container, where the room for an axis's labels changed which labels it drew (#1062)
