---
description: Composite mark rendering a pixel-based heatmap where each pixel is colored by a scalar value. Supports grid data, scattered data with spatial interpolation, and continuous functions.
category: marks
layers: [svg, canvas, html]
related: [Contour, Density]
components:
  - { name: Raster }
  - { name: webgl/Raster, label: Raster (WebGL) }
---

::tip
To produce contours instead of a heatmap, see the [Contour](/docs/components/Contour) mark.
::

The **raster** mark renders a raster image -- an image formed by discrete pixels in a grid, not a vector graphic like other marks. The raster mark _creates_ an image from abstract data, either from a flat array of grid values, by interpolating spatial samples, or by sampling a continuous function _f_(_x_,_y_).

## Volcano elevation

A raster image of [Maungawhau (Mt. Eden)](https://en.wikipedia.org/wiki/Maungawhau_/_Mount_Eden) in Auckland, NZ, rendered from an 87×61 dense elevation grid.

:example{ name="volcano" showCode }

## With contour overlay

Layer [Contour](/docs/components/Contour) stroke lines over a Raster for the best of both worlds -- continuous color and discrete isolines.

:example{ name="with-contour-overlay" showCode }

## US water vapor

Clip a global water-vapor raster to the U.S. boundary and overlay isolines on top of the projected map.

:example{ name="us-water-vapor" showCode }

## Sampled function

When no data is provided, the raster mark evaluates a continuous function _f_(_x_,_y_) at each pixel. Here, `sin(x) * cos(y)` is colored with a diverging scale.

:example{ name="sampled" showCode }

## Mandelbrot set

The classic fractal rendered pixel-by-pixel via a `value` function. Uses `pixelSize={2}` for faster rendering at the cost of resolution.

:example{ name="mandelbrot" showCode }

## Math functions

Explore various mathematical functions mapped to color scales, demonstrating how different equations produce distinct visual patterns.

:example{ name="math-functions" showCode }

## WebGL

In a [`WebGL`](/docs/components/WebGL) layer, from [`@layerchart/webgl`](/docs/guides/webgl), it lies on the floor as an image. See the [WebGL guide](/docs/guides/webgl) to get started.

The values as an image on the floor (or `z` pixels above it), sampled as finely as the image allows rather than at a surface's vertices. It takes values the same ways as [Surface](/docs/components/Surface), and `imageRendering="pixelated"` shows each cell with hard edges.

The examples above draw with WebGL marks when the layer toggle is on WebGL; with the View setting (under the settings gear) on Isometric or Perspective, they lie on the floor in 3D.
