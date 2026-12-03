import { debounce, DropdownComponent, ExtraButtonComponent, TextComponent, ToggleComponent } from "obsidian";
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
const NEW_KINDS: Record<string, string> = {
  code: "Code block",
  section: "Section (start line to end line)",
  lines: "Lines",
  between: "Text between two marks",
  words: "Words and phrases",
  frontmatter: "Front matter",
};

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

/** The rules part of the settings: plain fields, an optional regex, and a box to try the rules. */
export class RulesEditor {
  private plugin: BetterWordCount;
  private listEl: HTMLElement;
  private resultEl: HTMLElement;
  private sample = SAMPLE_NOTE;
  private removed = new Map<string, number>();
  private saveSoon = debounce(() => this.plugin.applyRules(), 600, true);
  private checks = new Map<string, number>();

  constructor(plugin: BetterWordCount, container: HTMLElement) {
    this.plugin = plugin;
    const root = container.createDiv({ cls: "bbwc-rules-editor" });
    this.listEl = root.createDiv({ cls: "bbwc-rules" });

    const add = root.createDiv({ cls: "bbwc-rule-add" });
    const kind = new DropdownComponent(add);
    for (const k in NEW_KINDS) kind.addOption(k, NEW_KINDS[k]);
    const addButton = add.createEl("button", { cls: "mod-cta", text: "Add rule" });
    addButton.addEventListener("click", () => {
      const rule = exampleRule(kind.getValue() as RuleKind);
      this.plugin.settings.rules.push(rule);
      this.renderList();
      this.changed(rule);
    });

    const test = root.createDiv({ cls: "bbwc-rule-test" });
    test.createEl("div", { cls: "setting-item-name", text: "Try your rules" });
    test.createEl("div", { cls: "setting-item-description", text: "Paste a note here. The rules leave out what is shown under each rule." });
    const area = test.createEl("textarea", { cls: "bbwc-rule-sample", attr: { rows: "8", spellcheck: "false", "aria-label": "Test note" } });
    area.value = this.sample;
    area.addEventListener("input", () => {
      this.sample = area.value;
      this.updateTest();
    });
    this.resultEl = test.createDiv({ cls: "bbwc-rule-result" });

    this.renderList();
    this.updateTest();
  }

  private renderList(): void {
    this.listEl.empty();
    for (const rule of this.plugin.settings.rules) this.renderRule(rule, this.listEl.createDiv({ cls: "bbwc-rule" }));
  }

