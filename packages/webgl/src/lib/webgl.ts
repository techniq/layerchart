// WebGL only, as `layerchart/svg` is SVG only: the marks here draw only inside a `<WebGL>` scene,
// so a chart doesn't bundle LayerChart's SVG, Canvas, and HTML versions of them.  The chart itself
// and the pieces that draw outside the scene come from `layerchart`.
export { Chart, Legend, Tooltip, orthographic, perspective } from 'layerchart';
export type {
  OrthographicOptions,
  OrthographicView,
  PerspectiveOptions,
  PerspectiveView,
} from 'layerchart';

// `Layer` is this sub-path's layer, as `layerchart/svg`'s is `Svg`
export { default as WebGL, default as Layer } from './components/layers/WebGL.svelte';
export type { WebGLProps, WebGLPropsWithoutHTML } from './components/layers/WebGL.svelte';
export { default as Axis } from './components/Axis/Axis.webgl.svelte';
export type { AxisProps, AxisLabelProps } from './components/Axis/Axis.svelte';
export { default as Bar } from './components/Bar/Bar.webgl.svelte';
export type { BarProps } from './components/Bar/Bar.svelte';
export { default as Circle } from './components/Circle/Circle.webgl.svelte';
export type { CircleProps } from './components/Circle/Circle.svelte';
export { default as Group } from './components/Group/Group.webgl.svelte';
export type { GroupProps } from './components/Group/Group.svelte';
export { default as Graticule } from './components/Graticule/Graticule.webgl.svelte';
export type { GraticuleProps } from './components/Graticule/Graticule.svelte';
export { default as Bars } from './components/Bars/Bars.webgl.svelte';
export { default as Bin } from './components/Bin/Bin.webgl.svelte';
export type { BinProps } from './components/Bin/Bin.svelte';
export type { BarsProps } from './components/Bars/Bars.svelte';
export { default as Grid } from './components/Grid/Grid.webgl.svelte';
export type { GridProps } from './components/Grid/Grid.svelte';
export { default as Points } from './components/Points/Points.webgl.svelte';
export type { PointsProps } from './components/Points/Points.svelte';
export { default as Spline } from './components/Spline/Spline.webgl.svelte';
export type { SplineProps } from './components/Spline/Spline.svelte';
export { default as Surface } from './components/Surface/Surface.svelte';
export type { SurfaceProps } from './components/Surface/Surface.svelte';
export { default as Raster } from './components/Raster/Raster.webgl.svelte';
export type { RasterProps } from './components/Raster/Raster.svelte';
export { default as Contour } from './components/Contour/Contour.webgl.svelte';
export type { ContourProps } from './components/Contour/Contour.svelte';
export { default as Camera } from './components/Camera/Camera.svelte';
export type { CameraProps, CameraView } from './components/Camera/Camera.svelte';
export { default as Light } from './components/Light/Light.svelte';
export type { LightProps } from './components/Light/Light.svelte';
export { default as GeoPath } from './components/GeoPath/GeoPath.webgl.svelte';
export type { GeoPathProps } from './components/GeoPath/GeoPath.svelte';
export { default as Polygon } from './components/Polygon/Polygon.webgl.svelte';
export type { PolygonProps } from './components/Polygon/Polygon.svelte';
export { default as Arc } from './components/Arc/Arc.webgl.svelte';
export type { ArcProps } from './components/Arc/Arc.svelte';
export { default as Rect } from './components/Rect/Rect.webgl.svelte';
export type { RectProps } from './components/Rect/Rect.svelte';
export { default as Text } from './components/Text/Text.webgl.svelte';
export type { TextProps } from './components/Text/Text.svelte';
export { default as Area } from './components/Area/Area.webgl.svelte';
export type { AreaProps } from './components/Area/Area.svelte';
export { default as Line } from './components/Line/Line.webgl.svelte';
export type { LineProps } from './components/Line/Line.svelte';
export { default as Path } from './components/Path/Path.webgl.svelte';
export type { PathProps } from './components/Path/Path.svelte';
export { default as Link } from './components/Link/Link.webgl.svelte';
export type { LinkProps } from './components/Link/Link.svelte';
export { default as Highlight } from './components/Highlight/Highlight.webgl.svelte';
export type {
  HighlightProps,
  HighlightPointProps,
  HighlightLineProps,
  HighlightShadowProps,
} from './components/Highlight/Highlight.svelte';
export { default as Rule } from './components/Rule/Rule.webgl.svelte';
export type { RuleProps } from './components/Rule/Rule.svelte';
export { default as Vector } from './components/Vector/Vector.webgl.svelte';
export type { VectorProps } from './components/Vector/Vector.svelte';
export { default as GeoTile } from './components/GeoTile/GeoTile.webgl.svelte';
export type { GeoTileElevation, GeoTileProps } from './components/GeoTile/GeoTile.svelte';
export { default as GeoTileLayer } from './components/GeoTileLayer/GeoTileLayer.webgl.svelte';
export type { GeoTileLayerProps } from './components/GeoTileLayer/GeoTileLayer.svelte';
export { default as GeoTileLabels } from './components/GeoTileLabels/GeoTileLabels.webgl.svelte';
export type { GeoTileLabelsProps } from './components/GeoTileLabels/GeoTileLabels.svelte';
export { default as GeoRaster } from './components/GeoRaster/GeoRaster.webgl.svelte';
export type { GeoRasterProps } from './components/GeoRaster/GeoRaster.svelte';

export { getSceneContext, SceneState } from './contexts/scene.svelte.js';
export type { Pickable, SceneLabel, SceneMarker, Side } from './contexts/scene.svelte.js';
export { globe } from './utils/globe.js';
export type { Sphere } from './utils/globe.js';
export type { ImageSource } from './utils/texture.js';
export type { GridDataProps } from './utils/grid.js';

