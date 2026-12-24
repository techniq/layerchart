import { lineage, type BracketNode } from 'layerchart';

/** A team in a game: its seed, and its score once played */
export type BracketSlot = {
	seed: number;
	name: string;
	score?: number;
	winner?: boolean;
};

export type BracketGame = {
	id: string;
	/** 0 for a play-in game */
	round: number;
	/** The game its winner plays next, `null` for the final */
	next: string | null;
	/** Top and bottom, `undefined` until known */
	teams: [BracketSlot | undefined, BracketSlot | undefined];
};

const NAMES = [
	'Ashford',
	'Brookline',
	'Cedar Falls',
	'Dunmore',
	'Eastvale',
	'Fairhaven',
	'Glenwood',
	'Harborview',
	'Ironwood',
	'Juniper',
	'Kingsport',
	'Lakemont',
	'Millbrook',
	'Northgate',
	'Oakridge',
	'Pinecrest',
	'Queensbury',
	'Riverton',
	'Stonebridge',
	'Thornbury',
	'Upland',
	'Valley Forge',
	'Westbury',
	'Yorkshire'
];

/** Seeds in bracket order, top to bottom, so the top seeds meet last (1 v 8, 4 v 5, 2 v 7, 3 v 6) */
function seedOrder(size: number): number[] {
	let order = [1];
	while (order.length < size) {
		const n = order.length * 2;
		order = order.flatMap((s) => [s, n + 1 - s]);
	}
	return order;
}

/** The better seed wins, now and then upset */
function play(game: BracketGame) {
	const [a, b] = game.teams;
	if (!a || !b) return undefined;
	const upset = (a.seed * 7 + b.seed * 3 + game.round) % 5 === 0;
	const [winner, loser] = a.seed < b.seed !== upset ? [a, b] : [b, a];
	winner.score = 62 + ((a.seed * 13 + b.seed * 7) % 20);
	loser.score = winner.score - 1 - ((a.seed + b.seed * 3) % 12);
	winner.winner = true;
	loser.winner = false;
	return { seed: winner.seed, name: winner.name };
}

/**
 * A single-elimination tournament of `teams`, seeded, rounds counted from 1.  Without enough teams
 * to fill its first round, the top seeds skip it (byes).  `playIn` seeds are each decided by a
 * play-in game (round 0) first.  Only the first `played` rounds have been played.
 */
export function tournament(
	teams: number,
	{ playIn = [] as number[], played = Infinity }: { playIn?: number[]; played?: number } = {}
): BracketGame[] {
	const size = 2 ** Math.ceil(Math.log2(teams));
	const rounds = Math.log2(size);
	const games: BracketGame[] = [];
	const team = (seed: number, suffix = ''): BracketSlot => {
		const i = seed - 1 + (suffix ? 8 : 0);
		// Past the names there are, `State` then `Tech`, so each team's name is its own
		const qualifier = ['', ' State', ' Tech', ' A&M'][Math.floor(i / NAMES.length) % 4];
		return { seed, name: NAMES[i % NAMES.length] + qualifier + suffix };
	};

	const id = (round: number, i: number) => (round === rounds ? 'final' : `r${round}-${i + 1}`);
	const nextOf = (round: number, i: number) =>
		round === rounds ? null : id(round + 1, Math.floor(i / 2));

	// Play-in games, each deciding a seed
	for (const seed of playIn) {
		const i = seedOrder(size).indexOf(seed);
		const game: BracketGame = {
			id: `playin-${seed}`,
			round: 0,
			next: id(1, Math.floor(i / 2)),
			teams: [team(seed, ' A'), team(seed, ' B')]
		};
		games.push(game);
	}

	// Each round, who's through to the next, by position
	let through: (BracketSlot | undefined)[] = seedOrder(size).map((seed) =>
		seed > teams ? undefined : playIn.includes(seed) ? undefined : team(seed)
	);
	for (const g of games) {
		if (played >= 1) {
			const winner = play(g);
			const i = seedOrder(size).indexOf(g.teams[0]!.seed);
			through[i] = winner;
		}
	}

	for (let round = 1; round <= rounds; round++) {
		const next: (BracketSlot | undefined)[] = [];
		for (let i = 0; i < through.length / 2; i++) {
			const [top, bottom] = [through[2 * i], through[2 * i + 1]];
			const seeds = seedOrder(size);
			// A bye: no game, its team straight through
			const bye = round === 1 && (seeds[2 * i] > teams || seeds[2 * i + 1] > teams);
			if (bye) {
				next.push(top ?? bottom);
				continue;
			}
			const game: BracketGame = {
				id: id(round, i),
				round,
				next: nextOf(round, i),
				teams: [top && { ...top }, bottom && { ...bottom }]
			};
			games.push(game);
			next.push(round <= played ? play(game) : undefined);
		}
		through = next;
	}

	return games;
}

type Game = BracketNode<BracketGame>;

const slotOf = (game: Game, team: string) => game.data.teams.find((t) => t?.name === team);

/**
 * A team's run: the games it played, from its first, and on to the final while it's still alive.
 * Each game's `relation` to the hovered one, as `lineage` gives it.
 */
function runOf(game: Game, team: string) {
	let first = game;
	for (let fed = first.children?.find((c) => slotOf(c, team)); fed; ) {
		first = fed;
		fed = first.children?.find((c) => slotOf(c, team));
	}
	const run: Game[] = [];
	for (let g: Game | null = first; g; g = g.parent) {
		run.push(g);
		if (slotOf(g, team)?.winner === false) break;
	}
	const { relation } = lineage(game);
	return {
		team,
		relation: (n: Game) => (run.includes(n) ? relation(n) : undefined),
		hasLink: (a: Game, b: Game) => run.includes(a) && run.includes(b)
	};
}

/**
 * What hovering lights up: a team's run, or for a game (an undecided slot), the games that fed it
 * and its way on to the final.  `null` with nothing hovered.
 */
export function bracketHighlight(hovered: { game: Game; team?: string } | null) {
	if (!hovered) return null;
	if (hovered.team) return runOf(hovered.game, hovered.team);
	const { relation, hasLink } = lineage(hovered.game);
	return { team: undefined, relation, hasLink };
}
