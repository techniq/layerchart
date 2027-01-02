import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import SiblingOrderHarness from '$lib/tests/SiblingOrderHarness.svelte';

describe('siblingPosition', () => {
  it('orders children as declared, those mounted later too', async () => {
    const { container, rerender } = render(SiblingOrderHarness, { a: false, c: false });
    const order = () => container.querySelector('output')!.textContent;
    await expect.poll(order).toBe('bdxy');
    await rerender({ c: true });
    await expect.poll(order).toBe('bcdxy');
    await rerender({ a: true });
    await expect.poll(order).toBe('abcdxy');
    await rerender({ c: false });
    await expect.poll(order).toBe('abdxy');
    await rerender({ c: true, names: ['x', 'z', 'y'] });
    await expect.poll(order).toBe('abcdxzy');
  });
});