// LayerChart's compound marks, built of the marks here
export { default as AnnotationLine } from './components/AnnotationLine/AnnotationLine.webgl.svelte';
export type { AnnotationLineProps } from './components/AnnotationLine/AnnotationLine.svelte';
export { default as AnnotationPoint } from './components/AnnotationPoint/AnnotationPoint.webgl.svelte';
export type { AnnotationPointProps } from './components/AnnotationPoint/AnnotationPoint.svelte';
export { default as BoxPlot } from './components/BoxPlot/BoxPlot.webgl.svelte';
export type { BoxPlotProps } from './components/BoxPlot/BoxPlot.svelte';
export { default as Calendar } from './components/Calendar/Calendar.webgl.svelte';
export type { CalendarProps } from './components/Calendar/Calendar.svelte';
export { default as Cell } from './components/Cell/Cell.webgl.svelte';
export type { CellProps } from './components/Cell/Cell.svelte';
export { default as Frame } from './components/Frame/Frame.webgl.svelte';
export type { FrameProps } from './components/Frame/Frame.svelte';
export { default as GeoPoint } from './components/GeoPoint/GeoPoint.webgl.svelte';
export type { GeoPointProps } from './components/GeoPoint/GeoPoint.svelte';
export { default as Hull } from './components/Hull/Hull.webgl.svelte';
export type { HullProps } from './components/Hull/Hull.svelte';
export { default as Labels } from './components/Labels/Labels.webgl.svelte';
export type { LabelsProps } from './components/Labels/Labels.svelte';
export { default as Month } from './components/Month/Month.webgl.svelte';
export type { MonthProps } from './components/Month/Month.svelte';
export { default as Pie } from './components/Pie/Pie.webgl.svelte';
export type { PieProps } from './components/Pie/Pie.svelte';

// LayerChart's marks drawn with `Path`
export { default as Violin } from './components/Violin/Violin.webgl.svelte';
export type { ViolinProps } from './components/Violin/Violin.svelte';
export { default as Trail } from './components/Trail/Trail.webgl.svelte';
export type { TrailProps } from './components/Trail/Trail.svelte';
export { default as Density } from './components/Density/Density.webgl.svelte';
export type { DensityProps } from './components/Density/Density.svelte';
export { default as Ribbon } from './components/Ribbon/Ribbon.webgl.svelte';
export type { RibbonProps } from './components/Ribbon/Ribbon.svelte';

// Effects on the marks inside
export { default as Blur } from './components/Blur/Blur.webgl.svelte';
export type { BlurProps } from './components/Blur/Blur.svelte';

// Clips for the marks inside
export { default as ClipPath } from './components/ClipPath/ClipPath.webgl.svelte';
export type { ClipPathProps } from './components/ClipPath/ClipPath.svelte';
export { default as RectClipPath } from './components/RectClipPath/RectClipPath.webgl.svelte';
export type { RectClipPathProps } from './components/RectClipPath/RectClipPath.svelte';
export { default as CircleClipPath } from './components/CircleClipPath/CircleClipPath.webgl.svelte';
export type { CircleClipPathPropsWithoutHTML } from './components/CircleClipPath/CircleClipPath.svelte';
export { default as GeoClipPath } from './components/GeoClipPath/GeoClipPath.webgl.svelte';
export type { GeoClipPathProps } from './components/GeoClipPath/GeoClipPath.svelte';
export { default as ChartClipPath } from './components/ChartClipPath/ChartClipPath.webgl.svelte';
export type { ChartClipPathProps } from './components/ChartClipPath/ChartClipPath.svelte';

// LayerChart's contexts and layouts (drawing nothing themselves), and its legends beside the scene
export { Attribution, Bounds, ChartGroup, CircleLegend, Cluster, Dodge, Point } from 'layerchart';
export { Chord, Dagre, Sankey } from 'layerchart/graph';
export { Bracket, Pack, Partition, Tree, Treemap } from 'layerchart/hierarchy';
export { GeoLegend, GeoProjection, GeoVisible } from 'layerchart/geo';
export { default as Image } from './components/Image/Image.webgl.svelte';
export type { ImageProps } from './components/Image/Image.svelte';
export { default as Ellipse } from './components/Ellipse/Ellipse.webgl.svelte';
export type { EllipseProps } from './components/Ellipse/Ellipse.svelte';
export { default as Waffle } from './components/Waffle/Waffle.webgl.svelte';
export type { WaffleProps } from './components/Waffle/Waffle.svelte';
export { default as Voronoi } from './components/Voronoi/Voronoi.webgl.svelte';
export type { VoronoiProps } from './components/Voronoi/Voronoi.svelte';
export { default as GeoBin } from './components/GeoBin/GeoBin.webgl.svelte';
export type { GeoBinProps } from './components/GeoBin/GeoBin.svelte';
export { default as GeoCircle } from './components/GeoCircle/GeoCircle.webgl.svelte';
export type { GeoCircleProps } from './components/GeoCircle/GeoCircle.svelte';
export { default as GeoSpline } from './components/GeoSpline/GeoSpline.webgl.svelte';
export type { GeoSplineProps } from './components/GeoSpline/GeoSpline.svelte';
export { default as GeoEdgeFade } from './components/GeoEdgeFade/GeoEdgeFade.webgl.svelte';
export type { GeoEdgeFadeProps } from './components/GeoEdgeFade/GeoEdgeFade.svelte';
export { default as Brush } from './components/Brush/Brush.webgl.svelte';
export type { BrushProps } from './components/Brush/Brush.svelte';
