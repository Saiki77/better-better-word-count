import { App, Notice, PluginSettingTab, Setting, TextAreaComponent } from "obsidian";
import type BetterWordCount from "src/main";
import { addStatusBarSettings } from "./StatusBarSettings";
import { RulesEditor } from "./RulesEditor";
import { CHART_EXAMPLES, CHART_HELP } from "src/charts/parse";
import { safeStatsPath, statsInPluginFolder } from "src/stats/bwc";

export default class BetterWordCountSettingsTab extends PluginSettingTab {
  private plugin: BetterWordCount;

  constructor(app: App, plugin: BetterWordCount) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    const s = this.plugin.settings;
    containerEl.empty();

    if (this.plugin.bwcIsOn()) {
      containerEl.createDiv({
        cls: "bbwc-callout mod-warning",
        text: "Better Word Count is turned on. Both plugins use the same stats file, so this plugin only reads it. Turn Better Word Count off in Community plugins; your history stays.",
      });
    }
    if (statsInPluginFolder(this.app, s.statsPath)) {
      const safe = safeStatsPath(this.app);
      const box = containerEl.createDiv({ cls: "bbwc-callout mod-warning" });
      box.createDiv({
        text: `Your stats file (${s.statsPath}) is inside a plugin folder. When that plugin is uninstalled, Obsidian deletes its folder, and your stats history with it. Move the file to ${safe}.`,
      });
      const button = box.createEl("button", { cls: "mod-cta bbwc-callout-button", text: `Move to ${safe}` });
      button.addEventListener("click", async () => {
        const error = this.plugin.statsManager ? await this.plugin.statsManager.moveTo(safe) : "Turn on \u201cCollect statistics\u201d first.";
        new Notice(error ?? `Stats file copied to ${safe}. This plugin uses it from now on. The old file stays until you remove it.`, 10000);
        this.display();
      });
    }
    const days = this.plugin.statsManager ? this.plugin.statsManager.series().length : 0;
    if (s.importedFromBwc || days) {
      containerEl.createDiv({
        cls: "bbwc-callout",
        text:
          (s.importedFromBwc ? "Your settings came from Better Word Count. " : "") +
          `Stats file: ${s.statsPath}${days ? `, ${days.toLocaleString("en-US")} days of history` : ""}.` +
          (s.backupDone ? " A backup from before this plugin's first write is next to it (.before-bbwc.json)." : ""),
      });
    }

    new Setting(containerEl).setName("What counts").setHeading();
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text: "Each rule leaves out a part of your notes: from the status bar, the section counts, Daily, Total and folder counts. Type the text a part begins and ends with. The plugin builds the pattern for you.",
    });
    new RulesEditor(this.plugin, containerEl);

    new Setting(containerEl).setName("Writing charts").setHeading();
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text: `Put a chart in any note with a word-stats code block, or with the command “Insert word chart”. Write what you want in plain words, for example “${CHART_EXAMPLES.bars.split("\n").join(", ")}”. ${CHART_HELP}`,
    });
    const list = containerEl.createDiv({ cls: "bbwc-chart-list" });
    const drawList = () => {
      list.empty();
      s.sidebarCharts.forEach((src, i) => {
        new Setting(list)
          .setName(`Sidebar chart ${i + 1}`)
          .addTextArea((t: TextAreaComponent) => {
            t.setValue(src).onChange(async (v) => {
              s.sidebarCharts[i] = v;
              await this.plugin.saveSettings();
            });
            t.inputEl.rows = 3;
            t.inputEl.addClass("bbwc-mono");
          })
          .addExtraButton((b) =>
            b.setIcon("trash").setTooltip("Remove from the sidebar").onClick(async () => {
              await this.plugin.removeSidebarChart(i);
              drawList();
            })
          );
      });
      new Setting(list).setDesc("The sidebar shows these charts under today's numbers.").addButton((b) =>
        b.setButtonText("Add sidebar chart").onClick(async () => {
          s.sidebarCharts.push(CHART_EXAMPLES.calendar);
          await this.plugin.saveSettings();
          drawList();
        })
      );
    };
    drawList();

    new Setting(containerEl).setName("Statistics").setHeading();
    new Setting(containerEl)
      .setName("Collect statistics")
      .setDesc("Reload Obsidian after a change. Counts what you write each day, for Daily, Total and the charts.")
      .addToggle((t) =>
        t.setValue(s.collectStats).onChange(async (v) => {
          s.collectStats = v;
          await this.plugin.saveSettings();
        })
      );
    new Setting(containerEl)
      .setName("Section word counts")
      .setDesc("Show the words of each section next to its heading.")
      .addToggle((t) =>
        t.setValue(s.displaySectionCounts).onChange(async (v) => {
          s.displaySectionCounts = v;
          this.plugin.onDisplaySectionCountsChange();
          await this.plugin.saveSettings();
        })
      );
    new Setting(containerEl)
      .setName("Words per page")
      .setDesc("How many words count as one page.")
      .addText((t) => {
        t.inputEl.type = "number";
        t.setPlaceholder("300")
          .setValue(String(s.pageWords))
          .onChange(async (v) => {
            s.pageWords = parseInt(v) || 300;
            await this.plugin.saveSettings();
          });
      });
    new Setting(containerEl)
      .setName("Stats file")
      .setDesc("Reload Obsidian after a change. The same file as Better Word Count, so your history stays.")
      .addText((t) =>
        t
          .setPlaceholder(".obsidian/vault-stats.json")
          .setValue(s.statsPath)
          .onChange(async (v) => {
            s.statsPath = v || `${this.app.vault.configDir}/vault-stats.json`;
            await this.plugin.saveSettings();
          })
      );

    addStatusBarSettings(this.plugin, containerEl);
  }
}
