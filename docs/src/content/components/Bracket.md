---
description: Layout component which arranges a single-elimination tournament into columns by round, each game midway between the games that feed it, drawn from one side or both sides in to the final.
category: layout
layers: [svg, canvas]
related: [Tree, Link]
---

## Usage

Pass games that each point by `next` to the game their winner plays next, or a d3 `hierarchy` rooted at the final. The `children` snippet gets the laid out `nodes` (d3 hierarchy nodes with `x` / `y`, as [Tree](/docs/components/Tree)'s are), the `links` between them and the round in each of the `columns`.

:example{ name="basic" showCode }

## Direction

`ltr` (the default), `rtl`, or `mirrored`, with the final in the middle. Hover a team to light up its run, using [lineage](/docs/utils/lineage).

:example{ name="direction" }

## Larger brackets

With `nodeSize` the bracket keeps its own size. Bind its `layout` to open it fitted with the transform's `initial`, and to zoom to fit all of it.

:example{ name="large" }

## Byes

Leave byes out of the data: they take no row.

:example{ name="byes" }

## Play-in games

`round`, a number, gives each round its own column. Without it, rounds count back from the final.

:example{ name="play-in" }

## From a hierarchy

:example{ name="hierarchy" }

## Without a component

`bracket()` returns the same layout outside a chart.

```ts
import { bracket } from 'layerchart';

const { nodes, links, columns, width, height } = bracket(games, { round: 'round' });
```
