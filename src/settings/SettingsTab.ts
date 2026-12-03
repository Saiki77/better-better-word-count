import { App, ButtonComponent, Notice, PluginSettingTab, SettingPage, setIcon, TextAreaComponent, TFolder, type Setting, type SettingDefinitionItem } from "obsidian";
import type BetterWordCount from "src/main";
import { StatusBarEditor } from "./StatusBarEditor";
import { RulesEditor } from "./RulesEditor";
import { CHART_EXAMPLES, CHART_HELP, CHART_TITLES, type ChartType } from "src/charts/parse";
import { renderWordStats } from "src/charts/ChartBlock";
import { safeStatsPath, statsInPluginFolder } from "src/stats/bwc";
import { DATA_SAFETY_URL, ISSUES_URL, REPO_URL } from "src/constants";
import type { BetterWordCountSettings } from "./Settings";
import { FolderSuggestModal } from "./FolderSuggestModal";
import { isLeftOut } from "src/utils/folders";

const fmt = (n: number) => n.toLocaleString("en-US");

/** A setting row that a custom block fills completely. */
function raw(setting: Setting): HTMLElement {
  setting.settingEl.empty();
  setting.settingEl.addClass("bbwc-raw");
  return setting.settingEl;
}

/** The rules: a custom page (the editor needs more than single rows). */
class RulesPage extends SettingPage {
  private plugin: BetterWordCount;

  constructor(plugin: BetterWordCount) {
    super();
    this.plugin = plugin;
    this.title = "What counts";
  }

  display(): void {
    this.containerEl.empty();
    this.containerEl.addClass("bbwc-settings");
    new RulesEditor(this.plugin, this.containerEl);
  }
}

/**
 * Declarative settings (Obsidian 1.13+): Obsidian draws the pages and indexes them for its
 * settings search. Plain settings are controls; the editors and previews are custom blocks.
 */
export default class BetterWordCountSettingsTab extends PluginSettingTab {
  private plugin: BetterWordCount;

  constructor(app: App, plugin: BetterWordCount) {
    super(app, plugin);
    this.plugin = plugin;
    this.icon = "bar-chart-2";
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    const s = this.plugin.settings;
    const rulesOn = () => s.rules.filter((r) => r.on).length;
    const needsAttention = (): "warning" | null => (this.plugin.bwcIsOn() || (s.collectStats && statsInPluginFolder(this.app, s.statsPath)) ? "warning" : null);
    return [
      {
        name: "Overview",
        searchable: false,
        render: (setting) => this.header(raw(setting)),
      },
      {
        type: "page",
        name: "What counts",
        desc: "Rules that leave parts of your notes out of every count: code blocks, comments, math, sections, lines or words.",
        displayValue: () => `${rulesOn()} of ${s.rules.length} rules on`,
        page: () => new RulesPage(this.plugin),
      },
      {
        type: "page",
        name: "Folders",
        desc: "Folders whose notes do not count: not in today's words, the vault total, the notes count or the charts.",
        displayValue: () => this.foldersValue(),
        items: [
          {
            type: "list",
            heading: "Folders that do not count",
            emptyState: "No folders here: every note counts. Click + to add a folder.",
            addItem: { name: "Add folder", action: () => this.addFolder() },
            onDelete: (i) => {
              void this.removeFolder(i);
            },
            items: s.excludedFolders.map((f) => ({
              name: f,
              id: f,
              desc: this.folderDesc(f),
              aliases: ["folders that do not count", "exclude folder", "ignore folder"],
            })),
          },
          {
            type: "group",
            heading: "How it works",
            items: [
              {
                name: "Right-click a folder",
                desc: "In the file list, right-click a folder and choose “Do not count words in this folder”. Choose “Count words in this folder again” to undo it.",
                aliases: ["folders that do not count", "exclude folder", "ignore folder", "skip folder", "file explorer", "context menu"],
              },
              {
                name: "Your history stays",
                desc: "Past days keep their numbers. Today's words and the vault total change at once. A note in these folders still shows its own words in the status bar.",
                aliases: ["history", "past days"],
              },
            ],
          },
        ],
      },
      {
        type: "page",
        name: "Status bar",
        desc: "What the status bar shows, the section counts next to headings, and the page size.",
        items: [
          {
            name: "Status bar layouts",
            aliases: ["status bar", "layout", "daily", "total", "words", "characters", "prefix", "suffix"],
            render: (setting) => {
              new StatusBarEditor(this.plugin, raw(setting));
            },
          },
          {
            name: "Section word counts",
            desc: "Show the words of each section next to its heading in the editor.",
            aliases: ["heading", "section count"],
            control: { type: "toggle", key: "displaySectionCounts", defaultValue: false },
          },
          {
            name: "Words per page",
            desc: "How many words count as one page, for the page counts.",
            aliases: ["page", "pages"],
            control: { type: "number", key: "pageWords", defaultValue: 300, placeholder: "300" },
          },
        ],
      },
      {
        type: "page",
        name: "Charts",
        desc: "Writing charts in notes, and the items of the Word stats tab in the sidebar.",
        displayValue: () => `${s.sidebarCharts.length} in the sidebar`,
        items: [
          {
            name: "A chart in a note",
            aliases: ["word-stats", "code block", "insert word chart", "calendar", "goal"],
            render: (setting) => this.chartHelp(raw(setting)),
          },
          {
            name: "Sidebar",
            aliases: ["sidebar", "word stats", "today's numbers", "graphs"],
            render: (setting) => this.sidebarList(raw(setting)),
          },
        ],
      },
      {
        type: "page",
        name: "Your data",
        desc: "Your stats history, the stats file, the backup and Better Word Count.",
        status: needsAttention,
        items: [
          {
            name: "How your history stays",
            aliases: ["history", "backup", "better word count", "safe"],
            render: (setting) => this.dataChecklist(raw(setting)),
          },
          {
            name: "Collect statistics",
            desc: "Count what you write each day, for Daily, Total and the charts. Reload Obsidian after a change.",
            aliases: ["stats", "daily", "total"],
            control: { type: "toggle", key: "collectStats", defaultValue: true },
          },
          {
            name: "Stats file",
            desc: "The file with your history. Keep the path of Better Word Count, so both plugins use the same file. Reload Obsidian after a change.",
            aliases: ["vault-stats.json", "path"],
            control: { type: "text", key: "statsPath", defaultValue: safeStatsPath(this.app), placeholder: safeStatsPath(this.app) },
          },
        ],
      },
      {
        type: "group",
        heading: "Updates",
        items: [
          {
            name: "Show what's new after updates",
            desc: "After an update with new features, a short popup shows them once.",
            aliases: ["what's new", "update", "release notes", "popup"],
            control: { type: "toggle", key: "showWhatsNew", defaultValue: true },
          },
          {
            name: "Show what's new",
            desc: "Open the popup with the newest features now.",
            aliases: ["what's new", "release notes"],
            action: () => this.plugin.showWhatsNew(),
          },
        ],
      },
    ];
  }

