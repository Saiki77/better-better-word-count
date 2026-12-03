import { Modal, type TAbstractFile } from "obsidian";
import type BetterWordCount from "src/main";
import { getAllFilesInFolder } from "src/utils/FileUtils";
import { folderOf } from "src/utils/folders";

/** "Count words" on a folder: the words of each note (with your rules), largest first. */
export class FolderStatisticsModal extends Modal {
  private plugin: BetterWordCount;
  private folder: TAbstractFile;

  constructor(plugin: BetterWordCount, folder: TAbstractFile) {
    super(plugin.app);
    this.plugin = plugin;
    this.folder = folder;
  }

  async onOpen(): Promise<void> {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("bbwc-folder");
    this.setTitle(this.folder.name || "Vault");
    const status = contentEl.createDiv({ cls: "bbwc-card-desc", text: "Counting\u2026" });
    const files = getAllFilesInFolder(this.plugin, this.folder.path);
    const rows = await Promise.all(
      files.map(async (file) => ({ file, words: this.plugin.counter.words(await this.plugin.app.vault.cachedRead(file)) }))
    );
    rows.sort((a, b) => b.words - a.words);
    const total = rows.reduce((s, r) => s + r.words, 0);
    const fmt = (n: number) => n.toLocaleString("en-US");
    status.setText(`${fmt(total)} words in ${fmt(rows.length)} notes, counted with your rules.`);
    const listed = folderOf(this.folder.path, this.plugin.settings.excludedFolders);
    if (listed) {
      contentEl.createDiv({
        cls: "bbwc-card-desc",
        text: `“${listed}” is a folder that does not count: these words are not in today's words or the vault total.`,
      });
    }
    const max = rows.length ? Math.max(1, rows[0].words) : 1;
    const list = contentEl.createDiv({ cls: "bbwc-folder-list" });
    for (const { file, words } of rows) {
      const row = list.createDiv({ cls: "bbwc-folder-row" });
      row.createDiv({ cls: "bbwc-folder-name", text: file.basename, attr: { title: file.path } });
      const track = row.createDiv({ cls: "bbwc-folder-track" });
      track.createDiv({ cls: "bbwc-folder-bar" }).setCssProps({ "--bbwc-share": `${Math.round((words / max) * 100)}%` });
      row.createDiv({ cls: "bbwc-folder-words", text: fmt(words) });
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
