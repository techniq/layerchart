/** What a `GeoTile`'s `onIdle` is called with */
export type GeoTileIdle = {
  /** Why any of what's in view (its tiles, `style`, or icons) couldn't be loaded: empty when all was */
  errors: Error[];
};

/** What's still on its way to being drawn, and what couldn't be: read as it is now, not followed */
export type TileProgress = {
  readonly busy: boolean;
  readonly errors: Error[];
};

/** An error as thrown, else (ex. an image's `error` event) one saying what couldn't be loaded */
export function loadError(error: unknown, what: string) {
  return error instanceof Error ? error : new Error(`Unable to load ${what}`);
}

/**
 * Calls `onIdle` once nothing's `busy` and what's loaded has been drawn, and again each time `view`
 * (followed) changes.  Looked at each frame until then, rather than followed, as much of it is by
 * frames too (ex. labels fading in).  Called as a component is made.
 */
export function watchIdle(
  onIdle: () => ((idle: GeoTileIdle) => void) | undefined,
  view: () => unknown,
  progress: TileProgress
) {
  $effect(() => {
    const call = onIdle();
    if (!call) return;
    view();
    let still = 0;
    let frame = requestAnimationFrame(function look() {
      // Still for a frame, for what's changed to be drawn (or start loading more), and the next
      still = progress.busy ? 0 : still + 1;
      if (still > 2) call({ errors: [...new Set(progress.errors)] });
      else frame = requestAnimationFrame(look);
    });
    return () => cancelAnimationFrame(frame);
  });
}
