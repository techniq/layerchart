---
'layerchart': patch
---

fix(Chart): Hold pan and zoom set on `context.transform` before transform support loads (`canvas` and `domain` modes), rather than dropping it
