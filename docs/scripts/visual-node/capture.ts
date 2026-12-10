/**
 * Prototype: the visual-regression capture of `visual-snapshot.mjs`, without a browser.
 *
 * Mounts each docs example with `@layerchart/custom-renderer` in Node and takes the same geometry
 * fingerprint from the rendered tree, instead of building the docs, serving them and driving
 * Chromium.
 *
 *   node scripts/visual-node/capture.ts capture snapshots/node.json [--filter BarChart] [--repeat 2]
 *   node scripts/visual-node/capture.ts compare snapshots/a.json snapshots/b.json
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ── Determinism, installed before any example code loads ───────────────────────────────────────

const FROZEN_NOW = Date.UTC(2026, 0, 15, 12, 0, 0);
let seed = 1;
Math.random = () => {
	seed = (seed + 0x6d2b79f5) >>> 0;
	let t = seed;
	t = Math.imul(t ^ (t >>> 15), t | 1);
	t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/**
 * A virtual clock: `new Date()` is frozen (data built from "now" lands on the same dates), while
 * `Date.now()` / `performance.now()` advance only as `advance` steps them, so tweens and springs
 * (which Svelte times with `Date.now()` outside the browser) finish without real waiting.
 */
let clock = FROZEN_NOW;
const RealDate = Date;
class FrozenDate extends RealDate {
	constructor(...args: any[]) {
		// @ts-expect-error spread into Date's overloads
		super(...(args.length ? args : [FROZEN_NOW]));
	}
	static now() {
		return clock;
	}
}
Object.defineProperty(globalThis, 'Date', { value: FrozenDate, writable: true });
performance.now = () => clock - FROZEN_NOW;

let frameQueue: FrameRequestCallback[] = [];
globalThis.requestAnimationFrame = (cb) => frameQueue.push(cb);
globalThis.cancelAnimationFrame = (id) => {
	if (frameQueue[id - 1]) frameQueue[id - 1] = () => {};
};

/** Everything is "in view": lazy charts and reveal-on-scroll build immediately */
globalThis.IntersectionObserver = class {
	callback: IntersectionObserverCallback;
	constructor(callback: IntersectionObserverCallback) {
		this.callback = callback;
	}
	observe(target: Element) {
		const entry = {
			target,
			isIntersecting: true,
			intersectionRatio: 1
		} as IntersectionObserverEntry;
		queueMicrotask(() => this.callback([entry], this as unknown as IntersectionObserver));
	}
	unobserve() {}
	disconnect() {}
	takeRecords() {
		return [];
	}
} as unknown as typeof IntersectionObserver;

/** Examples that persist state (ex. a brush) start from nothing each run */
const storage = new Map<string, string>();
globalThis.localStorage = {
	getItem: (k: string) => storage.get(k) ?? null,
	setItem: (k: string, v: string) => void storage.set(k, String(v)),
	removeItem: (k: string) => void storage.delete(k),
	clear: () => storage.clear(),
	key: (i: number) => [...storage.keys()][i] ?? null,
	get length() {
		return storage.size;
	}
} as Storage;

const FRAME_MS = 50;
const MAX_STEPS = 400; // 20s of virtual time

/**
 * Timers on the virtual clock too: an example's delays (ex. "show after 750ms"), intervals and
 * simulations (d3-timer) run as `advance` steps time, deterministically and without real waiting.
 * Only `globalThis`'s are replaced; Node's own I/O doesn't use them.
 */
type Timer = { at: number; cb: (...args: any[]) => void; args: any[]; every?: number };
const timers = new Map<number, Timer>();
let nextTimer = 1;
const handle = (id: number) => ({
	id,
	ref() {
		return this;
	},
	unref() {
		return this;
	},
	hasRef: () => true,
	refresh() {
		return this;
	},
	[Symbol.toPrimitive]: () => id
});
const idOf = (t: any) => (typeof t === 'object' && t ? t.id : t);
// @ts-expect-error virtual timers return a Timeout-like handle
globalThis.setTimeout = (cb: Timer['cb'], ms = 0, ...args: any[]) => {
	const id = nextTimer++;
	timers.set(id, { at: clock + Math.max(0, Number(ms) || 0), cb, args });
	return handle(id);
};
// @ts-expect-error see above
globalThis.setInterval = (cb: Timer['cb'], ms = 0, ...args: any[]) => {
	const id = nextTimer++;
	const every = Math.max(1, Number(ms) || 0);
	timers.set(id, { at: clock + every, cb, args, every });
	return handle(id);
};
globalThis.clearTimeout = globalThis.clearInterval = (t: any) => void timers.delete(idOf(t));

