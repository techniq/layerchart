import { loadError } from '$lib/utils/tileIdle.svelte.js';
import type { LoadedMapStyle, MapStyle, MapStyleSprite, StyledLayer } from '$lib/utils/mapStyle.js';

/** A style loaded, and what it draws */
type Loaded = Omit<LoadedMapStyle, 'sprite'> & {
  from: string | MapStyle;
  /**
   * Its layers at a zoom, in order: each in its place at every zoom, `drawn` or not.  Its labels'
   * have icons only given its `sprite`.
   */
  layers(zoom: number, sprite?: MapStyleSprite | null): StyledLayer[];
  /** Its background's color at a zoom */
  background(zoom: number): string | undefined;
};

/**
 * A `GeoTile`'s `style`, for any layer: loaded (with what reads it, so only charts drawing one load
 * that), then its icons.  Made as its component is.
 */
export class GeoTileStyle {
  #style: () => string | MapStyle | undefined;
  #loaded = $state.raw<Loaded>();
  /** Its icons, once loaded (`null` till then, or without any) */
  sprite = $state.raw<MapStyleSprite | null>(null);

  /** The style last loaded, icons and all, and what of it couldn't be */
  #settled: { from: string | MapStyle; errors: Error[] } | null = null;

  constructor(style: () => string | MapStyle | undefined) {
    this.#style = style;
    $effect(() => {
      const from = style();
      if (!from) return;
      let current = true;
      import('$lib/utils/mapStyle.js')
        .then(async ({ loadMapStyle, styleLayers, styleBackground }) => {
          const { sprite, ...loaded } = await loadMapStyle(from);
          if (!current) return;
          this.sprite = null;
          this.#loaded = {
            ...loaded,
            from,
            layers: (zoom, sprite) => styleLayers(loaded.style, loaded.source, zoom, sprite),
            background: (zoom) => styleBackground(loaded.style, zoom),
          };
          const icons = await sprite;
          if (!current) return;
          this.sprite = icons;
          this.#settled = { from, errors: [] };
        })
        .catch((e) => {
          console.warn(e);
          if (current) this.#settled = { from, errors: [loadError(e, 'map style')] };
        });
      return () => {
        current = false;
      };
    });
  }

  /** Whether it (or its icons) is still loading, or why it couldn't be (see `watchIdle`) */
  get busy() {
    const from = this.#style();
    return !!from && this.#settled?.from !== from;
  }
  get errors() {
    return this.#settled && this.#settled.from === this.#style() ? this.#settled.errors : [];
  }

  /** It, once loaded */
  readonly current = $derived.by(() =>
    this.#loaded && this.#loaded.from === this.#style() ? this.#loaded : undefined
  );
}
