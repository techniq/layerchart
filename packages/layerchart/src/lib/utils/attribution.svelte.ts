import { untrack } from 'svelte';

/** Who made something a chart draws (ex. its map tiles, or its data) */
export type AttributionCredit = {
  label: string;
  /** Where to read more (ex. its license) */
  href?: string;
};

/**
 * Credits, each a label and its link, or as one string: text, or the HTML tile services describe
 * theirs with (ex. `© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>`), read
 * for its text and links alone
 */
export type AttributionCredits = string | AttributionCredit[];

type Source = () => AttributionCredits | undefined;

/** What the marks of a chart say to credit, as they're mounted, for its `Attribution` */
class AttributionSources {
  #sources = $state.raw<Source[]>([]);

  add(source: Source) {
    // (Not following the sources already there: a mark's effect adds it)
    this.#sources = [...untrack(() => this.#sources), source];
    return () => {
      this.#sources = untrack(() => this.#sources).filter((s) => s !== source);
    };
  }

  get current(): (string | AttributionCredit)[] {
    return this.#sources.flatMap<string | AttributionCredit>((source) => source() ?? []);
  }
}

/** By chart, rather than on it, for only those drawing something to credit to have */
const chartSources = new WeakMap<object, AttributionSources>();

export function attributionSources(chart: object) {
  let sources = chartSources.get(chart);
  if (!sources) chartSources.set(chart, (sources = new AttributionSources()));
  return sources;
}
