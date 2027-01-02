import type { GeoProjection, GeoPermissibleObjects } from 'd3-geo';
import { geoDomainObject, type GeoDomain } from '$lib/utils/geoDomain.js';
import type { TransformState } from './transform.svelte.js';

export type GeoStateProps = {
  /**
   * A d3 projection function. Pass this in as an uncalled function, e.g.
   * `projection={geoAlbersUsa}`.
   */
  projection?: () => GeoProjection;
  /**
   * The part of the world to fit the map to, as `xDomain` is the part of the data: its corners
   * (`[[west, south], [east, north]]`), a `center` and `radius` in degrees, or GeoJSON.
   */
  domain?: GeoDomain;
  /** GeoJSON to fit the map to, as `domain` also takes (and which is used over it) */
  fitGeojson?: GeoPermissibleObjects;
  /**
   * By default, the map fills to fit the $width and $height. If instead you want a
   * fixed-aspect ratio, like for a server-side rendered map, set that here.
   */
  fixedAspectRatio?: number;
  clipAngle?: number;
  /**
   * Clip rendered geometry to a pixel rectangle. Pass `[[x0, y0], [x1, y1]]`, or `true`
   * to clip to the chart dimensions (`[[0, 0], [width, height]]`) — e.g. to trim the
   * `Sphere` overflow under `geoMercator`.
   */
  clipExtent?: [[number, number], [number, number]] | boolean;
  rotate?: {
    /** Lambda (Center Meridian) */
    yaw: number;
    /** Phi */
    pitch: number;
    /** Gamma */
    roll: number;
  };
  scale?: number;
  translate?: [number, number];
  center?: [number, number];
  reflectX?: boolean;
  reflectY?: boolean;
};

export class GeoState {
  // Props getter function - set in constructor
  private _propsGetter!: () => GeoStateProps;
  private _dimensionsGetter?: () => { width: number; height: number };

  // Props - accessed via getter function for fine-grained reactivity
  props = $derived(this._propsGetter());

  // Context references — used by GeoProjection.svelte (client-side only)
  chartWidth = $state(100);
  chartHeight = $state(100);
  transformState = $state<TransformState | null>(null);
  transformApply = $state({ rotation: false, scale: true, translate: true });

  // The actual projection instance — derived so it works during SSR
  projection: GeoProjection | undefined = $derived.by(() => this.#build(true));

  /**
   * The projection as its props set it, before any `projection` transform — what that transform
   * starts from, so a chart opens where its `scale`, `translate`, `rotate`, or fit put it rather than
   * jumping once the transform loads.  Only made when read.
   */
  untransformedProjection: GeoProjection | undefined = $derived.by(() => this.#build(false));

  /** What the map is fitted to: `domain` as GeoJSON, else `fitGeojson` */
  fitted: GeoPermissibleObjects | undefined = $derived(
    this.props.domain ? geoDomainObject(this.props.domain) : this.props.fitGeojson
  );

  /** The projection from its props, and with `transformed` the `projection` transform on top */
  #build(transformed: boolean) {
    if (!this.props.projection) return undefined;
    const transform = transformed && this.transformState?.mode === 'projection';

    const _projection = this.props.projection();

    // Apply fitSize if there's something to fit to
    if (this.fitted && 'fitSize' in _projection) {
      _projection.fitSize(this.fitSizeRange, this.fitted);
    }

    // Apply scale
    if ('scale' in _projection) {
      if (this.props.scale) {
        _projection.scale(this.props.scale);
      }

      if (transform && this.transformApply.scale) {
        _projection.scale(this.transformState!.scale);
      }
    }

    // Apply rotate
    if ('rotate' in _projection) {
      if (this.props.rotate) {
        _projection.rotate([
          this.props.rotate.yaw,
          this.props.rotate.pitch,
          this.props.rotate.roll,
        ]);
      }

      if (transform && this.transformApply.rotation) {
        _projection.rotate([
          this.transformState!.translate.x, // yaw
          this.transformState!.translate.y, // pitch
          // Dragging turns yaw and pitch, leaving `rotate`'s roll as it was
          this.props.rotate?.roll ?? 0,
        ]);
      }
    }

    // Apply translate
    if ('translate' in _projection) {
      if (this.props.translate) {
        _projection.translate(this.props.translate);
      } else if (!this.fitted) {
        // Default translate to container center when not explicitly set
        // and not already positioned via fitSize
        _projection.translate([
          (this._dimensionsGetter?.().width ?? this.chartWidth) / 2,
          (this._dimensionsGetter?.().height ?? this.chartHeight) / 2,
        ]);
      }

      if (transform && this.transformApply.translate) {
        _projection.translate([this.transformState!.translate.x, this.transformState!.translate.y]);
      }
    }

    // Apply center
    if (this.props.center && 'center' in _projection) {
      _projection.center(this.props.center);
    }

    // Apply reflectX
    if (this.props.reflectX) {
      _projection.reflectX(this.props.reflectX);
    }

    // Apply reflectY
    if (this.props.reflectY) {
      _projection.reflectY(this.props.reflectY);
    }

    // Apply clipAngle
    if (this.props.clipAngle && 'clipAngle' in _projection) {
      _projection.clipAngle(this.props.clipAngle);
    }

    // Apply clipExtent (`true` -> clip to chart dimensions, matching `fitSize` range)
    if (this.props.clipExtent && 'clipExtent' in _projection) {
      const clipExtent =
        this.props.clipExtent === true
          ? ([[0, 0], this.fitSizeRange] as [[number, number], [number, number]])
          : this.props.clipExtent;
      _projection.clipExtent(clipExtent);
    }

    return _projection;
  }

  constructor(
    propsGetter: () => GeoStateProps,
    dimensionsGetter?: () => { width: number; height: number }
  ) {
    this._propsGetter = propsGetter;
    this._dimensionsGetter = dimensionsGetter;
  }

  // Derived properties — use dimensions getter (from ChartState) when available,
  // falling back to $state values (set by GeoProjection.svelte via $effect)
  fitSizeRange = $derived(
    this.props.fixedAspectRatio
      ? [100, 100 / this.props.fixedAspectRatio]
      : [
          this._dimensionsGetter?.().width ?? this.chartWidth,
          this._dimensionsGetter?.().height ?? this.chartHeight,
        ]
  ) as [number, number];
}
