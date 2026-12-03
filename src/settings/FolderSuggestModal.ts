import { FuzzySuggestModal, type App, type TFolder } from "obsidian";
import { isLeftOut } from "src/utils/folders";

/** Search the vault's folders by name; folders already in the list are not offered. */
export class FolderSuggestModal extends FuzzySuggestModal<TFolder> {
  private listed: readonly string[];
  private onPick: (folder: TFolder) => void;

  constructor(app: App, listed: readonly string[], onPick: (folder: TFolder) => void) {
    super(app);
    this.listed = listed;
    this.onPick = onPick;
    this.setPlaceholder("Folder that does not count");
    this.emptyStateText = "No folder with this name.";
  }

  getItems(): TFolder[] {
    return this.app.vault
      .getAllFolders(false)
      .filter((f) => !isLeftOut(f.path, this.listed))
      .sort((a, b) => a.path.localeCompare(b.path));
  }

  getItemText(folder: TFolder): string {
    return folder.path;
  }

  onChooseItem(folder: TFolder): void {
    this.onPick(folder);
  }
}
