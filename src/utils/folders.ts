/**
 * Folders that do not count: their notes stay out of today's words, the vault total and the notes count.
 * Paths are vault paths without a slash at the start or the end ("Templates", "Archive/2023").
 */

/** A folder path as the list keeps it: no slashes at the ends, no double slashes. "" for the vault root. */
export function cleanFolder(path: string): string {
  return String(path ?? "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/\/{2,}/g, "/")
    .replace(/^\/+|\/+$/g, "");
}

/** The folder of the list that holds this file or folder, or null when it counts. */
export function folderOf(path: string, folders: readonly string[]): string | null {
  for (const raw of folders) {
    const f = cleanFolder(raw);
    // The vault root is never in the list: it would leave out every note.
    if (f && (path === f || path.startsWith(f + "/"))) return f;
  }
  return null;
}

/** True when the file or folder is in a folder that does not count. */
export function isLeftOut(path: string, folders: readonly string[]): boolean {
  return folderOf(path, folders) !== null;
}

/** The list with one folder more (no copies, no root). */
export function addFolder(folders: readonly string[], path: string): string[] {
  const f = cleanFolder(path);
  if (!f || folders.some((x) => cleanFolder(x) === f)) return [...folders];
  return [...folders, f].sort((a, b) => a.localeCompare(b));
}

/** The list after a folder was renamed or moved: the folder and the folders in it follow. */
export function renameFolder(folders: readonly string[], oldPath: string, newPath: string): string[] {
  const from = cleanFolder(oldPath);
  const to = cleanFolder(newPath);
  if (!from || from === to) return [...folders];
  return folders.map((raw) => {
    const f = cleanFolder(raw);
    if (f === from) return to;
    if (f.startsWith(from + "/")) return to + f.slice(from.length);
    return raw;
  });
}
