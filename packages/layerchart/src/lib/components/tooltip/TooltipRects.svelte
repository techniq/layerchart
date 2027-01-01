<!--
  @component
  Finds the data for `TooltipContext`'s `band`, `facet` and `bounds` modes, with a rect per row
-->
<script lang="ts">
  import { max, min } from 'd3-array';
  import { sortFunc } from '@layerstack/utils';
  import { clsx } from 'clsx';

  import { getChartContext } from '$lib/contexts/chart.js';
  import type { TooltipShow } from '$lib/states/tooltip.svelte.js';
  import { isScaleBand, isScaleTime } from '$lib/utils/scales.svelte.js';
  import { panelData } from '$lib/utils/tooltip.js';
  import Svg from '../layers/Svg.svelte';
  import type { TooltipContextProps, TooltipMode } from './TooltipContext.svelte';

  const ctx = getChartContext<any>();

  let {
    mode,
    debug,
    onclick,
    show,
    hide,
  }: {
    mode: TooltipMode;
    debug: boolean;
    onclick: NonNullable<TooltipContextProps['onclick']>;
    show: TooltipShow;
    hide: () => void;
  } = $props();

  // They differ only in what the rect covers, which `facetBand` decides
  const isBandMode = $derived(mode === 'band' || mode === 'facet');

  /**
   * Hit rectangles for `bounds` / `band` modes, one per row.
   *
   * Takes its rows rather than reading `flatData`, because these render inside the layer — and so
   * once per panel of a faceted chart, each covering only that panel's rows.
   */
  function rectsFor(
    rows: any[]
  ): Array<{ x: number; y: number; width: number; height: number; data: any }> {
    // A band scale inside a facet panel groups the same way `x1` / `y1` do inside a band, so the
    // panel is what the pointer resolves to — one rect over the whole panel rather than one per
    // bar.  Any of its rows names the panel; `DefaultTooltip` reads the rest back from it.
    //
    // Gated on `facetBand` rather than on faceting alone: where the panel *isn't* the band, the
    // highlight and the tooltip stay per row, and a panel-wide rect would resolve every hover in
    // the panel to its first row.
    if (ctx.facetBand && !ctx.radial) {
      if (rows.length === 0) return [];
      return [
        {
          x: min(ctx.xRange),
          y: min(ctx.yRange),
          width: max(ctx.xRange) - min(ctx.xRange),
          height: max(ctx.yRange) - min(ctx.yRange),
          data: rows[0],
        },
      ];
    }

    if (mode === 'bounds' || isBandMode) {
      return rows
        .map((d) => {
          const xValue = ctx.xGet(d);
          const yValue = ctx.yGet(d);

          const x = Array.isArray(xValue) ? xValue[0] : xValue;
          const y = Array.isArray(yValue) ? yValue[0] : yValue;

          const xOffset = isScaleBand(ctx.xScale)
            ? (ctx.xScale.padding() * ctx.xScale.step()) / 2
            : 0;
          const yOffset = isScaleBand(ctx.yScale)
            ? (ctx.yScale.padding() * ctx.yScale.step()) / 2
            : 0;

          const fullWidth = max(ctx.xRange) - min(ctx.xRange);
          const fullHeight = max(ctx.yRange) - min(ctx.yRange);

          if (isBandMode) {
            if (isScaleBand(ctx.xScale)) {
              // full band width/height regardless of value
              return {
                x: x - xOffset,
                y: isScaleBand(ctx.yScale) ? y - yOffset : min(ctx.yRange),
                width: ctx.xScale.step(),
                height: isScaleBand(ctx.yScale) ? ctx.yScale.step() : fullHeight,
                data: d,
              };
            } else if (isScaleBand(ctx.yScale)) {
              return {
                x: isScaleBand(ctx.xScale) ? x - xOffset : min(ctx.xRange),
                y: y - yOffset,
                width: isScaleBand(ctx.xScale) ? ctx.xScale.step() : fullWidth,
                height: ctx.yScale.step(),
                data: d,
              };
            } else if (ctx.xInterval) {
              // x-axis time scale with interval
              const xVal = ctx.x(d);
              const start = ctx.xInterval.floor(xVal);
              const end = ctx.xInterval.offset(start);
              const xStart = ctx.xScale(start);
              const xEnd = ctx.xScale(end);

              return {
                x: Math.min(xStart, xEnd),
                y: isScaleBand(ctx.yScale) ? y - yOffset : min(ctx.yRange),
                width: Math.abs(xEnd - xStart),
                height: isScaleBand(ctx.yScale) ? ctx.yScale.step() : fullHeight,
                data: d,
              };
            } else if (ctx.yInterval) {
              // y-axis time scale with interval
              const yVal = ctx.y(d);
              const start = ctx.yInterval.floor(yVal);
              const end = ctx.yInterval.offset(start);
              const yStart = ctx.yScale(start);
              const yEnd = ctx.yScale(end);

              return {
                x: isScaleBand(ctx.xScale) ? x - xOffset : min(ctx.xRange),
                y: Math.min(yStart, yEnd),
                width: isScaleBand(ctx.xScale) ? ctx.xScale.step() : fullWidth,
                height: Math.abs(yEnd - yStart),
                data: d,
              };
            } else if (Array.isArray(xValue)) {
              return {
                x: Math.min(xValue[0], xValue[1]) - xOffset,
                y: Array.isArray(yValue)
                  ? Math.min(yValue[0], yValue[1]) - yOffset
                  : min(ctx.yRange),
                width: Math.abs(xValue[1] - xValue[0]),
                height: Array.isArray(yValue) ? Math.abs(yValue[1] - yValue[0]) : fullHeight,
                data: d,
              };
            } else if (Array.isArray(yValue)) {
              return {
                x: min(ctx.xRange),
                y: Math.min(yValue[0], yValue[1]) - yOffset,
                width: fullWidth,
                height: Math.abs(yValue[1] - yValue[0]),
                data: d,
              };
            } else if (isScaleTime(ctx.xScale)) {
              // Find width to next data point
              const index = rows.findIndex((d2) => Number(ctx.x(d2)) === Number(ctx.x(d)));
              const isLastPoint = index + 1 === rows.length;
              const nextDataPoint = isLastPoint ? max(ctx.xDomain) : ctx.x(rows[index + 1]);

              return {
                x: x - xOffset,
                y: isScaleBand(ctx.yScale) ? y - yOffset : min(ctx.yRange),
                width: (ctx.xScale(nextDataPoint) ?? 0) - (xValue ?? 0),
                height: isScaleBand(ctx.yScale) ? ctx.yScale.step() : fullHeight,
                data: d,
              };
            } else if (isScaleTime(ctx.yScale)) {
              // Find height to next data point
              const index = rows.findIndex((d2) => Number(ctx.y(d2)) === Number(ctx.y(d)));
              const isLastPoint = index + 1 === rows.length;
              const nextDataPoint = isLastPoint ? max(ctx.yDomain) : ctx.y(rows[index + 1]);

              return {
                x: isScaleBand(ctx.xScale) ? x - xOffset : min(ctx.xRange),
                y: y - yOffset,
                width: isScaleBand(ctx.xScale) ? ctx.xScale.step() : fullWidth,
                height: (ctx.yScale(nextDataPoint) ?? 0) - (yValue ?? 0),
                data: d,
              };
            } else {
              console.warn(
                '[layerchart] TooltipContext band mode requires at least one scale to be band or time.'
              );
              return undefined;
            }
          } else if (mode === 'bounds') {
            return {
              x: isScaleBand(ctx.xScale) || Array.isArray(xValue) ? x - xOffset : min(ctx.xRange),
              // y: isScaleBand($yScale) || Array.isArray(yValue) ? y - yOffset : min($yRange),
              y: y - yOffset,

              width: Array.isArray(xValue)
                ? xValue[1] - xValue[0]
                : isScaleBand(ctx.xScale)
                  ? ctx.xScale.step()
                  : min(ctx.xRange) + x,
              height: Array.isArray(yValue)
                ? yValue[1] - yValue[0]
                : isScaleBand(ctx.yScale)
                  ? ctx.yScale.step()
                  : max(ctx.yRange) - y,
              data: d,
            };
          }
        })
        .filter((x) => x !== undefined) // make typescript happy
        .sort(sortFunc('x'));
    }
    return [];
  }
