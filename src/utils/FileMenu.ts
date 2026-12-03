import { Menu, TAbstractFile, TFile } from "obsidian";
import type BetterWordCount from "src/main";
import { FolderStatisticsModal } from "src/view/FolderStatisticsModal";
import { folderOf } from "./folders";

export function handleFileMenu(menu: Menu, file: TAbstractFile, source: string, plugin: BetterWordCount): void {
    if (source !== "file-explorer-context-menu") {
        return;
    }
    if (!file) {
        return;
    }
    // Make sure the menu only shows up for folders
    if (file instanceof TFile) {
        return;
    }
    menu.addItem((item) => {
        item.setTitle("Count words")
            .setIcon("info")
            .setSection("action")
            .onClick(async (_) => {
                new FolderStatisticsModal(plugin, file).open();
            });
    });
    // The vault root cannot leave the count: that would leave out every note.
    if (!file.path || file.path === "/") {
        return;
    }
    const listed = folderOf(file.path, plugin.settings.excludedFolders);
    if (listed && listed !== file.path) {
        // A folder in a listed folder: only the listed folder can count again.
        return;
    }
    menu.addItem((item) => {
        item.setTitle(listed ? "Count words in this folder again" : "Do not count words in this folder")
            .setIcon(listed ? "eye" : "eye-off")
            .setSection("action")
            .onClick(() => {
                void plugin.setFolderCounts(file.path, !!listed);
            });
    });
}
