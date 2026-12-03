import { MarkdownView, normalizePath, Notice, Plugin, TFolder, type Events, type TFile, type WorkspaceLeaf } from "obsidian";
import type { EditorView } from "@codemirror/view";
import BetterWordCountSettingsTab from "./settings/SettingsTab";
import StatsManager from "./stats/StatsManager";
import StatusBar from "./status/StatusBar";
import { settingsChanged, pluginField, sectionWordCountEditorPlugin, statusBarEditorPlugin } from "./editor/EditorPlugin";
import { BWC_KEYS, cloneDefaults, type BetterWordCountSettings } from "src/settings/Settings";
import BetterWordCountApi from "src/api/api";
import { handleFileMenu } from "./utils/FileMenu";
import { Counter } from "./rules/Counter";
import { defaultRules } from "./rules/types";
import { bwcIsOn, readBwcSettings, statsInPluginFolder } from "./stats/bwc";
import { ChartBlock } from "./charts/ChartBlock";
import { VIEW_TYPE_WORD_STATS, WordStatsView } from "./charts/WordStatsView";
import { NOTE_EVENT } from "./constants";
import { InsertChartModal } from "./charts/InsertChartModal";
import { addFolder, cleanFolder, isLeftOut, renameFolder } from "./utils/folders";
import { WHATS_NEW_VERSION, WhatsNewModal, whatsNewSeen } from "./whatsnew";

export default class BetterWordCount extends Plugin {
  public settings: BetterWordCountSettings;
  public statusBar: StatusBar;
  public statsManager: StatsManager | null = null;
  public counter: Counter;
  /** Words in the open note (or selection), for the sidebar. */
  public noteWords = 0;
  public api: BetterWordCountApi = new BetterWordCountApi(this);
  private settingTab: BetterWordCountSettingsTab | null = null;
  /** True when this plugin had saved data before this start: an update, not a fresh install. */
  private hadData = false;