  getControlValue(key: string): unknown {
    return (this.plugin.settings as unknown as Record<string, unknown>)[key];
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    const s: BetterWordCountSettings = this.plugin.settings;
    if (key === "displaySectionCounts") {
      s.displaySectionCounts = value === true;
      this.plugin.onDisplaySectionCountsChange();
    } else if (key === "pageWords") {
      s.pageWords = Math.max(1, Math.round(Number(value))) || 300;
      this.plugin.refreshStatusBar();
    } else if (key === "showWhatsNew") {
      s.showWhatsNew = value === true;
    } else if (key === "collectStats") {
      s.collectStats = value === true;
    } else if (key === "statsPath") {
      s.statsPath = typeof value === "string" && value.trim() ? value.trim() : safeStatsPath(this.app);
    }
    await this.plugin.saveSettings();
  }

  private foldersValue(): string {
    const n = this.plugin.settings.excludedFolders.length;
    return n === 0 ? "Every folder counts" : n === 1 ? "1 folder does not count" : `${n} folders do not count`;
  }

  /** "12 notes" for a folder in the list, or a note that it is missing. */
  private folderDesc(path: string): string {
    if (!(this.app.vault.getAbstractFileByPath(path) instanceof TFolder)) {
      return "This folder is not in the vault (any more). Remove it, or make a folder with this path.";
    }
    const notes = this.app.vault.getMarkdownFiles().filter((f) => isLeftOut(f.path, [path])).length;
    return notes === 1 ? "1 note does not count." : `${fmt(notes)} notes do not count.`;
  }

  private addFolder(): void {
    new FolderSuggestModal(this.app, this.plugin.settings.excludedFolders, (folder) => {
      void this.plugin.setFolderCounts(folder.path, false);
    }).open();
  }

  private async removeFolder(index: number): Promise<void> {
    const path = this.plugin.settings.excludedFolders[index];
    if (path === undefined) return;
    await this.plugin.setFolderCounts(path, true);
  }

