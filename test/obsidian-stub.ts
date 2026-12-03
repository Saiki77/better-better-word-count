// The few parts of the Obsidian API that the tested modules use, for Node tests.

export function debounce<T extends (...args: never[]) => unknown>(fn: T): T & { cancel(): void } {
  const f = ((...args: Parameters<T>) => fn(...args)) as T & { cancel(): void };
  f.cancel = () => undefined;
  return f;
}

export function normalizePath(p: string): string {
  return p.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/|\/$/g, "");
}

export const notices: string[] = [];
export class Notice {
  constructor(message: string) {
    notices.push(message);
  }
}

export class TFile {
  path: string;
  extension = "md";
  stat: { mtime: number; size: number };
  constructor(path: string, mtime = 1, size = 1) {
    this.path = path;
    this.stat = { mtime, size };
  }
}

export class MarkdownRenderChild {}
export class ItemView {}
export class SuggestModal {}
export class Modal {}
export class FuzzySuggestModal {}
export class TFolder {}
export class PluginSettingTab {}
export class Setting {}
export function setIcon() {}
export const moment = () => ({ format: () => "" });
