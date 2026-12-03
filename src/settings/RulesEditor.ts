import { debounce, DropdownComponent, ExtraButtonComponent, Menu, setIcon, TextComponent, ToggleComponent } from "obsidian";
import type BetterWordCount from "src/main";
import { Counter } from "src/rules/Counter";
import { endNeedsText, engineFor, regexOf } from "src/rules/engine";
import { testEngineSpeed } from "src/rules/speedTest";
import { exampleRule, KIND_LABEL, type Rule, type RuleKind } from "src/rules/types";
import { getWordCount } from "src/utils/StatUtils";

const START_MODES: Record<string, string> = { begins: "begins with", exactly: "is exactly", contains: "contains" };
const END_MODES: Record<string, string> = {
  begins: "a line that begins with",
  exactly: "a line that is exactly",
  ends: "a line that ends with",
  contains: "a line that contains",
  empty: "the next empty line",
  heading: "the next heading",
  noteEnd: "the end of the note",
};
const LINE_MODES: Record<string, string> = {
  begins: "begin with",
  contains: "contain",
  ends: "end with",
  exactly: "are exactly",
  tags: "hold only #tags",
};
const NEW_KINDS: [RuleKind, string, string][] = [
  ["code", "Code block", "code"],
  ["section", "Section (start line to end line)", "rows-3"],
  ["lines", "Lines", "list"],
  ["between", "Text between two marks", "brackets"],
  ["words", "Words and phrases", "whole-word"],
  ["frontmatter", "Front matter", "file-text"],
];

export const SAMPLE_NOTE = [
  "---",
  "tags: [analysis, exam]",
  "---",
  "# Extrema with a parameter",
  "",
  "For a > 0 the function has a local maximum and a local minimum.",
  "",
  "%% ask in the tutorial what happens at a = 0 %%",
  "",
  "```easy-tikz",
  "show x from -3 to 3 and y from -3 to 3",
  "plot $f(x) = \\frac{x^3}{3} - a x$ in blue, thick, with its extrema",
  "```",
  "",
  "The value there is $f(\\sqrt a) = -\\tfrac{2}{3} a^{3/2}$.",
  "",
  "#analysis #exam",
].join("\n");

const q = (s: string | undefined) => `“${String(s ?? "").trim()}”`;

/** A rule in one short line, for the collapsed row. */
export function summarize(rule: Rule): string {
  if (rule.advanced && rule.kind !== "code") {
    const rx = rule.rx ?? {};
    return rule.kind === "section" ? `Own regex: from /${rx.start ?? ""}/ to /${rx.end ?? ""}/` : `Own regex: /${rx.pattern ?? ""}/${rx.flags ?? ""}`;
  }
  switch (rule.kind) {
    case "code":
      return rule.every ? "Every code block" : `Code blocks: ${String(rule.langs ?? "").trim() || "(no language yet)"}`;
    case "section": {
      const end = rule.endMode ?? "empty";
      const endText = endNeedsText(end) ? `${END_MODES[end]} ${q(rule.end)}` : END_MODES[end];
      return `From a line that ${START_MODES[rule.startMode ?? "begins"]} ${q(rule.start)} to ${endText}`;
    }
    case "lines":
      return rule.mode === "tags" ? "Lines that hold only #tags" : `Lines that ${LINE_MODES[rule.mode ?? "contains"]} ${q(rule.text)}`;
    case "between":
      return `From ${q(rule.from)} to ${q(rule.to)}${rule.across ? ", also across lines" : ""}`;
    case "words":
      return `Words: ${String(rule.words ?? "").trim() || "(none yet)"}`;
    case "frontmatter":
      return "The properties block at the top of a note";
  }
  return "";
}

/** The rules tab: compact rows that open on click, "Add rule", and a box to try the rules. */
export class RulesEditor {
  private plugin: BetterWordCount;
  private listEl: HTMLElement;
  private resultEl: HTMLElement;
  private previewEl: HTMLElement;
  private sample = SAMPLE_NOTE;
  private open = new Set<string>();
  private saveSoon = debounce(() => this.plugin.applyRules(), 600, true);
  private checks = new Map<string, number>();

