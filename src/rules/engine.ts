import type { Engine, Range, Rule } from "./types";

/** Text the user typed, as a regex that matches only that text. */
export function rxEsc(s: string): string {
  return String(s).replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

function lineRx(mode: string | undefined, text: string | undefined): string {
  const e = rxEsc(String(text ?? "").trim());
  if (mode === "exactly") return "^\\s*" + e + "\\s*$";
  if (mode === "ends") return e + "\\s*$";
  if (mode === "contains") return e;
  return "^\\s*" + e;
}

const TEXT_END: Record<string, boolean> = { begins: true, exactly: true, ends: true, contains: true };

export function endNeedsText(mode: string | undefined): boolean {
  return !!TEXT_END[mode ?? ""];
}

export function engineKind(rule: Rule): Engine["kind"] {
  if (rule.kind === "code") return "code";
  if (rule.kind === "section") return "block";
  if (rule.kind === "lines") return "line";
  return "text";
}

function cleanFlags(flags: string | undefined): string {
  const seen = new Set<string>();
  for (const f of String(flags ?? "")) if ("imsu".includes(f)) seen.add(f);
  return [...seen].join("");
}

export interface EngineResult {
  engine?: Engine;
  error?: string;
  /** True when the rule uses the user's own regex: it must pass the speed test first. */
  custom?: boolean;
}

/** The regex that the plain fields of a rule stand for. */
export function plainEngine(rule: Rule): EngineResult {
  const id = rule.id;
  switch (rule.kind) {
    case "code": {
      const langs = String(rule.langs ?? "").trim();
      if (!rule.every && !langs) return { error: "Type a language, for example easy-tikz." };
      return { engine: { id, kind: "code", langs: rule.every ? "*" : langs } };
    }
    case "section": {
      if (!String(rule.start ?? "").trim()) {
        const verb = rule.startMode === "exactly" ? "is" : rule.startMode === "contains" ? "contains" : "begins with";
        return { error: `Type the text that the first line ${verb}.` };
      }
      const endMode = rule.endMode ?? "empty";
      if (endNeedsText(endMode) && !String(rule.end ?? "").trim()) return { error: "Type the text for the end line." };
      const end = endNeedsText(endMode)
        ? lineRx(endMode, rule.end)
        : endMode === "empty"
          ? "^\\s*$"
          : endMode === "heading"
            ? "^#{1,6}\\s"
            : "(?!)";
      return {
        engine: {
          id,
          kind: "block",
          start: lineRx(rule.startMode ?? "begins", rule.start),
          end,
          sameLine: endNeedsText(endMode),
          endExclusive: endMode === "heading",
          flags: "",
        },
      };
    }
    case "lines": {
      if (rule.mode === "tags") return { engine: { id, kind: "line", pattern: "^\\s*(?:#[\\w/-]+\\s*)+$", flags: "" } };
      if (!String(rule.text ?? "").trim()) {
        const verb = rule.mode === "begins" ? "begin with" : rule.mode === "ends" ? "end with" : rule.mode === "exactly" ? "are" : "contain";
        return { error: `Type the text the lines ${verb}.` };
      }
      return { engine: { id, kind: "line", pattern: lineRx(rule.mode ?? "contains", rule.text), flags: "" } };
    }
    case "between": {
      if (!rule.from || !rule.to) return { error: "Type both marks, for example $ and $." };
      return { engine: { id, kind: "text", pattern: rxEsc(rule.from) + (rule.across ? "[\\s\\S]*?" : "[^\\n]*?") + rxEsc(rule.to), flags: "" } };
    }
    case "words": {
      const list = String(rule.words ?? "").split(",").map((w) => w.trim()).filter(Boolean);
      if (!list.length) return { error: "Type one or more words, with commas between them." };
      // No lookbehind (iOS before 16.4 has none): the character before the word is matched, the word is group 1.
      return { engine: { id, kind: "text", pattern: "(?:^|[^\\p{L}\\p{M}\\p{N}])(" + list.map(rxEsc).join("|") + ")(?![\\p{L}\\p{M}\\p{N}])", flags: "iu", group: 1 } };
    }
    case "frontmatter":
      return { engine: { id, kind: "text", pattern: "^---\\r?\\n[\\s\\S]*?\\r?\\n---(?=\\r?\\n|$)", flags: "" } };
  }
  return { error: "Unknown rule." };
}

/** The engine for a rule: from its plain fields, or from the user's own regex. */
export function engineFor(rule: Rule): EngineResult {
  if (!rule.advanced || rule.kind === "code") return plainEngine(rule);
  const kind = engineKind(rule);
  const rx = rule.rx ?? {};
  const flags = cleanFlags(rx.flags);
  try {
    if (kind === "block") {
      if (!rx.start) return { error: "The start regex is empty." };
      new RegExp(rx.start, flags);
      new RegExp(rx.end || "(?!)", flags);
      return { custom: true, engine: { id: rule.id, kind, start: rx.start, end: rx.end || "(?!)", sameLine: true, flags } };
    }
    if (!rx.pattern) return { error: "The regex is empty." };
    new RegExp(rx.pattern, (kind === "text" ? "g" : "") + flags);
    return { custom: true, engine: { id: rule.id, kind, pattern: rx.pattern, flags } };
  } catch (e) {
    return { error: "This is not a valid regex: " + (e instanceof Error ? e.message : String(e)) };
  }
}

/** The regex fields to start from when the user turns on "Write my own regex". */
export function regexOf(rule: Rule): { start?: string; end?: string; pattern?: string; flags?: string } {
  const r = plainEngine(rule).engine;
  if (!r) return {};
  return { start: r.start, end: r.end, pattern: r.pattern, flags: r.flags };
}

/**
 * Finds the parts of `text` that the engines leave out.
 * Keep this function self-contained (no outside names): the regex speed test runs its source in a worker.
 */
export function buildRanges(text: string, engines: Engine[]): Range[] {
  const out: Range[] = [];
  const lines: number[][] = [];
  let p = 0;
  const parts = text.split("\n");
  for (let k = 0; k < parts.length; k++) {
    lines.push([p, p + parts[k].length]);
    p += parts[k].length + 1;
  }
  for (let e = 0; e < engines.length; e++) {
    const r = engines[e];
    const fl = String(r.flags || "").replace(/[^imsu]/g, "");
    let i: number, a: number, b: number, s: string, m: RegExpExecArray | null;
    if (r.kind === "code") {
      const langs = String(r.langs || "").split(",").map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean);
      const all = langs.indexOf("*") !== -1;
      let open: { ch: string; len: number; from: number; hit: boolean } | null = null;
      for (i = 0; i < lines.length; i++) {
        a = lines[i][0];
        b = lines[i][1];
        s = text.slice(a, b);
        if (!open) {
          m = /^( {0,3}(?:>[ \t]?)*)(`{3,}|~{3,})[ \t]*([^\s`{]*)/.exec(s);
          if (m) open = { ch: m[2][0], len: m[2].length, from: a, hit: all || langs.indexOf(m[3].toLowerCase()) !== -1 };
        } else {
          m = /^[ \t]*(?:>[ \t]?)*(`{3,}|~{3,})[ \t]*$/.exec(s);
          if (m && m[1][0] === open.ch && m[1].length >= open.len) {
            if (open.hit) out.push([open.from, b, r.id]);
            open = null;
          }
        }
      }
      if (open && open.hit) out.push([open.from, text.length, r.id]);
    } else if (r.kind === "block") {
      const sr = new RegExp(r.start || "(?!)", fl);
      const er = new RegExp(r.end || "(?!)", fl);
      let from = -1;
      for (i = 0; i < lines.length; i++) {
        a = lines[i][0];
        b = lines[i][1];
        s = text.slice(a, b);
        if (from < 0) {
          m = sr.exec(s);
          if (m) {
            from = a;
            const rest = s.slice(m.index + m[0].length);
            if (r.sameLine && rest.length && er.test(rest)) {
              out.push([a, b, r.id]);
              from = -1;
            }
          }
        } else if (er.test(s)) {
          if (r.endExclusive) {
            if (a - 1 > from) out.push([from, a - 1, r.id]);
            from = -1;
            i--;
          } else {
            out.push([from, b, r.id]);
            from = -1;
          }
        }
      }
      if (from >= 0) out.push([from, text.length, r.id]);
    } else if (r.kind === "line") {
      const lr = new RegExp(r.pattern || "(?!)", fl);
      for (i = 0; i < lines.length; i++) {
        a = lines[i][0];
        b = lines[i][1];
        if (lr.test(text.slice(a, b))) out.push([a, b, r.id]);
      }
    } else if (r.kind === "text") {
      const tr = new RegExp(r.pattern || "(?!)", "g" + fl);
      while ((m = tr.exec(text)) !== null) {
        if (m[0].length === 0) {
          tr.lastIndex++;
          continue;
        }
        const end = m.index + m[0].length;
        // With a group, only that group is left out (it ends where the match ends).
        if (r.group && typeof m[r.group] === "string") out.push([end - m[r.group].length, end, r.id]);
        else out.push([m.index, end, r.id]);
      }
    }
  }
  return out;
}

/** Sorted ranges without overlaps. */
export function mergeRanges(ranges: Range[]): Range[] {
  const s = ranges.map((r) => [r[0], r[1], r[2]] as Range).sort((x, y) => x[0] - y[0] || y[1] - x[1]);
  const out: Range[] = [];
  for (const r of s) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1]) {
      if (r[1] > last[1]) last[1] = r[1];
    } else out.push(r);
  }
  return out;
}
