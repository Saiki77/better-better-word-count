// Rules decide which parts of a note do not count. The user fills in plain text;
// the engine turns each rule into a regex. A custom regex is an option for experts.

export type RuleKind = "code" | "section" | "lines" | "between" | "words" | "frontmatter";
export type StartMode = "begins" | "exactly" | "contains";
export type EndMode = "begins" | "exactly" | "ends" | "contains" | "empty" | "heading" | "noteEnd";
export type LineMode = "begins" | "contains" | "ends" | "exactly" | "tags";

export interface CustomRegex {
  start?: string;
  end?: string;
  pattern?: string;
  flags?: string;
}

export interface Rule {
  id: string;
  name: string;
  on: boolean;
  kind: RuleKind;
  // code
  langs?: string;
  every?: boolean;
  // section
  startMode?: StartMode;
  start?: string;
  endMode?: EndMode;
  end?: string;
  // lines
  mode?: LineMode;
  text?: string;
  // between
  from?: string;
  to?: string;
  across?: boolean;
  // words
  words?: string;
  // expert option
  advanced?: boolean;
  rx?: CustomRegex;
  /** A custom regex that was too slow on the long test note. It does not count until it is changed. */
  paused?: boolean;
}

/** What the range finder runs. Plain data, so it can also go to a worker. */
export interface Engine {
  id: string;
  kind: "code" | "block" | "line" | "text";
  langs?: string;
  start?: string;
  end?: string;
  pattern?: string;
  flags?: string;
  sameLine?: boolean;
  endExclusive?: boolean;
  /** For text rules: leave out only this capture group, which ends where the match ends. */
  group?: number;
}

/** [from, to, rule id]: characters from..to (to not included) do not count. */
export type Range = [number, number, string];

export interface Counts {
  words: number;
  characters: number;
  sentences: number;
  footnotes: number;
  citations: number;
  pages: number;
}

export type CountKey = keyof Counts;
export const COUNT_KEYS: CountKey[] = ["words", "characters", "sentences", "footnotes", "citations", "pages"];

export const KIND_LABEL: Record<RuleKind, string> = {
  code: "Code block",
  section: "Section",
  lines: "Lines",
  between: "Between",
  words: "Words",
  frontmatter: "Front matter",
};

let idCounter = 0;
export function newRuleId(): string {
  idCounter += 1;
  return `r${Date.now().toString(36)}${idCounter.toString(36)}`;
}

export function makeRule(kind: RuleKind, fields: Partial<Rule>): Rule {
  return { id: newRuleId(), name: "", on: true, kind, ...fields };
}

/** The rules a new user starts with. Comment rules follow Better Word Count's "Exclude comments". */
export function defaultRules(comments: boolean, easyTikz = true): Rule[] {
  return [
    makeRule("code", { name: "Easy TikZ charts", langs: "easy-tikz", every: false, on: easyTikz }),
    makeRule("between", { name: "Obsidian comments", from: "%%", to: "%%", across: true, on: comments }),
    makeRule("between", { name: "HTML comments", from: "<!--", to: "-->", across: true, on: comments }),
    makeRule("frontmatter", { name: "Front matter", on: false }),
    makeRule("section", { name: "Display math", startMode: "begins", start: "$$", endMode: "ends", end: "$$", on: false }),
    makeRule("between", { name: "Inline math", from: "$", to: "$", across: false, on: false }),
    makeRule("lines", { name: "Tag lines", mode: "tags", text: "", on: false }),
    makeRule("code", { name: "All code blocks", langs: "", every: true, on: false }),
  ];
}

/** A new rule of each kind, filled with an example the user can change. */
export function exampleRule(kind: RuleKind): Rule {
  switch (kind) {
    case "code":
      return makeRule("code", { name: "Mermaid diagrams", langs: "mermaid", every: false });
    case "section":
      return makeRule("section", { name: "Example callouts", startMode: "begins", start: "> [!example]", endMode: "empty", end: "" });
    case "lines":
      return makeRule("lines", { name: "TODO lines", mode: "contains", text: "TODO" });
    case "between":
      return makeRule("between", { name: "Highlights", from: "==", to: "==", across: false });
    case "words":
      return makeRule("words", { name: "Short forms", words: "e.g., i.e., etc." });
    case "frontmatter":
      return makeRule("frontmatter", { name: "Front matter" });
  }
}
