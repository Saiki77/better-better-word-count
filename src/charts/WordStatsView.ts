import { debounce, ItemView, type Events, type WorkspaceLeaf } from "obsidian";
import type BetterWordCount from "src/main";
import { STATS_EVENT } from "src/stats/StatsManager";
import { NOTE_EVENT } from "src/constants";
import { describe } from "./parse";
import { renderWordStats } from "./ChartBlock";

export const VIEW_TYPE_WORD_STATS = "bbwc-word-stats";

/**
 * The sidebar tab: only shows the items picked in the settings (tab "Charts").
 * It has no buttons to add or remove items; that happens in the settings.
 */
export class WordStatsView extends ItemView {
  private plugin: BetterWordCount;
  private listEl: HTMLElement;
  private numbers: { el: HTMLElement; src: string }[] = [];
  private observer: ResizeObserver | null = null;
  private lastWidth = 0;
  private drawSoon = debounce(() => this.drawCharts(), 800, true);

  constructor(leaf: WorkspaceLeaf, plugin: BetterWordCount) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return VIEW_TYPE_WORD_STATS;
  }

  getDisplayText(): string {
    return "Word stats";
  }

  getIcon(): string {
    return "bar-chart-2";
  }

  async onOpen(): Promise<void> {
    const root = this.contentEl;
    root.empty();
    root.addClass("bbwc-side");
    this.listEl = root.createDiv({ cls: "bbwc-side-list" });
    const ws = this.app.workspace as unknown as Events;
    this.registerEvent(ws.on(STATS_EVENT, () => this.drawSoon()));
    this.registerEvent(ws.on(NOTE_EVENT, () => this.drawNumbers()));
    this.observer = new ResizeObserver(() => {
      const w = this.listEl.clientWidth;
      if (w && Math.abs(w - this.lastWidth) > 8) this.drawCharts();
    });
    this.observer.observe(this.listEl);
    this.redraw();
  }

  async onClose(): Promise<void> {
    this.observer?.disconnect();
    this.observer = null;
  }

  redraw(): void {
    this.drawCharts();
  }

  /** Only "today's numbers" change on every count of the open note. */
  private drawNumbers(): void {
    const width = this.listEl?.clientWidth || 280;
    for (const n of this.numbers) renderWordStats(n.el, n.src, this.plugin, width, false);
  }

  private drawCharts(): void {
    if (!this.listEl) return;
    this.listEl.empty();
    this.numbers = [];
    const width = this.listEl.clientWidth || 280;
    this.lastWidth = width;
    const charts = this.plugin.settings.sidebarCharts;
    if (!charts.length) {
      this.listEl.createEl("p", {
        cls: "bbwc-chart-msg",
        text: "No charts in the sidebar. Choose them in the settings of Better Better Word Count, tab “Charts”.",
      });
      return;
    }
    for (const src of charts) {
      const item = this.listEl.createDiv({ cls: "bbwc-side-item" });
      const title = item.createDiv({ cls: "bbwc-side-item-title" });
      const body = item.createDiv();
      const spec = renderWordStats(body, src, this.plugin, width, false);
      if (spec?.type === "numbers") {
        title.remove();
        item.addClass("is-numbers");
        this.numbers.push({ el: body, src });
      } else {
        title.setText(spec ? describe(spec) : src.split("\n").map((s) => s.trim()).filter(Boolean).join(", "));
      }
    }
  }
}