  constructor(plugin: BetterWordCount, container: HTMLElement) {
    this.plugin = plugin;
    const root = container.createDiv({ cls: "bbwc-rules-editor" });

    const card = root.createDiv({ cls: "bbwc-card" });
    const head = card.createDiv({ cls: "bbwc-card-head bbwc-card-head-row" });
    const titles = head.createDiv();
    titles.createDiv({ cls: "bbwc-card-title", text: "Rules" });
    titles.createDiv({ cls: "bbwc-card-desc", text: "Each rule leaves out a part of your notes. Click a rule to change it." });
    const add = head.createEl("button", { cls: "mod-cta" });
    setIcon(add.createSpan({ cls: "bbwc-button-icon" }), "plus");
    add.appendText("Add rule");
    add.addEventListener("click", (e) => this.addMenu(e));
    this.listEl = card.createDiv({ cls: "bbwc-rules" });

    const test = root.createDiv({ cls: "bbwc-card" });
    const th = test.createDiv({ cls: "bbwc-card-head" });
    th.createDiv({ cls: "bbwc-card-title", text: "Try your rules" });
    th.createDiv({ cls: "bbwc-card-desc", text: "Paste a note on the left. On the right, the parts that the rules leave out are struck through." });
    const grid = test.createDiv({ cls: "bbwc-try" });
    const area = grid.createEl("textarea", { cls: "bbwc-try-input", attr: { spellcheck: "false", "aria-label": "Test note" } });
    area.value = this.sample;
    this.previewEl = grid.createDiv({ cls: "bbwc-try-preview", attr: { "aria-label": "What counts" } });
    area.addEventListener("input", () => {
      this.sample = area.value;
      this.updateTest();
    });
    this.resultEl = test.createDiv({ cls: "bbwc-try-result" });

    this.renderList();
    this.updateTest();
  }

  private addMenu(e: MouseEvent): void {
    const menu = new Menu();
    for (const [kind, label, icon] of NEW_KINDS) {
      menu.addItem((item) =>
        item.setTitle(label).setIcon(icon).onClick(() => this.addRule(kind))
      );
    }
    menu.showAtMouseEvent(e);
  }

  /** Adds a rule of this kind, filled with an example, and opens it. */
  addRule(kind: RuleKind): void {
    const rule = exampleRule(kind);
    this.plugin.settings.rules.push(rule);
    this.open.add(rule.id);
    this.renderList();
    this.changed(rule);
  }

  private renderList(): void {
    this.listEl.empty();
    for (const rule of this.plugin.settings.rules) this.renderRule(rule, this.listEl.createDiv({ cls: "bbwc-rule" }));
  }

