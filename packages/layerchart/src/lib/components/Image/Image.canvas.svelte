<script lang="ts" module>
  export type { ImageProps, ImagePropsWithoutHTML } from './Image.shared.svelte.js';

  /**
   * Images loaded for canvas, by `crossOrigin` and URL — shared by every canvas `Image`, so one
   * mounted again, or handed a URL another has loaded, draws it at once rather than blanking while
   * it loads again
   */
  const imageCache = new Map<string, HTMLImageElement>();
</script>

<script lang="ts">
  import {
    ImageState,
    imageMarkInfo,
    loadingImages,
    type ImageProps,
  } from './Image.shared.svelte.js';

  let { ...rest }: ImageProps = $props();

  const c = new ImageState(() => rest as ImageProps);

  // Redraws once an image this one is waiting on has loaded
  let loadedImageCount = $state(0);
  const waiting = new Set<HTMLImageElement>();

  function getOrLoadImage(src: string): HTMLImageElement | null {
    const key = `${rest.crossOrigin ?? ''} ${src}`;
    let img = imageCache.get(key);
    if (!img) {
      img = new window.Image();
      if (rest.crossOrigin) img.crossOrigin = rest.crossOrigin;
      img.src = src;
      imageCache.set(key, img);
      if (!img.complete) {
        loadingImages.add(src);
        for (const type of ['load', 'error'])
          img.addEventListener(type, () => loadingImages.delete(src), { once: true });
      }
    }
    if (img.complete) return img;
    // Still loading, maybe for another `Image`
    if (!waiting.has(img)) {
      waiting.add(img);
      img.addEventListener(
        'load',
        () => {
          waiting.delete(img);
          loadedImageCount++;
        },
        { once: true }
      );
    }
    return null;
  }

  function canvasRender(ctx: CanvasRenderingContext2D) {
    if (c.dataMode) {
      for (const item of c.resolvedItems) {
        const resolvedHrefValue = c.resolveHref(item.d);
        if (!resolvedHrefValue) continue;

        const img = getOrLoadImage(resolvedHrefValue);
        if (!img) continue;

        const renderX = item.x - item.width / 2;
        const renderY = item.y - item.height / 2;

        ctx.save();

        if (rest.opacity !== undefined) {
          ctx.globalAlpha = rest.opacity;
        }

        if (item.rotate) {
          ctx.translate(item.x, item.y);
          ctx.rotate((item.rotate * Math.PI) / 180);
          ctx.translate(-item.x, -item.y);
        }

        if (item.r !== undefined) {
          ctx.beginPath();
          ctx.arc(item.x, item.y, item.r, 0, 2 * Math.PI);
          ctx.clip();
        }

        ctx.drawImage(img, renderX, renderY, item.width, item.height);
        ctx.restore();
      }
    } else {
      const hrefValue = typeof rest.href === 'string' ? rest.href : undefined;
      if (!hrefValue) return;

      const img = getOrLoadImage(hrefValue);
      if (!img) return;

      const cx = c.motionX;
      const cy = c.motionY;
      const w = c.motionWidth;
      const h = c.motionHeight;
      const renderX = cx - w / 2;
      const renderY = cy - h / 2;

      ctx.save();

      if (rest.opacity !== undefined) {
        ctx.globalAlpha = rest.opacity;
      }

      if (c.pixelRotate) {
        ctx.translate(cx, cy);
        ctx.rotate((c.pixelRotate * Math.PI) / 180);
        ctx.translate(-cx, -cy);
      }

      if (c.pixelR !== undefined) {
        ctx.beginPath();
        ctx.arc(cx, cy, c.pixelR, 0, 2 * Math.PI);
        ctx.clip();
      }

      ctx.drawImage(img, renderX, renderY, w, h);
      ctx.restore();
    }
  }

  c.chartCtx.registerComponent({
    name: 'Image',
    kind: 'mark',
    markInfo: () => imageMarkInfo(rest as ImageProps, c.dataMode),
    canvasRender: {
      render: canvasRender,
      events: {
        click: (rest as any).onclick,
        pointerdown: (rest as any).onpointerdown,
        pointerenter: (rest as any).onpointerenter,
        pointermove: (rest as any).onpointermove,
        pointerleave: (rest as any).onpointerleave,
      },
      deps: () => [
        c.dataMode,
        c.dataMode ? c.resolvedItems : null,
        c.motionX,
        c.motionY,
        c.motionWidth,
        c.motionHeight,
        rest.href,
        rest.opacity,
        rest.class,
        (rest as any).style,
        loadedImageCount,
      ],
    },
  });
</script>
