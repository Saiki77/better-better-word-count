import type { Rule } from "src/rules/types";

export enum MetricCounter {
  words,
  characters,
  sentences,
  footnotes,
  citations,
  pages,
  files,
}

export enum MetricType {
  file,
  daily,
  total,
  folder,
}

export interface Metric {
  type: MetricType;
  counter: MetricCounter;
  folder?: string;
}

export interface StatusBarItem {
  prefix: string;
  suffix: string;
  metric: Metric;
}

export const BLANK_SB_ITEM: StatusBarItem = {
  prefix: "",
  suffix: "",
  metric: {
    type: null,
    counter: null,
  },
};

export interface BetterWordCountSettings {
  statusBar: StatusBarItem[];
  altBar: StatusBarItem[];
  countComments: boolean;
  collectStats: boolean;
  pageWords: number;
  displaySectionCounts: boolean;
  statsPath: string;
  /** What does not count. Replaces Better Word Count's "countComments" switch. */
  rules: Rule[];
  /** Folders whose notes do not count for today's words, the vault total and the notes count. */
  excludedFolders: string[];
  /** Plain-word chart blocks shown in the sidebar panel. */
  sidebarCharts: string[];
  /** True when the settings came from Better Word Count at the first start. */
  importedFromBwc: boolean;
  /** True after the one backup of the stats file before this plugin's first write. */
  backupDone: boolean;
  /** Modification time of the stats file after this plugin's last write: another writer changes it. */
  lastWriteMtime: number;
  /** True after the first start put the "Word stats" tab in the right sidebar. */
  sidebarPlaced: boolean;
  /** Show the "What's new" popup after an update that brings new features. */
  showWhatsNew: boolean;
  /** The popup version seen last ("" = none yet). */
  whatsNewSeen: string;
}

export const DEFAULT_SETTINGS: BetterWordCountSettings = {
  statusBar: [
    {
      prefix: "",
      suffix: " words",
      metric: {
        type: MetricType.file,
        counter: MetricCounter.words,
      },
    },
    {
      prefix: " ",
      suffix: " characters",
      metric: {
        type: MetricType.file,
        counter: MetricCounter.characters,
      },
    },
  ],
  altBar: [
    {
      prefix: "",
      suffix: " files",
      metric: {
        type: MetricType.total,
        counter: MetricCounter.files,
      },
    },
  ],
  countComments: false,
  collectStats: true,
  displaySectionCounts: false,
  pageWords: 300,
  // Set at load from Vault#configDir (the config folder is not always ".obsidian").
  statsPath: "",
  rules: [],
  excludedFolders: [],
  sidebarCharts: ["today's numbers", "calendar of words written\nlast 4 months", "words in the vault\nthis year"],
  importedFromBwc: false,
  backupDone: false,
  lastWriteMtime: 0,
  sidebarPlaced: false,
  showWhatsNew: true,
  whatsNewSeen: "",
};

/** A fresh copy: Better Word Count changed DEFAULT_SETTINGS itself with Object.assign. */
export function cloneDefaults(): BetterWordCountSettings {
  return JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as BetterWordCountSettings;
}

/** Settings that come over from Better Word Count's data.json. */
export const BWC_KEYS = ["statusBar", "altBar", "countComments", "collectStats", "pageWords", "displaySectionCounts", "statsPath"] as const;