  private renderRule(rule: Rule, el: HTMLElement): void {
    el.empty();
    const isOpen = this.open.has(rule.id);
    el.toggleClass("is-off", !rule.on);
    el.toggleClass("is-open", isOpen);
    el.setAttribute("data-rule", rule.id);

    const top = el.createDiv({ cls: "bbwc-rule-top" });
    const toggle = new ToggleComponent(top).setValue(rule.on).setTooltip(rule.on ? "Turn off" : "Turn on");
    toggle.onChange((v) => {
      rule.on = v;
      el.toggleClass("is-off", !v);
      this.changed(rule);
    });
    const label = top.createDiv({ cls: "bbwc-rule-label", attr: { role: "button", tabindex: "0", "aria-expanded": String(isOpen) } });
    label.createDiv({ cls: "bbwc-rule-name", text: rule.name || "Rule without a name" });
    label.createDiv({ cls: "bbwc-rule-summary", attr: { "data-summary": rule.id }, text: summarize(rule) });
    const flip = () => {
      if (this.open.has(rule.id)) this.open.delete(rule.id);
      else this.open.add(rule.id);
      this.renderRule(rule, el);
      this.updateTest();
    };
    label.addEventListener("click", flip);
    label.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        flip();
      }
    });
    top.createSpan({ cls: "bbwc-rule-kind", text: KIND_LABEL[rule.kind] });
    top.createSpan({ cls: "bbwc-rule-removed", attr: { "data-removed": rule.id } });
    const chevron = new ExtraButtonComponent(top).setIcon(isOpen ? "chevron-up" : "chevron-down").setTooltip(isOpen ? "Close" : "Change").onClick(flip);
    chevron.extraSettingsEl.addClass("bbwc-rule-chevron");
    new ExtraButtonComponent(top).setIcon("trash").setTooltip("Delete rule").onClick(() => {
      this.plugin.settings.rules = this.plugin.settings.rules.filter((r) => r !== rule);
      el.remove();
      this.changed(null);
    });
    el.createDiv({ cls: "bbwc-rule-msg", attr: { "data-msg": rule.id } });

    if (isOpen) this.renderFields(rule, el);
    this.paintMessage(rule);
  }

  private renderFields(rule: Rule, el: HTMLElement): void {
    const rows = el.createDiv({ cls: "bbwc-rule-rows" });
    const row = (lead: string) => {
      const r = rows.createDiv({ cls: "bbwc-rule-row" });
      r.createSpan({ cls: "bbwc-rule-lead", text: lead });
      return r;
    };
    const summary = () => {
      const s = this.listEl.querySelector<HTMLElement>(`[data-summary="${rule.id}"]`);
      s?.setText(summarize(rule));
    };
    const text = (parent: HTMLElement, key: keyof Rule, placeholder: string, short = false) => {
      const value = rule[key];
      const t = new TextComponent(parent).setValue(typeof value === "string" ? value : "").setPlaceholder(placeholder).onChange((v) => {
        (rule as unknown as Record<string, unknown>)[key] = v;
        summary();
        this.changed(rule);
      });
      t.inputEl.addClass(short ? "bbwc-input-short" : "bbwc-input");
      t.inputEl.setAttribute("spellcheck", "false");
      t.inputEl.setAttribute("aria-label", placeholder);
      return t;
    };
    const select = (parent: HTMLElement, key: keyof Rule, options: Record<string, string>, fallback: string) => {
      const current = rule[key];
      return new DropdownComponent(parent).addOptions(options).setValue(typeof current === "string" ? current : fallback).onChange((v) => {
        (rule as unknown as Record<string, unknown>)[key] = v;
        this.renderRule(rule, el);
        this.changed(rule);
      });
    };
    const check = (parent: HTMLElement, key: keyof Rule, label: string) => {
      const lab = parent.createEl("label", { cls: "bbwc-rule-check" });
      const box = lab.createEl("input", { type: "checkbox" });
      box.checked = !!rule[key];
      lab.appendText(" " + label);
      box.addEventListener("change", () => {
        (rule as unknown as Record<string, unknown>)[key] = box.checked;
        this.renderRule(rule, el);
        this.changed(rule);
      });
    };

    const nameRow = row("Name");
    const name = new TextComponent(nameRow).setValue(rule.name).setPlaceholder("Rule name").onChange((v) => {
      rule.name = v;
      el.querySelector(".bbwc-rule-name")?.setText(v || "Rule without a name");
      this.saveSoon();
    });
    name.inputEl.addClass("bbwc-input");

    if (rule.advanced && rule.kind !== "code") {
      rule.rx = rule.rx ?? {};
      const rx = rule.rx;
      const regexInput = (parent: HTMLElement, key: "start" | "end" | "pattern" | "flags", placeholder: string, short = false) => {
        const t = new TextComponent(parent).setValue(rx[key] ?? "").setPlaceholder(placeholder).onChange((v) => {
          rx[key] = v;
          summary();
          this.changed(rule);
        });
        t.inputEl.addClass(short ? "bbwc-input-short" : "bbwc-input");
        t.inputEl.addClass("bbwc-mono");
        t.inputEl.setAttribute("spellcheck", "false");
        t.inputEl.setAttribute("aria-label", placeholder);
      };
      if (rule.kind === "section") {
        regexInput(row("Start regex"), "start", "^\\s*> \\[!solution\\]");
        regexInput(row("End regex"), "end", "^\\s*$");
      } else {
        regexInput(row(rule.kind === "lines" ? "Line regex" : "Text regex"), "pattern", "regex");
        regexInput(row("Flags"), "flags", "i, m, s, u", true);
      }
    } else {
      switch (rule.kind) {
        case "code": {
          const r = row("Languages");
          if (!rule.every) text(r, "langs", "easy-tikz, mermaid");
          check(rule.every ? r : row(""), "every", "Every code block");
          break;
        }
        case "section": {
          const r1 = row("Starts at a line that");
          select(r1, "startMode", START_MODES, "begins");
          text(r1, "start", "> [!solution]");
          const r2 = row("Ends at");
          select(r2, "endMode", END_MODES, "empty");
          if (endNeedsText(rule.endMode ?? "empty")) text(r2, "end", "text");
          break;
        }
        case "lines": {
          const r = row("Lines that");
          select(r, "mode", LINE_MODES, "contains");
          if (rule.mode !== "tags") text(r, "text", "TODO");
          break;
        }
        case "between": {
          const r = row("From");
          text(r, "from", "$", true);
          r.createSpan({ cls: "bbwc-rule-lead", text: "to" });
          text(r, "to", "$", true);
          check(row(""), "across", "Also across lines");
          break;
        }
        case "words": {
          text(row("Words"), "words", "e.g., i.e., etc.");
          rows.createDiv({ cls: "bbwc-rule-note", text: "Commas between the words. Upper and lower case are the same." });
          break;
        }
        case "frontmatter":
          rows.createDiv({ cls: "bbwc-rule-note", text: "Nothing to fill in: the rule finds the properties block at the top of a note." });
          break;
      }
    }

    if (rule.kind !== "code") {
      const adv = rows.createDiv({ cls: "bbwc-rule-adv" });
      const lab = adv.createEl("label", { cls: "bbwc-rule-check" });
      const box = lab.createEl("input", { type: "checkbox" });
      box.checked = !!rule.advanced;
      lab.appendText(" Write my own regex (for experts)");
      box.addEventListener("change", () => {
        rule.advanced = box.checked;
        if (rule.advanced && !rule.rx?.pattern && !rule.rx?.start) rule.rx = regexOf(rule);
        this.renderRule(rule, el);
        this.changed(rule);
      });
    }
  }

  private paintMessage(rule: Rule): void {
    const msg = this.listEl.querySelector<HTMLElement>(`[data-msg="${rule.id}"]`);
    if (!msg) return;
    msg.removeClass("mod-warning");
    const r = engineFor(rule);
    let text = "";
    if (r.error) text = r.error;
    else if (rule.advanced && rule.paused) text = "Paused: this regex took more than 300 ms on a long test note, so it could freeze Obsidian. Change it to try again.";
    else if (this.checks.has(rule.id)) text = "Testing the regex on a long note…";
    if (text && !this.checks.has(rule.id)) msg.addClass("mod-warning");
    msg.setText(text);
  }

  /** A rule changed: test a custom regex first, then save and recount. */
  private changed(rule: Rule | null): void {
    if (rule) {
      const r = engineFor(rule);
      if (r.custom && r.engine) {
        const seq = (this.checks.get(rule.id) ?? 0) + 1;
        this.checks.set(rule.id, seq);
        rule.paused = true;
        this.paintMessage(rule);
        void testEngineSpeed(r.engine, this.sample).then((res) => {
          if (this.checks.get(rule.id) !== seq) return;
          this.checks.delete(rule.id);
          rule.paused = res.status !== "ok";
          this.paintMessage(rule);
          const msg = this.listEl.querySelector<HTMLElement>(`[data-msg="${rule.id}"]`);
          if (res.status === "unavailable") msg?.setText("This device cannot test a regex safely, so this rule stays off. Plain rules work everywhere.");
          else if (res.status === "error") msg?.setText("This regex failed: " + res.error);
          this.updateTest();
          this.saveSoon();
        });
      } else {
        rule.paused = false;
        this.paintMessage(rule);
      }
    }
    this.updateTest();
    this.saveSoon();
  }

  private updateTest(): void {
    const counter = new Counter(this.plugin.settings.rules);
    const raw = getWordCount(this.sample);
    const kept = counter.words(this.sample);
    const removed = counter.perRule(this.sample);
    const fmt = (n: number) => n.toLocaleString("en-US");
    this.resultEl.empty();
    this.resultEl.createEl("b", { text: fmt(kept) });
    this.resultEl.appendText(` words count, ${fmt(raw - kept)} are left out (${fmt(raw)} with no rules).`);
    this.listEl.querySelectorAll<HTMLElement>("[data-removed]").forEach((span) => {
      const id = span.getAttribute("data-removed") ?? "";
      const rule = this.plugin.settings.rules.find((r) => r.id === id);
      const n = removed.get(id);
      span.setText(rule?.on && !counter.problems.has(id) ? (n ? `−${fmt(n)} words` : "0 words") : "");
    });
    // What counts: the sample with the left-out parts struck through.
    this.previewEl.empty();
    const ranges = counter.ranges(this.sample);
    let pos = 0;
    const plain = (s: string) => {
      if (s) this.previewEl.appendText(s);
    };
    for (const [a, b, id] of ranges) {
      plain(this.sample.slice(pos, a));
      const rule = this.plugin.settings.rules.find((r) => r.id === id);
      this.previewEl.createSpan({ cls: "bbwc-cut", text: this.sample.slice(a, b), attr: { title: `Left out by: ${rule?.name ?? ""}` } });
      pos = b;
    }
    plain(this.sample.slice(pos));
  }
}