/** Step virtual time, running frames and due timers, until nothing is pending (or the cap) */
function advance(): boolean {
	for (let i = 0; i < MAX_STEPS; i++) {
		if (!frameQueue.length && !timers.size) return true;
		// Jump straight to the next timer when no frames are waiting
		const next = Math.min(...[...timers.values()].map((t) => t.at));
		clock = frameQueue.length
			? clock + FRAME_MS
			: Math.max(clock + 1, Math.min(next, clock + 60_000));
		const frame = frameQueue;
		frameQueue = [];
		for (const cb of frame) cb(clock - FROZEN_NOW);
		const due = [...timers]
			.filter(([, t]) => t.at <= clock)
			.sort((a, b) => a[1].at - b[1].at || a[0] - b[0]);
		for (const [id, t] of due) {
			if (!timers.has(id)) continue;
			if (t.every) t.at = clock + t.every;
			else timers.delete(id);
			t.cb(...t.args);
		}
	}
	return false;
}

// ── Loaders ──────────────────────────────────────────────────────────────────────────────────────

const { register } = await import('@layerchart/custom-renderer/node');
register({ compilerOptions: { experimental: { async: true } } });
await import('./hooks.ts');
const { render } = await import('@layerchart/custom-renderer');
const { flushSync } = await import('svelte');
const { default: Harness } = await import('./Harness.svelte');
type TreeNode = import('@layerchart/custom-renderer').TreeNode;

// ── Fingerprint (mirrors `extractFingerprint` in visual-snapshot.mjs) ───────────────────────────

const GEOMETRY: Record<string, string[]> = {
	path: ['d'],
	rect: ['x', 'y', 'width', 'height', 'rx'],
	circle: ['cx', 'cy', 'r'],
	ellipse: ['cx', 'cy', 'rx', 'ry'],
	line: ['x1', 'y1', 'x2', 'y2'],
	polygon: ['points'],
	polyline: ['points'],
	text: ['x', 'y'],
	image: ['x', 'y', 'width', 'height'],
	use: ['x', 'y']
};
const PAINT = ['fill', 'stroke', 'stroke-width', 'opacity', 'fill-opacity', 'stroke-opacity'];

const round = (v: string) => {
	const n = Number.parseFloat(v);
	return Number.isFinite(n) ? String(Math.round(n * 10) / 10) : v;
};
const attr = (el: TreeNode, name: string) => {
	const v = el.attrs.get(name);
	return v === undefined || v === null || v === false ? null : String(v);
};
const textContent = (node: TreeNode): string =>
	node.kind === 'text' ? node.data : node.children.map(textContent).join('');

function drawsNothing(el: TreeNode, tag: string): boolean {
	const num = (name: string) => Number.parseFloat(attr(el, name) ?? 'NaN');
	if (attr(el, 'opacity') === '0' || attr(el, 'display') === 'none') return true;
	switch (tag) {
		case 'rect':
		case 'image':
			return num('width') === 0 || num('height') === 0;
		case 'circle':
			return num('r') === 0;
		case 'ellipse':
			return num('rx') === 0 || num('ry') === 0;
		case 'line':
			return num('x1') === num('x2') && num('y1') === num('y2');
		case 'text':
			return !textContent(el).trim();
		case 'path': {
			const d = attr(el, 'd') ?? '';
			return !d || (d.match(/[MLHVCSQTA]/gi) ?? []).length <= 1;
		}
		case 'polygon':
		case 'polyline':
			return (attr(el, 'points') ?? '').trim().split(/\s+/).length <= 1;
		default:
			return false;
	}
}

function fingerprint(root: TreeNode): { body: string; elements: number } {
	const parts: string[] = [];
	// Ids come from `$props.id()`, whose counter spans the process (a browser page starts it afresh
	// per example), so references are numbered by first use instead: `url(#…)` → `url(#1)`
	const ids = new Map<string, number>();
	const normalizeIds = (v: string) =>
		v.replace(/url\(#([^)]+)\)/g, (_, id) => {
			if (!ids.has(id)) ids.set(id, ids.size + 1);
			return `url(#${ids.get(id)})`;
		});
	const walk = (node: TreeNode, inSvg: boolean) => {
		if (node.kind !== 'element' && node.kind !== 'fragment') return;
		const tag = node.name;
		if (inSvg && GEOMETRY[tag] && !drawsNothing(node, tag)) {
			const attrs = GEOMETRY[tag]
				.map((a) => {
					const v = attr(node, a);
					return v == null ? '' : v.replace(/-?\d+\.?\d*/g, round);
				})
				.join(',');
			const paint = PAINT.map((a) => normalizeIds(attr(node, a) ?? '')).join(',');
			const text = tag === 'text' ? textContent(node).trim() : '';
			parts.push(`${tag}|${attrs}|${paint}|${attr(node, 'transform') ?? ''}|${text}`);
		}
		const cls = attr(node, 'class') ?? '';
		if (/\blc-(legend|labels|tooltip)\b/.test(cls) && !inSvg) {
			parts.push(`html|${cls}|${textContent(node).trim().slice(0, 200)}`);
		}
		for (const c of node.children) walk(c, inSvg || tag === 'svg');
	};
	walk(root, false);
	return { body: parts.join('\n'), elements: parts.length };
}

