/** Where a line may end: after a space, or one of these, or between characters of a script written without spaces */
const breaks =
  /[^\s\-/\u2010\u2013\u3000-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]+[\-/\u2010\u2013]*\s*|[\-/\u2010\u2013]+\s*|[\u3000-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]\s*|\s+/gu;

/**
 * Text broken into lines about as wide as one another, none (of more than a word) much wider than
 * `maxWidth`: ex. `'Samuel Merritt'` / `'University Bookstore'`, rather than its last word left on
 * its own.  At its own newlines too.
 */
export function wrapText(
  text: string,
  maxWidth: number,
  measure: (text: string) => number
): string[] {
  return text.split('\n').flatMap((line) => {
    const whole = line.trim();
    const total = measure(whole);
    if (!whole || !(total > maxWidth)) return whole ? [whole] : [];
    // (An `&` or dash on its own left at the end of a line, not the start of the next)
    const pieces: string[] = [];
    for (const piece of whole.match(breaks) ?? [whole]) {
      if (pieces.length && /^[&+·\-\u2010\u2013]$/.test(piece.trim()))
        pieces[pieces.length - 1] += piece;
      else pieces.push(piece);
    }
    if (pieces.length < 2) return [whole];

    // As wide as each would be, were they all the same
    const target = total / Math.ceil(total / maxWidth);
    // Where each piece starts and ends (without the space after it)
    let at = 0;
    const spans = pieces.map((piece) => {
      const start = at;
      const end = start + measure(piece.trimEnd());
      // (Spaces measured between letters, as they're dropped from the end of a line)
      at = end + (/\s$/.test(piece) ? measure('a a') - measure('aa') : 0);
      return { start, end };
    });
    // The least uneven lines ending at each piece, and where the last of them starts
    const best: { cost: number; from: number }[] = [];
    spans.forEach(({ end }, i) => {
      let least = { cost: Infinity, from: 0 };
      for (let from = 0; from <= i; from++) {
        const width = end - spans[from].start;
        let cost = (width - target) ** 2;
        // (A last line shorter than the others rather than longer)
        if (i === spans.length - 1) cost *= width < target ? 0.5 : 2;
        cost += from ? best[from - 1].cost : 0;
        if (cost < least.cost) least = { cost, from };
      }
      best.push(least);
    });
    const lines: string[] = [];
    for (let i = pieces.length - 1; i >= 0; i = best[i].from - 1) {
      lines.unshift(
        pieces
          .slice(best[i].from, i + 1)
          .join('')
          .trim()
      );
    }
    return lines;
  });
}
