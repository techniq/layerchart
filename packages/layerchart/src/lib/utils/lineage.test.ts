import { describe, it, expect } from 'vitest';
import { hierarchy } from 'd3-hierarchy';

import { lineage } from './lineage.js';
import { bracket } from './bracket.js';

describe('lineage', () => {
  const root = hierarchy({
    name: 'root',
    children: [
      { name: 'a', children: [{ name: 'a1' }, { name: 'a2', children: [{ name: 'a2x' }] }] },
      { name: 'b', children: [{ name: 'b1' }] },
    ],
  });
  const byName = (name: string) => root.descendants().find((n) => n.data.name === name)!;

  it('follows a hierarchy node up to its root and down its subtree', () => {
    const lit = lineage(byName('a'));
    expect(lit.ancestors.map((n) => n.data.name)).toEqual(['root']);
    expect(lit.descendants.map((n) => n.data.name)).toEqual(['a1', 'a2', 'a2x']);
    expect(lit.relation(byName('a'))).toBe('node');
    expect(lit.relation(byName('root'))).toBe('ancestor');
    expect(lit.relation(byName('a2x'))).toBe('descendant');
    expect(lit.relation(byName('b'))).toBeUndefined();
    expect(lit.has(byName('b1'))).toBe(false);
  });

  it('gives the links on the way, from upper to lower', () => {
    const lit = lineage(byName('a2'));
    expect(lit.links.map((l) => `${l.source.data.name}>${l.target.data.name}`)).toEqual([
      'a>a2',
      'root>a',
      'a2>a2x',
    ]);
    for (const link of root.links()) {
      const on = lit.links.some((l) => l.source === link.source && l.target === link.target);
      expect(lit.hasLink(link.source, link.target)).toBe(on);
      expect(lit.hasLink(link.target, link.source)).toBe(on);
    }
  });

  it('stops after depth steps', () => {
    const lit = lineage(byName('a2x'), { depth: 1 });
    expect(lit.ancestors.map((n) => n.data.name)).toEqual(['a2']);
  });

  it('lights only links it walked, short of `depth`', () => {
    // `w` goes up to `z` and `x`, and `z` up to `x` too: one step up reaches both, but not across
    const parents = new Map<string, string[]>([
      ['w', ['z', 'x']],
      ['z', ['x']],
    ]);
    const lit = lineage<string>('w', {
      parents: (n) => parents.get(n) ?? [],
      children: () => [],
      depth: 1,
    });
    expect(lit.ancestors).toEqual(['z', 'x']);
    expect(lit.hasLink('z', 'w')).toBe(true);
    expect(lit.hasLink('x', 'w')).toBe(true);
    expect(lit.hasLink('x', 'z')).toBe(false);
  });

  it('follows a graph node by its source and target links', () => {
    type N = { name: string; sourceLinks: L[]; targetLinks: L[] };
    type L = { source: N; target: N };
    const node = (name: string): N => ({ name, sourceLinks: [], targetLinks: [] });
    const [x, y, z, w] = ['x', 'y', 'z', 'w'].map(node);
    for (const [s, t] of [
      [x, z],
      [y, z],
      [z, w],
      [x, w],
    ]) {
      const l = { source: s, target: t };
      s.sourceLinks.push(l);
      t.targetLinks.push(l);
    }
    const lit = lineage(z);
    expect(lit.ancestors.map((n) => n.name)).toEqual(['x', 'y']);
    expect(lit.descendants.map((n) => n.name)).toEqual(['w']);
    expect(lit.hasLink(x, w)).toBe(false);
  });

  it('follows parents and children accessors', () => {
    const edges = [
      ['a', 'b'],
      ['b', 'c'],
      ['c', 'd'],
    ];
    const lit = lineage('c', {
      parents: (id) => edges.filter(([, w]) => w === id).map(([v]) => v),
      children: (id) => edges.filter(([v]) => v === id).map(([, w]) => w),
    });
    expect(lit.ancestors).toEqual(['b', 'a']);
    expect(lit.descendants).toEqual(['d']);
  });

  it('follows a bracket: the games that fed one, and its way to the final', () => {
    const games = [
      { id: 'q1', next: 's1' },
      { id: 'q2', next: 's1' },
      { id: 'q3', next: 's2' },
      { id: 'q4', next: 's2' },
      { id: 's1', next: 'f' },
      { id: 's2', next: 'f' },
      { id: 'f', next: null },
    ];
    const { nodes, links } = bracket(games);
    const lit = lineage(nodes.find((n) => n.id === 's1')!);
    expect(lit.ancestors.map((n) => n.id)).toEqual(['f']);
    expect(lit.descendants.map((n) => n.id)).toEqual(['q1', 'q2']);
    expect(links.filter((l) => lit.hasLink(l.source, l.target))).toHaveLength(3);
  });
});
