import { describe, it, expect, vi } from 'vitest';
import { hierarchy } from 'd3-hierarchy';

import { bracket, type BracketNode } from './bracket.js';

type Game = { id: string; next?: string | null; round?: number };

/** A full single-elimination bracket of `teams` (a power of 2): `r1g1`, `r1g2`, ... `final` */
function field(teams: number): Game[] {
  const games: Game[] = [];
  const rounds = Math.log2(teams);
  for (let r = 1; r <= rounds; r++) {
    const count = teams / 2 ** r;
    for (let g = 1; g <= count; g++) {
      games.push({
        id: r === rounds ? 'final' : `r${r}g${g}`,
        next: r === rounds ? null : r + 1 === rounds ? 'final' : `r${r + 1}g${Math.ceil(g / 2)}`,
        round: r,
      });
    }
  }
  return games;
}

const at = (nodes: BracketNode<Game>[], id: string) => {
  const n = nodes.find((n) => n.id === id)!;
  return { column: n.column, row: n.row, side: n.side };
};

describe('bracket', () => {
  it('lays out a field left to right, each game midway between its feeders', () => {
    const { nodes, links, columns, rows, direction } = bracket(field(8), { nodeSize: [10, 10] });

    expect(direction).toBe('ltr');
    expect(rows).toBe(4);
    expect(columns.map((c) => c.round)).toEqual([1, 2, 3]);
    expect(columns.map((c) => c.side)).toEqual(['left', 'left', 'center']);
    expect(at(nodes, 'r1g1')).toEqual({ column: 0, row: 0, side: 'left' });
    expect(at(nodes, 'r1g4')).toEqual({ column: 0, row: 3, side: 'left' });
    expect(at(nodes, 'r2g1')).toEqual({ column: 1, row: 0.5, side: 'left' });
    expect(at(nodes, 'r2g2')).toEqual({ column: 1, row: 2.5, side: 'left' });
    expect(at(nodes, 'final')).toEqual({ column: 2, row: 1.5, side: 'center' });

    // A link from each game's next (`source`) to the game (`target`), as a hierarchy's go
    expect(links).toHaveLength(6);
    const link = links.find((l) => l.target.id === 'r1g1')!;
    expect(link.source.id).toBe('r2g1');
  });

  it('places nodes in pixels by nodeSize, else fits size', () => {
    const sized = bracket(field(4), { nodeSize: [100, 40] });
    expect(sized.width).toBe(200);
    expect(sized.height).toBe(80);
    const final = sized.nodes.find((n) => n.id === 'final')!;
    expect([final.x, final.y]).toEqual([150, 40]);
    expect(sized.columns.map((c) => c.x)).toEqual([50, 150]);

    const fitted = bracket(field(4), { size: [400, 200] });
    const first = fitted.nodes.find((n) => n.id === 'r1g1')!;
    expect([first.x, first.y]).toEqual([100, 50]);
  });

  it('draws right to left', () => {
    const { nodes, columns } = bracket(field(4), { direction: 'rtl' });
    expect(at(nodes, 'r1g1')).toEqual({ column: 1, row: 0, side: 'right' });
    expect(at(nodes, 'final')).toEqual({ column: 0, row: 0.5, side: 'center' });
    expect(columns.map((c) => c.round)).toEqual([2, 1]);
  });

  it('mirrors the final’s two halves either side of it', () => {
    const { nodes, columns, rows, direction } = bracket(field(8), {
      direction: 'mirrored',
      nodeSize: [10, 10],
    });

    expect(direction).toBe('mirrored');
    expect(rows).toBe(2);
    expect(columns.map((c) => c.round)).toEqual([1, 2, 3, 2, 1]);
    expect(columns.map((c) => c.side)).toEqual(['left', 'left', 'center', 'right', 'right']);
    // Rows counted per side
    expect(at(nodes, 'r1g1')).toEqual({ column: 0, row: 0, side: 'left' });
    expect(at(nodes, 'r1g3')).toEqual({ column: 4, row: 0, side: 'right' });
    expect(at(nodes, 'r2g2')).toEqual({ column: 3, row: 0.5, side: 'right' });
    expect(at(nodes, 'final')).toEqual({ column: 2, row: 0.5, side: 'center' });
  });

  it('centers a smaller half against the larger', () => {
    // Left: 4 first-round games; right: a single game straight into the final
    const games: Game[] = [...field(8).filter((g) => g.id !== 'r1g3' && g.id !== 'r1g4')];
    // r2g2 now has no feeders: it takes a row of its own on the right
    const { nodes, rows } = bracket(games, { direction: 'mirrored' });
    expect(rows).toBe(2);
    expect(at(nodes, 'r2g2')).toEqual({ column: 3, row: 0.5, side: 'right' });
    expect(at(nodes, 'final')).toEqual({ column: 2, row: 0.5, side: 'center' });
  });

  it('takes no row for byes', () => {
    // A series bracket: the top two seeds skip the first round
    const games: Game[] = [
      { id: 'wc1', next: 'ds1', round: 1 },
      { id: 'wc2', next: 'ds2', round: 1 },
      { id: 'ds1', next: 'cs', round: 2 },
      { id: 'ds2', next: 'cs', round: 2 },
      { id: 'cs', next: null, round: 3 },
    ];
    const { nodes, rows } = bracket(games);
    expect(rows).toBe(2);
    // A game fed by one game sits level with it
    expect(at(nodes, 'ds1').row).toBe(0);
    expect(at(nodes, 'ds2').row).toBe(1);
    expect(at(nodes, 'cs').row).toBe(0.5);
  });

  it('puts nodes in a column by round, not depth', () => {
    // A play-in game feeding a first-round game: deeper, but its own column before round 1
    const games: Game[] = [{ id: 'playin', next: 'r1g2', round: 0 }, ...field(4)];
    const { nodes, columns } = bracket(games, { round: 'round' });
    expect(columns.map((c) => c.round)).toEqual([0, 1, 2]);
    expect(at(nodes, 'playin')).toEqual({ column: 0, row: 1, side: 'left' });
    // Its first-round game sits level with it, a column on
    expect(at(nodes, 'r1g2')).toEqual({ column: 1, row: 1, side: 'left' });
    expect(at(nodes, 'r1g1')).toEqual({ column: 1, row: 0, side: 'left' });
  });

  it('counts rounds back from the final by depth without a round accessor', () => {
    const games = field(4).map(({ round: _, ...g }) => g);
    const { nodes, columns } = bracket(games);
    expect(columns.map((c) => c.round)).toEqual([1, 2]);
    expect(nodes.find((n) => n.id === 'final')!.round).toBe(2);
  });

  it('takes a next accessor that infers it', () => {
    // Round 1's games point nowhere: infer it from their position
    const games = [
      { position: 101, round: 1 },
      { position: 102, round: 1 },
      { position: 201, round: 2 },
    ];
    const { links } = bracket(games, {
      id: 'position',
      next: (g) => (g.round === 1 ? 200 + Math.ceil((g.position % 100) / 2) : null),
      round: 'round',
    });
    expect(links.map((l) => `${l.target.id}->${l.source.id}`)).toEqual(['101->201', '102->201']);
  });

  it('lays out a d3 hierarchy rooted at the final', () => {
    const root = hierarchy({
      name: 'final',
      children: [
        { name: 'semi1', children: [{ name: 'q1' }, { name: 'q2' }] },
        { name: 'semi2', children: [{ name: 'q3' }, { name: 'q4' }] },
      ],
    });
    const { nodes, columns } = bracket(root, { direction: 'mirrored' });
    expect(columns.map((c) => c.round)).toEqual([1, 2, 3, 2, 1]);
    // A copy of its nodes, placed (as `d3.tree()` places them), leaving the one passed in as it was
    const final = nodes.find((n) => n.data.name === 'final')!;
    expect(final).not.toBe(root);
    expect(final.data).toBe(root.data);
    expect(final.column).toBe(2);
    expect(final.children?.map((c) => c.data.name)).toEqual(['semi1', 'semi2']);
    expect(root).not.toHaveProperty('column');
  });

  it('gives new nodes for each layout of a hierarchy, keeping their ids', () => {
    const root = hierarchy({ id: 'final', children: [{ id: 'a' }, { id: 'b' }] });
    root.each((n) => ((n as { id?: string }).id = n.data.id));
    const ltr = bracket(root);
    const rtl = bracket(root, { direction: 'rtl' });
    expect(rtl.nodes[0]).not.toBe(ltr.nodes[0]);
    expect(ltr.nodes.map((n) => n.id)).toEqual(['final', 'a', 'b']);
    expect(ltr.nodes[1].x).toBeLessThan(ltr.nodes[0].x);
    expect(rtl.nodes[1].x).toBeGreaterThan(rtl.nodes[0].x);
  });

  it('counts rounds by depth when `round` is not a number', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const games = field(4).map((g) => ({ ...g, round: g.round === 2 ? 'Final' : 'Semifinal' }));
    const { columns } = bracket(games, { round: 'round' });
    expect(columns.map((c) => c.round)).toEqual([1, 2]);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('matches `next` to `id` as strings', () => {
    const { links } = bracket([
      { id: 1, next: '3' },
      { id: 2, next: '3' },
      { id: 3, next: null },
    ]);
    expect(links.map((l) => `${l.target.id}->${l.source.id}`)).toEqual(['1->3', '2->3']);
  });

  it('lays out flat rows as d3 hierarchy nodes', () => {
    const { nodes, links } = bracket(field(4));
    const first = nodes.find((n) => n.id === 'r1g1')!;
    expect(first.ancestors().map((n) => n.id)).toEqual(['r1g1', 'final']);
    expect(first.children).toBeUndefined();
    expect(first.parent?.id).toBe('final');
    expect(links).toHaveLength(2);
  });

  it('draws a mirrored bracket that cannot be mirrored left to right', () => {
    // Two roots: a final and a third-place game
    const games: Game[] = [...field(4), { id: 'third', next: null, round: 2 }];
    const { direction, nodes } = bracket(games, { direction: 'mirrored' });
    expect(direction).toBe('ltr');
    expect(at(nodes, 'third')).toEqual({ column: 1, row: 2, side: 'center' });
  });

  it('ignores a next that would loop back', () => {
    const games: Game[] = [
      { id: 'a', next: 'b' },
      { id: 'b', next: 'a' },
    ];
    const { nodes } = bracket(games);
    expect(nodes.find((n) => n.id === 'a')!.parent?.id).toBe('b');
    expect(nodes.find((n) => n.id === 'b')!.parent).toBeNull();
  });

  it('lays out nothing from no data', () => {
    expect(bracket([])).toMatchObject({ nodes: [], links: [], columns: [], rows: 0 });
  });
});
