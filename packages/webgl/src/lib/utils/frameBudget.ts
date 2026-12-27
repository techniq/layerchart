/**
 * Work done a little at a time, page-wide: as a 3D view moves, tiles arrive by the dozen, each
 * decoded and drawn on the main thread for 10–30ms, and taken as they come they'd land in one
 * frame together and stall it.  Each waits its turn (`nextTurn`): given once the next frame's
 * drawn, one after another until `budget` ms of it are used up, the rest after the one after.
 * Work for `later` (ex. tiles loaded ahead of the view getting to them) waits behind all the rest.
 */

/** Milliseconds of turns a frame */
const budget = 8;

type Waiting = {
  resolve: () => void;
  reject: (reason: unknown) => void;
  wanted?: () => boolean;
};
const queue: Waiting[] = [];
/** Those waiting for turns no others want */
const laterQueue: Waiting[] = [];
/** Whether those waiting have turns coming (after a frame) */
let running = false;
/** When this frame's turns began */
let started = 0;
let channel: MessageChannel | null = null;

/** Thrown to work no longer wanted by the time its turn came */
export class TurnDropped extends Error {
  constructor() {
    super('No longer wanted');
    this.name = 'TurnDropped';
  }
}

/**
 * Wait for a turn to do some work, after a frame with time for it (`later`, once all else waiting
 * has had its turn): rejected with `TurnDropped` if `wanted` says it no longer is by then
 */
export function nextTurn(
  wanted?: () => boolean,
  { later = false }: { later?: boolean } = {}
): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  return new Promise((resolve, reject) => {
    (later ? laterQueue : queue).push({ resolve, reject, wanted });
    if (running) return;
    running = true;
    afterFrame();
  });
}

/** A task to give this frame's turns in, once it's drawn */
function post() {
  if (!channel) {
    channel = new MessageChannel();
    channel.port1.onmessage = turn;
  }
  channel.port2.postMessage(null);
}

/**
 * Once the next frame's drawn, or a little while on where none is (ex. the page hidden, or in a
 * frame offscreen)
 */
function afterFrame() {
  let waiting = true;
  const go = () => {
    if (!waiting) return;
    waiting = false;
    post();
  };
  requestAnimationFrame(go);
  setTimeout(go, 50);
}

/** This frame's turns, timed from after it's drawn (as this task follows it) */
function turn() {
  started = performance.now();
  give();
}

/**
 * Give the next turn, and once its work's done (resumed in a microtask, the next queued after it),
 * the next, while there's time left this frame
 */
function give() {
  if (performance.now() - started > budget) return afterFrame();
  let next: Waiting | undefined;
  while ((next = queue.shift() ?? laterQueue.shift())) {
    if (!next.wanted || next.wanted()) break;
    next.reject(new TurnDropped());
  }
  if (!next) {
    running = false;
    return;
  }
  next.resolve();
  queueMicrotask(give);
}
