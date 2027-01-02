---
'layerchart': patch
---

fix: Calls on `context.transform` before transform support has loaded are held in `projection` mode too, `jumpTo()` and `resetRotation()` no longer throw, and an `$effect` making them no longer runs again without end