const sha1 = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 16);

// ── Capture ──────────────────────────────────────────────────────────────────────────────────────

const EXAMPLES_DIR = new URL('../../src/examples/components/', import.meta.url);
const VIEWPORT = { width: 800, height: 600 };
const SEED = 1;

type Result = { hash?: string; elements?: number; settled?: boolean; error?: string; ms: number };

function listExamples(filter?: string) {
	const out: { component: string; example: string }[] = [];
	for (const dir of readdirSync(EXAMPLES_DIR, { withFileTypes: true })) {
		if (!dir.isDirectory()) continue;
		for (const file of readdirSync(new URL(`${dir.name}/`, EXAMPLES_DIR))) {
			if (!file.endsWith('.svelte')) continue;
			const key = `${dir.name}/${file.replace(/\.svelte$/, '')}`;
			if (filter && !key.toLowerCase().includes(filter.toLowerCase())) continue;
			out.push({ component: dir.name, example: file.replace(/\.svelte$/, '') });
		}
	}
	return out.sort((a, b) =>
		`${a.component}/${a.example}`.localeCompare(`${b.component}/${b.example}`)
	);
}

const SKIP = [
	// three.js through Threlte: needs WebGL
	/@layerchart\/webgl/
];

let asyncError: unknown;
process.on('unhandledRejection', (e) => (asyncError ??= e));
process.on('uncaughtException', (e) => (asyncError ??= e));

const tick = () => new Promise<void>((r) => setImmediate(r));

async function captureOne(component: string, example: string): Promise<Result> {
	const start = performance.now();
	const realStart = RealDate.now();
	const file = new URL(`${component}/${example}.svelte`, EXAMPLES_DIR);
	const source = readFileSync(file, 'utf8');
	if (SKIP.some((re) => re.test(source))) return { error: 'skipped: webgl', ms: 0 };

	seed = SEED;
	asyncError = undefined;
	let view: ReturnType<typeof render> | undefined;
	try {
		const { default: Example } = await import(file.href);
		view = render(Harness, {
			props: { Example, onerror: (e: unknown) => (asyncError ??= e) },
			viewport: VIEWPORT,
			theme: false
		});
		// Settle: let data load (promises), animations finish (frames), and the drawing stop changing
		let previous: string | undefined;
		for (let i = 0; i < 200; i++) {
			await tick();
			const idle = advance();
			flushSync();
			if (asyncError) throw asyncError;
			const current = fingerprint(view.root);
			// Something that never goes idle (an interval, a live stream) is captured once it stops
			// changing between steps, as the browser sweep does
			if (current.elements > 0 && current.body === previous && (idle || i >= 3)) {
				const result = {
					hash: sha1(current.body),
					elements: current.elements,
					ms: RealDate.now() - realStart
				};
				return idle ? result : { ...result, settled: false };
			}
			previous = current.body;
			// Waiting on I/O (data files) rather than time: give it real time
			if (idle && !current.elements && i > 20) await new Promise((r) => setImmediate(r));
		}
		const last = fingerprint(view.root);
		if (last.elements) {
			return {
				hash: sha1(last.body),
				elements: last.elements,
				settled: false,
				ms: RealDate.now() - realStart
			};
		}
		return { error: 'nothing drawn', ms: RealDate.now() - realStart };
	} catch (e) {
		const message = String((e as Error)?.message ?? e)
			.split('\n')[0]
			.slice(0, 160);
		return { error: message, ms: RealDate.now() - realStart };
	} finally {
		try {
			view?.destroy();
		} catch {}
		// Leave nothing behind for the next example.  Let its timers and frames run out rather than
		// dropping them: libraries keep state about what they've scheduled (ex. d3-timer's wake-up), and
		// would wait forever on a dropped one.  Whatever still repeats after that is cleared.
		advance();
		frameQueue = [];
		timers.clear();
		for (let i = 0; i < 3; i++) await tick();
		asyncError = undefined;
		void start;
	}
}

