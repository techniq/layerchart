import { hierarchy, type HierarchyNode } from 'd3-hierarchy';
import { accessor, type Accessor } from './common.js';

/**
 * Which way a bracket is drawn: first round on the left (`ltr`) or on the right (`rtl`), or from
 * both sides in to the final at the middle (`mirrored`, as March Madness's is).
 */
export type BracketDirection = 'ltr' | 'rtl' | 'mirrored';

/** The half of a bracket a node is drawn on, or `center` for the final (any root) */
export type BracketSide = 'left' | 'right' | 'center';

/**
 * A d3 hierarchy node (`parent`, `children`, `depth`, `ancestors()`, `links()`...), placed: as
 * `d3.tree()` adds `x` / `y`.  From flat rows, its `id` is the row's (as a string, as
 * `d3.stratify()` gives it).
 */
export interface BracketNode<T = any> extends HierarchyNode<T> {
  /** By `round`: the column it's drawn in */
  round: number;
  /** The column it's drawn in, counted from the left */
  column: number;
  /** Its row, counted from the top: midway between its feeders' (so not always whole) */
  row: number;
  /** The middle of its column, in pixels */
  x: number;
  /** The middle of its row, in pixels */
  y: number;
  side: BracketSide;
}

/**
 * Between a node and one feeding it: as a hierarchy's links go, from the later round (`source`,
 * the node's `parent`) to the earlier (`target`)
 */
export type BracketLink<T = any> = {
  source: BracketNode<T>;
  target: BracketNode<T>;
};

export type BracketColumn = {
  /** Counted from the left */
  index: number;
  /** The middle of the column, in pixels */
  x: number;
  /** The round drawn in it (by `round`), ex. for a header */
  round: number;
  side: BracketSide;
};

export type BracketOptions<T = any> = {
  /**
   * A row's id, which `next` points at.  Not with a hierarchy.
   *
   * @default 'id'
   */
  id?: Accessor<T>;

  /**
   * The id of the node a row's winner goes on to, or `null` / `undefined` for the final (any
   * root).  A function can infer it where the data leaves it unset.  Not with a hierarchy.
   *
   * @default 'next'
   */
  next?: Accessor<T>;

  /**
   * A row's round number, which puts it in a column: one column per distinct round, in order.
   * Unset (or not a number for every row), rounds count back from the final by depth, so a node
   * deeper than its neighbours (a play-in game) gets a column of its own.
   */
  round?: Accessor<T>;

  /**
   * Which way it's drawn.  `mirrored` puts the final's two feeders on opposite sides with the final
   * in the middle column, a smaller half centered against the larger; it's drawn `ltr` where the
   * bracket has more than one root, or a root without two feeders.
   *
   * @default 'ltr'
   */
  direction?: BracketDirection;

  /** `[width, height]` to fit the columns and rows into.  Ignored with `nodeSize`. */
  size?: [number, number];

  /**
   * `[width, height]` of each column and row (a node and the gap around it), in place of fitting
   * `size`
   */
  nodeSize?: [number, number];
};

export type BracketLayout<T = any> = {
  nodes: BracketNode<T>[];
  links: BracketLink<T>[];
  columns: BracketColumn[];
  /** How many rows it takes: on the taller side, when `mirrored` */
  rows: number;
  /** As drawn: `ltr` in place of a `mirrored` that can't be */
  direction: BracketDirection;
  /** Of all the columns and rows, in pixels */
  width: number;
  height: number;
};

function isHierarchy<T>(data: unknown): data is HierarchyNode<T> {
  return !!data && typeof data === 'object' && 'descendants' in data && 'ancestors' in data;
}

/** As `node.copy()`, keeping each node's `id` (as from `d3.stratify()`), which it drops */
function copyHierarchy<T>(root: HierarchyNode<T>): HierarchyNode<T> {
  return hierarchy<any>(root, (n) => n.children).eachBefore((n) => {
    const source = n.data as HierarchyNode<T>;
    n.data = source.data;
    if (source.value !== undefined) (n as { value?: number }).value = source.value;
    if (source.id !== undefined) (n as { id?: string }).id = source.id;
  }) as HierarchyNode<T>;
}

/**
 * Lay out a tournament bracket: each node (a game, or a series) in a column by its round and
 * midway down between the nodes feeding it, the final last.
 *
 * Takes flat rows, each pointing (by `next`) at the node its winner goes on to, or a d3
 * `hierarchy` rooted at the final.  Byes take no row: leave them out, and a node fed by one is
 * placed by its other feeder, or takes a row of its own when nothing feeds it.
 */
