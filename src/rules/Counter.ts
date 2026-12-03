import { buildRanges, engineFor, mergeRanges } from "./engine";
import type { Counts, Engine, Range, Rule } from "./types";
import { getCitationCount, getFootnoteCount, getSentenceCount, getWordCount } from "../utils/StatUtils";

export interface Masked {
  /** The text with every left-out character (except line breaks) turned into a space. */
  masked: string;
  /** How many characters the rules left out. */
  removed: number;
  ranges: Range[];
}

/**
 * The rules, compiled one time. Every count in the plugin goes through here:
 * status bar, section counts, Daily, Total, folder counts and the API.
 */
export class Counter {
  readonly engines: Engine[] = [];
  /** Rule id -> why the rule does not count (empty field, bad regex, paused). */
  readonly problems = new Map<string, string>();
  private lineCache = new Map<string, number>();

  constructor(rules: Rule[]) {
    for (const rule of rules) {
      if (!rule.on) continue;
      if (rule.paused && rule.advanced) {
        this.problems.set(rule.id, "Paused: the regex was too slow on the long test note.");
        continue;
      }
      const r = engineFor(rule);
      if (r.engine) this.engines.push(r.engine);
      else this.problems.set(rule.id, r.error ?? "This rule does not work.");
    }
  }

  get empty(): boolean {
    return this.engines.length === 0;
  }

  ranges(text: string): Range[] {
    if (this.empty || !text) return [];
    return mergeRanges(buildRanges(text, this.engines));
  }

  mask(text: string): Masked {
    const ranges = this.ranges(text);
    if (!ranges.length) return { masked: text, removed: 0, ranges };
    let out = "";
    let pos = 0;
    let removed = 0;
    for (const [a, b] of ranges) {
      out += text.slice(pos, a);
      const cut = text.slice(a, b);
      out += cut.replace(/[^\n]/g, " ");
      removed += cut.length;
      pos = b;
    }
    out += text.slice(pos);
    return { masked: out, removed, ranges };
  }

  words(text: string): number {
    return getWordCount(this.mask(text).masked);
  }

  counts(text: string, pageWords: number): Counts {
    const { masked, removed } = this.mask(text);
    const words = getWordCount(masked);
    return {
      words,
      characters: text.length - removed,
      sentences: getSentenceCount(masked),
      footnotes: getFootnoteCount(masked),
      citations: getCitationCount(masked),
      pages: parseFloat((words / (pageWords || 300)).toFixed(1)),
    };
  }

  /** Words on each line, with the rules applied to the whole note first (blocks span lines). */
  lineWords(doc: string): number[] {
    const lines = this.mask(doc).masked.split(/\r\n?|\n/);
    if (this.lineCache.size > 20000) this.lineCache.clear();
    return lines.map((line) => {
      let n = this.lineCache.get(line);
      if (n === undefined) {
        n = getWordCount(line);
        this.lineCache.set(line, n);
      }
      return n;
    });
  }

  /** Words left out by each rule (for the settings test box). */
  perRule(text: string): Map<string, number> {
    const out = new Map<string, number>();
    if (this.empty) return out;
    for (const [a, b, id] of buildRanges(text, this.engines)) {
      out.set(id, (out.get(id) ?? 0) + getWordCount(text.slice(a, b)));
    }
    return out;
  }
}
