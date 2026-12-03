import { debounce } from "obsidian";
import { MetricCounter, MetricType, type Metric, type StatusBarItem } from "src/settings/Settings";
import type { CountKey, Counts } from "src/rules/types";
import type BetterWordCount from "../main";

const COUNTER_KEY: Partial<Record<MetricCounter, CountKey>> = {
  [MetricCounter.words]: "words",
  [MetricCounter.characters]: "characters",
  [MetricCounter.sentences]: "sentences",
  [MetricCounter.footnotes]: "footnotes",
  [MetricCounter.citations]: "citations",
  [MetricCounter.pages]: "pages",
};

export default class StatusBar {
  private statusBarEl: HTMLElement;
  private plugin: BetterWordCount;
  public debounceStatusBarUpdate;
  /** The counts of the last note (or selection) shown, for the preview in the settings. */
  public lastCounts: Counts | null = null;

  constructor(statusBarEl: HTMLElement, plugin: BetterWordCount) {
    this.statusBarEl = statusBarEl;
    this.plugin = plugin;
    this.debounceStatusBarUpdate = debounce((text: string) => this.updateStatusBar(text), 20, false);
    this.statusBarEl.classList.add("mod-clickable");
    this.statusBarEl.setAttribute("aria-label", "Word count (Better Better Word Count)");
    this.statusBarEl.setAttribute("aria-label-position", "top");
    this.statusBarEl.addEventListener("click", () => {
      void this.plugin.openSidebar();
    });
  }

  displayText(text: string) {
    this.statusBarEl.setText(text);
  }

  /** Counts the note (or the selection) one time with the rules, then fills every item. */
  async updateStatusBar(text: string) {
    const counts = this.plugin.counter.counts(text, this.plugin.settings.pageWords);
    this.lastCounts = counts;
    this.plugin.setNoteWords(counts.words);
    this.displayText(await this.render(this.plugin.settings.statusBar, counts));
  }

  /** The bar for views that are not notes: no note counts there. */
  async updateAltBar() {
    this.displayText(await this.render(this.plugin.settings.altBar, null));
  }

  /** The text a bar shows for these items. */
  async render(items: StatusBarItem[], file: Counts | null): Promise<string> {
    let display = "";
    for (const item of items) {
      display += item.prefix + (await this.value(item.metric, file)) + item.suffix;
    }
    return display;
  }

  private async value(metric: Metric, file: Counts | null): Promise<number> {
    const stats = this.plugin.statsManager;
    if (metric.counter === MetricCounter.files) {
      return stats ? stats.getTotalFiles() : this.plugin.app.vault.getMarkdownFiles().length;
    }
    const key = COUNTER_KEY[metric.counter];
    if (!key) return 0;
    switch (metric.type) {
      case MetricType.file:
        return file ? file[key] : 0;
      case MetricType.daily:
        return stats ? stats.getDaily(key) : 0;
      case MetricType.total:
        return stats ? stats.getTotal(key) : 0;
      default:
        return 0;
    }
  }
}