async function captureJobs(outPath: string, jobs: number, filter?: string) {
	const { spawn } = await import('node:child_process');
	const t0 = RealDate.now();
	const parts = await Promise.all(
		Array.from({ length: jobs }, (_, i) => {
			const part = `${outPath}.${i}`;
			const args = [process.argv[1], 'capture', part, '--shard', `${i}/${jobs}`, '--quiet'];
			if (filter) args.push('--filter', filter);
			return new Promise<string>((resolve, reject) => {
				const child = spawn(process.execPath, args, { stdio: 'inherit' });
				child.on('exit', (code) =>
					code === 0 ? resolve(part) : reject(new Error(`shard ${i} exited ${code}`))
				);
			});
		})
	);
	const results: Record<string, Result> = {};
	for (const part of parts) Object.assign(results, JSON.parse(readFileSync(part, 'utf8')).results);
	const sorted = Object.fromEntries(Object.entries(results).sort(([a], [b]) => a.localeCompare(b)));
	writeFileSync(
		outPath,
		JSON.stringify({ viewport: VIEWPORT, seed: SEED, results: sorted }, null, 2)
	);
	for (const part of parts) (await import('node:fs')).rmSync(part);
	summarize(sorted, RealDate.now() - t0, `${Object.keys(sorted).length} examples, ${jobs} jobs`);
	process.exit(0);
}

async function capture(outPath: string, filter?: string, repeat = 1, shard?: string) {
	let examples = listExamples(filter);
	if (shard) {
		const [i, n] = shard.split('/').map(Number);
		examples = examples.filter((_, index) => index % n === i);
	}
	const results: Record<string, Result & { unstable?: boolean }> = {};
	const t0 = RealDate.now();
	for (let r = 0; r < repeat; r++) {
		for (const { component, example } of examples) {
			const key = `${component}/${example}`;
			if (process.env.VERBOSE) {
				const heap = Math.round(process.memoryUsage().heapUsed / 1e6);
				process.stderr.write(`${key} heap=${heap}MB frames=${frameQueue.length}\n`);
			}
			const result = await captureOne(component, example);
			const prior = results[key];
			if (!prior) results[key] = result;
			else if (prior.hash !== result.hash) prior.unstable = true;
		}
	}
	const elapsed = RealDate.now() - t0;
	writeFileSync(outPath, JSON.stringify({ viewport: VIEWPORT, seed: SEED, results }, null, 2));
	if (!args.includes('--quiet'))
		summarize(results, elapsed, `${examples.length} examples × ${repeat}`);
	process.exit(0);
}

function summarize(
	results: Record<string, Result & { unstable?: boolean }>,
	elapsed: number,
	label: string
) {
	const all = Object.values(results);
	const ok = all.filter((r) => r.hash);
	const errors = all.filter((r) => r.error && !r.error.startsWith('skipped'));
	const skipped = all.filter((r) => r.error?.startsWith('skipped'));
	console.log(
		`${label} in ${(elapsed / 1000).toFixed(1)}s — ` +
			`${ok.length} captured (${ok.filter((r) => r.settled === false).length} unsettled, ` +
			`${ok.filter((r) => r.unstable).length} unstable across runs), ` +
			`${errors.length} failed, ${skipped.length} skipped`
	);
	const reasons = new Map<string, string[]>();
	for (const [key, r] of Object.entries(results)) {
		if (!r.error || r.error.startsWith('skipped')) continue;
		const reason = r.error.replace(/'[^']*'|"[^"]*"|`[^`]*`/g, '…').slice(0, 90);
		reasons.set(reason, [...(reasons.get(reason) ?? []), key]);
	}
	for (const [reason, keys] of [...reasons]
		.sort((a, b) => b[1].length - a[1].length)
		.slice(0, 25)) {
		console.log(`  ${String(keys.length).padStart(4)}  ${reason}   (ex. ${keys[0]})`);
	}
}

function compare(aPath: string, bPath: string) {
	const a = JSON.parse(readFileSync(aPath, 'utf8')).results;
	const b = JSON.parse(readFileSync(bPath, 'utf8')).results;
	const changed = Object.keys(b).filter(
		(k) => a[k]?.hash && b[k]?.hash && a[k].hash !== b[k].hash && !a[k].unstable && !b[k].unstable
	);
	for (const k of changed)
		console.log(`changed  ${k}  (${a[k].elements} → ${b[k].elements} elements)`);
	console.log(`${changed.length} changed`);
}

const [command, ...args] = process.argv.slice(2);
const flag = (name: string) => {
	const i = args.indexOf(name);
	return i >= 0 ? args[i + 1] : undefined;
};
if (command === 'capture' && flag('--jobs'))
	await captureJobs(args[0], Number(flag('--jobs')), flag('--filter'));
else if (command === 'capture') {
	await capture(args[0], flag('--filter'), Number(flag('--repeat') ?? 1), flag('--shard'));
} else if (command === 'compare') compare(args[0], args[1]);
else console.log('usage: capture <out.json> [--filter x] [--repeat n] | compare <a.json> <b.json>');
void join;
