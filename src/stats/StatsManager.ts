import { debounce, normalizePath, Notice, TFile } from "obsidian";
import type BetterWordCount from "../main";
import type { Day, FileStat, VaultStatistics } from "./Stats";
import type { Counter } from "src/rules/Counter";
import { COUNT_KEYS, type CountKey, type Counts } from "src/rules/types";
import { bwcCounter, statsInPluginFolder } from "./bwc";
import { isLeftOut } from "src/utils/folders";

/** Charts and the sidebar listen for this after every change of the stats. */
export const STATS_EVENT = "better-better-word-count:stats";

export function todayKey(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const TOTAL_KEY: Record<CountKey, keyof Day> = {
  words: "totalWords",
  characters: "totalCharacters",
  sentences: "totalSentences",
  footnotes: "totalFootnotes",
  citations: "totalCitations",
  pages: "totalPages",
};

const round1 = (n: number) => Math.round(n * 10) / 10;

function zero(): Counts {
  return { words: 0, characters: 0, sentences: 0, footnotes: 0, citations: 0, pages: 0 };
}

/**
 * Better Word Count's stats file, used in place with the same fields: every day stays,
 * and Better Word Count can read the file again. Fields this plugin does not know stay too,
 * because it changes the parsed object and writes it back whole.
 */
export default class StatsManager {
  private plugin: BetterWordCount;
  public vaultStats: VaultStatistics | null = null;
  public today = todayKey();
  public debounceChange;
  private cache = new Map<string, { mtime: number; size: number; counts: Counts }>();
  private cacheCounter: Counter | null = null;
  /** True while Better Word Count owned the file: reread it before the first own write. */
  private wasReadOnly = false;
  private reloadSoon;
  private saveMtimeSoon;
  /** The note as it was before its first edit today (Better Word Count lost the words of that first edit). */
  private startText = new Map<string, string>();
  /** A note moved into or out of a folder that does not count: count today's numbers again. */
  private foldersChangedSoon;

  constructor(plugin: BetterWordCount) {
    this.plugin = plugin;
    this.debounceChange = debounce((text: string) => this.change(text), 50, false);
    this.reloadSoon = debounce(() => this.reload(), 1500, true);
    this.saveMtimeSoon = debounce(() => this.plugin.saveSettings(), 5000, true);
    this.foldersChangedSoon = debounce(() => {
      void this.foldersChanged();
    }, 500, true);
    const vault = plugin.app.vault;
    plugin.registerEvent(
      vault.on("rename", (file, oldPath) => {
        const mod = this.vaultStats?.modifiedFiles;
        if (mod && Object.prototype.hasOwnProperty.call(mod, oldPath)) {
          mod[file.path] = mod[oldPath];
          delete mod[oldPath];
        }
        this.cache.delete(oldPath);
        if (this.countsNote(oldPath) !== this.countsNote(file.path)) this.foldersChangedSoon();
      })
    );
    plugin.registerEvent(
      vault.on("delete", (file) => {
        const mod = this.vaultStats?.modifiedFiles;
        if (mod && Object.prototype.hasOwnProperty.call(mod, file.path)) delete mod[file.path];
        this.cache.delete(file.path);
      })
    );
  }

  /** False for notes in a folder that does not count. */
  countsNote(path: string): boolean {
    return !isLeftOut(path, this.plugin.settings.excludedFolders ?? []);
  }

  private get path(): string {
    return normalizePath(this.plugin.settings.statsPath);
  }

  private get adapter() {
    return this.plugin.app.vault.adapter;
  }

  /** Only one plugin writes the file: while Better Word Count is on, this one only reads. */
  canWrite(): boolean {
    return !this.plugin.bwcIsOn();
  }

  get readOnly(): boolean {
    return !this.canWrite();
  }

  async load(): Promise<void> {
    if (await this.adapter.exists(this.path)) {
      try {
        this.vaultStats = JSON.parse(await this.adapter.read(this.path)) as VaultStatistics;
      } catch (e) {
        // Never write over a file that we cannot read: that would lose the history.
        console.error("Better Better Word Count: cannot read the stats file", e);
        new Notice(`Better Better Word Count cannot read ${this.path}. Your stats stay as they are; this plugin does not write them.`);
        this.vaultStats = null;
        return;
      }
    }
    const vs = (this.vaultStats && typeof this.vaultStats === "object" ? this.vaultStats : {}) as VaultStatistics;
    if (!vs.history || typeof vs.history !== "object") vs.history = {};
    if (!vs.modifiedFiles || typeof vs.modifiedFiles !== "object") vs.modifiedFiles = {};
    this.vaultStats = vs;
    this.wasReadOnly = this.readOnly;
    if (this.canWrite()) await this.takeOverIfNeeded();
    await this.updateToday();
    this.changed();
  }

  /** Reads the file again (Better Word Count may have written it). */
  async reload(): Promise<void> {
    try {
      if (!(await this.adapter.exists(this.path))) return;
      const vs = JSON.parse(await this.adapter.read(this.path)) as VaultStatistics;
      if (vs && vs.history) {
        if (!vs.modifiedFiles) vs.modifiedFiles = {};
        this.vaultStats = vs;
        this.today = todayKey();
        this.changed();
      }
    } catch (e) {
      console.error("Better Better Word Count: cannot reload the stats file", e);
    }
  }

  /**
   * Another writer (Better Word Count) wrote today's start values with its own counting.
   * Recount them with this plugin's rules, so Daily does not jump.
   */
  private async takeOverIfNeeded(): Promise<void> {
    const st = await this.adapter.stat(this.path);
    if (!st || st.mtime === this.plugin.settings.lastWriteMtime) return;
    if (!this.vaultStats?.history[todayKey()]) return;
    const old = await bwcCounter(this.plugin.app);
    await this.rebaseToday(old, this.plugin.counter);
  }

  private async backupOnce(): Promise<void> {
    if (this.plugin.settings.backupDone) return;
    try {
      // Next to the stats file, or in the config folder when the stats file is in a plugin folder
      // (an uninstall of that plugin would delete a backup there too).
      const base = this.path.replace(/\.json$/i, "") + ".before-bbwc.json";
      const backup = statsInPluginFolder(this.plugin.app, this.path)
        ? normalizePath(`${this.plugin.app.vault.configDir}/${base.split("/").pop()}`)
        : base;
      if ((await this.adapter.exists(this.path)) && !(await this.adapter.exists(backup))) {
        await this.adapter.write(backup, await this.adapter.read(this.path));
      }
      this.plugin.settings.backupDone = true;
      await this.plugin.saveSettings();
    } catch (e) {
      console.error("Better Better Word Count: backup failed", e);
    }
  }

  async save(): Promise<void> {
    if (!this.vaultStats || !this.canWrite()) return;
    await this.backupOnce();
    await this.adapter.write(this.path, JSON.stringify(this.vaultStats));
    const st = await this.adapter.stat(this.path);
    if (st) {
      this.plugin.settings.lastWriteMtime = st.mtime;
      this.saveMtimeSoon();
    }
  }

  private changed(): void {
    this.plugin.app.workspace.trigger(STATS_EVENT);
  }

  private day(): Day | null {
    return this.vaultStats?.history[this.today] ?? null;
  }

  private sumDaily(day: Day): void {
    const all = Object.entries(this.vaultStats?.modifiedFiles ?? {});
    // No notes edited today in the file: keep the stored numbers (never lower Daily to 0 from nothing).
    if (!all.length) return;
    // Notes in folders that do not count keep their entry (so they count again when the folder
    // leaves the list today), but add nothing.
    const mod = all.filter(([path]) => this.countsNote(path)).map(([, f]) => f);
    for (const k of COUNT_KEYS) {
      const sum = mod.reduce((s, f) => s + Math.max(0, (f[k]?.current ?? 0) - (f[k]?.initial ?? 0)), 0);
      day[k] = k === "pages" ? round1(sum) : sum;
    }
  }

  async updateToday(): Promise<void> {
    if (!this.vaultStats) return;
    this.today = todayKey();
    if (this.vaultStats.history[this.today]) return;
    const t = await this.calcTotals();
    this.vaultStats.history[this.today] = {
      words: 0,
      characters: 0,
      sentences: 0,
      pages: 0,
      files: this.getTotalFiles(),
      footnotes: 0,
      citations: 0,
      totalWords: t.words,
      totalCharacters: t.characters,
      totalSentences: t.sentences,
      totalFootnotes: t.footnotes,
      totalCitations: t.citations,
      totalPages: t.pages,
    };
    this.vaultStats.modifiedFiles = {};
    this.startText.clear();
    await this.save();
    this.changed();
  }

  /** Called on every edit: keeps the note's text from before its first edit today, then counts. */
  public noteEdit(before: { toString(): string }, text: string): void {
    const path = this.plugin.app.workspace.getActiveFile()?.path;
    const mod = this.vaultStats?.modifiedFiles;
    if (path && !this.countsNote(path)) return;
    if (path && mod && !mod[path] && !this.startText.has(path)) this.startText.set(path, before.toString());
    this.debounceChange(text);
  }

  /** The note in the editor changed: update its counts and today's numbers. */
  public async change(text: string): Promise<void> {
    if (!this.vaultStats) return;
    if (!this.canWrite()) {
      this.wasReadOnly = true;
      this.reloadSoon();
      return;
    }
    if (this.wasReadOnly) {
      // Better Word Count was just turned off: start from what it wrote last.
      this.wasReadOnly = false;
      await this.reload();
      await this.takeOverIfNeeded();
    }
    const fileName = this.plugin.app.workspace.getActiveFile()?.path;
    if (!fileName || !this.countsNote(fileName)) return;
    if (this.today !== todayKey() || !this.day()) await this.updateToday();
    const day = this.day();
    if (!day) return;

    const c = this.plugin.counter.counts(text, this.plugin.settings.pageWords);
    const mod = this.vaultStats.modifiedFiles;
    const fs = mod[fileName];
    if (fs) {
      for (const k of COUNT_KEYS) {
        const before = fs[k]?.current ?? c[k];
        const tk = TOTAL_KEY[k];
        day[tk] = (day[tk] ?? 0) + c[k] - before;
        fs[k] = { initial: fs[k]?.initial ?? c[k], current: c[k] };
      }
      day.totalPages = round1(day.totalPages);
    } else {
      const start = this.startText.get(fileName);
      this.startText.delete(fileName);
      const s = start !== undefined ? this.plugin.counter.counts(start, this.plugin.settings.pageWords) : c;
      const entry = {} as FileStat;
      for (const k of COUNT_KEYS) {
        entry[k] = { initial: s[k], current: c[k] };
        const tk = TOTAL_KEY[k];
        day[tk] = (day[tk] ?? 0) + c[k] - s[k];
      }
      day.totalPages = round1(day.totalPages);
      mod[fileName] = entry;
    }
    this.sumDaily(day);
    day.files = this.getTotalFiles();
    await this.save();
    this.changed();
  }

  /** Counts every note again (only the changed ones are read again) and stores today's totals. */
  public async recalcTotals(): Promise<void> {
    if (!this.vaultStats) return;
    if (this.today !== todayKey() || !this.day()) {
      await this.updateToday();
      return;
    }
    if (!this.canWrite()) {
      this.reloadSoon();
      return;
    }
    const day = this.day();
    if (!day) return;
    const t = await this.calcTotals();
    for (const k of COUNT_KEYS) day[TOTAL_KEY[k]] = t[k];
    day.files = this.getTotalFiles();
    await this.save();
    this.changed();
  }

  /** One pass over the notes, with a cache by modification time. */
  async calcTotals(): Promise<Counts> {
    const counter = this.plugin.counter;
    if (counter !== this.cacheCounter) {
      this.cache.clear();
      this.cacheCounter = counter;
    }
    const sum = zero();
    const vault = this.plugin.app.vault;
    for (const file of vault.getMarkdownFiles()) {
      if (!this.countsNote(file.path)) continue;
      let entry = this.cache.get(file.path);
      if (!entry || entry.mtime !== file.stat.mtime || entry.size !== file.stat.size) {
        const text = await vault.cachedRead(file);
        entry = { mtime: file.stat.mtime, size: file.stat.size, counts: counter.counts(text, this.plugin.settings.pageWords) };
        this.cache.set(file.path, entry);
      }
      for (const k of COUNT_KEYS) sum[k] += entry.counts[k];
    }
    sum.pages = round1(sum.pages);
    return sum;
  }

  /**
   * The rules changed: recount today's start and current values of each note edited today.
   * The start value loses what the new rules leave out from the note as it is now
   * (the left-out parts are taken to be the same at the start of the day).
   */
  async rebaseToday(old: Counter, now: Counter): Promise<void> {
    if (!this.vaultStats) return;
    this.today = todayKey();
    const day = this.day();
    if (!day) return;
    const vault = this.plugin.app.vault;
    const pw = this.plugin.settings.pageWords;
    for (const [path, fs] of Object.entries(this.vaultStats.modifiedFiles)) {
      const file = vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) continue;
      const text = await this.textOf(file);
      const o = old.counts(text, pw);
      const n = now.counts(text, pw);
      for (const k of COUNT_KEYS) {
        if (!fs[k]) continue;
        const init = Math.max(0, fs[k].initial - (o[k] - n[k]));
        fs[k] = { initial: k === "pages" ? round1(init) : init, current: n[k] };
      }
    }
    this.sumDaily(day);
    if (this.canWrite()) {
      const t = await this.calcTotals();
      for (const k of COUNT_KEYS) day[TOTAL_KEY[k]] = t[k];
      await this.save();
    }
    this.changed();
  }

  /**
   * The list of folders that do not count changed: count today's words and the vault total again.
   * Past days keep their numbers.
   */
  async foldersChanged(): Promise<void> {
    if (!this.vaultStats) return;
    if (this.today !== todayKey() || !this.day()) {
      await this.updateToday();
      return;
    }
    const day = this.day();
    if (!day) return;
    this.sumDaily(day);
    if (this.canWrite()) {
      const t = await this.calcTotals();
      for (const k of COUNT_KEYS) day[TOTAL_KEY[k]] = t[k];
      day.files = this.getTotalFiles();
      await this.save();
    }
    this.changed();
  }

  /**
   * Copies the stats file to a safe place and uses it from then on. The old file stays.
   * Returns why it did not move, or null when it moved.
   */
  async moveTo(newPath: string): Promise<string | null> {
    if (!this.canWrite()) return "Turn Better Word Count off first: it still writes the old file.";
    const from = this.path;
    const to = normalizePath(newPath);
    if (from === to) return null;
    if (statsInPluginFolder(this.plugin.app, to)) return `${to} is inside a plugin folder. Choose a place outside the plugins folder.`;
    if (await this.adapter.exists(to)) return `${to} exists already. Nothing was moved.`;
    if (!(await this.adapter.exists(from))) return `${from} is missing. Nothing was moved.`;
    const text = await this.adapter.read(from);
    await this.adapter.write(to, text);
    if ((await this.adapter.read(to)) !== text) return "The copy is not the same as the original. Nothing was changed.";
    this.plugin.settings.statsPath = to;
    this.plugin.settings.lastWriteMtime = (await this.adapter.stat(to))?.mtime ?? 0;
    await this.plugin.saveSettings();
    this.changed();
    return null;
  }

  /** The note's text: from an open editor when there is one (it can hold words not saved yet), else from the vault. */
  private async textOf(file: TFile): Promise<string> {
    for (const leaf of this.plugin.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view as unknown as { file?: TFile | null; editor?: { getValue(): string } };
      if (view?.file?.path === file.path && view.editor) return view.editor.getValue();
    }
    return this.plugin.app.vault.cachedRead(file);
  }

  /** Every day in the file, oldest first: [date, words written, words in the vault]. */
  series(): [string, number, number][] {
    const h = this.vaultStats?.history ?? {};
    return Object.keys(h)
      .filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k))
      .sort()
      .map((k) => [k, Number(h[k]?.words) || 0, Number(h[k]?.totalWords) || 0]);
  }

  getDaily(key: CountKey): number {
    return Number(this.day()?.[key]) || 0;
  }

  getTotal(key: CountKey): number {
    return Number(this.day()?.[TOTAL_KEY[key]]) || 0;
  }

  /** Notes in the vault, without the notes in folders that do not count. */
  public getTotalFiles(): number {
    return this.plugin.app.vault.getMarkdownFiles().filter((f) => this.countsNote(f.path)).length;
  }

  // The API of Better Word Count, kept for scripts that use it.
  public getDailyWords = () => this.getDaily("words");
  public getDailyCharacters = () => this.getDaily("characters");
  public getDailySentences = () => this.getDaily("sentences");
  public getDailyFootnotes = () => this.getDaily("footnotes");
  public getDailyCitations = () => this.getDaily("citations");
  public getDailyPages = () => this.getDaily("pages");
  public getTotalWords = async () => this.getTotal("words");
  public getTotalCharacters = async () => this.getTotal("characters");
  public getTotalSentences = async () => this.getTotal("sentences");
  public getTotalFootnotes = async () => this.getTotal("footnotes");
  public getTotalCitations = async () => this.getTotal("citations");
  public getTotalPages = async () => this.getTotal("pages");
}
