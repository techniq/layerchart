import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';
import { compile, compileModule, type CompileOptions, type Warning } from 'svelte/compiler';

import { removeDomOnly } from './preprocess.ts';

export type RegisterOptions = {
  /**
   * Absolute path of the renderer module (its default export is `createRenderer(…)`).  Defaults to
   * this package's SVG tree renderer.
   */
  renderer?: string;
  /** Called with compiler warnings.  Ignored by default (they're mostly about library code) */
  onwarn?: (warning: Warning) => void;
  /** Extra compiler options (ex. `{ experimental: { async: true } }`) */
  compilerOptions?: Pick<CompileOptions, 'experimental' | 'dev' | 'runes'>;
};

/**
 * `svelte-custom-renderer`: Svelte resolves its client runtime under it, instead of the server one.
 * `svelte`: component libraries export their `.svelte` files under it (as bundlers resolve them).
 */
const CONDITIONS = ['svelte-custom-renderer', 'svelte'];

let registered = false;

/**
 * Let Node import Svelte components rendered with a custom renderer, without a bundler:
 *
 * - `.svelte` files compile on load with `experimental.customRenderer`, after `removeDomOnly`
 *   (`<script lang="ts">` is fine)
 * - rune modules (`.svelte.js`, `.svelte.ts`) compile with `compileModule`
 * - the `svelte-custom-renderer` and `svelte` conditions are added, so `svelte` resolves to its
 *   client runtime and component libraries to their components, without `--conditions`
 *
 * Call it before importing any component — static imports are linked before the importing module
 * runs, so import components dynamically after this (or use `--import @layerchart/custom-renderer/register`).
 */
export function register(options: RegisterOptions = {}): void {
  if (registered) return;
  registered = true;
  const renderer = options.renderer ?? fileURLToPath(new URL('./renderer.js', import.meta.url));
  const rendererPath = renderer.endsWith('.js') && !exists(renderer) ? swapExt(renderer) : renderer;

  registerHooks({
    resolve(specifier, context, nextResolve) {
      const missing = CONDITIONS.filter((c) => !context.conditions.includes(c));
      const conditions = missing.length ? [...context.conditions, ...missing] : context.conditions;
      return nextResolve(specifier, { ...context, conditions });
    },

    load(url, context, nextLoad) {
      if (!url.startsWith('file:')) return nextLoad(url, context);
      const path = url.split('?')[0];
      if (path.endsWith('.svelte')) {
        const filename = fileURLToPath(path);
        const source = readFileSync(filename, 'utf8');
        const { js, warnings } = compile(removeDomOnly(source, filename)?.code ?? source, {
          filename,
          generate: 'client',
          discloseVersion: false,
          css: 'external',
          ...options.compilerOptions,
          experimental: { ...options.compilerOptions?.experimental, customRenderer: rendererPath },
        });
        if (options.onwarn) warnings.forEach(options.onwarn);
        return { format: 'module', source: js.code, shortCircuit: true };
      }
      if (path.endsWith('.svelte.js') || path.endsWith('.svelte.ts')) {
        const filename = fileURLToPath(path);
        let source = readFileSync(filename, 'utf8');
        if (path.endsWith('.ts')) source = stripTypes(source);
        const { js, warnings } = compileModule(source, {
          filename,
          generate: 'client',
          dev: options.compilerOptions?.dev,
          experimental: { async: options.compilerOptions?.experimental?.async },
        });
        if (options.onwarn) warnings.forEach(options.onwarn);
        return { format: 'module', source: js.code, shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
}

function exists(path: string): boolean {
  try {
    readFileSync(path);
    return true;
  } catch {
    return false;
  }
}

/** Running from source (`.ts`), the built `.js` renderer doesn't exist */
function swapExt(path: string): string {
  return path.replace(/\.js$/, '.ts');
}

/** Node's type stripping, without its "experimental" warning */
function stripTypes(source: string): string {
  const emit = process.emitWarning;
  process.emitWarning = ((warning: string | Error, ...rest: never[]) => {
    if (!String(warning).includes('stripTypeScriptTypes')) emit.call(process, warning, ...rest);
  }) as typeof emit;
  try {
    return stripTypeScriptTypes(source);
  } finally {
    process.emitWarning = emit;
  }
}
