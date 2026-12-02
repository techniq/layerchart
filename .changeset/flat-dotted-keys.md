---
'layerchart': patch
---

fix: Read data keys containing a period (e.g. `y="temp.max"`) as a flat key before falling back to a nested path (#1040)
