import { debounce, MarkdownRenderChild, setIcon, type Events } from "obsidian";
import type BetterWordCount from "src/main";
import { STATS_EVENT, todayKey } from "src/stats/StatsManager";
import { NOTE_EVENT } from "src/constants";
import { describe, parseChart, type ChartSpec } from "./parse";
import { chartData, drawChart } from "./render";

/** Draws one plain-word chart into `container`. Used by code blocks and the sidebar. */
export function renderWordStats(container: HTMLElement, src: string, plugin: BetterWordCount, width: number, caption = true): ChartSpec | null {
  container.empty();
  const msg = (text: string) => container.createEl("p", { cls: "bbwc-chart-msg", text });
  if (!plugin.settings.collectStats) {
    msg("Turn on “Collect statistics” in the settings of Better Better Word Count to see writing charts.");
    return null;
  }
  const stats = plugin.statsManager;
  if (!stats || !stats.vaultStats) {
    msg("Loading your writing stats…");
    return null;
  }
  const data = chartData(stats.series(), todayKey());
  const spec = parseChart(src, data.first, data.last);
  if (!spec.type) {
    msg("Start with the chart you want: “calendar”, “words in the vault” or “words written per day”.");
    return null;
  }
  if (spec.type === "numbers") {
    const fmt = (n: number) => n.toLocaleString("en-US");
    const row = container.createDiv({ cls: "bbwc-numbers" });
    const items: [string, string][] = [
      [fmt(stats.getDaily("words")), "words today"],
      [fmt(stats.getTotal("words")), "in the vault"],
      [fmt(plugin.noteWords), "in this note"],
    ];
    for (const [value, label] of items) {
      const n = row.createDiv({ cls: "bbwc-number" });
      n.createEl("b", { text: value });
      n.createSpan({ text: label });
    }
    if (stats.readOnly) {
      container.createEl("p", { cls: "bbwc-chart-msg", text: "Better Word Count is on, so this plugin only reads the stats. Turn Better Word Count off to let this plugin save them." });
    }
    return spec;
  }
  const scroll = container.createDiv({ cls: "bbwc-chart-scroll" });
  const skipped = drawChart(scroll, spec, data, width);
  if (!caption && !spec.bad.length) return spec;
  let text = caption ? describe(spec) + "." : "";
  if (spec.bad.length) text += ` Not understood: “${spec.bad[0]}”. Try “last 3 months”, “this year”, “since 2025” or “goal 500”.`;
  if (skipped && caption) text += skipped === 1 ? " 1 day with a total below 1,000 words is not shown." : ` ${skipped} days with a total below 1,000 words are not shown.`;
  container.createEl("p", { cls: spec.bad.length ? "bbwc-chart-caption mod-warning" : "bbwc-chart-caption", text: text.trim() });
  return spec;
}

/** A `word-stats` code block in a note. It draws again when the stats change or the note gets wider. */
export class ChartBlock extends MarkdownRenderChild {
  private plugin: BetterWordCount;
  private src: string;
  private body: HTMLElement;
  private observer: ResizeObserver | null = null;
  private lastWidth = 0;
  private isNumbers = false;
  private drawSoon = debounce(() => this.draw(), 800, true);

  constructor(containerEl: HTMLElement, src: string, plugin: BetterWordCount) {
    super(containerEl);
    this.src = src;
    this.plugin = plugin;
  }

  onload(): void {
    this.containerEl.addClass("bbwc-block");
    const bar = this.containerEl.createDiv({ cls: "bbwc-block-bar" });
    const add = bar.createEl("button", { cls: "clickable-icon bbwc-block-button", attr: { "aria-label": "Show this chart in the sidebar" } });
    setIcon(add, "panel-right");
    this.registerDomEvent(add, "click", () => this.plugin.addSidebarChart(this.src));
    this.body = this.containerEl.createDiv();
    this.registerEvent((this.plugin.app.workspace as unknown as Events).on(STATS_EVENT, () => this.drawSoon()));
    this.registerEvent((this.plugin.app.workspace as unknown as Events).on(NOTE_EVENT, () => {
      if (this.isNumbers) this.draw();
    }));
    this.observer = new ResizeObserver(() => {
      const w = this.body.clientWidth;
      if (w && Math.abs(w - this.lastWidth) > 8) this.draw();
    });
    this.observer.observe(this.body);
    this.draw();
  }

  onunload(): void {
    this.observer?.disconnect();
    this.observer = null;
  }

  private draw(): void {
    const w = this.body.clientWidth || 560;
    this.lastWidth = w;
    this.isNumbers = renderWordStats(this.body, this.src, this.plugin, w)?.type === "numbers";
  }
}
