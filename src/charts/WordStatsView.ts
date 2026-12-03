import { debounce, ItemView, setIcon, type Events, type WorkspaceLeaf } from "obsidian";
import type BetterWordCount from "src/main";
import { STATS_EVENT } from "src/stats/StatsManager";
import { CHART_EXAMPLES, CHART_TITLES, describe, type ChartType } from "./parse";
import { renderWordStats } from "./ChartBlock";

export const VIEW_TYPE_WORD_STATS = "bbwc-word-stats";
export const NOTE_EVENT = "better-better-word-count:note";

const fmt = (n: number) => n.toLocaleString("en-US");

/** The sidebar panel: today's numbers and the charts the user picked. */
export class WordStatsView extends ItemView {
  private plugin: BetterWordCount;
  private todayEl: HTMLElement;
  private listEl: HTMLElement;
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
    this.todayEl = root.createDiv({ cls: "bbwc-side-today" });
    this.listEl = root.createDiv({ cls: "bbwc-side-list" });
    const add = root.createDiv({ cls: "bbwc-side-add" });
    const select = add.createEl("select", { cls: "dropdown", attr: { "aria-label": "Chart to add" } });
    (Object.keys(CHART_TITLES) as ChartType[]).forEach((t) => select.createEl("option", { value: t, text: CHART_TITLES[t] }));
    const button = add.createEl("button", { text: "Add chart" });
    this.registerDomEvent(button, "click", () => this.plugin.addSidebarChart(CHART_EXAMPLES[select.value as ChartType]));

    const ws = this.app.workspace as unknown as Events;
    this.registerEvent(ws.on(STATS_EVENT, () => {
      this.drawToday();
      this.drawSoon();
    }));
    this.registerEvent(ws.on(NOTE_EVENT, () => this.drawToday()));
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
    this.drawToday();
    this.drawCharts();
  }

  private drawToday(): void {
    if (!this.todayEl) return;
    this.todayEl.empty();
    const stats = this.plugin.statsManager;
    const items: [string, string][] = [
      [stats ? fmt(stats.getDaily("words")) : "–", "Daily"],
      [stats ? fmt(stats.getTotal("words")) : "–", "Total"],
      [fmt(this.plugin.noteWords), "This note"],
    ];
    const row = this.todayEl.createDiv({ cls: "bbwc-side-facts" });
    for (const [value, label] of items) {
      const fact = row.createDiv({ cls: "bbwc-side-fact" });
      fact.createEl("b", { text: value });
      fact.createSpan({ text: label });
    }
    if (stats?.readOnly) {
      this.todayEl.createEl("p", {
        cls: "bbwc-chart-msg",
        text: "Better Word Count is on, so this plugin only reads the stats. Turn Better Word Count off to let this plugin save them.",
      });
    }
  }

  private drawCharts(): void {
    if (!this.listEl) return;
    this.listEl.empty();
    const width = this.listEl.clientWidth || 280;
    this.lastWidth = width;
    const charts = this.plugin.settings.sidebarCharts;
    if (!charts.length) {
      this.listEl.createEl("p", { cls: "bbwc-chart-msg", text: "No charts yet. Add one below, or use the sidebar button on a word-stats block in a note." });
      return;
    }
    charts.forEach((src, i) => {
      const item = this.listEl.createDiv({ cls: "bbwc-side-item" });
      const head = item.createDiv({ cls: "bbwc-side-item-head" });
      const title = head.createSpan({ cls: "bbwc-side-item-title" });
      const remove = head.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Remove this chart from the sidebar" } });
      setIcon(remove, "x");
      this.registerDomEvent(remove, "click", () => this.plugin.removeSidebarChart(i));
      const body = item.createDiv();
      const spec = renderWordStats(body, src, this.plugin, width, false);
      title.setText(spec ? describe(spec) : src.split("\n").map((s) => s.trim()).filter(Boolean).join(", "));
    });
  }
}
