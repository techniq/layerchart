---
description: Utility function returning a node's ancestors and descendants, and the links between them, to light up the way through a hierarchy or graph.
category: tools
layers: []
related: [Bracket, Tree, Sankey, Dagre]
---

## Usage

`lineage(node)` follows a hierarchy node's `parent` and `children` (a d3 `hierarchy`, or the nodes of [Tree](/docs/components/Tree) or [Bracket](/docs/components/Bracket)), or a graph node's `targetLinks` and `sourceLinks` (ex. [Sankey](/docs/components/Sankey)'s).

```ts
import { lineage } from 'layerchart';

const lit = $derived(hovered ? lineage(hovered) : null);

lit.ancestors; // up from the node, nearest first
lit.descendants; // down from the node, nearest first
lit.links; // the links on the way, each { source, target } from upper to lower
lit.relation(node); // 'node' | 'ancestor' | 'descendant' | undefined
lit.has(node);
lit.hasLink(link.source, link.target);
```

Nodes are matched by identity: keep a hovered node in `$state.raw` rather than `$state`, which would hand `lineage` a proxy of it.

For a graph without node references, pass `parents` and `children`, ex. for a [Dagre](/docs/components/Dagre) graph:

```ts
lineage(id, {
	parents: (id) => graph.predecessors(id),
	children: (id) => graph.successors(id)
});
```

`depth` limits how many steps up and down it follows.

### Tree

:example{ name="tree" }

### Sankey

:example{ name="sankey" }
