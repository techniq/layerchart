import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';

import GradientProbe from './__fixtures__/GradientProbe.svelte';

/** The CSS gradient an `Html` layer's `LinearGradient` hands its children */
async function htmlGradient(props: Record<string, any>) {
  let gradient: string | undefined;
  render(GradientProbe, { gradientProps: props, onGradient: (g: string) => (gradient = g) });
  await expect.poll(() => gradient).toBeTruthy();
  return gradient!;
}

describe('LinearGradient (Html)', () => {
  it('runs across by default', async () => {
    expect(await htmlGradient({})).toBe('linear-gradient(to right, red 0%, blue 100%)');
  });

  it('runs corner to corner stretched with the box, as SVG lays it out', async () => {
    expect(await htmlGradient({ x1: '0%', y1: '0%', x2: '100%', y2: '100%' })).toBe(
      'linear-gradient(to bottom right, red 0%, blue 100%)'
    );
  });

  it('places its stops between its ends', async () => {
    expect(await htmlGradient({ x1: '25%', x2: '75%' })).toBe(
      'linear-gradient(to right, red 25%, blue 75%)'
    );
  });

  it('takes numeric stop offsets as fractions', async () => {
    expect(
      await htmlGradient({
        vertical: true,
        stops: [
          [0.3, 'red'],
          [0.3, 'blue'],
        ],
      })
    ).toBe('linear-gradient(to bottom, red 30%, blue 30%)');
  });
});
