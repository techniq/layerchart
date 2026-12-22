import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';

import BracketHarness from '$lib/tests/BracketHarness.svelte';
import type { BracketLayout } from '$lib/utils/bracket.js';

/** Each layout `Bracket` hands out, as the chart goes from 400 to 600 wide */
async function layoutsOnResize(bracketProps: Record<string, any>) {
  const layouts: BracketLayout<any>[] = [];
  const onlayout = (layout: BracketLayout<any>) => {
    if (layouts.at(-1) !== layout) layouts.push(layout);
  };
  let chartWidth = 0;
  const onwidth = (width: number) => (chartWidth = width);
  const screen = render(BracketHarness, { bracketProps, onlayout, onwidth });
  await expect.poll(() => layouts.at(-1)?.width).toBe(bracketProps.nodeSize ? 200 : 400);
  const before = layouts.at(-1)!;
  const container = screen.container.querySelector<HTMLElement>('.bracket-container')!;
  container.style.width = '600px';
  // Wait for the chart to see the new size, then a frame more for any layout to follow
  await expect.poll(() => chartWidth).toBe(600);
  await new Promise((resolve) => requestAnimationFrame(resolve));
  screen.unmount();
  return { before, after: layouts.at(-1)! };
}

describe('Bracket', () => {
  it('fits the chart, laying out again as it resizes', async () => {
    const { before, after } = await layoutsOnResize({});
    expect(before.width).toBe(400);
    expect(after.width).toBe(600);
  });

  it('keeps its layout as the chart resizes with `nodeSize`', async () => {
    const { before, after } = await layoutsOnResize({ nodeSize: [100, 40] });
    expect(after).toBe(before);
    expect(after.width).toBe(200);
  });
});
