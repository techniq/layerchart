# @layerchart/webgl

## 2.17.2

### Patch Changes

- fix: Stop rendering component options (`data`, `x`, `padding`, `textAnchor`, ...) as attributes on the elements they draw ([#1048](https://github.com/techniq/layerchart/pull/1048))

- Updated dependencies [[`4d20c94`](https://github.com/techniq/layerchart/commit/4d20c94ddc6fdc1596fdcd7e4e299bc5fd49f49b), [`fe08610`](https://github.com/techniq/layerchart/commit/fe086103340cb3de59e6592be7db7cbbb29eb245)]:
  - layerchart@2.17.2

## 2.17.1

### Patch Changes

- Updated dependencies [[`707783b`](https://github.com/techniq/layerchart/commit/707783b11b5a128f59a7f89a5e029680b359b7dd), [`d33a33a`](https://github.com/techniq/layerchart/commit/d33a33ae27dbbbacaa0dd44c1e5e1c09545cce26), [`bd7486a`](https://github.com/techniq/layerchart/commit/bd7486ad3817de711853cb05f9b86abd5b222f63)]:
  - layerchart@2.17.1

## 2.17.0

### Minor Changes

- feat: Add `Bracket` layout component (and `bracket()`) for tournament brackets, with columns by round, byes and `ltr` / `rtl` / `mirrored` directions ([#1058](https://github.com/techniq/layerchart/pull/1058))

- feat(Layer): Support `ignoreTransform="x"` / `"y"` to pin a layer along one axis while following the `canvas` pan and zoom along the other, with `Text` keeping its size ([#1058](https://github.com/techniq/layerchart/pull/1058))

- feat(Link): Add `nodeWidth` / `nodeHeight` to run a link between the facing edges of its `source` and `target` nodes rather than their middles ([#1058](https://github.com/techniq/layerchart/pull/1058))

- feat(Link): Accept a property name for `x` / `y` (ex. `x="x" y="y"`) as well as a function ([#1058](https://github.com/techniq/layerchart/pull/1058))

### Patch Changes

- fix(ArcLabel): Lay callouts out for a `perspective` / `orthographic` view as for `isometric`, hanging below the pie on slices facing the viewer and on the side they're on screen ([#1049](https://github.com/techniq/layerchart/pull/1049))

- fix(Link): Place links as the core `Link` does: one link in pixels when its ends are numbers (`data` aside), and the chart `c` color only for rows placed by `x1` / `y1` ([#1049](https://github.com/techniq/layerchart/pull/1049))

- fix(Raster): Give the chart its grid's bounds, so axes beside a `Raster` of `data` / `width` / `height` show their ticks ([#1049](https://github.com/techniq/layerchart/pull/1049))

- fix(Text): Grow `viewport` labels with the chart's `canvas` zoom as `Svg` / `Canvas` text does, and through a `perspective` camera with how near they are ([#1049](https://github.com/techniq/layerchart/pull/1049))

- Updated dependencies [[`1f4487a`](https://github.com/techniq/layerchart/commit/1f4487aeee3f5f7f8ee66730f272faa7ba019f03), [`6c36292`](https://github.com/techniq/layerchart/commit/6c36292a5a181a4859459dd82593303a64175b80), [`1f4487a`](https://github.com/techniq/layerchart/commit/1f4487aeee3f5f7f8ee66730f272faa7ba019f03), [`1f4487a`](https://github.com/techniq/layerchart/commit/1f4487aeee3f5f7f8ee66730f272faa7ba019f03), [`a054503`](https://github.com/techniq/layerchart/commit/a054503491ae57e105884029787ddb2cbe92f60b), [`1f4487a`](https://github.com/techniq/layerchart/commit/1f4487aeee3f5f7f8ee66730f272faa7ba019f03), [`a054503`](https://github.com/techniq/layerchart/commit/a054503491ae57e105884029787ddb2cbe92f60b), [`a054503`](https://github.com/techniq/layerchart/commit/a054503491ae57e105884029787ddb2cbe92f60b), [`1f4487a`](https://github.com/techniq/layerchart/commit/1f4487aeee3f5f7f8ee66730f272faa7ba019f03), [`1f4487a`](https://github.com/techniq/layerchart/commit/1f4487aeee3f5f7f8ee66730f272faa7ba019f03), [`1f4487a`](https://github.com/techniq/layerchart/commit/1f4487aeee3f5f7f8ee66730f272faa7ba019f03), [`1f4487a`](https://github.com/techniq/layerchart/commit/1f4487aeee3f5f7f8ee66730f272faa7ba019f03), [`1f4487a`](https://github.com/techniq/layerchart/commit/1f4487aeee3f5f7f8ee66730f272faa7ba019f03), [`1f4487a`](https://github.com/techniq/layerchart/commit/1f4487aeee3f5f7f8ee66730f272faa7ba019f03), [`1f4487a`](https://github.com/techniq/layerchart/commit/1f4487aeee3f5f7f8ee66730f272faa7ba019f03), [`1f4487a`](https://github.com/techniq/layerchart/commit/1f4487aeee3f5f7f8ee66730f272faa7ba019f03)]:
  - layerchart@2.17.0

## 2.16.0

### Patch Changes

- Updated dependencies [[`1a6301f`](https://github.com/techniq/layerchart/commit/1a6301fda056c785145be145afc7f7580546e9ce), [`86dad44`](https://github.com/techniq/layerchart/commit/86dad44f2e3d311f1ae8ec361435bb48bf5c32be)]:
  - layerchart@2.16.0

## 2.15.0

### Minor Changes

- feat: Support nearly all of LayerChart's components, including the simplified charts (`BarChart`, `LineChart`, ...), facets, radial charts, clip paths, gradients, patterns, and `Blur` ([#1036](https://github.com/techniq/layerchart/pull/1036))

- feat: Marks take core's props, including `motion`, `draw`, markers, dashes, classes, series `props`, and pointer events ([#1036](https://github.com/techniq/layerchart/pull/1036))

- feat: Layer-agnostic marks and `Layer` (`type="webgl"`), drawing core's versions in `Svg`, `Canvas`, and `Html` layers so one chart can switch between all four; import WebGL-only marks from `@layerchart/webgl/webgl` ([#1036](https://github.com/techniq/layerchart/pull/1036))

- feat: Re-export all of `layerchart`, so a chart needs only `@layerchart/webgl` ([#1036](https://github.com/techniq/layerchart/pull/1036))

### Patch Changes

- fix: Marks look as they do in a `Canvas` layer, including default colors, class styles, axes, text, isometric charts, and geo fills ([#1036](https://github.com/techniq/layerchart/pull/1036))

- perf(Text): Reuse label paintings, so charts with many labels drag faster ([#1036](https://github.com/techniq/layerchart/pull/1036))

- Updated dependencies [[`e87111f`](https://github.com/techniq/layerchart/commit/e87111fb6edc82ae6ac3f2f2d9f360a7102b09be), [`e87111f`](https://github.com/techniq/layerchart/commit/e87111fb6edc82ae6ac3f2f2d9f360a7102b09be), [`e87111f`](https://github.com/techniq/layerchart/commit/e87111fb6edc82ae6ac3f2f2d9f360a7102b09be), [`e87111f`](https://github.com/techniq/layerchart/commit/e87111fb6edc82ae6ac3f2f2d9f360a7102b09be), [`e87111f`](https://github.com/techniq/layerchart/commit/e87111fb6edc82ae6ac3f2f2d9f360a7102b09be)]:
  - layerchart@2.15.0

## 2.14.0

### Patch Changes

- Updated dependencies [[`d2174cd`](https://github.com/techniq/layerchart/commit/d2174cd10ae2095ac4b0988fae55a980a34c6c30), [`d2174cd`](https://github.com/techniq/layerchart/commit/d2174cd10ae2095ac4b0988fae55a980a34c6c30), [`e595cf2`](https://github.com/techniq/layerchart/commit/e595cf27a97c25d21eac7ac7bc36f24ac2556b39), [`d2174cd`](https://github.com/techniq/layerchart/commit/d2174cd10ae2095ac4b0988fae55a980a34c6c30), [`e595cf2`](https://github.com/techniq/layerchart/commit/e595cf27a97c25d21eac7ac7bc36f24ac2556b39)]:
  - layerchart@2.14.0

## 2.13.0

### Patch Changes

- fix(GeoTile): Raise detailed tiles from elevation two zooms up, so turning a 3D view doesn't keep reloading it ([#1024](https://github.com/techniq/layerchart/pull/1024))

- fix(GeoTile): Keep coarser tiles from showing through sharper ones in low ground (ex. a canyon) while tiles load ([#1024](https://github.com/techniq/layerchart/pull/1024))

- fix(GeoTile): Stop zooming out from leaving holes while tiles load ([#1024](https://github.com/techniq/layerchart/pull/1024))

- fix(WebGL): Pan a perspective view by dragging the ground under the pointer, rather than by a fixed amount that lags behind farther terrain ([#1024](https://github.com/techniq/layerchart/pull/1024))

- fix(WebGL): Turn a zoomed-in perspective view about where it last zoomed towards, rather than about a point that drifts off beside the camera ([#1024](https://github.com/techniq/layerchart/pull/1024))

- fix(WebGL): Zoom a perspective view towards what's under the pointer, rather than towards a fixed point that can be inside the terrain ([#1024](https://github.com/techniq/layerchart/pull/1024))

- Updated dependencies [[`396a23d`](https://github.com/techniq/layerchart/commit/396a23dbd9d8b071b4ef9f897b23aa5778fa021d), [`3597609`](https://github.com/techniq/layerchart/commit/359760946f9ac06e3a820c31925436aa6c1c85e6), [`396a23d`](https://github.com/techniq/layerchart/commit/396a23dbd9d8b071b4ef9f897b23aa5778fa021d), [`396a23d`](https://github.com/techniq/layerchart/commit/396a23dbd9d8b071b4ef9f897b23aa5778fa021d), [`396a23d`](https://github.com/techniq/layerchart/commit/396a23dbd9d8b071b4ef9f897b23aa5778fa021d), [`396a23d`](https://github.com/techniq/layerchart/commit/396a23dbd9d8b071b4ef9f897b23aa5778fa021d), [`396a23d`](https://github.com/techniq/layerchart/commit/396a23dbd9d8b071b4ef9f897b23aa5778fa021d), [`396a23d`](https://github.com/techniq/layerchart/commit/396a23dbd9d8b071b4ef9f897b23aa5778fa021d)]:
  - layerchart@2.13.0

## 2.12.0

### Patch Changes

- Updated dependencies [[`445c5d0`](https://github.com/techniq/layerchart/commit/445c5d0cdfffea4d7ee93213b0c87011c8924323), [`445c5d0`](https://github.com/techniq/layerchart/commit/445c5d0cdfffea4d7ee93213b0c87011c8924323), [`445c5d0`](https://github.com/techniq/layerchart/commit/445c5d0cdfffea4d7ee93213b0c87011c8924323), [`4c1825b`](https://github.com/techniq/layerchart/commit/4c1825be77cf1a907a8ab63d109f8e87c80e0907), [`2f09661`](https://github.com/techniq/layerchart/commit/2f0966179859d0ced7cf3d0815685959c201ce18)]:
  - layerchart@2.12.0

## 2.11.0

### Minor Changes

- feat: New `@layerchart/webgl` package, drawing data-dense 2D charts and 3D views (perspective, lights and shadows, surfaces, globes, map terrain) with WebGL ([#985](https://github.com/techniq/layerchart/pull/985))
