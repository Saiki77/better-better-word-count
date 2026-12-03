import { App, ButtonComponent, Notice, PluginSettingTab, setIcon, Setting, TextAreaComponent } from "obsidian";
import type BetterWordCount from "src/main";
import { StatusBarEditor } from "./StatusBarEditor";
import { RulesEditor } from "./RulesEditor";
import { CHART_EXAMPLES, CHART_HELP, CHART_TITLES, type ChartType } from "src/charts/parse";
import { renderWordStats } from "src/charts/ChartBlock";
import { safeStatsPath, statsInPluginFolder } from "src/stats/bwc";
import { DATA_SAFETY_URL, ISSUES_URL, REPO_URL } from "src/constants";

type Tab = "rules" | "statusbar" | "charts" | "data";
const TABS: [Tab, string, string][] = [
  ["rules", "What counts", "filter"],
  ["statusbar", "Status bar", "panel-bottom"],
  ["charts", "Charts", "bar-chart-2"],
  ["data", "Your data", "database"],
];
const fmt = (n: number) => n.toLocaleString("en-US");

export default class BetterWordCountSettingsTab extends PluginSettingTab {
  private plugin: BetterWordCount;
  private tab: Tab = "rules";

  constructor(app: App, plugin: BetterWordCount) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("bbwc-settings");
    this.header(containerEl);

