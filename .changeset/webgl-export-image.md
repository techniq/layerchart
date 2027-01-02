---
'layerchart': patch
'@layerchart/webgl': patch
---

fix(getChartImageBlob): Include `WebGL` layers, with their labels, rather than leaving them blank (as `downloadImage` does too)
