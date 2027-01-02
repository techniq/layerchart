import { afterEach, describe, expect, it } from 'vitest';

// Only the canvas marks, as a chart imported from `layerchart/canvas` bundles them: anything else
// here could bring the styles along
import './Circle/Circle.canvas.svelte';
import './Ellipse/Ellipse.canvas.svelte';
import './Line/Line.canvas.svelte';
import './Path/Path.canvas.svelte';
import './Polygon/Polygon.canvas.svelte';
import './Rect/Rect.canvas.svelte';
import './Text/Text.canvas.svelte';
// Drawn with a `Path`, whose styles are bundled after theirs
import './Trail/Trail.canvas.svelte';
import './Vector/Vector.canvas.svelte';

const color = 'rgb(255, 0, 0)';

/** What a canvas mark is drawn with, read off an `<svg>` with its class as `getComputedStyles` does */
function stylesOf(className: string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', className);
  svg.style.setProperty('--color-surface-content', color);
  document.body.append(svg);
  const { fill, stroke } = getComputedStyle(svg);
  return { fill, stroke };
}

afterEach(() => document.body.replaceChildren());

describe('default styles of canvas marks, without their svg variants', () => {
  it('strokes a path, rather than filling it', () => {
    expect(stylesOf('lc-path')).toEqual({ fill: 'rgba(0, 0, 0, 0)', stroke: color });
  });

  it('strokes a line', () => {
    expect(stylesOf('lc-line').stroke).toBe(color);
  });

  it.each(['circle', 'ellipse', 'polygon', 'rect', 'text'])('fills a %s', (mark) => {
    expect(stylesOf(`lc-${mark}`)).toEqual({ fill: color, stroke: 'none' });
  });

  it.each(['trail', 'vector-filled'])('fills a %s, over the path it is drawn with', (mark) => {
    const before = stylesOf(`lc-path lc-${mark}`);
    // Whichever is bundled last
    const styles = [...document.head.querySelectorAll('style')].filter((style) =>
      style.textContent?.includes('.lc-path)')
    );
    expect(styles.length).toBeGreaterThan(0);
    document.head.append(...styles);

    expect(before.fill).toBe(color);
    expect(stylesOf(`lc-path lc-${mark}`).fill).toBe(color);
  });
});