    const nav = containerEl.createDiv({ cls: "bbwc-tabs", attr: { role: "tablist" } });
    const body = containerEl.createDiv({ cls: "bbwc-tab-body", attr: { role: "tabpanel" } });
    for (const [id, label, icon] of TABS) {
      const b = nav.createEl("button", { cls: "bbwc-tab", attr: { role: "tab", "aria-selected": String(id === this.tab) } });
      setIcon(b.createSpan({ cls: "bbwc-tab-icon" }), icon);
      b.appendText(label);
      b.addEventListener("click", () => {
        this.tab = id;
        this.display();
      });
    }
    if (this.tab === "rules") this.rulesTab(body);
    else if (this.tab === "statusbar") this.statusBarTab(body);
    else if (this.tab === "charts") this.chartsTab(body);
    else this.dataTab(body);
  }

  /** Name, links, the state of the stats and anything that needs attention. */
  private header(el: HTMLElement): void {
    const s = this.plugin.settings;
    const stats = this.plugin.statsManager;
    const card = el.createDiv({ cls: "bbwc-header" });
    const top = card.createDiv({ cls: "bbwc-header-top" });
    const title = top.createDiv();
    title.createDiv({ cls: "bbwc-header-name", text: "Better Better Word Count" });
    title.createDiv({ cls: "bbwc-card-desc", text: `Version ${this.plugin.manifest.version}. A fork of Better Word Count that keeps its stats and settings.` });
    const links = top.createDiv({ cls: "bbwc-links" });
    const link = (text: string, href: string, icon: string) => {
      const a = links.createEl("a", { href, cls: "bbwc-link" });
      setIcon(a.createSpan({ cls: "bbwc-link-icon" }), icon);
      a.appendText(text);
    };
    link("GitHub", REPO_URL, "github");
    link("Report a problem", ISSUES_URL, "bug");
    link("How your data stays safe", DATA_SAFETY_URL, "shield-check");

    const facts = card.createDiv({ cls: "bbwc-facts" });
    const fact = (value: string, label: string) => {
      const f = facts.createDiv({ cls: "bbwc-fact" });
      f.createEl("b", { text: value });
      f.createSpan({ text: label });
    };
    let state: [string, string];
    if (!s.collectStats) state = ["is-off", "Stats are off"];
    else if (!stats || !stats.vaultStats) state = ["is-off", "Stats are loading"];
    else if (stats.readOnly) state = ["is-warn", "Read only: Better Word Count is on"];
    else state = ["is-ok", "Saving your stats"];
    const chip = facts.createDiv({ cls: `bbwc-state ${state[0]}` });
    chip.createSpan({ cls: "bbwc-state-dot" });
    chip.appendText(state[1]);
    if (stats?.vaultStats) {
      const days = stats.series();
      fact(fmt(days.length), days.length ? `days since ${days[0][0]}` : "days");
      fact(fmt(stats.getDaily("words")), "words today");
      fact(fmt(stats.getTotal("words")), "words in the vault");
    }

    if (this.plugin.bwcIsOn()) {
      this.callout(card, "warn", "Better Word Count is on. Both plugins use the same stats file, so this plugin only reads it. Turn Better Word Count off in Community plugins. Your history stays.");
    }
    if (s.collectStats && statsInPluginFolder(this.app, s.statsPath)) {
      const safe = safeStatsPath(this.app);
      const box = this.callout(card, "warn", `Your stats file (${s.statsPath}) is in a plugin folder. When that plugin is uninstalled, Obsidian deletes the folder and your history with it.`);
      new ButtonComponent(box).setButtonText(`Move it to ${safe}`).setCta().onClick(async () => {
        const error = stats ? await stats.moveTo(safe) : "Turn on “Collect statistics” first.";
        new Notice(error ?? `Stats file copied to ${safe}. This plugin uses it from now on. The old file stays until you remove it.`, 10000);
        this.display();
      });
    }
  }

  private callout(el: HTMLElement, kind: "warn" | "info", text: string): HTMLElement {
    const box = el.createDiv({ cls: `bbwc-callout ${kind === "warn" ? "mod-warning" : ""}` });
    setIcon(box.createSpan({ cls: "bbwc-callout-icon" }), kind === "warn" ? "alert-triangle" : "info");
    const body = box.createDiv({ cls: "bbwc-callout-body" });
    body.createDiv({ text });
    return body;
  }

  private rulesTab(el: HTMLElement): void {
    new RulesEditor(this.plugin, el);
  }

  private statusBarTab(el: HTMLElement): void {
    const s = this.plugin.settings;
    new StatusBarEditor(this.plugin, el);
    const card = el.createDiv({ cls: "bbwc-plain" });
    new Setting(card)
      .setName("Section word counts")
      .setDesc("Show the words of each section next to its heading in the editor.")
      .addToggle((t) =>
        t.setValue(s.displaySectionCounts).onChange(async (v) => {
          s.displaySectionCounts = v;
          this.plugin.onDisplaySectionCountsChange();
          await this.plugin.saveSettings();
        })
      );
    new Setting(card)
      .setName("Words per page")
      .setDesc("How many words count as one page, for the page counts.")
      .addText((t) => {
        t.inputEl.type = "number";
        t.setPlaceholder("300")
          .setValue(String(s.pageWords))
          .onChange(async (v) => {
            s.pageWords = parseInt(v) || 300;
            await this.plugin.saveSettings();
            this.plugin.refreshStatusBar();
          });
      });
  }

  private chartsTab(el: HTMLElement): void {
    const s = this.plugin.settings;
    const how = el.createDiv({ cls: "bbwc-card" });
    const hh = how.createDiv({ cls: "bbwc-card-head" });
    hh.createDiv({ cls: "bbwc-card-title", text: "A chart in a note" });
    hh.createDiv({ cls: "bbwc-card-desc", text: "Run the command “Insert word chart”, or write a word-stats code block in plain words:" });
    how.createEl("pre", { cls: "bbwc-code", text: "```word-stats\n" + CHART_EXAMPLES.bars + "\n```" });
    const table = how.createEl("table", { cls: "bbwc-table" });
    const head = table.createEl("tr");
    ["Chart", "First line", "Shows"].forEach((h) => head.createEl("th", { text: h }));
    const rows: [ChartType, string][] = [
      ["numbers", "Words written today, words in the vault and words in the open note"],
      ["calendar", "One square per day, darker on days with more words"],
      ["total", "The words in your vault on each day"],
      ["bars", "The words you wrote on each day, with an optional goal"],
    ];
    for (const [type, what] of rows) {
      const tr = table.createEl("tr");
      tr.createEl("td", { text: CHART_TITLES[type] });
      tr.createEl("td").createEl("code", { text: CHART_EXAMPLES[type].split("\n")[0] });
      tr.createEl("td", { text: what });
    }
    how.createDiv({ cls: "bbwc-card-desc", text: CHART_HELP });

    const side = el.createDiv({ cls: "bbwc-card" });
    const sh = side.createDiv({ cls: "bbwc-card-head bbwc-card-head-row" });
    const st = sh.createDiv();
    st.createDiv({ cls: "bbwc-card-title", text: "Sidebar" });
    st.createDiv({ cls: "bbwc-card-desc", text: "The “Word stats” tab in the right sidebar shows these items, in this order. Add, sort and remove them here." });
    new ButtonComponent(sh).setButtonText("Open the sidebar tab").onClick(() => this.plugin.openSidebar());
    const list = side.createDiv({ cls: "bbwc-chart-list" });
    if (!s.sidebarCharts.length) list.createDiv({ cls: "bbwc-card-desc", text: "The sidebar is empty. Add an item below." });
    s.sidebarCharts.forEach((src, i) => {
      const item = list.createDiv({ cls: "bbwc-chart-item" });
      const left = item.createDiv({ cls: "bbwc-chart-edit" });
      const preview = item.createDiv({ cls: "bbwc-chart-preview" });
      const draw = () => renderWordStats(preview, s.sidebarCharts[i], this.plugin, 300, true);
      const area = new TextAreaComponent(left).setValue(src).onChange(async (v) => {
        s.sidebarCharts[i] = v;
        draw();
        await this.plugin.saveSettings();
        this.plugin.redrawSidebar();
      });
      area.inputEl.rows = 3;
      area.inputEl.addClass("bbwc-mono");
      area.inputEl.setAttribute("aria-label", `Sidebar chart ${i + 1}`);
      const buttons = left.createDiv({ cls: "bbwc-actions" });
      const up = new ButtonComponent(buttons).setIcon("arrow-up").setTooltip("Move up").onClick(async () => {
        await this.plugin.moveSidebarChart(i, -1);
        this.display();
      });
      if (i === 0) up.setDisabled(true);
      const down = new ButtonComponent(buttons).setIcon("arrow-down").setTooltip("Move down").onClick(async () => {
        await this.plugin.moveSidebarChart(i, 1);
        this.display();
      });
      if (i === s.sidebarCharts.length - 1) down.setDisabled(true);
      new ButtonComponent(buttons).setIcon("trash").setTooltip("Remove from the sidebar").onClick(async () => {
        await this.plugin.removeSidebarChart(i);
        this.display();
      });
      draw();
    });
    const add = side.createDiv({ cls: "bbwc-actions" });
    add.createSpan({ cls: "bbwc-card-desc", text: "Add:" });
    (Object.keys(CHART_TITLES) as ChartType[]).forEach((type) =>
      new ButtonComponent(add).setButtonText(CHART_TITLES[type]).onClick(async () => {
        s.sidebarCharts.push(CHART_EXAMPLES[type]);
        await this.plugin.saveSettings();
        this.plugin.redrawSidebar();
        this.display();
      })
    );
  }

  private dataTab(el: HTMLElement): void {
    const s = this.plugin.settings;
    const stats = this.plugin.statsManager;
    const card = el.createDiv({ cls: "bbwc-card" });
    const head = card.createDiv({ cls: "bbwc-card-head" });
    head.createDiv({ cls: "bbwc-card-title", text: "How your history stays" });
    const ul = card.createEl("ul", { cls: "bbwc-steps" });
    const item = (ok: boolean, text: string) => {
      const li = ul.createEl("li", { cls: ok ? "is-ok" : "is-todo" });
      setIcon(li.createSpan({ cls: "bbwc-step-icon" }), ok ? "check-circle-2" : "circle");
      li.createSpan({ text });
    };
    item(s.importedFromBwc, s.importedFromBwc ? "Your settings came from Better Word Count at the first start." : "No Better Word Count settings were found at the first start.");
    item(true, `The stats file is used in place, with the same fields: ${s.statsPath}. Better Word Count can read it again at any time.`);
    item(s.backupDone, s.backupDone ? "A backup from before this plugin's first write is next to it (.before-bbwc.json)." : "Before its first write, this plugin makes one backup (.before-bbwc.json).");
    item(!this.plugin.bwcIsOn(), this.plugin.bwcIsOn() ? "Better Word Count is on, so this plugin only reads the stats. Turn it off to switch." : "Better Word Count is off: this plugin is the only one that writes the stats.");
    item(true, "When the rules change, today's start values are counted again, so Daily does not jump.");
    if (stats?.vaultStats) {
      const days = stats.series();
      card.createDiv({ cls: "bbwc-card-desc", text: `${fmt(days.length)} days of history${days.length ? `, from ${days[0][0]} to ${days[days.length - 1][0]}` : ""}.` });
    }

    const opts = el.createDiv({ cls: "bbwc-plain" });
    new Setting(opts)
      .setName("Collect statistics")
      .setDesc("Count what you write each day, for Daily, Total and the charts. Reload Obsidian after a change.")
      .addToggle((t) =>
        t.setValue(s.collectStats).onChange(async (v) => {
          s.collectStats = v;
          await this.plugin.saveSettings();
        })
      );
    new Setting(opts)
      .setName("Stats file")
      .setDesc("The file with your history. Keep the path of Better Word Count, so both plugins use the same file. Reload Obsidian after a change.")
      .addText((t) =>
        t
          .setPlaceholder(".obsidian/vault-stats.json")
          .setValue(s.statsPath)
          .onChange(async (v) => {
            s.statsPath = v || safeStatsPath(this.app);
            await this.plugin.saveSettings();
          })
      );
  }
}
