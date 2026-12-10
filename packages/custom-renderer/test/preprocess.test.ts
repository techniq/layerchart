import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { compile } from 'svelte/compiler';

import { removeDomOnly } from '../src/preprocess.ts';

const source = readFileSync(new URL('./fixtures/Directives.svelte', import.meta.url), 'utf8');
const renderer = new URL('../src/renderer.ts', import.meta.url).pathname;

test('custom renderers refuse DOM-only directives', () => {
  assert.throws(
    () => compile(source, { experimental: { customRenderer: renderer } }),
    /not compatible with `customRenderer`/
  );
});

test('removeDomOnly strips transitions and element bindings, keeping bind:this', () => {
  const result = removeDomOnly(source);
  assert.ok(result);
  assert.doesNotMatch(result.code, /in:fade|out:fade|transition:fade|bind:clientWidth/);
  assert.match(result.code, /bind:this=\{ref\}/);
  compile(result.code, { experimental: { customRenderer: renderer } });
});

test('removeDomOnly keeps component bindings and skips files without directives', () => {
  const withComponent = `<script>import C from './C.svelte'; let v = $state();</script><C bind:value={v} />`;
  assert.equal(removeDomOnly(withComponent), undefined);
  assert.equal(removeDomOnly('<rect width={10} />'), undefined);
});
