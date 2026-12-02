---
title: Data
order: 6
---

LayerChart supports passing data at multiple levels, giving you flexibility from simple single-series charts to complex multi-series visualizations.

## Data patterns

**Chart data** — Single mark or shared data across marks. [details →](#chart-data)

```svelte
<Chart data={salesData} x="date" y="revenue">
	<Spline />
</Chart>
```

**Chart data + per-mark accessors** — Same data, different values per mark. [details →](#multiple-marks)

```svelte
<Chart data={fruitData} x="date">
	<Spline y="apples" />
	<Spline y="oranges" />
</Chart>
```

**Per-mark data** — Individual marks need different data than the chart. [details →](#per-mark-data)

```svelte
<Chart x="date" y="value">
	<Spline data={actualData} />
	<Spline data={forecastData} />
</Chart>
```

**Long format (grouped by a channel)** — One row per observation, with the category in a column. [details →](#long-format)

```svelte
<Chart data={longData} x="year" y="value" c="fruit">
	<Spline />
</Chart>
```

**Series (unified data)** — Multiple series from the same data array (wide format) with legend/tooltip. [details →](#unified-data-with-per-series-values)

```svelte
<Chart
	data={fruitData}
	x="date"
	series={[
		{ key: 'apples', label: 'Apples' },
		{ key: 'oranges', label: 'Oranges' }
	]}
>
	<Spline />
	<Legend />
</Chart>
```

**Series (per-series data)** — Each series has its own data array (long format / different lengths). [details →](#per-series-data)

```svelte
<Chart
	x="date"
	y="value"
	series={[
		{ key: 'actual', data: actualData },
		{ key: 'forecast', data: forecastData }
	]}
>
	<Spline />
	<Legend />
</Chart>
```

## Accessors

### Chart-level (x, y)

The `x` and `y` props on `<Chart>` define how values are extracted from your data for scale and domain calculation.

| Type     | Example              | Description                             |
| -------- | -------------------- | --------------------------------------- |
| String   | `x="date"`           | Property name lookup                    |
| Path     | `y="stats.max"`      | Nested property (dot or `[0]` notation) |
| Function | `x={(d) => d.date}`  | Custom accessor function                |
| Array    | `y={['min', 'max']}` | Multiple properties (domain covers all) |

A key spelled with a period, like `{ "stats.max": 5 }`, is read as that key first, and only followed as a path when the row has no such key.

When omitted, the chart infers accessors from the marks that register inside it.

An array is also how you express an **interval** — `y={['start', 'end']}` is a pair of positions rather than a magnitude, so there's nothing to accumulate and `seriesLayout="auto"` leaves it as drawn. A duration bar or a waterfall stays where you put it.

### Faceting and sub-bands

Two more channels partition rather than position: `fx` / `fy` repeat the whole chart per distinct value (see the [Facets guide](/docs/guides/facets)), and `x1` / `y1` divide a band into sub-bands. Both take the same string or function accessors as `x` / `y`.

### Non-flat data

`data` doesn't have to be a flat array — it can be a hierarchy, a Sankey graph, or an array of series from `d3-shape`'s `stack()`. The scales need something flat to read, so pass one via `flatData`:

```svelte
<Chart data={stackData} flatData={flatten(stackData)} x={(d) => d.data.date} y={[0, 1]}>
```

### Mark-level position props (DataProp)

Position props on primitive marks (`cx`, `cy`, `r` on Circle; `x`, `y`, `width`, `height` on Rect; etc.) accept a `DataProp`:

| Type     | Example                   | Behavior                                                            |
| -------- | ------------------------- | ------------------------------------------------------------------- |
| Number   | `cx={100}`                | Direct pixel value — single mark at a fixed position                |
| String   | `cx="longitude"`          | Property name → resolved via scale — renders one mark per data item |
| Function | `cx={(d) => d.longitude}` | Accessor → resolved via scale — renders one mark per data item      |

When any position prop is a string or function the mark enters **data mode** and renders once per data item using the mark's `data` prop (or the chart's `data` if not set). A plain number keeps the mark in **pixel mode** — a single fixed-position element.

```svelte
<!-- Pixel mode: one circle at fixed position -->
<Circle cx={200} cy={150} r={10} />

<!-- Data mode: one circle per data item, positions resolved via xScale / yScale -->
<Circle cx="date" cy="value" r={5} />
```

## Chart data

The simplest approach — pass `data`, `x`, and `y` directly to Chart.

### Single mark

:example{ component="Chart" name="data-chart-single" showCode }

### Multiple marks

Each mark specifies its own `y` accessor. The chart automatically aggregates accessors from registered marks for domain calculation — no need to pass `y={['apples', 'oranges']}` on Chart.

:example{ component="Chart" name="data-chart-multi" showCode }

Tooltip and legend also work automatically based on the registered marks. See the [Series guide](/docs/guides/series) for more control over colors, labels, stacking, and legend behavior.

## Per-mark data

Marks can provide their own `data` prop, which is included in the chart's domain calculation automatically.

:example{ component="Chart" name="data-mark-data" showCode }

Data resolves in this order: mark `data` prop → series data → chart `data`.

### Primitive marks

Primitive marks like `Circle`, `Rect`, and `Ellipse` can own their data directly. No chart-level `x`, `y`, or `data` is required when the marks define their own via `data` + DataProp accessors.

:example{ component="Chart" name="data-primitive-data" showCode }

Each mark's data and accessors are registered with the chart for domain and scale calculation, so axes and tooltips work without any extra configuration.

## Data-driven styling

In data mode, style props (`fill`, `stroke`, `fillOpacity`, `strokeWidth`, `opacity`, `class`) accept a function that is called per data item, letting you vary appearance based on data values.

```svelte
<Circle
	cx="date"
	cy="value"
	r={6}
	fill={(d) => (d.value > 50 ? 'var(--color-danger)' : 'var(--color-primary)')}
	opacity={(d) => (d.active ? 1 : 0.3)}
/>
```

Color props (`fill`, `stroke`) can also reference a data property that is mapped through the chart's `cScale`:

```svelte
<Chart {data} x="date" y="value" c="category" cRange={['red', 'blue', 'green']}>
	<!-- fill resolves "category" through cScale automatically -->
	<Circle cx="date" cy="value" r={5} fill="category" />
</Chart>
```

## Long format

Long ("tidy") data carries the category in a column rather than a column per category — one row per observation:

```js
const data = [
	{ year: 2019, fruit: 'apples', value: 3840 },
	{ year: 2019, fruit: 'bananas', value: 1920 },
	{ year: 2018, fruit: 'apples', value: 1600 }
	// …
];
```

Naming that column as the `c` channel is enough to draw it. There's no `series` to declare, and nothing to pivot into a column per fruit first:

```svelte
<LineChart {data} x="year" y="value" c="fruit" legend />
```

:example{ component="LineChart" name="long-data" }

### How the split is resolved

`Spline` and `Area` group their rows into one path per distinct value, resolving what to group by in this order — the first that's set wins:

| Source            | Example                     | Notes                                       |
| ----------------- | --------------------------- | ------------------------------------------- |
| The mark's `g`    | `<Spline g="id" />`         | Most specific                               |
| The chart's `g`   | `<Chart g="id">`            | Applies to every mark inside                |
| `stroke` / `fill` | `<Spline stroke="fruit" />` | Names a data property, colored via `cScale` |
| The chart's `c`   | `<Chart c="fruit">`         | Only when it names a column (see below)     |

`c` only splits when it **names a column**. `c="fruit"` says that column holds the category; a computed accessor like `c={(d) => (d.value < 0 ? 'under' : 'over')}` is a color per row, and grouping on it would cut one series into a path per color, joining points that aren't next to each other. A continuous `c` (`c="value"` with a sequential scale) is a color ramp for the same reason — measurements aren't category names. Neither does a mark handed its own rows via `data` split — whoever grouped them already decided.

Use `g` when the split and the color aren't the same thing. Here each line is one flower, colored by its species:

```svelte
<Chart {data} g="id" c="group">
```

### Legend

With no `series` to name, the legend's items are the `c` categories. Hovering one fades the rest, and clicking one filters to it — the chart's domains recalculate from what's left, and the hidden categories keep their color:

:example{ component="BarChart" name="group-long-data" }

### Overlap, group, and stack

`seriesLayout` behaves differently for long data, because the rows — not the series — carry the categories:

| Layout    | Long data                                                                                 |
| --------- | ----------------------------------------------------------------------------------------- |
| `auto`    | Default for `BarChart` / `AreaChart`. Stacks by `c`, since `c` names layers to stack      |
| `overlap` | Each mark drawn from the axis, compared against the others rather than summed             |
| `group`   | Pair with `x1` (or `y1`) to divide each band — `x1` names the sub-band, `group` splits it |
| `stack`   | `c` names the layers, bottom-first in `cDomain` order                                     |

Bars need both `x1` and `seriesLayout="group"`: `x1` names the sub-band, and the group layout is what gives that sub-band a scale to sit on. With `x1` alone the bars share the full band and overlap.

```svelte
<BarChart {data} x="year" x1="fruit" y="value" seriesLayout="group" c="fruit" legend />
```

Stacking needs neither — the same `c` that colors the bars is what stacks them, and `auto` reaches for it without being asked:

```svelte
<BarChart {data} x="year" y="value" c="fruit" legend />
```

:example{ component="BarChart" name="stack-long-data" }

`stackExpand` and `stackDiverging` work the same way, and the [Series guide](/docs/guides/series#layouts) covers stacking the wide format.

### Two dimensions at once

Charts often carry a second grouping on top of the stack — here fruit stacked within a basket, per year. There are two independent choices: **how the data is shaped**, and **where the second group goes**.

|                            | Wide rows + `series`          | Long rows + `c`                  |
| -------------------------- | ----------------------------- | -------------------------------- |
| **Sub-band** (`x1` / `y1`) | `BarChart/group-stack-series` | `BarChart/group-stack-long-data` |
| **Panel** (`fx` / `fy`)    | `Chart/facet-annotation`      | `BarChart/facet-stack-long-data` |

**Shape.** Long rows go straight in — `c` names the layers and nothing is reshaped. `series` needs a column per layer, so long rows have to be pivoted first:

```js
const data = flatGroup(
	longData,
	(d) => d.year,
	(d) => d.basket
).map(([year, basket, rows]) => ({
	year,
	basket,
	...Object.fromEntries(rows.map((d) => [d.fruit, d.value]))
}));
```

That's worth doing when you want per-series control the rows can't express — a label, a color, an explicit order, per-series `props`, or a series with [its own data](#per-series-data). Reach for `c` otherwise.

**Placement.** A sub-band keeps everything in one plot: the baskets sit side by side under a shared axis, which is what you want when the comparison between them is the point.

:example{ component="BarChart" name="group-stack-long-data" }

A facet gives each group its own panel and axes, sharing the scales so the panels stay comparable. Pair it with the [`facet` tooltip mode](/docs/guides/tooltip#modes) to read the same way as the sub-banded version — the panel becomes the hit area, so hovering a year shows that whole year rather than the one basket under the pointer. It costs horizontal room per panel, so it suits more groups than fit in a band, and it gives you somewhere to put per-panel content — `Chart/facet-annotation` writes a note into one panel. Notice these are the same rows and the same nesting as above:

:example{ component="BarChart" name="facet-stack-long-data" }

## Series

For multi-series charts with full tooltip, legend, and stacking support, use the `series` prop. See the [Series guide](/docs/guides/series) for complete documentation.

### Unified data with per-series values

A single data array with per-series values as separate properties (wide format):

:example{ component="Chart" name="data-series-chart-data" showCode }

### Per-series data

Each series has its own data array:

:example{ component="Chart" name="data-series-separate-data" showCode }

## Performance

Passing data and accessors as Chart-level props (`data`, `x`, `y`, `series`) is the most efficient approach — all info is available immediately and domains, scales, and axes compute in a single render pass.

Per-mark accessors (`<Spline y="apples" />`) and per-mark data (`<Spline data={...} />`) use mark registration, which runs after the initial render. This means the chart renders twice: once with incomplete domain info, then again after marks register. The visual difference is negligible, but for performance-critical charts with many marks or large datasets, prefer Chart-level props.
