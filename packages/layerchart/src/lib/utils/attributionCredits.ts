import type { AttributionCredit } from './attribution.svelte.js';

const entities: Record<string, string> = {
  amp: '&',
  apos: "'",
  copy: '©',
  gt: '>',
  lt: '<',
  mdash: '—',
  middot: '·',
  nbsp: ' ',
  ndash: '–',
  quot: '"',
  reg: '®',
};

function decodeEntities(text: string) {
  return text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (entity, decimal, hex, name) => {
    if (name) return entities[name.toLowerCase()] ?? entity;
    const code = decimal ? Number(decimal) : parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });
}

/** HTML's text, without its tags */
function textOf(html: string) {
  return decodeEntities(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ');
}

/** Text trimmed of what separates it from the credits beside it */
function trimCredit(text: string) {
  return text.replace(/^[\s,;|·•—–]+|[\s,;|·•—–]+$/g, '');
}

/** An `<a>`'s link, if it's to a web page (rather than ex. `javascript:`) */
function hrefOf(attributes: string) {
  const [, double, single, bare] =
    /(?:^|\s)href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(attributes) ?? [];
  const href = decodeEntities(double ?? single ?? bare ?? '').trim();
  return /^https?:\/\//i.test(href) ? href : undefined;
}

/**
 * The credits in a tile service's `attribution`: each link, with the text about it (ex. `© ` before
 * and ` contributors` after) but not the words joining them, or all of it when there are none.  Only its text and links are read,
 * so whatever else the HTML has never reaches the page, and it's the same without a DOM (SSR).
 */
export function parseAttribution(html: string): AttributionCredit[] {
  // Text before the first link, then each link's attributes, its text, and the text after it
  const [first, ...parts] = html.split(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/i);
  if (!parts.length) {
    const label = trimCredit(textOf(first));
    return label ? [{ label }] : [];
  }

  const credits: AttributionCredit[] = [];
  let before = textOf(first);
  for (let i = 0; i < parts.length; i += 3) {
    const after = textOf(parts[i + 2]);
    // Between two links, what's up to a separator (or the next ©) is of the first
    const last = i + 3 >= parts.length;
    const end = last ? after.length : after.search(/[,;|·•©]/);
    const label = trimCredit(before + textOf(parts[i + 1]) + (end > 0 ? after.slice(0, end) : ''));
    // Of the next, only a © and such, not the words joining them (ex. `Data from`)
    before = last ? '' : after.slice(Math.max(end, 0)).replace(/[\p{L}\d:]+\s*/gu, '');
    if (label) credits.push({ label, href: hrefOf(parts[i]) });
  }
  return credits;
}

/** What tells one credit from another: where it links to, or its label */
function creditKey({ label, href }: AttributionCredit) {
  return (href?.replace(/^https?:\/\/(www\.)?|\/$/gi, '') ?? label).toLowerCase();
}

/** Credits from several places as one list, each once (ex. two services' of the same data) */
export function mergeCredits(credits: (string | AttributionCredit)[]): AttributionCredit[] {
  const merged = new Map<string, AttributionCredit>();
  for (const given of credits) {
    for (const credit of typeof given === 'string' ? parseAttribution(given) : [given]) {
      const key = creditKey(credit);
      if (!merged.has(key)) merged.set(key, credit);
    }
  }
  return [...merged.values()];
}