  private renderRule(rule: Rule, el: HTMLElement): void {
    el.empty();
    el.toggleClass("is-off", !rule.on);
    const top = el.createDiv({ cls: "bbwc-rule-top" });
    new ToggleComponent(top).setValue(rule.on).setTooltip("Use this rule").onChange((v) => {
      rule.on = v;
      el.toggleClass("is-off", !v);
      this.changed(rule);
    });
    const name = new TextComponent(top).setValue(rule.name).setPlaceholder("Rule name").onChange((v) => {
      rule.name = v;
      this.saveSoon();
    });
    name.inputEl.addClass("bbwc-rule-name");
    top.createSpan({ cls: "bbwc-rule-kind", text: KIND_LABEL[rule.kind] });
    top.createSpan({ cls: "bbwc-rule-removed", attr: { "data-rule": rule.id } });
    new ExtraButtonComponent(top).setIcon("trash").setTooltip("Delete rule").onClick(() => {
      this.plugin.settings.rules = this.plugin.settings.rules.filter((r) => r !== rule);
      el.remove();
      this.changed(null);
    });

    const rows = el.createDiv({ cls: "bbwc-rule-rows" });
    const row = (lead: string) => {
      const r = rows.createDiv({ cls: "bbwc-rule-row" });
      if (lead) r.createSpan({ cls: "bbwc-rule-lead", text: lead });
      return r;
    };
    const text = (parent: HTMLElement, key: keyof Rule, placeholder: string, short = false) => {
      const t = new TextComponent(parent).setValue(String(rule[key] ?? "")).setPlaceholder(placeholder).onChange((v) => {
        (rule as unknown as Record<string, unknown>)[key] = v;
        this.changed(rule);
      });
      t.inputEl.addClass(short ? "bbwc-input-short" : "bbwc-input");
      t.inputEl.setAttribute("spellcheck", "false");
      t.inputEl.setAttribute("aria-label", placeholder);
      return t;
    };
    const select = (parent: HTMLElement, key: keyof Rule, options: Record<string, string>, fallback: string) =>
      new DropdownComponent(parent).addOptions(options).setValue(String(rule[key] ?? fallback)).onChange((v) => {
        (rule as unknown as Record<string, unknown>)[key] = v;
        this.renderRule(rule, el);
        this.changed(rule);
      });
    const check = (parent: HTMLElement, key: keyof Rule, label: string, rerender = false) => {
      const lab = parent.createEl("label", { cls: "bbwc-rule-check" });
      const box = lab.createEl("input", { type: "checkbox" });
      box.checked = !!rule[key];
      lab.appendText(" " + label);
      box.addEventListener("change", () => {
        (rule as unknown as Record<string, unknown>)[key] = box.checked;
        if (rerender) this.renderRule(rule, el);
        this.changed(rule);
      });
    };

    if (rule.advanced && rule.kind !== "code") {
      rule.rx = rule.rx ?? {};
      const rx = rule.rx;
      const regexInput = (parent: HTMLElement, key: "start" | "end" | "pattern" | "flags", placeholder: string, short = false) => {
        const t = new TextComponent(parent).setValue(rx[key] ?? "").setPlaceholder(placeholder).onChange((v) => {
          rx[key] = v;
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
          text(row("Languages"), "langs", "easy-tikz, mermaid");
          check(row(""), "every", "Every code block");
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
          const r = row("Leave out lines that");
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
          text(row("Leave out"), "words", "e.g., i.e., etc.");
          rows.createDiv({ cls: "bbwc-rule-note", text: "Commas between the words. Upper and lower case are the same." });
          break;
        }
        case "frontmatter":
          rows.createDiv({ cls: "bbwc-rule-note", text: "The properties block at the top of a note." });
          break;
      }
    }

    el.createDiv({ cls: "bbwc-rule-msg", attr: { "data-msg": rule.id } });
    if (rule.kind !== "code") {
      const adv = el.createDiv({ cls: "bbwc-rule-adv" });
      const lab = adv.createEl("label", { cls: "bbwc-rule-check" });
      const box = lab.createEl("input", { type: "checkbox" });
      box.checked = !!rule.advanced;
      lab.appendText(" Write my own regex");
      box.addEventListener("change", () => {
        rule.advanced = box.checked;
        if (rule.advanced && !rule.rx?.pattern && !rule.rx?.start) rule.rx = regexOf(rule);
        this.renderRule(rule, el);
        this.changed(rule);
      });
    }
    this.paintMessage(rule);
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
          if (res.status === "unavailable") {
            const msg = this.listEl.querySelector<HTMLElement>(`[data-msg="${rule.id}"]`);
            msg?.setText("This device cannot test a regex safely, so this rule stays off. Plain rules work everywhere.");
          } else if (res.status === "error") {
            const msg = this.listEl.querySelector<HTMLElement>(`[data-msg="${rule.id}"]`);
            msg?.setText("This regex failed: " + res.error);
          }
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
    this.removed = counter.perRule(this.sample);
    this.resultEl.setText(`${kept.toLocaleString("en-US")} words count, ${(raw - kept).toLocaleString("en-US")} are left out (${raw.toLocaleString("en-US")} with no rules).`);
    this.listEl.querySelectorAll<HTMLElement>(".bbwc-rule-removed").forEach((span) => {
      const id = span.getAttribute("data-rule") ?? "";
      const rule = this.plugin.settings.rules.find((r) => r.id === id);
      const n = this.removed.get(id);
      span.setText(rule?.on && n !== undefined ? `−${n.toLocaleString("en-US")} words` : rule?.on && !counter.problems.has(id) ? "0 words" : "");
    });
  }
}
