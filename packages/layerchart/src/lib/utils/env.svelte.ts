/**
 * Whether this code was compiled for server rendering (Svelte's `generate: 'server'` output), where
 * effects never run.
 *
 * Prefer this over `typeof window === 'undefined'` to ask "will effects run?". That check is also
 * true for client-compiled code with no `window`: a Svelte custom renderer in Node (ex. rendering
 * to an image or a device), or a Web Worker. There, effects do run, and treating it as SSR leaves
 * charts unrendered or frozen at their first values.
 *
 * Works without any bundler configuration: a server build compiles `$effect.root` to a no-op, while
 * a client build runs its callback immediately.
 */
export const isServer = (() => {
  let effectsRun = false;
  $effect.root(() => {
    effectsRun = true;
  })();
  return !effectsRun;
})();
