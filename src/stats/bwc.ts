import { normalizePath, type App } from "obsidian";
import { Counter } from "src/rules/Counter";
import { defaultRules } from "src/rules/types";

export const BWC_ID = "better-word-count";

function bwcDir(app: App): string {
  return normalizePath(`${app.vault.configDir}/plugins/${BWC_ID}`);
}

/** Where the stats file is safe: in the config folder, not in a plugin's folder. */
export function safeStatsPath(app: App): string {
  return normalizePath(`${app.vault.configDir}/vault-stats.json`);
}

/**
 * True when the stats file lies in a plugin's folder. Obsidian's uninstall removes the whole
 * plugin folder (adapter.rmdir(manifest.dir, true)), and the stats history with it.
 */
export function statsInPluginFolder(app: App, statsPath: string): boolean {
  return normalizePath(statsPath).startsWith(normalizePath(`${app.vault.configDir}/plugins`) + "/");
}

/** True while Better Word Count is turned on: then it owns the stats file. */
export function bwcIsOn(app: App): boolean {
  const plugins = (app as unknown as { plugins?: { enabledPlugins?: Set<string> } }).plugins;
  return !!plugins?.enabledPlugins?.has(BWC_ID);
}

/** Better Word Count's settings (data.json), or null when it was never installed. */
export async function readBwcSettings(app: App): Promise<Record<string, unknown> | null> {
  const path = `${bwcDir(app)}/data.json`;
  try {
    if (!(await app.vault.adapter.exists(path))) return null;
    const data: unknown = JSON.parse(await app.vault.adapter.read(path));
    return data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Counts the way Better Word Count counted: comments only when its "Exclude comments" was on,
 * easy-tikz blocks only when its main.js has the Easy TikZ patch.
 * Used to recount today's start values when this plugin takes the stats file over.
 */
export async function bwcCounter(app: App): Promise<Counter> {
  const data = await readBwcSettings(app);
  let patched = false;
  try {
    const main = `${bwcDir(app)}/main.js`;
    if (await app.vault.adapter.exists(main)) patched = (await app.vault.adapter.read(main)).includes("Easy TikZ patch");
  } catch {
    patched = false;
  }
  const rules = defaultRules(!!data?.countComments, patched).filter(
    (r) => (r.kind === "code" && r.langs === "easy-tikz") || (r.kind === "between" && r.across)
  );
  return new Counter(rules);
}