</script>

<Svg center={ctx.radial}>
  {#snippet children({ facet })}
    <g class="lc-tooltip-rects-g">
      {#each rectsFor(panelData(ctx, facet)) as rect}
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        {#if ctx.radial}
          {#await import('../Arc/Arc.svelte') then { default: Arc }}
            <Arc
              innerRadius={rect.y}
              outerRadius={rect.y + rect.height}
              startAngle={rect.x}
              endAngle={rect.x + rect.width}
              class={clsx('lc-tooltip-rect', debug && 'debug')}
              onpointerenter={(e) => show(e, rect?.data)}
              onpointermove={(e) => show(e, rect?.data)}
              onpointerleave={() => hide()}
              onpointerdown={(e) => {
                const target = e.target as Element;
                if (target?.hasPointerCapture(e.pointerId)) {
                  target.releasePointerCapture(e.pointerId);
                }
              }}
              onclick={(e) => {
                onclick(e, { data: rect?.data });
              }}
            />
          {/await}
        {:else}
          <rect
            x={rect?.x}
            y={rect?.y}
            width={rect?.width}
            height={rect?.height}
            class={clsx('lc-tooltip-rect', debug && 'debug')}
            onpointerenter={(e) => show(e, rect?.data)}
            onpointermove={(e) => show(e, rect?.data)}
            onpointerleave={() => hide()}
            onpointerdown={(e) => {
              const target = e.target as Element;
              if (target?.hasPointerCapture(e.pointerId)) {
                target.releasePointerCapture(e.pointerId);
              }
            }}
            onclick={(e) => {
              onclick(e, { data: rect?.data });
            }}
          />
        {/if}
      {/each}
    </g>
  {/snippet}
</Svg>

<style>
  @layer components {
    :where(.lc-tooltip-rect) {
      fill: transparent;

      &.debug {
        stroke: var(--color-danger);
        fill: color-mix(in oklab, var(--color-danger) 10%, transparent);
      }
    }
  }
</style>
