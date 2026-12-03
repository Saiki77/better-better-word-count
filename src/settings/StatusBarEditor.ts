import { ButtonComponent, DropdownComponent, ExtraButtonComponent, Notice, TextComponent } from "obsidian";
import type BetterWordCount from "src/main";
import { DEFAULT_SETTINGS, MetricCounter, MetricType, type StatusBarItem } from "./Settings";
import { readBwcSettings } from "src/stats/bwc";

const COUNTERS: Record<string, string> = {
  [MetricCounter.words]: "Words",
  [MetricCounter.characters]: "Characters",
  [MetricCounter.sentences]: "Sentences",
  [MetricCounter.pages]: "Pages",
  [MetricCounter.footnotes]: "Footnotes",
  [MetricCounter.citations]: "Citations",
  [MetricCounter.files]: "Notes",
};
const TYPES: Record<string, string> = {
  [MetricType.file]: "in this note",
  [MetricType.daily]: "written today",
  [MetricType.total]: "in the vault",
};

type BarKey = "statusBar" | "altBar";

/** The two status bar layouts (from Better Word Count), as rows with a live preview. */
export class StatusBarEditor {
  private plugin: BetterWordCount;
  private root: HTMLElement;
  private previews = new Map<BarKey, HTMLElement>();

  constructor(plugin: BetterWordCount, container: HTMLElement) {
    this.plugin = plugin;
    this.root = container.createDiv({ cls: "bbwc-sb-editor" });
    this.render();
  }

  private render(): void {
    this.root.empty();
    this.bar("statusBar", "In notes", "What the status bar shows while you edit a note.");
    this.bar("altBar", "In other views", "What it shows in views that are not notes, for example a canvas or a PDF.");
    void this.bwcButton();
  }

  private bar(key: BarKey, title: string, desc: string): void {
    const section = this.root.createDiv({ cls: "bbwc-card" });
    const head = section.createDiv({ cls: "bbwc-card-head" });
    head.createDiv({ cls: "bbwc-card-title", text: title });
    head.createDiv({ cls: "bbwc-card-desc", text: desc });
    const preview = section.createDiv({ cls: "bbwc-sb-preview", attr: { "aria-label": "Preview" } });
    this.previews.set(key, preview);
    const list = section.createDiv({ cls: "bbwc-sb-rows" });
    const items = this.plugin.settings[key];
    if (items.length) {
      const labels = list.createDiv({ cls: "bbwc-sb-row bbwc-sb-labels" });
      ["Count", "of", "Text before", "Text after", ""].forEach((l) => labels.createSpan({ text: l }));
    } else {
      list.createDiv({ cls: "bbwc-card-desc", text: "No items. This bar is empty." });
    }
    items.forEach((item, i) => this.row(list, key, item, i));
    const actions = section.createDiv({ cls: "bbwc-actions" });
    new ButtonComponent(actions).setButtonText("Add item").onClick(async () => {
      items.push({ prefix: " ", suffix: " words", metric: { type: MetricType.file, counter: MetricCounter.words } });
      await this.save();
    });
    new ButtonComponent(actions).setButtonText("Reset").setTooltip("Better Word Count's first layout: words and characters of the note").onClick(async () => {
      this.plugin.settings[key] = JSON.parse(JSON.stringify(DEFAULT_SETTINGS[key]));
      await this.save();
    });
    void this.updatePreview(key);
  }

  private row(list: HTMLElement, key: BarKey, item: StatusBarItem, i: number): void {
    const items = this.plugin.settings[key];
    const row = list.createDiv({ cls: "bbwc-sb-row" });
    const counter = new DropdownComponent(row).addOptions(COUNTERS).setValue(String(item.metric.counter ?? MetricCounter.words));
    const type = new DropdownComponent(row).addOptions(TYPES).setValue(String(item.metric.type ?? MetricType.file));
    const files = () => item.metric.counter === MetricCounter.files;
    type.selectEl.toggleClass("is-hidden-soft", files());
    counter.onChange(async (v) => {
      item.metric.counter = Number(v) as MetricCounter;
      type.selectEl.toggleClass("is-hidden-soft", files());
      await this.save(false);
    });
    type.onChange(async (v) => {
      item.metric.type = Number(v) as MetricType;
      await this.save(false);
    });
    const text = (value: string, label: string, set: (v: string) => void) => {
      const t = new TextComponent(row).setValue(value).setPlaceholder("(nothing)").onChange(async (v) => {
        set(v);
        await this.save(false);
      });
      t.inputEl.setAttribute("aria-label", label);
      t.inputEl.addClass("bbwc-mono");
      return t;
    };
    text(item.prefix, "Text before", (v) => (item.prefix = v));
    text(item.suffix, "Text after", (v) => (item.suffix = v));
    const buttons = row.createDiv({ cls: "bbwc-sb-buttons" });
    const up = new ExtraButtonComponent(buttons).setIcon("arrow-up").setTooltip("Move left").onClick(async () => {
      [items[i - 1], items[i]] = [items[i], items[i - 1]];
      await this.save();
    });
    if (i === 0) up.setDisabled(true);
    const down = new ExtraButtonComponent(buttons).setIcon("arrow-down").setTooltip("Move right").onClick(async () => {
      [items[i + 1], items[i]] = [items[i], items[i + 1]];
      await this.save();
    });
    if (i === items.length - 1) down.setDisabled(true);
    new ExtraButtonComponent(buttons).setIcon("trash").setTooltip("Remove").onClick(async () => {
      items.splice(i, 1);
      await this.save();
    });
  }

  /** "Copy from Better Word Count": replaces both layouts after a second click. */
  private async bwcButton(): Promise<void> {
    const data = await readBwcSettings(this.plugin.app);
    if (!data || !Array.isArray(data.statusBar)) return;
    const box = this.root.createDiv({ cls: "bbwc-actions bbwc-sb-copy" });
    box.createSpan({ cls: "bbwc-card-desc", text: "Better Word Count's layouts came over at the first start." });
    let armed = false;
    const button = new ButtonComponent(box).setButtonText("Copy from Better Word Count again");
    button.onClick(async () => {
      if (!armed) {
        armed = true;
        button.setButtonText("Click again to replace both layouts");
        button.setWarning();
        window.setTimeout(() => {
          if (!armed) return;
          armed = false;
          button.setButtonText("Copy from Better Word Count again");
          button.buttonEl.removeClass("mod-warning");
        }, 4000);
        return;
      }
      this.plugin.settings.statusBar = JSON.parse(JSON.stringify(data.statusBar));
      if (Array.isArray(data.altBar)) this.plugin.settings.altBar = JSON.parse(JSON.stringify(data.altBar));
      await this.save();
      new Notice("The status bar layouts of Better Word Count are copied.");
    });
  }

  private async save(rerender = true): Promise<void> {
    await this.plugin.saveSettings();
    this.plugin.refreshStatusBar();
    if (rerender) this.render();
    else for (const key of this.previews.keys()) await this.updatePreview(key);
  }

  private async updatePreview(key: BarKey): Promise<void> {
    const el = this.previews.get(key);
    if (!el) return;
    const counts = key === "statusBar" ? this.plugin.statusBar.lastCounts : null;
    const text = await this.plugin.statusBar.render(this.plugin.settings[key], counts);
    el.setText(text.trim() ? text : "(empty)");
  }
}
