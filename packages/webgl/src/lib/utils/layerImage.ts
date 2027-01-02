import type { LayerImageTarget } from 'layerchart/utils/layerImage';

/**
 * Draw a `WebGL` layer for an exported image: its scene, then what's over it (markers and labels),
 * as they are on the page.  `render` draws a frame and returns its canvas, to be read right away:
 * the browser clears a WebGL canvas once it's shown.
 */
export async function drawLayerImage(
  layer: Element,
  { ctx, drawSvg }: LayerImageTarget,
  render: () => HTMLCanvasElement
) {
  const { width, height } = layer.getBoundingClientRect();
  ctx.drawImage(render(), 0, 0, width, height);

  const markers = layer.querySelector<SVGSVGElement>('.lc-webgl-markers');
  if (markers?.childElementCount) await drawSvg(markers);

  // (Drawn here rather than by `drawSvg`, which can't use the page's web fonts)
  for (const label of layer.querySelectorAll<SVGTextElement>('.lc-webgl-path-labels > text')) {
    drawPathLabel(ctx, label);
  }

  const labels = layer.querySelector('.lc-webgl-labels');
  if (!labels) return;
  const origin = labels.getBoundingClientRect();
  for (const label of labels.children) drawLabel(ctx, label as HTMLElement, origin);
}

/** Set `ctx` to draw text in an element's font */
function setFont(ctx: CanvasRenderingContext2D, style: CSSStyleDeclaration) {
  ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  ctx.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
}

/** Draw a label along a path (see `PathLabel`), each letter where the page has it */
function drawPathLabel(ctx: CanvasRenderingContext2D, label: SVGTextElement) {
  const style = getComputedStyle(label);
  const opacity = Number(style.opacity);
  const matrix = label.transform.baseVal.consolidate()?.matrix;
  if (!opacity || style.visibility === 'hidden' || style.display === 'none') return;

  ctx.save();
  ctx.globalAlpha *= opacity;
  if (matrix) ctx.transform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f);
  setFont(ctx, style);
  ctx.letterSpacing = '0px';
  ctx.fillStyle = style.fill;
  ctx.lineJoin = 'round';
  const strokeWidth = style.stroke === 'none' ? 0 : parseFloat(style.strokeWidth) || 0;
  if (strokeWidth) {
    ctx.strokeStyle = style.stroke;
    ctx.lineWidth = strokeWidth;
  }

  // (The letters' own element, as the label's has whitespace around it that isn't laid out)
  const letters = label.querySelector('textPath');
  const text = letters?.textContent ?? '';
  const count = letters?.getNumberOfChars() ?? 0;
  // The path runs through the middle of its lowercase letters
  const baseline = ctx.measureText('x').actualBoundingBoxAscent / 2;
  // All its halo, then its letters, so one letter's halo doesn't cover the next
  for (const draw of strokeWidth
    ? (['strokeText', 'fillText'] as const)
    : (['fillText'] as const)) {
    let index = 0;
    for (const letter of text) {
      if (index >= count) break;
      const { x, y } = letters!.getStartPositionOfChar(index);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((letters!.getRotationOfChar(index) * Math.PI) / 180);
      ctx[draw](letter, 0, baseline);
      ctx.restore();
      index += letter.length;
    }
  }
  ctx.restore();
}

/** Draw a label's text or icon as the page lays it out, `origin` its layer's corner on the page */
function drawLabel(ctx: CanvasRenderingContext2D, label: HTMLElement, origin: DOMRect) {
  const style = getComputedStyle(label);
  const opacity = Number(style.opacity);
  if (!opacity || style.visibility === 'hidden' || style.display === 'none') return;
  // Moved, turned, and grown from the layer's corner
  const matrix = new DOMMatrix(style.transform);
  if (!(matrix.a * matrix.d - matrix.b * matrix.c)) return;

  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.transform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f);

  const image = label.querySelector('img');
  if (image) {
    if (image.complete && image.naturalWidth) {
      ctx.drawImage(image, 0, 0, image.offsetWidth, image.offsetHeight);
    }
  } else {
    setFont(ctx, style);
    ctx.textAlign = 'center';
    ctx.fillStyle = style.webkitTextFillColor;
    ctx.strokeStyle = style.webkitTextStrokeColor;
    const strokeWidth = parseFloat(style.webkitTextStrokeWidth) || 0;
    if (strokeWidth) ctx.lineWidth = strokeWidth;
    const strokeFirst = style.paintOrder.startsWith('stroke');
    // Rounded, as the browser does to place a line's letters
    const metrics = ctx.measureText('');
    const ascent = Math.round(metrics.fontBoundingBoxAscent);
    const descent = Math.round(metrics.fontBoundingBoxDescent);

    const inverse = matrix.inverse();
    // Turned or not, the middle of some text is the middle of its bounds on the page
    const middle = (range: Range) => {
      const { left, right, top, bottom } = range.getBoundingClientRect();
      return inverse.transformPoint({
        x: (left + right) / 2 - origin.left,
        y: (top + bottom) / 2 - origin.top,
      });
    };
    for (const { text, x, y } of textLines(label, middle)) {
      const line = transformText(text, style.textTransform);
      const baseline = y + (ascent - descent) / 2;
      if (!strokeFirst) ctx.fillText(line, x, baseline);
      if (strokeWidth) ctx.strokeText(line, x, baseline);
      if (strokeFirst) ctx.fillText(line, x, baseline);
    }
  }
  ctx.restore();
}

/** A label's lines of text as the page breaks them, each with its `middle` */
function textLines(label: HTMLElement, middle: (range: Range) => DOMPoint) {
  const lines: { text: string; x: number; y: number }[] = [];
  const range = document.createRange();
  for (const node of label.childNodes) {
    if (!(node instanceof Text)) continue;
    const add = (start: number, end: number) => {
      const line = node.data.slice(start, end);
      const text = line.trim();
      if (!text) return;
      range.setStart(node, start + line.indexOf(text));
      range.setEnd(node, start + line.indexOf(text) + text.length);
      const { x, y } = middle(range);
      lines.push({ text, x, y });
    };

    let start = 0;
    range.selectNodeContents(node);
    if (range.getClientRects().length > 1) {
      // Broken into lines: one starts at each character lower than the last
      let last: number | undefined;
      for (const { index, 0: character } of node.data.matchAll(/\S/gu)) {
        range.setStart(node, index);
        range.setEnd(node, index + character.length);
        const { y } = middle(range);
        if (last != null && y > last + 1) {
          add(start, index);
          start = index;
        }
        last = y;
      }
    }
    add(start, node.data.length);
  }
  return lines;
}

function transformText(text: string, transform: string) {
  if (transform === 'uppercase') return text.toLocaleUpperCase();
  if (transform === 'lowercase') return text.toLocaleLowerCase();
  if (transform === 'capitalize') return text.replace(/(^|\s)\S/g, (c) => c.toLocaleUpperCase());
  return text;
}