  /** Name, links, the state of the stats, and anything that needs attention. */
  private header(el: HTMLElement): void {
    el.empty();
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
      new ButtonComponent(box).setButtonText(`Move it to ${safe}`).setCta().onClick(() => {
        void (async () => {
          const error = stats ? await stats.moveTo(safe) : "Turn on “Collect statistics” first.";
          new Notice(error ?? `Stats file copied to ${safe}. This plugin uses it from now on. The old file stays until you remove it.`, 10000);
          this.header(el);
          this.update();
        })();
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

  private chartHelp(el: HTMLElement): void {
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
  }

  /** The items of the sidebar tab: edit, sort, remove and add them here (the sidebar has no buttons). */
  private sidebarList(el: HTMLElement): void {
    el.empty();
    const s = this.plugin.settings;
    const side = el.createDiv({ cls: "bbwc-card" });
    const sh = side.createDiv({ cls: "bbwc-card-head bbwc-card-head-row" });
    const st = sh.createDiv();
    st.createDiv({ cls: "bbwc-card-title", text: "Sidebar" });
    st.createDiv({ cls: "bbwc-card-desc", text: "The “Word stats” tab in the right sidebar shows these items, in this order. Add, sort and remove them here." });
    new ButtonComponent(sh).setButtonText("Open the sidebar tab").onClick(() => {
      void this.plugin.openSidebar();
    });
    const redraw = () => {
      this.sidebarList(el);
      this.update();
    };
    const run = (work: () => Promise<void>) => () => {
      void work().then(redraw);
    };
    const list = side.createDiv({ cls: "bbwc-chart-list" });
    if (!s.sidebarCharts.length) list.createDiv({ cls: "bbwc-card-desc", text: "The sidebar is empty. Add an item below." });
    s.sidebarCharts.forEach((src, i) => {
      const item = list.createDiv({ cls: "bbwc-chart-item" });
      const left = item.createDiv({ cls: "bbwc-chart-edit" });
      const preview = item.createDiv({ cls: "bbwc-chart-preview" });
      // The preview takes the column's real width (measured once the row is on screen).
      const draw = () => renderWordStats(preview, s.sidebarCharts[i], this.plugin, preview.clientWidth || 280, true);
      const area = new TextAreaComponent(left).setValue(src).onChange((v) => {
        s.sidebarCharts[i] = v;
        draw();
        void this.plugin.saveSettings();
        this.plugin.redrawSidebar();
      });
      area.inputEl.rows = 3;
      area.inputEl.addClass("bbwc-mono");
      area.inputEl.setAttribute("aria-label", `Sidebar item ${i + 1}`);
      const buttons = left.createDiv({ cls: "bbwc-actions" });
      const up = new ButtonComponent(buttons).setIcon("arrow-up").setTooltip("Move up").onClick(run(() => this.plugin.moveSidebarChart(i, -1)));
      if (i === 0) up.setDisabled(true);
      const down = new ButtonComponent(buttons).setIcon("arrow-down").setTooltip("Move down").onClick(run(() => this.plugin.moveSidebarChart(i, 1)));
      if (i === s.sidebarCharts.length - 1) down.setDisabled(true);
      new ButtonComponent(buttons).setIcon("trash").setTooltip("Remove from the sidebar").onClick(run(() => this.plugin.removeSidebarChart(i)));
      draw();
      window.requestAnimationFrame(draw);
    });
    const add = side.createDiv({ cls: "bbwc-actions" });
    add.createSpan({ cls: "bbwc-card-desc", text: "Add:" });
    const addItem = async (type: ChartType) => {
      s.sidebarCharts.push(CHART_EXAMPLES[type]);
      await this.plugin.saveSettings();
      this.plugin.redrawSidebar();
    };
    for (const type of Object.keys(CHART_TITLES) as ChartType[]) {
      new ButtonComponent(add).setButtonText(CHART_TITLES[type]).onClick(run(() => addItem(type)));
    }
  }

  private dataChecklist(el: HTMLElement): void {
    const s = this.plugin.settings;
    const stats = this.plugin.statsManager;
    const card = el.createDiv({ cls: "bbwc-card" });
    card.createDiv({ cls: "bbwc-card-head" }).createDiv({ cls: "bbwc-card-title", text: "How your history stays" });
    const ul = card.createEl("ul", { cls: "bbwc-steps" });
    const item = (ok: boolean, text: string) => {
      const li = ul.createEl("li", { cls: ok ? "is-ok" : "is-todo" });
      setIcon(li.createSpan({ cls: "bbwc-step-icon" }), ok ? "check-circle-2" : "circle");
      li.createSpan({ text });
    };
    const bwcOn = this.plugin.bwcIsOn();
    item(s.importedFromBwc, s.importedFromBwc ? "Your settings came from Better Word Count at the first start." : "No Better Word Count settings were found at the first start.");
    item(true, `The stats file is used in place, with the same fields: ${s.statsPath}. Better Word Count can read it again at any time.`);
    item(s.backupDone, s.backupDone ? "A backup from before this plugin's first write is next to it (.before-bbwc.json)." : "Before its first write, this plugin makes one backup (.before-bbwc.json).");
    item(!bwcOn, bwcOn ? "Better Word Count is on, so this plugin only reads the stats. Turn it off to switch." : "Better Word Count is off: this plugin is the only one that writes the stats.");
    item(true, "When the rules change, today's start values are counted again, so Daily does not jump.");
    if (stats?.vaultStats) {
      const days = stats.series();
      card.createDiv({ cls: "bbwc-card-desc", text: `${fmt(days.length)} days of history${days.length ? `, from ${days[0][0]} to ${days[days.length - 1][0]}` : ""}.` });
    }
  }
}
