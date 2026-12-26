/**
 * Work done a little at a time, page-wide: as a 3D view moves, tiles arrive by the dozen, each
 * decoded and drawn on the main thread for 10–30ms, and taken as they come they'd land in one
 * frame together and stall it.  Each waits its turn (`nextTurn`): given at once while this
 * frame's had less than `budget` ms of them, else once the next frame's drawn, one after another
 * until that one's `budget` is used up too.  Work for `later` (ex. tiles loaded ahead of the view
 * getting to them) waits behind all the rest.
 */

/** Milliseconds of turns a frame */
const budget = 8;
/** As long as a frame takes: since the last turn, a new frame's begun */
const frame = 16;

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
/** When this frame's turns began, and when the last was given */
let started = -Infinity;
let last = -Infinity;
let channel: MessageChannel | null = null;

/** Thrown to work no longer wanted by the time its turn came */
export class TurnDropped extends Error {
  constructor() {
    super('No longer wanted');
    this.name = 'TurnDropped';
  }
}

/**
 * Wait for a turn to do some work: at once while there's time for it this frame, else once
 * there is after a frame (`later`, once all else waiting has had its turn), or rejected with
 * `TurnDropped` if `wanted` says it no longer is by then
 */
export function nextTurn(
  wanted?: () => boolean,
  { later = false }: { later?: boolean } = {}
): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  const now = performance.now();
  if (!running) {
    if (now - last > frame) started = now;
    if (now - started <= budget) {
      last = now;
      return Promise.resolve();
    }
  }
  return new Promise((resolve, reject) => {
    (later ? laterQueue : queue).push({ resolve, reject, wanted });
    if (!running) {
      running = true;
      afterFrame();
    }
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
  const now = performance.now();
  if (now - started > budget) return afterFrame();
  let next: Waiting | undefined;
  while ((next = queue.shift() ?? laterQueue.shift())) {
    if (!next.wanted || next.wanted()) break;
    next.reject(new TurnDropped());
  }
  if (!next) {
    running = false;
    return;
  }
  last = now;
  next.resolve();
  queueMicrotask(give);
}
