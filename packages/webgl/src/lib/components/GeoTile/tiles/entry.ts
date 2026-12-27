import type {
  BufferGeometry,
  DataTexture,
  Group,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  WebGLRenderTarget,
} from 'three';

import type { GroundView } from '../../../utils/drapes.js';
import type { DrawnGround } from '../../../utils/ground.js';
import { sampleElevation, type ElevationTile, type Tile } from '../../../utils/tiles.js';
import type { ancestor } from '../../../utils/tiles.js';

export type TileImage = HTMLImageElement | HTMLCanvasElement;
/** An ancestor of a tile's, and where in it the tile is */
export type AncestorPart = ReturnType<typeof ancestor>;
export type TileMaterial = MeshBasicMaterial | MeshLambertMaterial;

/** A tile once loaded: its mesh, and the image and elevation it's made from */
export type Entry = {
  tile: Tile;
  image: TileImage | null;
  imageKey: string;
  /** The ancestor its image comes from, and where in it this tile is */
  imagePart: AncestorPart;
  /** How sharp its image is, as a zoom: a stand-in's (see `VectorTiles.standIn`), its ancestor's */
  imageZoom: number;
  /** Marks laid onto it, drawn from above (see `TileDrapes`) */
  drape?: WebGLRenderTarget | null;
  /** The size and ground its `drape` was drawn for */
  drapeKey?: string;
  /** How the camera saw it as its `drape` was drawn, and its ground as a texture, for its lines */
  drapeView?: GroundView;
  drapeGround?: { heights: Float32Array; texture: DataTexture } | null;
  /** Its ground's heights, as drawn (see `TileTerrain`) */
  ground?: Omit<DrawnGround, 'tile' | 'from'> & { onGrid: Int32Array };
  /** Drawn anew since the tiles were last arranged */
  fresh?: boolean;
  /** Changing from the ground drawn before it (see `TileTerrain`) */
  morph?: Morph | null;
  /** Its own image was left undrawn, the view having left it before its turn (see `nextTurn`) */
  dropped?: boolean;
  elevation: {
    data: ElevationTile;
    part: AncestorPart;
    range: [number, number];
  } | null;
  mesh: Mesh<BufferGeometry, TileMaterial> | null;
  /** The skirt below its terrain's edges, on its mesh (see `skirtOf`) */
  skirt: Mesh<BufferGeometry, TileMaterial> | null;
  /** Its vector tile's lines, drawn as lines over it (see `VectorTiles.linesOf`) */
  lines: Group | null;
  outline: LineSegments | null;
  /** Stops the pointer picking it for the tooltip */
  unpick: (() => void) | null;
  /**
   * Its image (and elevation) has arrived, or failed to.  Drawn before then, it's a stand-in:
   * drawn from an ancestor's while its own load
   */
  loaded: boolean;
  /** No longer wanted, but shown until the tiles taking its place are drawn */
  stale: boolean;
  /**
   * One of the coarse tiles beneath the map (see `TilePicker.backdrop`), a little beneath the terrain, and
   * shown only while a tile over it has yet to be drawn
   */
  backdrop: boolean;
  /** When it began fading in, while it is */
  fading: number | null;
};
/**
 * How a tile's ground changes from what was drawn before it: from its heights (on this one's
 * grid), and its image (by its key), since when
 */
export type Morph = {
  heights: Float32Array | null;
  imageKey: string | null;
  progress: (now: number) => number;
};

/** A tile with nothing of it loaded yet */
export function blankEntry(tile: Tile, imageKey: string, imagePart: AncestorPart): Entry {
  return {
    tile,
    image: null,
    imageKey,
    imagePart,
    imageZoom: imagePart.tile[2],
    elevation: null,
    mesh: null,
    skirt: null,
    lines: null,
    outline: null,
    unpick: null,
    loaded: false,
    stale: false,
    backdrop: false,
    fading: null,
  };
}

/** The lowest and highest elevation in the part of an elevation tile a tile shows */
export function elevationRange(data: ElevationTile, part: AncestorPart): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (let j = 0; j <= 16; j++) {
    for (let i = 0; i <= 16; i++) {
      const m = sampleElevation(
        data,
        part.u0 + (i / 16) * part.size,
        part.v0 + (j / 16) * part.size
      );
      if (m < min) min = m;
      if (m > max) max = m;
    }
  }
  return [min, max];
}

/** Whether `a` and `b` share any ground (one is the other, or within it) */
export function overlaps(a: Tile, b: Tile) {
  const z = Math.min(a[2], b[2]);
  return a[0] >> (a[2] - z) === b[0] >> (b[2] - z) && a[1] >> (a[2] - z) === b[1] >> (b[2] - z);
}
