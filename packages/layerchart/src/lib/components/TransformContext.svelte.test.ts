import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { tick, untrack } from 'svelte';

import { isometric } from '$lib/views/isometric.js';
import TransformTestHarness from '$lib/tests/TransformTestHarness.svelte';
import { geoAlbers, geoAlbersUsa, geoCircle, geoMercator, geoOrthographic, geoPath } from 'd3-geo';

describe('TransformContext', () => {
  describe('reactive prop syncing', () => {
    it('should sync processTranslate when projection changes from flat to globe', async () => {
      let chartContext: any;

      const chartProps = $state({
        height: 300,
        geo: {
          projection: geoMercator,
          fitGeojson: { type: 'Sphere' } as unknown as GeoJSON.GeoJsonObject,
        },
        transform: {
          mode: 'projection' as const,
        },
      });

      render(TransformTestHarness, {
        chartProps,
        oncontext: (ctx: any) => {
          chartContext = ctx;
        },
      });

      await vi.waitFor(() => expect(chartContext).toBeDefined());

      // Mercator is a flat projection — processTranslate should be undefined
      expect(chartContext.transform.processTranslate).toBeUndefined();

      // Switch to orthographic (globe)
      chartProps.geo = {
        projection: geoOrthographic,
        fitGeojson: { type: 'Sphere' } as unknown as GeoJSON.GeoJsonObject,
      };
      await tick();

      // Orthographic is a globe — processTranslate should now be a function
      await vi.waitFor(() => {
        expect(chartContext.transform.processTranslate).toBeTypeOf('function');
      });
    });

    it('should sync processTranslate when projection changes from globe to flat', async () => {
      let chartContext: any;

      const chartProps = $state({
        height: 300,
        geo: {
          projection: geoOrthographic,
          fitGeojson: { type: 'Sphere' } as unknown as GeoJSON.GeoJsonObject,
        },
        transform: {
          mode: 'projection' as const,
        },
      });

      render(TransformTestHarness, {
        chartProps,
        oncontext: (ctx: any) => {
          chartContext = ctx;
        },
      });

      await vi.waitFor(() => expect(chartContext).toBeDefined());

      // Orthographic is a globe — processTranslate should be a function
      // (TransformContext is lazy-loaded, so wait for it to resolve)
      await vi.waitFor(() => {
        expect(chartContext.transform.processTranslate).toBeTypeOf('function');
      });

      // Switch to Mercator (flat)
      chartProps.geo = {
        projection: geoMercator,
        fitGeojson: { type: 'Sphere' } as unknown as GeoJSON.GeoJsonObject,
      };
      await tick();

      // Mercator is flat — processTranslate should be undefined
      await vi.waitFor(() => {
        expect(chartContext.transform.processTranslate).toBeUndefined();
      });
    });

    it('should enable scale for globe projections so scroll zoom works', async () => {
      let chartContext: any;

      render(TransformTestHarness, {
        chartProps: {
          height: 300,
          geo: {
            projection: geoOrthographic,
            fitGeojson: { type: 'Sphere' } as unknown as GeoJSON.GeoJsonObject,
          },
          transform: {
            mode: 'projection' as const,
            scrollMode: 'scale' as const,
          },
        },
        oncontext: (ctx: any) => {
          chartContext = ctx;
        },
      });

      await vi.waitFor(() => expect(chartContext).toBeDefined());

      // TransformContext is lazy-loaded, so wait for it, and for fitSize to apply
      await vi.waitFor(() => expect(chartContext.transformState).toBeTruthy());
      await vi.waitFor(() => expect(chartContext.transform.scale).toBeGreaterThan(1));
      const initialScale = chartContext.transform.scale;

      // Simulate zoom in
      chartContext.transform.setScale(initialScale * 2, { instant: true });
      await tick();

      await vi.waitFor(() => {
        expect(chartContext.transform.scale).toBeCloseTo(initialScale * 2, 0);
      });

      // Verify the projection scale also updated (transformApply.scale = true for globes)
      expect(chartContext.geo.projection?.scale()).toBeCloseTo(initialScale * 2, 0);
    });

    it('should interpret scaleExtent as relative multipliers in projection mode', async () => {
      let chartContext: any;

      render(TransformTestHarness, {
        chartProps: {
          height: 300,
          geo: {
            projection: geoMercator,
            fitGeojson: { type: 'Sphere' } as unknown as GeoJSON.GeoJsonObject,
          },
          transform: {
            mode: 'projection' as const,
            scrollMode: 'scale' as const,
            scaleExtent: [0.5, 2] as [number, number],
          },
        },
        oncontext: (ctx: any) => {
          chartContext = ctx;
        },
      });

      await vi.waitFor(() => expect(chartContext).toBeDefined());

      // TransformContext is lazy-loaded, so wait for fitSize to apply
      await vi.waitFor(() => expect(chartContext.transform.scale).toBeGreaterThan(10));
      const initialScale = chartContext.transform.scale;

      // Try to zoom way beyond 2x — should be clamped to 2x initial
      chartContext.transform.setScale(initialScale * 5, { instant: true });
      await tick();

      await vi.waitFor(() => {
        // Should be clamped to ~2x the initial scale
        expect(chartContext.transform.scale).toBeCloseTo(initialScale * 2, 0);
      });

      // Try to zoom below 0.5x — should be clamped to 0.5x initial
      chartContext.transform.setScale(initialScale * 0.1, { instant: true });
      await tick();

      await vi.waitFor(() => {
        expect(chartContext.transform.scale).toBeCloseTo(initialScale * 0.5, 0);
      });
    });

    it("should bound a globe's yaw and pitch with `rotateExtent` and `tiltExtent`", async () => {
      let chartContext: any;

      render(TransformTestHarness, {
        chartProps: {
          height: 300,
          geo: {
            projection: geoOrthographic,
            fitGeojson: { type: 'Sphere' } as unknown as GeoJSON.GeoJsonObject,
          },
          transform: {
            mode: 'projection' as const,
            rotationExtent: [
              [-90, -60],
              [90, 60],
            ] as [[number, number], [number, number]],
            tiltExtent: [-30, 30] as [number, number],
          },
        },
        oncontext: (ctx: any) => {
          chartContext = ctx;
        },
      });

      await vi.waitFor(() => expect(chartContext?.transformState).toBeTruthy());

      // The globe's translate is its yaw and pitch, in degrees
      chartContext.transform.setTranslate({ x: 200, y: 80 }, { instant: true });
      await vi.waitFor(() => expect(chartContext.transform.translate).toEqual({ x: 90, y: 30 }));
      chartContext.transform.setTranslate({ x: -200, y: -80 }, { instant: true });
      await vi.waitFor(() => expect(chartContext.transform.translate).toEqual({ x: -90, y: -30 }));
      const [yaw, pitch] = chartContext.geo.projection!.rotate();
      expect(yaw).toBeCloseTo(-90);
      expect(pitch).toBeCloseTo(-30);
    });

    it('should sync disablePointer reactively', async () => {
      let chartContext: any;

      const chartProps = $state({
        height: 300,
        transform: {
          mode: 'canvas' as const,
          disablePointer: false,
        },
      });

      render(TransformTestHarness, {
        chartProps,
        oncontext: (ctx: any) => {
          chartContext = ctx;
        },
      });

      await vi.waitFor(() => expect(chartContext).toBeDefined());

      // TransformContext is lazy-loaded, so wait for it to resolve
      await vi.waitFor(() => {
        expect(chartContext.transform.disablePointer).toBe(false);
      });

      // Enable disablePointer
      chartProps.transform = {
        mode: 'canvas' as const,
        disablePointer: true,
      };
      await tick();

      await vi.waitFor(() => {
        expect(chartContext.transform.disablePointer).toBe(true);
      });
    });
  });

  describe('pinch to zoom', () => {
    /** Render the harness and return the transform state along with pointer event helpers */
    async function setup(transform: Record<string, any>) {
      let chartContext: any;

      render(TransformTestHarness, {
        chartProps: { height: 300, transform },
        oncontext: (ctx: any) => {
          chartContext = ctx;
        },
      });

      await vi.waitFor(() => expect(chartContext).toBeDefined());

      // TransformContext is lazy-loaded, so wait for it to render
      const element = await vi.waitFor(() => {
        const el = document.querySelector<HTMLElement>('.lc-transform-context');
        expect(el).not.toBeNull();
        return el!;
      });

      const rect = element.getBoundingClientRect();
      function dispatch(type: string, pointerId: number, x: number, y: number) {
        element.dispatchEvent(
          new PointerEvent(type, {
            pointerId,
            pointerType: 'touch',
            clientX: rect.left + x,
            clientY: rect.top + y,
            bubbles: true,
            cancelable: true,
          })
        );
      }

      return {
        get context() {
          return chartContext;
        },
        get transform() {
          return chartContext.transform;
        },
        dispatch,
      };
    }

    it('should scale by the change in distance between two pointers', async () => {
      const { transform, dispatch } = await setup({ mode: 'canvas' });

      expect(transform.scale).toBe(1);

      dispatch('pointerdown', 1, 100, 100);
      dispatch('pointerdown', 2, 200, 100);
      expect(transform.pinching).toBe(true);

      // Double the distance between pointers (100 -> 200)
      dispatch('pointermove', 2, 300, 100);
      expect(transform.scale).toBe(2);

      // Halve the distance from the gesture start (100 -> 50)
      dispatch('pointermove', 2, 150, 100);
      expect(transform.scale).toBe(0.5);

      dispatch('pointerup', 2, 150, 100);
      dispatch('pointerup', 1, 100, 100);
      expect(transform.pinching).toBe(false);
      expect(transform.dragging).toBe(false);
    });

    it('should keep the pinch midpoint anchored while zooming', async () => {
      const { context, transform, dispatch } = await setup({ mode: 'canvas' });
      const { padding } = context;

      dispatch('pointerdown', 1, 100, 200);
      dispatch('pointerdown', 2, 300, 200);
      // Midpoint (200, 200), distance 200
      dispatch('pointermove', 1, 50, 200);
      dispatch('pointermove', 2, 350, 200);
      // Midpoint (200, 200), distance 300

      expect(transform.scale).toBe(1.5);
      // The point under the midpoint should remain under the midpoint after scaling
      // (chart coordinates are relative to padding)
      expect(transform.translate.x).toBeCloseTo((200 - padding.left) * (1 - 1.5), 5);
      expect(transform.translate.y).toBeCloseTo((200 - padding.top) * (1 - 1.5), 5);
    });

    it('should keep dragging from where a wheel zooms mid-drag', async () => {
      const { transform, dispatch } = await setup({ mode: 'canvas', scrollMode: 'scale' });
      const element = document.querySelector<HTMLElement>('.lc-transform-context')!;
      const rect = element.getBoundingClientRect();

      dispatch('pointerdown', 1, 100, 100);
      dispatch('pointermove', 1, 150, 100);
      expect(transform.translate.x).toBe(50);

      // A scroll mid-drag (ex. a trackpad touched while dragging), zooming in about the pointer
      element.dispatchEvent(
        new WheelEvent('wheel', {
          deltaY: -100,
          clientX: rect.left + 150,
          clientY: rect.top + 100,
          bubbles: true,
          cancelable: true,
        })
      );
      expect(transform.scale).toBeGreaterThan(1);
      const zoomed = transform.translate.x;

      // Moving on drags from the zoomed view, not from the translate before the zoom
      dispatch('pointermove', 1, 160, 100);
      expect(transform.translate.x).toBeCloseTo(zoomed + 10, 5);
      dispatch('pointerup', 1, 160, 100);
    });

    it('should pan when both pointers move together', async () => {
      const { transform, dispatch } = await setup({ mode: 'canvas' });

      dispatch('pointerdown', 1, 100, 100);
      dispatch('pointerdown', 2, 200, 100);

      dispatch('pointermove', 1, 130, 150);
      dispatch('pointermove', 2, 230, 150);

      expect(transform.scale).toBe(1);
      expect(transform.translate).toEqual({ x: 30, y: 50 });
    });

    it('should respect scaleExtent', async () => {
      const { transform, dispatch } = await setup({ mode: 'canvas', scaleExtent: [1, 2] });

      dispatch('pointerdown', 1, 100, 100);
      dispatch('pointerdown', 2, 200, 100);

      dispatch('pointermove', 2, 500, 100); // 4x
      expect(transform.scale).toBe(2);

      dispatch('pointermove', 2, 120, 100); // 0.2x
      expect(transform.scale).toBe(1);
    });

    it('should continue dragging with the remaining pointer without jumping', async () => {
      const { transform, dispatch } = await setup({ mode: 'canvas' });

      dispatch('pointerdown', 1, 100, 100);
      dispatch('pointerdown', 2, 200, 100);
      dispatch('pointermove', 2, 300, 100);

      const translateAfterPinch = { ...transform.translate };

      // Release the second pointer - the first should continue panning from its current position
      dispatch('pointerup', 2, 300, 100);
      expect(transform.pinching).toBe(false);

      dispatch('pointermove', 1, 140, 100);
      expect(transform.translate.x).toBeCloseTo(translateAfterPinch.x + 40, 5);
      expect(transform.scale).toBe(2);
    });

    it('should release cancelled pointers', async () => {
      const { transform, dispatch } = await setup({ mode: 'canvas' });

      dispatch('pointerdown', 1, 100, 100);
      dispatch('pointercancel', 1, 100, 100);
      expect(transform.moving).toBe(false);

      // Stale pointer should not be treated as part of a new gesture
      dispatch('pointerdown', 2, 100, 100);
      expect(transform.pinching).toBe(false);
    });

    it('should only use the horizontal distance in domain mode with `axis: x`', async () => {
      let chartContext: any;

      render(TransformTestHarness, {
        chartProps: {
          height: 300,
          data: [
            { date: 0, value: 1 },
            { date: 10, value: 2 },
          ],
          x: 'date',
          y: 'value',
          transform: { mode: 'domain' as const, axis: 'x' as const },
        },
        oncontext: (ctx: any) => {
          chartContext = ctx;
        },
      });

      await vi.waitFor(() => expect(chartContext).toBeDefined());
      const element = await vi.waitFor(() => {
        const el = document.querySelector<HTMLElement>('.lc-transform-context');
        expect(el).not.toBeNull();
        return el!;
      });

      const rect = element.getBoundingClientRect();
      const dispatch = (type: string, pointerId: number, x: number, y: number) =>
        element.dispatchEvent(
          new PointerEvent(type, {
            pointerId,
            pointerType: 'touch',
            clientX: rect.left + x,
            clientY: rect.top + y,
            bubbles: true,
            cancelable: true,
          })
        );

      dispatch('pointerdown', 1, 100, 100);
      dispatch('pointerdown', 2, 200, 150);

      // Doubling the horizontal distance doubles the scale, regardless of vertical movement
      dispatch('pointermove', 2, 300, 250);

      expect(chartContext.transform.scale).toBe(2);
      expect(chartContext.transform.translate.y).toBe(0);
    });

    it('should not show the tooltip while pinching', async () => {
      let chartContext: any;

      render(TransformTestHarness, {
        chartProps: {
          height: 300,
          data: [
            { date: 0, value: 1 },
            { date: 10, value: 2 },
          ],
          x: 'date',
          y: 'value',
          transform: { mode: 'domain' as const, axis: 'x' as const },
          tooltipContext: { mode: 'bisect-x' as const },
        },
        oncontext: (ctx: any) => {
          chartContext = ctx;
        },
      });

      await vi.waitFor(() => expect(chartContext).toBeDefined());
      const { transformEl, tooltipEl } = await vi.waitFor(() => {
        const transformEl = document.querySelector<HTMLElement>('.lc-transform-context');
        const tooltipEl = document.querySelector<HTMLElement>('.lc-tooltip-context');
        expect(transformEl).not.toBeNull();
        expect(tooltipEl).not.toBeNull();
        return { transformEl: transformEl!, tooltipEl: tooltipEl! };
      });

      const rect = transformEl.getBoundingClientRect();
      const dispatch = (el: HTMLElement, type: string, pointerId: number, x: number, y: number) =>
        el.dispatchEvent(
          new PointerEvent(type, {
            pointerId,
            pointerType: 'touch',
            clientX: rect.left + x,
            clientY: rect.top + y,
            bubbles: true,
            cancelable: true,
          })
        );

      // Sanity check - the tooltip shows on pointer move
      dispatch(tooltipEl, 'pointermove', 1, 100, 100);
      await vi.waitFor(() => expect(chartContext.tooltipState.data).not.toBeNull());

      // Start a pinch (events bubble from the tooltip area up to the transform context)
      dispatch(tooltipEl, 'pointerdown', 1, 100, 100);
      dispatch(tooltipEl, 'pointerdown', 2, 200, 100);
      expect(chartContext.transform.pinching).toBe(true);

      dispatch(tooltipEl, 'pointermove', 2, 300, 100);
      await vi.waitFor(() => expect(chartContext.tooltipState.data).toBeNull());
    });

    it('should not pinch when disabled', async () => {
      const { transform, dispatch } = await setup({ mode: 'canvas', pinch: false });

      dispatch('pointerdown', 1, 100, 100);
      dispatch('pointerdown', 2, 200, 100);
      dispatch('pointermove', 2, 300, 100);

      expect(transform.pinching).toBe(false);
      expect(transform.scale).toBe(1);
    });
  });

  describe('opening view', () => {
    async function setup(chartProps: Record<string, any>, onearly?: (ctx: any) => void) {
      let chartContext: any;
      render(TransformTestHarness, {
        chartProps,
        oncontext: (ctx: any) => {
          if (!chartContext) onearly?.(ctx);
          chartContext = ctx;
        },
      });
      await vi.waitFor(() => expect(chartContext?.transformState).toBeTruthy());
      return {
        get chart() {
          return chartContext;
        },
        get transform() {
          return chartContext.transform;
        },
      };
    }

    const instant = { type: 'tween', duration: 0 };

    it('should open at `initial`, fitted to the chart', async () => {
      const { transform } = await setup({
        width: 400,
        padding: 0,
        height: 300,
        transform: {
          mode: 'canvas',
          initial: ({ fit }: any) => fit({ width: 200, height: 100 }, { padding: { right: 48 } }),
        },
      });

      expect(transform.scale).toBeCloseTo(352 / 200);
      expect(transform.translate.x).toBeCloseTo(0);
      expect(transform.translate.y).toBeCloseTo((300 - 176) / 2);
    });

    it('should reset to `initial`, at the size the chart is now', async () => {
      const chartProps = $state({
        width: 400,
        padding: 0,
        height: 300,
        transform: {
          mode: 'canvas' as const,
          motion: instant,
          initial: ({ fit }: any) => fit({ width: 200, height: 100 }),
        },
      });
      const { transform } = await setup(chartProps);
      expect(transform.scale).toBeCloseTo(2);

      transform.setTranslate({ x: 30, y: 40 });
      chartProps.width = 600;
      await tick();
      // A resize leaves the reader's pan alone
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(transform.translate).toEqual({ x: 30, y: 40 });

      transform.reset();
      await vi.waitFor(() => expect(transform.scale).toBeCloseTo(3));
      expect(transform.translate.x).toBeCloseTo(0);
      expect(transform.translate.y).toBeCloseTo(0);
    });

    it('should fit again when what `initial` reads changes', async () => {
      const bounds = $state({ width: 200, height: 100 });
      const { transform } = await setup({
        width: 400,
        padding: 0,
        height: 300,
        transform: {
          mode: 'canvas',
          motion: instant,
          initial: ({ fit }: any) => fit(bounds),
        },
      });
      expect(transform.scale).toBeCloseTo(2);

      bounds.width = 400;
      await vi.waitFor(() => expect(transform.scale).toBeCloseTo(1));
    });

    it('should take up pan and zoom set before the transform loaded', async () => {
      let early: { loaded: boolean; mode: string; scale: number } | undefined;
      const { transform } = await setup(
        { width: 400, height: 300, transform: { mode: 'canvas' } },
        (ctx) => {
          ctx.transform.setScale(2);
          ctx.transform.setTranslate({ x: 10, y: 20 });
          early = {
            loaded: !!ctx.transformState,
            mode: ctx.transform.mode,
            scale: ctx.transform.scale,
          };
        }
      );

      // Set on the stand-in, which paints it meanwhile
      expect(early).toEqual({ loaded: false, mode: 'canvas', scale: 2 });
      expect(transform.scale).toBe(2);
      expect(transform.translate).toEqual({ x: 10, y: 20 });
      // Where it started is still where reset goes
      expect(transform.initialScale).toBe(1);
    });

    it('should keep pan and zoom set before it loaded over the first fit of `initial`', async () => {
      // Without a size until after the transform has loaded, so `initial` first fits then
      const chartProps = $state({
        width: 0,
        padding: 0,
        height: 300,
        transform: {
          mode: 'canvas' as const,
          motion: instant,
          initial: ({ fit }: any) => fit({ width: 200, height: 100 }),
        },
      });
      const { transform } = await setup(chartProps, (ctx) => {
        ctx.transform.setScale(3);
        ctx.transform.setTranslate({ x: 5, y: 6 });
      });
      chartProps.width = 400;
      await tick();
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(transform.scale).toBe(3);
      expect(transform.translate).toEqual({ x: 5, y: 6 });
      // Reset still fits
      transform.reset();
      await vi.waitFor(() => expect(transform.scale).toBeCloseTo(2));
    });

    it('should open at a `zoomToBrush()` from before it loaded, rather than `initial`', async () => {
      const { chart, transform } = await setup(
        {
          width: 400,
          padding: 0,
          height: 300,
          data: [{ x: 0 }, { x: 100 }],
          x: 'x',
          transform: {
            mode: 'domain',
            axis: 'x',
            motion: instant,
            initial: ({ fit }: any) => fit({ width: 400, height: 300 }),
          },
        },
        (ctx) => ctx.zoomToBrush({ x: [25, 75], y: [null, null] }, 'x')
      );

      await vi.waitFor(() => expect(transform.scale).toBeCloseTo(2));
      expect(chart.xDomain[0]).toBeCloseTo(25);
      expect(chart.xDomain[1]).toBeCloseTo(75);
    });

    it('should jump, and turn back, before the transform loaded', async () => {
      const { transform } = await setup(
        { width: 400, height: 300, transform: { mode: 'canvas' } },
        (ctx) => {
          expect(ctx.transformState).toBeFalsy();
          ctx.transform.resetRotation({ instant: true });
          ctx.transform.jumpTo({ scale: 2, translate: { x: 10, y: 20 } });
          // Painted meanwhile
          expect(ctx.transform.scale).toBe(2);
        }
      );
      expect(transform.scale).toBe(2);
      expect(transform.translate).toEqual({ x: 10, y: 20 });
    });

    it('should not follow what it holds, called in an effect before the transform loaded', async () => {
      const runs = { setScale: 0, jumpTo: 0, zoomTo: 0 };
      const calls: Record<keyof typeof runs, (transform: any) => void> = {
        setScale: (transform) => transform.setScale(2),
        jumpTo: (transform) => transform.jumpTo({ scale: 2 }),
        zoomTo: (transform) => transform.zoomTo({ x: 10, y: 10 }, { width: 20, height: 20 }),
      };
      const stops: (() => void)[] = [];
      await setup({ width: 400, height: 300, transform: { mode: 'canvas' } }, (ctx) => {
        for (const name of ['setScale', 'jumpTo', 'zoomTo'] as const) {
          stops.push(
            $effect.root(() => {
              $effect(() => {
                // (Enough to tell, short of Svelte giving up on it)
                if (++runs[name] < 20) calls[name](untrack(() => ctx.transform));
              });
            })
          );
        }
      });
      stops.forEach((stop) => stop());
      expect(runs).toEqual({ setScale: 1, jumpTo: 1, zoomTo: 1 });
    });

    it('should take up a turn from before the transform loaded', async () => {
      const chartProps = {
        width: 400,
        height: 300,
        view: isometric({ rotate: -30, tilt: 50 }),
        transform: { mode: 'canvas' as const },
      };
      const { transform } = await setup(chartProps, (ctx) =>
        ctx.transform.setRotation({ x: 10, y: 30 })
      );
      await vi.waitFor(() => expect(transform.rotation).toEqual({ x: 10, y: 30 }));

      const { transform: back } = await setup(chartProps, (ctx) => {
        ctx.transform.setRotation({ x: 10, y: 30 });
        ctx.transform.resetRotation();
      });
      await tick();
      expect(back.rotation).toEqual(back.initialRotation);
    });

    it('should zoom to a rect with padding, alignment and a cap', async () => {
      const { transform } = await setup({
        width: 400,
        padding: 0,
        height: 300,
        transform: { mode: 'canvas', motion: instant },
      });

      transform.zoomTo(
        { x: 20, y: 15 },
        { width: 40, height: 30 },
        { maxScale: 2, align: 'start', padding: 10 }
      );
      await vi.waitFor(() => expect(transform.scale).toBe(2));
      expect(transform.translate).toEqual({ x: 10, y: 10 });

      // Without a rect, the point is centred at the zoom it's at
      transform.zoomTo({ x: 100, y: 75 });
      await vi.waitFor(() => expect(transform.translate).toEqual({ x: 0, y: 0 }));
      expect(transform.scale).toBe(2);
    });
  });

  describe('zoomTo() on a map', () => {
    const box = (west: number, south: number, east: number, north: number) => ({
      type: 'MultiPoint' as const,
      coordinates: [
        [west, south],
        [east, north],
      ],
    });
    const everywhere = box(-130, 20, -60, 55);
    /** Wider than the plot, and taller */
    const wide = box(-110, 38, -90, 42);
    const tall = box(-100, 30, -98, 45);

    async function setup(
      mode: 'projection' | 'canvas',
      projection: () => any = geoMercator,
      transform = {},
      onearly?: (chart: any) => void
    ) {
      let chart: any;
      render(TransformTestHarness, {
        chartProps: {
          width: 400,
          height: 300,
          padding: 0,
          geo: {
            projection,
            // (`geoAlbersUsa` draws nothing outside of the US)
            fitGeojson: projection === geoAlbersUsa ? box(-115, 33, -85, 45) : everywhere,
          },
          transform: { mode, motion: { type: 'tween', duration: 0 }, ...transform },
        },
        oncontext: (ctx: any) => {
          if (!chart) onearly?.(ctx);
          chart = ctx;
        },
      });
      await vi.waitFor(() => expect(chart?.transformState).toBeTruthy());
      await vi.waitFor(() => expect(chart.geo.projection.scale()).toBeGreaterThan(1));
      return chart;
    }

    /** Where `geojson` is on screen: `[left, top, right, bottom]` */
    function onScreen(chart: any, geojson: any) {
      const { scale, translate } = chart.transform;
      return geoPath(chart.geo.projection)
        .bounds(geojson)
        .flatMap(([x, y]) =>
          chart.transform.mode === 'canvas'
            ? [x * scale + translate.x, y * scale + translate.y]
            : [x, y]
        );
    }
    async function expectOnScreen(chart: any, geojson: any, expected: (number | null)[]) {
      await vi.waitFor(() => {
        const at = onScreen(chart, geojson);
        expected.forEach((value, i) => value != null && expect(at[i]).toBeCloseTo(value, 1));
      });
      const [left, top, right, bottom] = onScreen(chart, geojson);
      return { x: (left + right) / 2, y: (top + bottom) / 2 };
    }

    for (const mode of ['projection', 'canvas'] as const) {
      it(`should bring GeoJSON into view in \`${mode}\` mode, from wherever it is`, async () => {
        const chart = await setup(mode);

        chart.transform.zoomTo(wide);
        expect(await expectOnScreen(chart, wide, [0, null, 400, null])).toMatchObject({
          x: expect.closeTo(200, 1),
          y: expect.closeTo(150, 1),
        });

        chart.transform.zoomTo(tall, { padding: { top: 50, right: 100 } });
        expect(await expectOnScreen(chart, tall, [null, 50, null, 300])).toMatchObject({
          x: expect.closeTo(150, 1),
        });
      });

      it(`should pan to a \`Point\` in \`${mode}\` mode, keeping the zoom`, async () => {
        const chart = await setup(mode);
        chart.transform.zoomTo(wide);
        await expectOnScreen(chart, wide, [0, null, 400, null]);

        const scale = chart.transform.scale;
        const point = { type: 'Point', coordinates: [-80, 30] };
        chart.transform.zoomTo({ type: 'Feature', geometry: point, properties: {} });
        await expectOnScreen(chart, point, [200, 150]);
        expect(chart.transform.scale).toBeCloseTo(scale);
      });

      it(`should cap the zoom from where it opens in \`${mode}\` mode`, async () => {
        const chart = await setup(mode, geoMercator, { scaleExtent: [1, 3] });
        const opened = chart.transform.scale;
        const small = box(-100, 40, -99.9, 40.1);

        chart.transform.zoomTo(small, { maxScale: 2 });
        await vi.waitFor(() => expect(chart.transform.scale / opened).toBeCloseTo(2));
        expect(await expectOnScreen(chart, small, [])).toMatchObject({
          x: expect.closeTo(200, 1),
          y: expect.closeTo(150, 1),
        });

        // As zooming does, up to the `scaleExtent`
        chart.transform.zoomTo(small);
        await vi.waitFor(() => expect(chart.transform.scale / opened).toBeCloseTo(3));
        expect(await expectOnScreen(chart, small, [])).toMatchObject({
          x: expect.closeTo(200, 1),
          y: expect.closeTo(150, 1),
        });
      });
    }

    for (const [name, projection] of [
      ['geoMercator', geoMercator],
      ['geoAlbers', geoAlbers],
    ] as const) {
      for (const radius of [0.01, 5]) {
        it(`should zoom to ${radius}° around a point, with \`${name}\``, async () => {
          const chart = await setup('projection', projection);
          const center: [number, number] = [-75, 42];
          chart.transform.zoomTo({ center, radius });
          await vi.waitFor(() => {
            const [left, top, right, bottom] = onScreen(
              chart,
              geoCircle().center(center).radius(radius).precision(1)()
            );
            // As tall as the plot (the shorter side), and in the middle of it
            expect(Math.abs(top)).toBeLessThan(1);
            expect(Math.abs(bottom - 300)).toBeLessThan(1);
            expect(Math.abs((left + right) / 2 - 200)).toBeLessThan(1);
          });
        });
      }
    }

    const place = [-80, 30];
    for (const [name, one] of [
      [
        'a collection of one point',
        {
          type: 'FeatureCollection',
          features: [
            { type: 'Feature', geometry: { type: 'Point', coordinates: place }, properties: {} },
          ],
        },
      ],
      ['a `MultiPoint` of one', { type: 'MultiPoint', coordinates: [place] }],
      ['points all in one place', { type: 'MultiPoint', coordinates: [place, place, place] }],
      ['a line without length', { type: 'LineString', coordinates: [place, place] }],
      ['two corners in one place', [place, place]],
      ['a radius of 0', { center: place, radius: 0 }],
    ] as const) {
      for (const mode of ['projection', 'canvas'] as const) {
        it(`should pan to ${name} in \`${mode}\` mode, as to a \`Point\``, async () => {
          const chart = await setup(mode);
          chart.transform.zoomTo(wide);
          await expectOnScreen(chart, wide, [0, null, 400, null]);

          const scale = chart.transform.scale;
          chart.transform.zoomTo(one);
          await expectOnScreen(chart, { type: 'Point', coordinates: place }, [200, 150]);
          expect(chart.transform.scale).toBeCloseTo(scale);
        });
      }
    }

    it('should stay put for GeoJSON without anything drawn', async () => {
      const chart = await setup('canvas', geoAlbersUsa);
      const { scale, translate } = chart.transform;
      for (const nothing of [
        { type: 'FeatureCollection', features: [] },
        { type: 'Feature', geometry: null, properties: {} },
        // (Outside of the US)
        { type: 'MultiPoint', coordinates: [[0, 51]] },
      ]) {
        chart.transform.zoomTo(nothing);
        await tick();
        expect(chart.transform.scale).toBe(scale);
        expect(chart.transform.translate).toEqual(translate);
      }
    });

    describe('before the transform loaded', () => {
      /** Slow to ease, so anything there in time was there at once */
      const slow = { motion: { type: 'tween', duration: 60_000 } };
      const early = (make: (transform: any, chart: any) => void) => (chart: any) => {
        expect(chart.transformState).toBeFalsy();
        make(chart.transform, chart);
      };

      for (const mode of ['projection', 'canvas'] as const) {
        for (const [name, target] of [
          ['GeoJSON', wide],
          [
            'corners',
            [
              [-110, 38],
              [-90, 42],
            ],
          ],
        ] as const) {
          it(`should zoom to ${name} at once in \`${mode}\` mode`, async () => {
            const chart = await setup(
              mode,
              geoMercator,
              slow,
              early((transform) => transform.zoomTo(target))
            );
            await expectOnScreen(chart, wide, [0, null, 400, null]);
          });
        }

        it(`should make calls in order in \`${mode}\` mode`, async () => {
          const point = { type: 'Point', coordinates: [-80, 30] };
          let zoomed: any = await setup(mode);
          zoomed.transform.zoomTo(wide);
          await expectOnScreen(zoomed, wide, [0, null, 400, null]);

          const chart = await setup(
            mode,
            geoMercator,
            slow,
            early((transform) => {
              transform.zoomTo(tall);
              transform.zoomTo(wide);
              transform.zoomTo(point);
            })
          );
          await expectOnScreen(chart, point, [200, 150]);
          expect(chart.transform.scale).toBeCloseTo(zoomed.transform.scale);

          const view = { scale: chart.transform.scale * 2, translate: { x: 7, y: 8 } };
          const jumped = await setup(
            mode,
            geoMercator,
            slow,
            early((transform) => {
              transform.zoomTo(wide);
              transform.setScale(view.scale);
              transform.setTranslate(view.translate);
            })
          );
          await vi.waitFor(() => expect(jumped.transform).toMatchObject(view));
        });

        it(`should forget calls once reset in \`${mode}\` mode`, async () => {
          const opened = (await setup(mode)).transform;
          const chart = await setup(
            mode,
            geoMercator,
            slow,
            early((transform) => {
              transform.setScale(9);
              transform.zoomTo(wide);
              transform.reset();
            })
          );
          await tick();
          expect(chart.transform.scale).toBeCloseTo(opened.scale);
          expect(chart.transform.translate.x).toBeCloseTo(opened.translate.x);
        });
      }

      it('should zoom to a rect where a `projection` has it drawn', async () => {
        const chart = await setup(
          'projection',
          geoMercator,
          slow,
          early((transform, chart) => {
            const [[left, top], [right, bottom]] = geoPath(chart.geo.projection).bounds(wide);
            transform.zoomTo(
              { x: (left + right) / 2, y: (top + bottom) / 2 },
              { width: right - left, height: bottom - top }
            );
          })
        );
        await expectOnScreen(chart, wide, [0, null, 400, null]);
      });

      it("should pan and zoom a `projection` in its own units, from where it's drawn", async () => {
        const opened = (await setup('projection')).transform;
        const chart = await setup(
          'projection',
          geoMercator,
          slow,
          early((transform) => {
            expect(transform.scale).toBeCloseTo(opened.scale);
            expect(transform.translate.x).toBeCloseTo(opened.translate.x);
            transform.setScale(transform.scale * 2);
          })
        );
        await vi.waitFor(() => expect(chart.geo.projection.scale()).toBeCloseTo(opened.scale * 2));
        expect(chart.transform.translate.x).toBeCloseTo(opened.translate.x);
      });

      it('should wait for the chart to have a size', async () => {
        const chartProps = $state({
          width: 0,
          height: 300,
          padding: 0,
          geo: { projection: geoMercator, fitGeojson: everywhere },
          transform: { mode: 'projection' as const, ...slow },
        });
        let chart: any;
        render(TransformTestHarness, {
          chartProps,
          oncontext: (ctx: any) => {
            if (!chart) ctx.transform.zoomTo(wide);
            chart = ctx;
          },
        });
        await vi.waitFor(() => expect(chart?.transformState).toBeTruthy());
        chartProps.width = 400;
        await expectOnScreen(chart, wide, [0, null, 400, null]);
      });
    });

    it('should zoom to what is between two corners', async () => {
      const chart = await setup('projection');
      chart.transform.zoomTo([
        [-110, 38],
        [-90, 42],
      ]);
      expect(await expectOnScreen(chart, wide, [0, null, 400, null])).toMatchObject({
        y: expect.closeTo(150, 1),
      });
    });

    it('should zoom to a rect where a `projection` has it drawn', async () => {
      const chart = await setup('projection');
      for (const target of [wide, tall]) {
        const [left, top, right, bottom] = onScreen(chart, target);
        chart.transform.zoomTo(
          { x: (left + right) / 2, y: (top + bottom) / 2 },
          { width: right - left, height: bottom - top }
        );
        await expectOnScreen(
          chart,
          target,
          target === wide ? [0, null, 400] : [null, 0, null, 300]
        );
      }
    });

    it('should leave the projection as it was while measuring', async () => {
      const chart = await setup('canvas', geoAlbersUsa);
      const before = [chart.geo.projection.scale(), chart.geo.projection.translate()];
      chart.transform.zoomTo(wide);
      expect([chart.geo.projection.scale(), chart.geo.projection.translate()]).toEqual(before);
      await expectOnScreen(chart, wide, [0, null, 400, null]);
    });

    it('should leave a globe, which turns rather than pans', async () => {
      const chart = await setup('projection', geoOrthographic);
      const { scale, translate } = chart.transform;
      chart.transform.zoomTo(wide);
      await tick();
      expect(chart.transform.scale).toBe(scale);
      expect(chart.transform.translate).toEqual(translate);
    });
  });

  describe('click after a drag', () => {
    /** Render the harness with a clickable child inside the transform context */
    async function setup(chartProps: Record<string, any>) {
      let chartContext: any;

      render(TransformTestHarness, {
        chartProps: { height: 300, ...chartProps },
        oncontext: (ctx: any) => {
          chartContext = ctx;
        },
      });

      await vi.waitFor(() => expect(chartContext).toBeDefined());

      // TransformContext is lazy-loaded, so wait for it to render
      const element = await vi.waitFor(() => {
        const el = document.querySelector<HTMLElement>('.lc-transform-context');
        expect(el).not.toBeNull();
        return el!;
      });

      // Stands in for a mark (ex. a treemap node that zooms when clicked)
      const mark = document.createElement('div');
      element.append(mark);
      const onclick = vi.fn();
      mark.addEventListener('click', onclick);

      const rect = element.getBoundingClientRect();
      function dispatch(type: string, x: number, y: number, pointerId = 1) {
        mark.dispatchEvent(
          new PointerEvent(type, {
            pointerId,
            pointerType: 'mouse',
            clientX: rect.left + x,
            clientY: rect.top + y,
            bubbles: true,
            cancelable: true,
          })
        );
      }

      /** The `click` the browser fires after `pointerup` (`detail: 0` is a keyboard click) */
      function click(x: number, y: number, detail = 1) {
        mark.dispatchEvent(
          new MouseEvent('click', {
            clientX: rect.left + x,
            clientY: rect.top + y,
            detail,
            bubbles: true,
            cancelable: true,
          })
        );
      }

      /** Press, move, and release, followed by the browser's `click` */
      function drag(from: [number, number], to: [number, number]) {
        dispatch('pointerdown', ...from);
        dispatch('pointermove', ...to);
        dispatch('pointerup', ...to);
        click(...to);
      }

      /** The `dblclick` the browser fires after a second quick press near the first */
      function dblclick(x: number, y: number) {
        mark.dispatchEvent(
          new MouseEvent('dblclick', {
            clientX: rect.left + x,
            clientY: rect.top + y,
            detail: 2,
            bubbles: true,
            cancelable: true,
          })
        );
      }

      return {
        get transform() {
          return chartContext.transform;
        },
        dispatch,
        click,
        drag,
        dblclick,
        onclick,
      };
    }

    it('should not zoom on the double click two quick drags make', async () => {
      const { transform, drag, dblclick } = await setup({ transform: { mode: 'canvas' } });

      drag([100, 100], [140, 100]);
      drag([100, 100], [140, 100]);
      dblclick(140, 100);

      expect(transform.scale).toBe(1);
      expect(transform.translate.x).toBeCloseTo(80);
    });

    it('should still zoom on a double click', async () => {
      const { transform, dblclick } = await setup({ transform: { mode: 'canvas' } });

      dblclick(100, 100);

      await vi.waitFor(() => expect(transform.scale).toBeCloseTo(2));
    });

    it("should pan an isometric map along its floor, keeping what's grabbed under the pointer", async () => {
      let ctx: any;
      render(TransformTestHarness, {
        chartProps: {
          height: 300,
          geo: {
            projection: geoMercator,
            fitGeojson: { type: 'Sphere' } as unknown as GeoJSON.GeoJsonObject,
          },
          view: isometric,
          transform: { mode: 'projection', inertia: false },
        },
        oncontext: (c: any) => (ctx = c),
      });
      const element = await vi.waitFor(() => {
        const el = document.querySelector<HTMLElement>('.lc-transform-context');
        expect(el).not.toBeNull();
        expect(ctx?.isometricMatrix).toBeTruthy();
        return el!;
      });
      const rect = element.getBoundingClientRect();
      const from = { ...ctx.transform.translate };
      for (const [type, x] of [
        ['pointerdown', 100],
        ['pointermove', 150],
        ['pointerup', 150],
      ] as const) {
        element.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 1,
            pointerType: 'mouse',
            clientX: rect.left + x,
            clientY: rect.top + 100,
            bubbles: true,
            cancelable: true,
          })
        );
      }

      // Moved across the floor by what lays 50px across the screen
      const { a, b, c, d } = ctx.isometricMatrix;
      const x = ctx.transform.translate.x - from.x;
      const y = ctx.transform.translate.y - from.y;
      expect(a * x + c * y).toBeCloseTo(50);
      expect(b * x + d * y).toBeCloseTo(0);
    });

    it('should not zoom on a double click on a link', async () => {
      const { transform } = await setup({ transform: { mode: 'canvas' } });

      // A card that's a link (ex. to the game it shows), double clicked on its text
      const element = document.querySelector<HTMLElement>('.lc-transform-context')!;
      const link = document.createElement('a');
      link.href = '#';
      const text = document.createElement('span');
      link.append(text);
      element.append(link);
      text.dispatchEvent(
        new MouseEvent('dblclick', { detail: 2, bubbles: true, cancelable: true })
      );

      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(transform.scale).toBe(1);
    });

    it('should zoom on a double click when the chart is itself inside a link', async () => {
      const { transform, dblclick } = await setup({ transform: { mode: 'canvas' } });

      const element = document.querySelector<HTMLElement>('.lc-transform-context')!;
      const link = document.createElement('a');
      link.href = '#';
      element.before(link);
      link.append(element);
      dblclick(100, 100);

      await vi.waitFor(() => expect(transform.scale).toBeCloseTo(2));
    });

    it('should not click what a pan is released over', async () => {
      const { transform, drag, onclick } = await setup({ transform: { mode: 'canvas' } });

      drag([100, 100], [150, 120]);

      expect(transform.translate).toEqual({ x: 50, y: 20 });
      expect(onclick).not.toHaveBeenCalled();
    });

    it('should not click what a rotate is released over', async () => {
      const { transform, drag, onclick } = await setup({
        view: isometric,
        transform: { mode: 'canvas', drag: 'rotate' },
      });
      await vi.waitFor(() => expect(transform.rotation).not.toBeNull());
      const before = { ...transform.rotation };

      drag([100, 100], [150, 100]);

      expect(transform.rotation.x).not.toBe(before.x);
      expect(onclick).not.toHaveBeenCalled();
    });

    it('should click when the pointer stays within `clickDistance`', async () => {
      const { drag, onclick } = await setup({ transform: { mode: 'canvas' } });

      drag([100, 100], [101, 101]);

      expect(onclick).toHaveBeenCalledOnce();
    });

    it('should click on the next press after a drag that ended without a click', async () => {
      const { dispatch, click, onclick } = await setup({ transform: { mode: 'canvas' } });

      // Released without the browser firing `click` (ex. over another element)
      dispatch('pointerdown', 100, 100);
      dispatch('pointermove', 150, 100);
      dispatch('pointerup', 150, 100);

      dispatch('pointerdown', 150, 100);
      dispatch('pointerup', 150, 100);
      click(150, 100);

      expect(onclick).toHaveBeenCalledOnce();
    });

    it('should only swallow the one click', async () => {
      const { drag, click, onclick } = await setup({ transform: { mode: 'canvas' } });

      drag([100, 100], [150, 100]);
      expect(onclick).not.toHaveBeenCalled();

      click(150, 100);
      expect(onclick).toHaveBeenCalledOnce();
    });

    it('should not swallow a keyboard click', async () => {
      const { dispatch, click, onclick } = await setup({ transform: { mode: 'canvas' } });

      dispatch('pointerdown', 100, 100);
      dispatch('pointermove', 150, 100);
      dispatch('pointerup', 150, 100);
      click(150, 100, 0);

      expect(onclick).toHaveBeenCalledOnce();
    });

    it('should not click what a pinch is released over', async () => {
      const { transform, dispatch, click, onclick } = await setup({
        transform: { mode: 'canvas' },
      });

      dispatch('pointerdown', 100, 100, 1);
      dispatch('pointerdown', 200, 100, 2);
      dispatch('pointermove', 300, 100, 2);
      dispatch('pointerup', 300, 100, 2);
      dispatch('pointerup', 100, 100, 1);
      click(100, 100);

      expect(transform.scale).toBe(2);
      expect(onclick).not.toHaveBeenCalled();
    });
  });

  describe('scroll wheel', () => {
    /** Render the harness and return the transform state along with a wheel event helper */
    async function setup(chartProps: Record<string, any>) {
      let chartContext: any;

      render(TransformTestHarness, {
        chartProps: { height: 300, ...chartProps },
        oncontext: (ctx: any) => {
          chartContext = ctx;
        },
      });

      await vi.waitFor(() => expect(chartContext).toBeDefined());

      // TransformContext is lazy-loaded, so wait for it to render
      const element = await vi.waitFor(() => {
        const el = document.querySelector<HTMLElement>('.lc-transform-context');
        expect(el).not.toBeNull();
        return el!;
      });

      const rect = element.getBoundingClientRect();

      /** Returns the event, so a test can ask whether the page would have scrolled instead */
      function wheel(init: WheelEventInit) {
        const event = new WheelEvent('wheel', {
          clientX: rect.left + 100,
          clientY: rect.top + 100,
          bubbles: true,
          cancelable: true,
          ...init,
        });
        element.dispatchEvent(event);
        return event;
      }

      return {
        get transform() {
          return chartContext.transform;
        },
        wheel,
      };
    }

    /** What scrolling up 100 pixels zooms to: 2 ^ (100 * 0.002), d3-zoom's wheel delta */
    const ZOOM_IN = Math.pow(2, 0.2);

    const domainChart = {
      data: [
        { date: 0, value: 1 },
        { date: 10, value: 2 },
      ],
      x: 'date',
      y: 'value',
    };

    it('should zoom on a vertical scroll', async () => {
      const { transform, wheel } = await setup({
        transform: { mode: 'canvas', scrollMode: 'scale' },
      });

      const event = wheel({ deltaY: -100 });

      expect(transform.scale).toBeCloseTo(ZOOM_IN, 5);
      expect(event.defaultPrevented).toBe(true);
    });

    it('should leave the page to scroll when the activation key is not held', async () => {
      const { transform, wheel } = await setup({
        transform: { mode: 'canvas', scrollMode: 'scale', scrollActivationKey: 'shift' },
      });

      const event = wheel({ deltaY: -100 });

      expect(transform.scale).toBe(1);
      expect(event.defaultPrevented).toBe(false);
    });

    it('should zoom on a trackpad pinch without the activation key held', async () => {
      // A pinch arrives as a wheel with the control key held, ten times as strong
      const { transform, wheel } = await setup({
        transform: { mode: 'canvas', scrollMode: 'scale', scrollActivationKey: 'shift' },
      });

      const event = wheel({ deltaY: -10, ctrlKey: true });

      expect(transform.scale).toBeCloseTo(ZOOM_IN, 5);
      expect(event.defaultPrevented).toBe(true);
    });

    it('should zoom on a vertical scroll with shift held as the activation key', async () => {
      // A trackpad: holding shift does not turn its vertical swipe sideways
      const { transform, wheel } = await setup({
        transform: { mode: 'canvas', scrollMode: 'scale', scrollActivationKey: 'shift' },
      });

      wheel({ deltaY: -100, shiftKey: true });

      expect(transform.scale).toBeCloseTo(ZOOM_IN, 5);
    });

    it('should zoom on a scroll that holding shift turned sideways', async () => {
      // A mouse wheel on macOS, or any wheel in Firefox: shift moves the scroll to `deltaX`
      const { transform, wheel } = await setup({
        transform: { mode: 'canvas', scrollMode: 'scale', scrollActivationKey: 'shift' },
      });

      const event = wheel({ deltaX: -100, deltaY: 0, shiftKey: true });

      expect(transform.scale).toBeCloseTo(ZOOM_IN, 5);
      expect(event.defaultPrevented).toBe(true);

      // And back out again, the same way
      wheel({ deltaX: 100, deltaY: 0, shiftKey: true });

      expect(transform.scale).toBeCloseTo(1, 5);
    });

    it('should honour `deltaMode` on a scroll that holding shift turned sideways', async () => {
      const { transform, wheel } = await setup({
        transform: { mode: 'canvas', scrollMode: 'scale', scrollActivationKey: 'shift' },
      });

      // Three lines, as Firefox reports a mouse wheel notch: 2 ^ (3 * 0.05)
      wheel({ deltaX: -3, deltaY: 0, deltaMode: WheelEvent.DOM_DELTA_LINE, shiftKey: true });

      expect(transform.scale).toBeCloseTo(Math.pow(2, 0.15), 5);
    });

    it('should not zoom on a sideways scroll without an activation key', async () => {
      const { transform, wheel } = await setup({
        transform: { mode: 'canvas', scrollMode: 'scale' },
      });

      wheel({ deltaX: -100, deltaY: 0 });
      wheel({ deltaX: -100, deltaY: 0, shiftKey: true });

      expect(transform.scale).toBe(1);
    });

    it('should not read a sideways scroll as a zoom for activation keys other than shift', async () => {
      const { transform, wheel } = await setup({
        transform: { mode: 'canvas', scrollMode: 'scale', scrollActivationKey: 'alt' },
      });

      wheel({ deltaX: -100, deltaY: 0, altKey: true, shiftKey: true });

      expect(transform.scale).toBe(1);
    });

    it('should still pan on a horizontal trackpad swipe in domain mode', async () => {
      const { transform, wheel } = await setup({
        ...domainChart,
        transform: { mode: 'domain', scrollMode: 'scale' },
      });

      wheel({ deltaX: -100, deltaY: 0 });

      expect(transform.scale).toBe(1);
      expect(transform.translate.x).not.toBe(0);
    });

    it('should zoom rather than also pan on a shift-turned scroll in domain mode', async () => {
      const { transform, wheel } = await setup({
        ...domainChart,
        transform: { mode: 'domain', scrollMode: 'scale', scrollActivationKey: 'shift' },
      });

      // Where an upright scroll leaves the view...
      wheel({ deltaY: -100, shiftKey: true });
      const upright = { scale: transform.scale, translate: { ...transform.translate } };
      transform.reset({ instant: true });
      await vi.waitFor(() => expect(transform.scale).toBe(1));

      // ...is where the same scroll, turned sideways by shift, leaves it too
      wheel({ deltaX: -100, deltaY: 0, shiftKey: true });

      expect(upright.scale).toBeCloseTo(ZOOM_IN, 5);
      expect(transform.scale).toBeCloseTo(upright.scale, 5);
      expect(transform.translate.x).toBeCloseTo(upright.translate.x, 5);
      expect(transform.translate.y).toBeCloseTo(upright.translate.y, 5);
    });

    it('should zoom, not pan, on a shift-turned trackpad scroll a little off straight', async () => {
      const { transform, wheel } = await setup({
        ...domainChart,
        transform: { mode: 'domain', scrollMode: 'scale', scrollActivationKey: 'shift' },
      });

      // Where an upright scroll leaves the view...
      wheel({ deltaY: -100, shiftKey: true });
      const upright = { scale: transform.scale, translate: { ...transform.translate } };
      transform.reset({ instant: true });
      await vi.waitFor(() => expect(transform.scale).toBe(1));

      // ...is where it leaves it turned sideways by shift, with a little of the swipe's vertical
      // left in, rather than panned far sideways
      wheel({ deltaX: -100, deltaY: -6, shiftKey: true });

      expect(transform.scale).toBeCloseTo(upright.scale, 5);
      expect(transform.translate.x).toBeCloseTo(upright.translate.x, 5);
      expect(transform.translate.y).toBeCloseTo(upright.translate.y, 5);
    });

    it('should leave a sideways scroll alone in translate mode', async () => {
      // Panning reads both axes already, and a sideways pan with shift held is a real gesture
      const { transform, wheel } = await setup({
        transform: { mode: 'canvas', scrollMode: 'translate', scrollActivationKey: 'shift' },
      });

      wheel({ deltaX: -100, deltaY: 0, shiftKey: true });

      expect(transform.scale).toBe(1);
      expect(transform.translate.x).not.toBe(0);
      expect(transform.translate.y).toBe(0);
    });
  });
});
