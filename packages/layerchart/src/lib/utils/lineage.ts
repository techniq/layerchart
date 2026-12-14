export type LineageRelation = 'node' | 'ancestor' | 'descendant';

export type LineageOptions<N> = {
  /**
   * The nodes `n` comes from, one step up.  Unset: a hierarchy node's `parent` (ex. d3's, `Tree`'s
   * or `Bracket`'s), else a graph node's `targetLinks` sources (ex. `Sankey`'s).
   */
  parents?: (n: N) => N | readonly N[] | null | undefined;

  /**
   * The nodes `n` leads to, one step down.  Unset: a hierarchy node's `children`, else a graph
   * node's `sourceLinks` targets.
   */
  children?: (n: N) => readonly N[] | null | undefined;

  /**
   * How many steps up and down to follow
   *
   * @default Infinity
   */
  depth?: number;
};

export type Lineage<N> = {
  node: N;
  /** Up from `node`, nearest first (in a hierarchy, its way to the root) */
  ancestors: N[];
  /** Down from `node`, nearest first (in a hierarchy, its subtree) */
  descendants: N[];
  /** The links on the way up and down, each from its upper (`source`) to its lower (`target`) node */
  links: { source: N; target: N }[];
  /** Whether `n` is `node` or one of its ancestors or descendants */
  has: (n: N) => boolean;
  /** How `n` stands to `node`, or `undefined` when it's neither it nor an ancestor or descendant */
  relation: (n: N) => LineageRelation | undefined;
  /** Whether the link between `a` and `b` (either way round) is one of `links` */
  hasLink: (a: N, b: N) => boolean;
};

const defaultParents = (n: any) =>
  n == null
    ? null
    : 'parent' in n
      ? n.parent
      : Array.isArray(n.targetLinks)
        ? n.targetLinks.map((l: any) => l.source)
        : null;

const defaultChildren = (n: any) =>
  n == null
    ? null
    : 'children' in n
      ? n.children
      : Array.isArray(n.sourceLinks)
        ? n.sourceLinks.map((l: any) => l.target)
        : null;

const asArray = <N>(v: N | readonly N[] | null | undefined): readonly N[] =>
  v == null ? [] : Array.isArray(v) ? v : [v as N];

/**
 * A node's ancestors and descendants, and the links between them: to light up the way through a
 * hierarchy (`Tree`, `Bracket`, `Partition`, ...) or graph (`Sankey`, `Dagre`, ...) from a hovered
 * node.
 *
 * ```ts
 * let hovered = $state.raw<Node | null>(null); // `$state` would proxy it, and nodes match by identity
 * const lit = $derived(hovered ? lineage(hovered) : null);
 * // <Link class={lit?.hasLink(link.source, link.target) ? 'stroke-primary' : ''} ... />
 * ```
 *
 * For a graph without node references, pass `parents` / `children`, ex. a `Dagre` graph's
 * `(id) => graph.predecessors(id)` and `(id) => graph.successors(id)`.
 */
export function lineage<N>(node: N, options: LineageOptions<N> = {}): Lineage<N> {
  const { parents = defaultParents, children = defaultChildren, depth = Infinity } = options;

  const links: { source: N; target: N }[] = [];
  /** Each walked link's ends, either way round */
  const linked = new Map<N, Set<N>>();
  const link = (source: N, target: N) => {
    links.push({ source, target });
    for (const [a, b] of [
      [source, target],
      [target, source],
    ]) {
      const set = linked.get(a);
      if (set) set.add(b);
      else linked.set(a, new Set([b]));
    }
  };

  /** Breadth first from `node`, nearest first, each node once */
  function walk(next: (n: N) => readonly N[], up: boolean) {
    const found = new Set<N>();
    let frontier = [node];
    for (let step = 0; step < depth && frontier.length; step++) {
      const following: N[] = [];
      for (const n of frontier) {
        for (const m of next(n)) {
          if (m == null) continue;
          if (up) link(m, n);
          else link(n, m);
          if (m === node || found.has(m)) continue;
          found.add(m);
          following.push(m);
        }
      }
      frontier = following;
    }
    return found;
  }

  const up = walk((n) => asArray(parents(n)), true);
  const down = walk((n) => asArray(children(n)), false);

  const relation = (n: N): LineageRelation | undefined =>
    n === node ? 'node' : up.has(n) ? 'ancestor' : down.has(n) ? 'descendant' : undefined;

  return {
    node,
    ancestors: [...up],
    descendants: [...down],
    links,
    has: (n) => relation(n) !== undefined,
    relation,
    hasLink: (a, b) => linked.get(a)?.has(b) ?? false,
  };
}