export function bracket<T = any>(
  data: T[] | HierarchyNode<T>,
  options: BracketOptions<T> = {}
): BracketLayout<T> {
  const { size = [1, 1], nodeSize } = options;

  // One hierarchy per root (the final, or a third-place game beside it), each node fed by the
  // rows whose `next` is it.  A hierarchy passed in is laid out as a copy, leaving it as it was
  // and giving new nodes to draw for each layout.
  const roots = (
    isHierarchy<T>(data) ? [copyHierarchy(data)] : stratify(data ?? [], options)
  ) as BracketNode<T>[];
  const nodes = roots.flatMap((root) => root.descendants());

  // Rounds, by `round` or back from the final by depth
  const maxDepth = Math.max(0, ...nodes.map((n) => n.depth));
  const roundOf = options.round != null ? accessor(options.round) : null;
  const given = roundOf ? nodes.map((n) => Number(roundOf(n.data))) : null;
  const numbered = given?.every(Number.isFinite) ?? false;
  if (given && !numbered) {
    console.warn(
      '[LayerChart] `bracket()`: `round` gave a value that is not a number, so rounds are counted back from the final instead'
    );
  }
  nodes.forEach((n, i) => {
    n.round = numbered ? given![i] : maxDepth - n.depth + 1;
  });
  const rounds = [...new Set(nodes.map((n) => n.round))].sort((a, b) => a - b);
  const roundIndex = new Map(rounds.map((r, i) => [r, i]));

  /** Place `n` and what feeds it, rows counted from `count`, columns by `column` */
  function place(
    n: BracketNode<T>,
    column: (round: number) => number,
    side: BracketSide,
    count: { n: number }
  ): number {
    const rows = (n.children ?? []).map((c) => place(c, column, side, count));
    n.row = rows.length ? (Math.min(...rows) + Math.max(...rows)) / 2 : count.n++;
    n.column = column(n.round);
    n.side = side;
    return n.row;
  }

  const [final] = roots;
  const mirrored =
    options.direction === 'mirrored' && roots.length === 1 && final.children?.length === 2;
  const direction: BracketDirection = mirrored
    ? 'mirrored'
    : options.direction === 'rtl'
      ? 'rtl'
      : 'ltr';

  let rows: number;
  let columnCount: number;
  if (mirrored) {
    const center = roundIndex.get(final.round)!;
    const halves = final.children!.map((half, i) => {
      const count = { n: 0 };
      const column =
        i === 0
          ? (round: number) => roundIndex.get(round)!
          : (round: number) => 2 * center - roundIndex.get(round)!;
      place(half, column, i === 0 ? 'left' : 'right', count);
      return { half, count: count.n };
    });
    rows = Math.max(...halves.map((h) => h.count));
    // A smaller half centered against the other
    for (const { half, count } of halves) {
      const shift = (rows - count) / 2;
      if (shift) half.each((n) => (n.row += shift));
    }
    final.row = (final.children![0].row + final.children![1].row) / 2;
    final.column = center;
    final.side = 'center';
    columnCount = 2 * center + 1;
  } else {
    const last = rounds.length - 1;
    const column =
      direction === 'rtl'
        ? (round: number) => last - roundIndex.get(round)!
        : (round: number) => roundIndex.get(round)!;
    const count = { n: 0 };
    for (const root of roots) {
      place(root, column, direction === 'rtl' ? 'right' : 'left', count);
      root.side = 'center';
    }
    rows = count.n;
    columnCount = rounds.length;
  }

  const [width, height] = nodeSize
    ? [columnCount * nodeSize[0], rows * nodeSize[1]]
    : [size[0], size[1]];
  const columnWidth = columnCount ? width / columnCount : 0;
  const rowHeight = rows ? height / rows : 0;
  for (const n of nodes) {
    n.x = (n.column + 0.5) * columnWidth;
    n.y = (n.row + 0.5) * rowHeight;
  }

  const center = mirrored ? roundIndex.get(final.round)! : -1;
  const columns: BracketColumn[] = Array.from({ length: columnCount }, (_, index) => {
    let round: number;
    let side: BracketSide;
    if (mirrored) {
      round = rounds[index > center ? 2 * center - index : index];
      side = index < center ? 'left' : index > center ? 'right' : 'center';
    } else if (direction === 'rtl') {
      round = rounds[columnCount - 1 - index];
      side = index === 0 ? 'center' : 'right';
    } else {
      round = rounds[index];
      side = index === columnCount - 1 ? 'center' : 'left';
    }
    return { index, x: (index + 0.5) * columnWidth, round, side };
  });

  const links = roots.flatMap((root) => root.links()) as BracketLink<T>[];

  return { nodes, links, columns, rows, direction, width, height };
}

/**
 * Flat rows as hierarchies, each row under the one its `next` points at — leaving out a `next`
 * that would loop back round to it, where `d3.stratify()` would throw, and allowing more than one
 * root
 */
function stratify<T>(data: T[], options: BracketOptions<T>): HierarchyNode<T>[] {
  const idOf = accessor(options.id ?? 'id');
  const nextOf = accessor(options.next ?? 'next');
  // By id as a string, as `d3.stratify()` matches them (so `next: '3'` finds `id: 3`)
  const byId = new Map<string, T>(data.map((d) => [String(idOf(d)), d]));

  const parentOf = new Map<T, T>();
  /** Whether `from` is `to` or goes on (by `next`) to it */
  const reaches = (from: T | undefined, to: T) => {
    for (let d = from; d !== undefined; d = parentOf.get(d)) if (d === to) return true;
    return false;
  };
  const childrenOf = new Map<T, T[]>();
  for (const d of data) {
    const next = nextOf(d);
    const parent = next == null ? undefined : byId.get(String(next));
    if (parent === undefined || reaches(parent, d)) continue;
    parentOf.set(d, parent);
    const siblings = childrenOf.get(parent);
    if (siblings) siblings.push(d);
    else childrenOf.set(parent, [d]);
  }

  return data
    .filter((d) => !parentOf.has(d))
    .map((root) => {
      const h = hierarchy(root, (d) => childrenOf.get(d));
      // As `d3.stratify()` sets it (where d3's types have it read-only)
      h.each((n) => ((n as { id?: string }).id = String(idOf(n.data))));
      return h;
    });
}