  async onload() {
    await this.loadSettings();
    this.counter = new Counter(this.settings.rules);
    this.settingTab = new BetterWordCountSettingsTab(this.app, this);
    this.addSettingTab(this.settingTab);

    this.statusBar = new StatusBar(this.addStatusBarItem(), this);
    this.registerEditorExtension([pluginField.init(() => this), statusBarEditorPlugin, sectionWordCountEditorPlugin]);

    this.registerMarkdownCodeBlockProcessor("word-stats", (src, el, ctx) => {
      ctx.addChild(new ChartBlock(el, src, this));
    });
    this.registerView(VIEW_TYPE_WORD_STATS, (leaf) => new WordStatsView(leaf, this));
    this.addRibbonIcon("bar-chart-2", "Open word stats", () => this.openSidebar());
    this.addCommand({ id: "open-word-stats", name: "Open word stats in the sidebar", callback: () => this.openSidebar() });
    this.addCommand({
      id: "insert-word-chart",
      name: "Insert word chart",
      editorCallback: (editor) => new InsertChartModal(this.app, editor).open(),
    });
    this.addCommand({ id: "show-whats-new", name: "Show what's new", callback: () => this.showWhatsNew() });

    this.app.workspace.onLayoutReady(async () => {
      // Start the stats only now: before this, the vault may still be loading and the total would be 0.
      if (this.settings.collectStats) {
        this.statsManager = new StatsManager(this);
        await this.statsManager.load();
      }
      if (this.bwcIsOn()) {
        new Notice(
          "Better Better Word Count reads the stats of Better Word Count. Turn Better Word Count off in Community plugins so that only one plugin writes them.",
          12000
        );
      }
      if (this.settings.collectStats && statsInPluginFolder(this.app, this.settings.statsPath)) {
        new Notice(
          `Your stats file is inside a plugin folder (${this.settings.statsPath}). Uninstalling that plugin deletes it. Open the settings of Better Better Word Count to move it.`,
          15000
        );
      }
      await this.placeSidebarOnce();
      this.refreshStatusBar();
      await this.whatsNewOnce();
    });

    this.registerEvent(
      this.app.workspace.on("active-leaf-change", async (leaf: WorkspaceLeaf | null) => {
        this.refreshStatusBar(leaf);
        await this.statsManager?.recalcTotals();
      })
    );
    this.registerEvent(this.app.workspace.on("file-open", () => this.refreshStatusBar()));
    this.registerEvent(
      this.app.vault.on("delete", async () => {
        await this.statsManager?.recalcTotals();
      })
    );
    this.registerEvent(this.app.workspace.on("file-menu", (menu, file, source) => handleFileMenu(menu, file, source, this)));
    // A folder in the list that is renamed or moved stays in the list with its new path.
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        if (!(file instanceof TFolder)) return;
        const list = this.settings.excludedFolders;
        const next = renameFolder(list, oldPath, file.path);
        if (next.some((f, i) => f !== list[i])) {
          this.settings.excludedFolders = next;
          void this.saveSettings();
          this.settingTab?.update();
        }
      })
    );
  }

  onunload(): void {
    this.statsManager = null;
  }

  /** Own settings; at the first start, Better Word Count's settings and rules from its "Exclude comments". */
  async loadSettings(): Promise<void> {
    const own = (await this.loadData()) as Partial<BetterWordCountSettings> | null;
    this.hadData = !!own && typeof own === "object";
    const s = cloneDefaults();
    s.statsPath = normalizePath(`${this.app.vault.configDir}/vault-stats.json`);
    if (own) {
      Object.assign(s, own);
      s.excludedFolders = Array.isArray(s.excludedFolders) ? s.excludedFolders.filter((f) => typeof f === "string" && cleanFolder(f)) : [];
      if (!Array.isArray(s.rules) || !s.rules.length) s.rules = defaultRules(!!own.countComments);
    } else {
      const bwc = await readBwcSettings(this.app);
      if (bwc) {
        const target = s as unknown as Record<string, unknown>;
        for (const k of BWC_KEYS) if (bwc[k] !== undefined && bwc[k] !== null) target[k] = bwc[k];
        s.importedFromBwc = true;
      }
      s.rules = defaultRules(bwc ? !!bwc.countComments : true);
      this.settings = s;
      await this.saveSettings();
      if (bwc) new Notice("Better Better Word Count took over your Better Word Count settings and uses the same stats file.", 8000);
    }
    this.settings = s;
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  /** False for notes in a folder that does not count. */
  countsNote(path: string): boolean {
    return !isLeftOut(path, this.settings.excludedFolders);
  }

  /** The notes that count (every note outside the folders that do not count). */
  countedNotes(): TFile[] {
    return this.app.vault.getMarkdownFiles().filter((f) => this.countsNote(f.path));
  }

  /** Puts a folder on the list of folders that do not count, or takes it off. */
  async setFolderCounts(path: string, counts: boolean): Promise<void> {
    const f = cleanFolder(path);
    if (!f) return;
    const list = this.settings.excludedFolders;
    this.settings.excludedFolders = counts ? list.filter((x) => cleanFolder(x) !== f) : addFolder(list, f);
    await this.foldersChanged();
  }

  /** The list of folders changed: save it, count today's words and the vault total again. */
  async foldersChanged(): Promise<void> {
    await this.saveSettings();
    await this.statsManager?.foldersChanged();
    this.refreshStatusBar();
    // An open settings window shows the new list (the change can come from the folder menu).
    this.settingTab?.update();
  }

  /** After an update: the popup with the new features, once. A fresh install only records it as seen. */
  private async whatsNewOnce(): Promise<void> {
    if (whatsNewSeen(this.settings.whatsNewSeen)) return;
    if (this.hadData && this.settings.showWhatsNew) {
      this.showWhatsNew(this.settings.whatsNewSeen || undefined);
      return;
    }
    this.settings.whatsNewSeen = WHATS_NEW_VERSION;
    await this.saveSettings();
  }

  /** The popup: only the slides newer than `seen`, or all of them (the command, the settings action). */
  showWhatsNew(seen?: string): void {
    new WhatsNewModal(this.app, {
      pluginName: "Better Better Word Count",
      seen,
      actions: { settings: () => this.openSettings() },
      onShown: () => {
        if (whatsNewSeen(this.settings.whatsNewSeen)) return;
        this.settings.whatsNewSeen = WHATS_NEW_VERSION;
        void this.saveSettings();
      },
    }).open();
  }

  /** Opens this plugin's settings (app.setting is not in the public API). */
  openSettings(): void {
    const s = (this.app as unknown as { setting?: { open(): void; openTabById(id: string): void } }).setting;
    try {
      s?.open();
      s?.openTabById(this.manifest.id);
    } catch {
      // The user can open the settings by hand.
    }
  }

  bwcIsOn(): boolean {
    return bwcIsOn(this.app);
  }

  /** The rules changed: compile them, recount today's start values, refresh every count. */
  async applyRules(): Promise<void> {
    const old = this.counter;
    this.counter = new Counter(this.settings.rules);
    await this.saveSettings();
    this.onDisplaySectionCountsChange();
    this.refreshStatusBar();
    await this.statsManager?.rebaseToday(old, this.counter);
  }

  /** Counts the open note (or its selection) again for the status bar. */
  refreshStatusBar(leaf?: WorkspaceLeaf | null): void {
    const view = leaf ? (leaf.view instanceof MarkdownView ? leaf.view : null) : this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view) {
      if (leaf) void this.statusBar.updateAltBar();
      return;
    }
    const editor = view.editor;
    const selection = editor.getSelection();
    void this.statusBar.updateStatusBar(selection || editor.getValue());
  }

  /** Called by the status bar after each count, for the sidebar's "This note". */
  setNoteWords(words: number): void {
    if (words === this.noteWords) return;
    this.noteWords = words;
    (this.app.workspace as unknown as Events).trigger(NOTE_EVENT);
  }

  /**
   * The first start puts a "Word stats" tab in the right sidebar, next to the other tabs, without
   * switching to it. Only once: a tab the user closes stays closed (the ribbon icon opens it again).
   */
  private async placeSidebarOnce(): Promise<void> {
    if (this.settings.sidebarPlaced) return;
    const ws = this.app.workspace;
    if (!ws.getLeavesOfType(VIEW_TYPE_WORD_STATS).length) {
      const leaf = ws.getRightLeaf(false);
      if (!leaf) return;
      await leaf.setViewState({ type: VIEW_TYPE_WORD_STATS, active: false });
    }
    this.settings.sidebarPlaced = true;
    await this.saveSettings();
  }

  async openSidebar(): Promise<void> {
    const ws = this.app.workspace;
    let leaf = ws.getLeavesOfType(VIEW_TYPE_WORD_STATS)[0];
    if (!leaf) {
      const right = ws.getRightLeaf(false);
      if (!right) return;
      leaf = right;
      await leaf.setViewState({ type: VIEW_TYPE_WORD_STATS, active: true });
    }
    await ws.revealLeaf(leaf);
  }

  redrawSidebar(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_WORD_STATS)) {
      if (leaf.view instanceof WordStatsView) leaf.view.redraw();
    }
  }

  async addSidebarChart(src: string): Promise<void> {
    this.settings.sidebarCharts.push(src.trim());
    await this.saveSettings();
    this.redrawSidebar();
    await this.openSidebar();
    new Notice("Chart added to the word stats sidebar.");
  }

  /** Moves a sidebar chart up (-1) or down (+1). */
  async moveSidebarChart(index: number, step: -1 | 1): Promise<void> {
    const list = this.settings.sidebarCharts;
    const j = index + step;
    if (j < 0 || j >= list.length) return;
    [list[index], list[j]] = [list[j], list[index]];
    await this.saveSettings();
    this.redrawSidebar();
  }

  async removeSidebarChart(index: number): Promise<void> {
    this.settings.sidebarCharts.splice(index, 1);
    await this.saveSettings();
    this.redrawSidebar();
  }

  onDisplaySectionCountsChange() {
    this.app.workspace.getLeavesOfType("markdown").forEach((leaf) => {
      if (leaf?.view instanceof MarkdownView) {
        const cm = (leaf.view.editor as unknown as { cm?: EditorView }).cm;
        if (cm?.dispatch) cm.dispatch({ effects: [settingsChanged.of()] });
      }
    });
  }
}
