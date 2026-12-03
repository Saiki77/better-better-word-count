/* eslint-env node */
// Real-Obsidian smoke test. Starts an isolated Obsidian (own profile, throwaway vault in TMPDIR,
// never one of your vaults), installs the built plugin next to Better Word Count, and checks the
// things that need the real app: settings import, read-only while Better Word Count is on, the
// takeover, the history kept day by day, rules in every count, charts, sidebar and settings.
//
//   npm run build && node scripts/smoke.mjs --stats <vault-stats.json> --bwc <better-word-count plugin folder>
//
// --stats and --bwc are copied into the throwaway vault (read only at the source).
import { spawn, execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { connect, listTargets, sleep, waitFor } from "./lib/cdp.mjs";
import { installApp, watchFocus } from "./lib/quiet.mjs";

const { values: args } = parseArgs({
  options: {
    stats: { type: "string" },
    bwc: { type: "string" },
    port: { type: "string", default: "9361" },
    shots: { type: "string" },
    keep: { type: "boolean", default: false },
    // The risky case: the stats file lies in Better Word Count's own folder.
    inside: { type: "boolean", default: false },
    // Screenshots of the settings page (every tab, scrolled).
    settings: { type: "boolean", default: false },
    // Clean pictures for the README into this folder (use with demo stats; no checks run).
    readme: { type: "string" },
    // Only Better Word Count's data.json (settings to take over), without turning that plugin on.
    "bwc-data": { type: "string" },
    // An update from 1.0.4: this plugin's own data.json is there before the start (the What's new popup shows).
    update: { type: "boolean", default: false },
    // Run one page script (an async function body in a file) after the start, print its result, and stop.
    probe: { type: "string" },
    // Show the test windows. By default they are invisible and never take the focus (scripts/lib/quiet.mjs).
    show: { type: "boolean", default: false },
  },
});
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const ID = "better-better-word-count";
const BIN = process.env.OBSIDIAN_BIN || "/Applications/Obsidian.app/Contents/MacOS/Obsidian";
const PROFILE = path.join(os.homedir(), "Library", "Application Support", "obsidian");
const port = Number(args.port);
const work = path.join(process.env.TMPDIR || os.tmpdir(), "bbwc-smoke");
const shots = path.resolve(args.shots || path.join(work, "shots"));

let passed = 0;
let failed = 0;
const pass = (n, d = "") => (passed++, console.log(`PASS  ${n}${d ? `  (${d})` : ""}`));
const fail = (n, e) => (failed++, console.log(`FAIL  ${n}\n      ${String(e && e.message ? e.message : e).split("\n").join("\n      ")}`));
const assert = (c, m) => {
  if (!c) throw new Error(m);
};

// ------------------------------------------------------------ vault
const TIKZ = "```easy-tikz\nshow x from -3 to 3 and y from -3 to 3\naxes in the middle\nplot $f(x) = \\frac{x^3}{3} - a x$ in blue, thick, with its extrema\n```";
const NOTES = {
  "Extrema.md": [
    "---",
    "tags: [analysis, exam]",
    "---",
    "# Extrema with a parameter",
    "",
    "For a > 0 the function has a local maximum and a local minimum.",
    "",
    "%% ask in the tutorial what happens at a = 0 %%",
    "",
    TIKZ,
    "",
    "## Second derivative test",
    "",
    "The value there is $f(\\sqrt a) = -\\tfrac{2}{3} a^{3/2}$ and it is a minimum.",
    "",
  ].join("\n"),
  "Charts.md": [
    "# My writing",
    "",
    "```word-stats\ncalendar of words written\nlast 12 months\n```",
    "",
    "```word-stats\nwords in the vault\nsince 2025\n```",
    "",
    "```word-stats\nwords written per day\nlast 30 days\ngoal 500\n```",
    "",
  ].join("\n"),
};

function prepare() {
  if (fs.existsSync(work)) fs.rmSync(work, { recursive: true, force: true });
  const vault = path.join(work, "vault");
  const userData = path.join(work, "userdata");
  const cfg = path.join(vault, ".obsidian");
  const own = path.join(cfg, "plugins", ID);
  fs.mkdirSync(own, { recursive: true });
  fs.mkdirSync(userData, { recursive: true });
  for (const f of ["main.js", "manifest.json", "styles.css"]) fs.copyFileSync(path.join(ROOT, f), path.join(own, f));
  const enabled = [ID];
  if (args.bwc) {
    const dst = path.join(cfg, "plugins", "better-word-count");
    fs.mkdirSync(dst, { recursive: true });
    for (const f of ["main.js", "manifest.json", "styles.css", "data.json"]) {
      const src = path.join(args.bwc, f);
      if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dst, f));
    }
    enabled.unshift("better-word-count");
  }
  const bwcDir = path.join(cfg, "plugins", "better-word-count");
  const statsFile = args.inside ? path.join(bwcDir, "vault-stats.json") : path.join(cfg, "vault-stats.json");
  if (args.stats) fs.copyFileSync(args.stats, statsFile);
  if (args.update) {
    fs.writeFileSync(path.join(own, "data.json"), JSON.stringify({ collectStats: true, statsPath: ".obsidian/vault-stats.json", displaySectionCounts: true, sidebarPlaced: true, backupDone: false, rules: [] }));
  }
  if (args["bwc-data"]) {
    fs.mkdirSync(bwcDir, { recursive: true });
    fs.copyFileSync(args["bwc-data"], path.join(bwcDir, "data.json"));
  }
  if (args.inside && args.bwc) {
    const data = JSON.parse(fs.readFileSync(path.join(bwcDir, "data.json"), "utf8"));
    data.statsPath = ".obsidian/plugins/better-word-count/vault-stats.json";
    fs.writeFileSync(path.join(bwcDir, "data.json"), JSON.stringify(data));
  }
  const json = (f, v) => fs.writeFileSync(path.join(cfg, f), JSON.stringify(v, null, 2));
  json("community-plugins.json", enabled);
  json("app.json", { promptDelete: false, spellcheck: false, nativeMenus: false, livePreview: true });
  json("appearance.json", { theme: "moonstone" });
  json("core-plugins.json", { "file-explorer": true, "global-search": true, switcher: true, "word-count": false });
  for (const [name, text] of Object.entries(NOTES)) fs.writeFileSync(path.join(vault, name), text);
  installApp(PROFILE, userData, { show: args.show });
  const id = crypto.createHash("sha1").update(vault).digest("hex").slice(0, 16);
  fs.writeFileSync(path.join(userData, "obsidian.json"), JSON.stringify({ vaults: { [id]: { path: vault, ts: Date.now(), open: true } }, updateDisabled: true }));
  const backup = args.inside ? path.join(cfg, "vault-stats.before-bbwc.json") : statsFile.replace(/\.json$/, ".before-bbwc.json");
  return { vault, userData, statsFile, safeFile: path.join(cfg, "vault-stats.json"), bwcDir, backup };
}

const sha = (f) => (fs.existsSync(f) ? crypto.createHash("sha1").update(fs.readFileSync(f)).digest("hex") : null);


// ------------------------------------------------------------ README pictures
// Obsidian 1.15 shows the settings in their own window: a separate debug target. Page scripts
// still run in the main window (app.setting.modalEl lives in the settings window's document).
const isSettings = (t) => t.type === "page" && /^Settings/.test(t.title);
let settingsWin = null;

async function toRoot(cdp) {
  await cdp.call(async () => {
    const m = app.setting.modalEl;
    for (let i = 0; i < 6; i++) {
      const b = Array.from(m.querySelectorAll(".setting-page-back-button")).find((x) => x.offsetParent !== null);
      if (!b) break;
      b.click();
      await new Promise((r) => setTimeout(r, 300));
    }
  });
}

async function openSettings(cdp, id) {
  await cdp.call((pid) => {
    app.setting.open();
    app.setting.openTabById(pid);
  }, id);
  await waitFor(async () => ((await listTargets(port)) || []).some(isSettings), { timeout: 10000, message: "the settings window" });
  await sleep(700);
  await toRoot(cdp);
  if (!settingsWin || settingsWin.closed) {
    settingsWin = await connect({ port, match: isSettings });
    await settingsWin.send("Page.enable");
  }
}

async function openPage(cdp, name) {
  await toRoot(cdp);
  await cdp.call(async (n) => {
    const m = app.setting.modalEl;
    const e = Array.from(m.querySelectorAll(".setting-item.mod-navigable")).find((i) => (i.querySelector(".setting-item-name") || {}).textContent === n);
    if (!e) throw new Error("no settings page " + n);
    e.click();
    await new Promise((r) => setTimeout(r, 700));
  }, name);
}

/** A picture of the settings window, or of one element in it. */
async function settingsShot(cdp, file, selector) {
  let params = {};
  if (selector) {
    const clip = await cdp.call((sel) => {
      const el = app.setting.modalEl.ownerDocument.querySelector(sel);
      if (!el) throw new Error("not in the settings window: " + sel);
      el.scrollIntoView({ block: "nearest" });
      const r = el.getBoundingClientRect();
      const h = el.ownerDocument.defaultView.innerHeight;
      return { x: Math.max(0, r.x), y: Math.max(0, r.y), width: r.width, height: Math.min(r.height, h - Math.max(0, r.y)), scale: 1 };
    }, selector);
    params = { clip };
  }
  await sleep(300);
  await settingsWin.screenshot(file, params);
}

async function readmeShots(cdp, id) {
  const out = path.resolve(args.readme);
  fs.mkdirSync(out, { recursive: true });
  try {
    const { windowId } = await cdp.send("Browser.getWindowForTarget");
    await cdp.send("Browser.setWindowBounds", { windowId, bounds: { width: 1400, height: 900 } });
    await sleep(800);
  } catch (e) {
    console.log("window size not set: " + e.message);
  }
  const clip = (sel) =>
    cdp.call((s) => {
      const r = document.querySelector(s).getBoundingClientRect();
      return { x: Math.max(0, r.x), y: Math.max(0, r.y), width: r.width, height: Math.min(r.height, innerHeight - Math.max(0, r.y)), scale: 1 };
    }, sel);
  const shot = async (name, sel) => {
    await cdp.call(() => document.querySelectorAll(".notice").forEach((n) => n.remove()));
    const params = sel ? { clip: await clip(sel) } : {};
    await cdp.screenshot(path.join(out, name), params);
    console.log("picture: " + name);
  };

  // Room for the note, section counts on, and today's demo numbers (the throwaway vault has only two notes).
  await cdp.call((pid) => {
    app.workspace.leftSplit.collapse();
    const p = app.plugins.plugins[pid];
    p.settings.displaySectionCounts = true;
    p.onDisplaySectionCountsChange();
    const sm = p.statsManager;
    const days = Object.keys(sm.vaultStats.history).sort();
    const prev = sm.vaultStats.history[days[days.length - 2]];
    const today = sm.vaultStats.history[sm.today];
    today.words = 1240;
    today.totalWords = prev.totalWords + 1140;
    // Keep the demo total: opening a note would count the two-note test vault instead.
    sm.recalcTotals = async () => {};
    app.workspace.trigger("better-better-word-count:stats");
  }, id);
  await sleep(500);

  // A note with three charts, and the sidebar tab.
  await cdp.call(() => app.workspace.openLinkText("Charts", "", false));
  await cdp.call(() => {
    const leaf = app.workspace.activeLeaf;
    return leaf.setViewState({ type: "markdown", state: { ...leaf.getViewState().state, mode: "preview" } });
  });
  await cdp.call((pid) => app.plugins.plugins[pid].openSidebar(), id);
  await waitFor(() => cdp.call(() => document.querySelectorAll("svg.bbwc-chart").length >= 5), { timeout: 10000, message: "charts" });
  await sleep(1500);
  await shot("charts-and-sidebar.png");

  // The editor: section counts and the status bar, with an easy-tikz block left out.
  await cdp.call(() => app.workspace.openLinkText("Extrema", "", false));
  await cdp.call(() => {
    const leaf = app.workspace.activeLeaf;
    return leaf.setViewState({ type: "markdown", state: { ...leaf.getViewState().state, mode: "source", source: false } });
  });
  await sleep(500);
  await cdp.call(() => {
    const ed = app.workspace.activeEditor.editor;
    ed.focus();
    ed.setCursor({ line: ed.lastLine(), ch: 0 });
  });
  await sleep(1000);
  await shot("editor.png");

  // The settings, page by page, in Obsidian's own settings window.
  await openSettings(cdp, id);
  await cdp.call(() => document.querySelectorAll(".notice").forEach((n) => n.remove()));
  await settingsShot(cdp, path.join(out, "settings-overview.png"));
  console.log("picture: settings-overview.png");
  await openPage(cdp, "What counts");
  await cdp.call(() => {
    const row = Array.from(app.setting.modalEl.querySelectorAll(".bbwc-rule")).find((r) => r.querySelector(".bbwc-rule-name").textContent === "Easy TikZ charts");
    row.querySelector(".bbwc-rule-label").click();
  });
  await settingsShot(cdp, path.join(out, "settings-what-counts.png"));
  await settingsShot(cdp, path.join(out, "try-your-rules.png"), ".bbwc-rules-editor > .bbwc-card:nth-child(2)");
  await openPage(cdp, "Status bar");
  await settingsShot(cdp, path.join(out, "settings-status-bar.png"));
  await openPage(cdp, "Charts");
  await sleep(500);
  await settingsShot(cdp, path.join(out, "sidebar-charts-settings.png"), ".setting-item.bbwc-raw:nth-of-type(2) .bbwc-card");
  await openPage(cdp, "Your data");
  await settingsShot(cdp, path.join(out, "settings-your-data.png"));
  console.log("pictures: the settings pages");

  // Folders that do not count: three folders with notes, two of them in the list.
  await cdp.call(async (pid) => {
    const notes = {
      "Templates/Daily note.md": "# {{date}}\n\n## Plan\n\n- \n\n## Notes\n\n",
      "Templates/Lecture.md": "# Lecture {{title}}\n\nCourse:: \nDate:: {{date}}\n\n## Summary\n\n## Questions\n",
      "Clippings/How to take smart notes.md": "Pasted from the web. ".repeat(220),
      "Clippings/Writing every day.md": "A long article that was clipped, not written. ".repeat(150),
      "Clippings/Spaced repetition.md": "Copied text about learning. ".repeat(90),
      "Journal/2026-12-02.md": "Today I worked on the second chapter and wrote the proof of the main lemma.",
      "Journal/2026-12-03.md": "Fixed the counting of folders. Started the summary of the lecture.",
    };
    for (const f of ["Templates", "Clippings", "Journal"]) await app.vault.createFolder(f).catch(() => {});
    for (const [p, t] of Object.entries(notes)) await app.vault.create(p, t).catch(() => {});
    await new Promise((r) => setTimeout(r, 500));
    const p = app.plugins.plugins[pid];
    await p.setFolderCounts("Templates", false);
    await p.setFolderCounts("Clippings", false);
  }, id);
  await openPage(cdp, "Folders");
  await settingsShot(cdp, path.join(out, "settings-folders.png"));
  console.log("picture: settings-folders.png");
  await cdp.call(() => app.setting.close());
  await sleep(500);

  // The folder menu in the file list: right-click a folder that counts.
  await cdp.call(async () => {
    const leaf = app.workspace.getLeavesOfType("file-explorer")[0];
    if (leaf) await app.workspace.revealLeaf(leaf);
    await new Promise((r) => setTimeout(r, 400));
    const el = document.querySelector('.nav-folder-title[data-path="Journal"]');
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.x + 60, clientY: r.y + r.height / 2 }));
    await new Promise((res) => setTimeout(res, 500));
  });
  const menuClip = await cdp.call(() => {
    const side = document.querySelector(".workspace-split.mod-left-split").getBoundingClientRect();
    const menu = document.querySelector(".menu").getBoundingClientRect();
    const x = Math.max(0, side.x);
    const y = Math.max(0, Math.min(side.y, menu.y - 40));
    const right = Math.max(side.right, menu.right) + 16;
    const bottom = Math.min(innerHeight, menu.bottom + 24);
    return { x, y, width: right - x, height: bottom - y, scale: 1 };
  });
  await cdp.screenshot(path.join(out, "folder-menu.png"), { clip: menuClip });
  console.log("picture: folder-menu.png");
  await cdp.call(() => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  console.log("README pictures: " + out);
}

// ------------------------------------------------------------ run
const dirs = prepare();
const source = args.stats ? JSON.parse(fs.readFileSync(args.stats, "utf8")) : null;
const child = spawn(BIN, [`--remote-debugging-port=${port}`, `--user-data-dir=${dirs.userData}`, "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--force-device-scale-factor=2"], { stdio: "ignore" });
const focus = watchFocus(child.pid);
const errors = [];
let cdp;
const quit = async () => {
  if (cdp) cdp.close();
  try {
    child.kill("SIGTERM");
  } catch {
    /* gone */
  }
  await sleep(500);
  try {
    execFileSync("pkill", ["-f", `user-data-dir=${dirs.userData}`]);
  } catch {
    /* nothing left */
  }
};
process.on("exit", () => child.kill("SIGKILL"));

async function check(name, fn) {
  const before = errors.length;
  try {
    const d = await fn();
    await sleep(50);
    const fresh = errors.slice(before);
    assert(!fresh.length, "console errors:\n" + fresh.join("\n"));
    pass(name, d || "");
  } catch (e) {
    fail(name, e);
  }
}

try {
  cdp = await connect({ port, timeout: 45000 });
  cdp.on((method, p) => {
    if (method === "Runtime.exceptionThrown") errors.push("exception: " + ((p.exceptionDetails.exception || {}).description || p.exceptionDetails.text));
    if (method === "Runtime.consoleAPICalled" && p.type === "error") errors.push("console.error: " + (p.args || []).map((a) => a.value ?? a.description).join(" "));
  });
  await cdp.send("Runtime.enable");
  await cdp.send("Page.enable");
  await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
  const ready = () => waitFor(() => cdp.evaluate("!!(window.app && app.workspace && app.workspace.layoutReady && app.plugins)"), { timeout: 45000, interval: 100, message: "workspace" });
  // The What's new popup opens once, when the plugin starts after an update. Community plugins
  // are off in a new vault, so the plugin first starts when the test turns them on (before the
  // reload): look for the popup there, and after the reload, and keep pictures of its slides.
  let popupAtStart = false;
  const catchPopup = async (timeout) => {
    if (popupAtStart) return;
    popupAtStart = await waitFor(() => cdp.call(() => !!document.querySelector(".bbwc-whatsnew-modal")), { timeout, interval: 100 })
      .then(() => true)
      .catch(() => false);
    if (!popupAtStart || args.probe || args.readme) return;
    fs.mkdirSync(shots, { recursive: true });
    for (let i = 1; i <= 2; i++) {
      await sleep(400);
      const clip = await cdp.call(() => {
        const r = document.querySelector(".bbwc-whatsnew-modal").getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height, scale: 1 };
      });
      await cdp.screenshot(path.join(shots, `whatsnew-${i}.png`), { clip });
      await cdp.call(() => document.querySelector(".bbwc-whatsnew-next").click());
    }
  };
  await ready();
  if (await cdp.call(() => !app.plugins.isEnabled())) {
    await cdp.call(() => app.plugins.setEnable(true));
    await catchPopup(6000);
    await cdp.send("Page.reload");
    await sleep(500);
    await ready();
  }
  await waitFor(() => cdp.call((id) => !!(app.plugins.plugins[id] && app.plugins.plugins[id].statsManager && app.plugins.plugins[id].statsManager.vaultStats), ID), { timeout: 30000, interval: 100, message: "plugin and stats" });
  await catchPopup(2000);
  await cdp.call(() => document.querySelectorAll(".modal-container .modal-close-button").forEach((b) => b.click()));
  const P = `app.plugins.plugins["${ID}"]`;
  const ev = (expr) => cdp.evaluate(expr);
  const statsBefore = sha(dirs.statsFile);

  if (args.probe) {
    const body = fs.readFileSync(args.probe, "utf8");
    const out = await cdp.evaluate(`(async () => { ${body} })()`);
    console.log(JSON.stringify(out, null, 2));
    console.log("popup at start: " + popupAtStart + "; errors: " + JSON.stringify(errors));
    console.log(JSON.stringify((await listTargets(port)).map((x) => ({ type: x.type, title: x.title, url: x.url })), null, 2));
  } else if (args.readme) {
    await readmeShots(cdp, ID);
  } else {
  await check("settings come from Better Word Count", async () => {
    if (!args.bwc) return "no Better Word Count given";
    const s = await ev(`${P}.settings`);
    const bwc = JSON.parse(fs.readFileSync(path.join(args.bwc, "data.json"), "utf8"));
    assert(s.importedFromBwc === true, "importedFromBwc is not true");
    assert(JSON.stringify(s.statusBar) === JSON.stringify(bwc.statusBar), "status bar items differ");
    const expected = args.inside ? ".obsidian/plugins/better-word-count/vault-stats.json" : bwc.statsPath;
    assert(s.statsPath === expected, `stats path ${s.statsPath}, expected ${expected}`);
    const on = s.rules.filter((r) => r.on).map((r) => r.name);
    return `${s.rules.length} rules, on: ${on.join(", ")}`;
  });

  await check("reads the whole history while Better Word Count is on, writes nothing", async () => {
    if (!args.bwc) return "skipped (no Better Word Count)";
    const n = await ev(`${P}.statsManager.series().length`);
    const ro = await ev(`${P}.statsManager.readOnly`);
    assert(ro === true, "not read-only");
    if (source) assert(n >= Object.keys(source.history).length, `series has ${n} days`);
    await sleep(500);
    assert(sha(dirs.statsFile) === statsBefore, "the stats file changed while Better Word Count was on");
    assert(!fs.existsSync(dirs.backup), "a backup was written while read-only");
    return `${n} days`;
  });

  await cdp.call(() => app.workspace.openLinkText("Extrema", "", false));
  await sleep(800);

  await check("status bar leaves out the easy-tikz block and the comment", async () => {
    const r = await cdp.call((id) => {
      const p = app.plugins.plugins[id];
      const text = app.workspace.activeEditor.editor.getValue();
      const items = Array.from(document.querySelectorAll(".status-bar-item.plugin-better-better-word-count")).map((e) => e.textContent);
      return { counted: p.counter.words(text), noteWords: p.noteWords, items };
    }, ID);
    assert(r.items.length === 1, "status bar items: " + r.items.length);
    assert(r.noteWords === r.counted, `status bar counted ${r.noteWords}, counter says ${r.counted}`);
    assert(r.items[0].includes(` ${r.counted} Words`) || r.items[0].includes(String(r.counted)), "status bar text: " + r.items[0]);
    return r.items[0].trim();
  });

  await check("takes over when Better Word Count is turned off; every old day stays", async () => {
    if (!args.bwc) return "skipped";
    await cdp.call(() => app.plugins.disablePluginAndSave("better-word-count"));
    await sleep(300);
    // Real typing: Better Word Count and this plugin record only user edits.
    await cdp.call(() => {
      const ed = app.workspace.activeEditor.editor;
      ed.focus();
      ed.setCursor({ line: ed.lastLine(), ch: ed.getLine(ed.lastLine()).length });
    });
    await sleep(200);
    await cdp.send("Input.insertText", { text: " Three new words." });
    await waitFor(() => sha(dirs.statsFile) !== statsBefore, { timeout: 8000, message: "the stats file to be written" });
    const after = JSON.parse(fs.readFileSync(dirs.statsFile, "utf8"));
    const backup = dirs.backup;
    assert(sha(backup) === statsBefore, "backup missing or not the original");
    let same = 0;
    if (source) {
      const today = await ev(`${P}.statsManager.today`);
      for (const [k, v] of Object.entries(source.history)) {
        if (k === today) continue;
        assert(JSON.stringify(after.history[k]) === JSON.stringify(v), "day changed: " + k);
        same++;
      }
    }
    const daily = await ev(`${P}.statsManager.getDaily("words")`);
    const was = source && source.history[await ev(`${P}.statsManager.today`)] ? source.history[await ev(`${P}.statsManager.today`)].words : 0;
    assert(daily === was + 3, `Daily ${daily}, expected ${was} + 3 typed words`);
    return `${same} old days unchanged, backup equals the original, Daily ${was} + 3 = ${daily}`;
  });

  await check("section counts next to the headings", async () => {
    await cdp.call(() => app.workspace.activeLeaf.setViewState({ type: "markdown", state: { ...app.workspace.activeLeaf.getViewState().state, mode: "source", source: false } }));
    await sleep(500);
    const badges = await cdp.call(() => Array.from(document.querySelectorAll(".workspace-leaf.mod-active .bwc-section-count")).map((e) => e.textContent));
    assert(badges.length >= 2, "badges: " + JSON.stringify(badges));
    return badges.join(" | ");
  });

  await check("a rule change recounts the note; Daily does not jump", async () => {
    const r = await cdp.call(async (id) => {
      const p = app.plugins.plugins[id];
      const before = { note: p.noteWords, daily: p.statsManager.getDaily("words") };
      p.settings.rules.find((x) => x.name === "Inline math").on = true;
      await p.applyRules();
      await new Promise((res) => setTimeout(res, 400));
      return { before, after: { note: p.noteWords, daily: p.statsManager.getDaily("words") } };
    }, ID);
    assert(r.after.note < r.before.note, `note words ${r.before.note} -> ${r.after.note}`);
    assert(r.after.daily === r.before.daily, `Daily ${r.before.daily} -> ${r.after.daily}`);
    return `note ${r.before.note} -> ${r.after.note}, Daily stays ${r.after.daily}`;
  });

  await check("word-stats blocks draw three charts", async () => {
    await cdp.call(() => app.workspace.openLinkText("Charts", "", false));
    await cdp.call(() => app.workspace.activeLeaf.setViewState({ type: "markdown", state: { ...app.workspace.activeLeaf.getViewState().state, mode: "preview" } }));
    await waitFor(() => cdp.call(() => document.querySelectorAll(".workspace-leaf.mod-active svg.bbwc-chart").length >= 3), { timeout: 8000, message: "three charts" });
    const r = await cdp.call(() => {
      const svgs = Array.from(document.querySelectorAll(".workspace-leaf.mod-active svg.bbwc-chart"));
      return svgs.map((s) => `${s.getAttribute("aria-label")}: ${s.querySelectorAll("rect,polyline").length}`);
    });
    return r.join("; ");
  });

  await check("sidebar shows today's numbers and the charts, with no buttons", async () => {
    await cdp.call((id) => app.plugins.plugins[id].openSidebar(), ID);
    await waitFor(() => cdp.call(() => document.querySelectorAll(".bbwc-side svg.bbwc-chart").length >= 2), { timeout: 8000, message: "sidebar charts" });
    const r = await cdp.call(() => ({
      controls: document.querySelectorAll(".bbwc-side button, .bbwc-side select").length,
      numbers: (document.querySelector(".bbwc-side .bbwc-numbers") || { innerText: "" }).innerText.replace(/\n/g, " "),
    }));
    assert(r.controls === 0, `${r.controls} buttons or menus in the sidebar`);
    const lines = await cdp.call(() => Array.from(document.querySelectorAll(".bbwc-side .bbwc-side-item")).map((el) => getComputedStyle(el).borderTopWidth));
    assert(lines[0] === "0px", "a line above the first item: " + lines.join(", "));
    assert(lines.slice(1).every((w) => w !== "0px"), "no line between items: " + lines.join(", "));
    assert(r.numbers, "no numbers");
    // Removing "today's numbers" in the settings leaves only the graphs.
    const after = await cdp.call(async (id) => {
      const p = app.plugins.plugins[id];
      const i = p.settings.sidebarCharts.findIndex((s) => /numbers/.test(s));
      await p.removeSidebarChart(i);
      const n = document.querySelectorAll(".bbwc-side .bbwc-numbers").length;
      p.settings.sidebarCharts.unshift("today's numbers");
      await p.saveSettings();
      p.redrawSidebar();
      return n;
    }, ID);
    assert(after === 0, "numbers still shown after removing them");
    return r.numbers + "; removable";
  });

  await check("settings: the What counts page and the try box", async () => {
    await openSettings(cdp, ID);
    await openPage(cdp, "What counts");
    return cdp.call(() => {
      const m = app.setting.modalEl;
      const rules = m.querySelectorAll(".bbwc-rule").length;
      const result = m.querySelector(".bbwc-try-result").textContent;
      const struck = m.querySelectorAll(".bbwc-try-preview .bbwc-cut").length;
      if (!struck) throw new Error("the try box strikes nothing through");
      if (rules < 8) throw new Error("rules shown: " + rules);
      return `${rules} rules; ${result}`;
    });
  });

  await check("a slow regex is paused, Obsidian stays responsive", async () => {
    await openPage(cdp, "What counts");
    const r = await cdp.call(async (id) => {
      const m = app.setting.modalEl;
      const find = () => Array.from(m.querySelectorAll(".bbwc-rule")).find((el) => el.querySelector(".bbwc-rule-name").textContent === "Tag lines");
      find().querySelector(".bbwc-rule-label").click();
      const adv = find().querySelector(".bbwc-rule-adv input[type=checkbox]");
      adv.checked = true;
      adv.dispatchEvent(new Event("change"));
      const fresh = find();
      const input = fresh.querySelector("input.bbwc-mono");
      input.value = "^(\\w+\\s?)+$";
      input.dispatchEvent(new Event("input"));
      const t0 = performance.now();
      await new Promise((res) => setTimeout(res, 1200));
      const rule = app.plugins.plugins[id].settings.rules.find((x) => x.name === "Tag lines");
      return { paused: rule.paused, msg: fresh.querySelector(".bbwc-rule-msg").textContent, ms: Math.round(performance.now() - t0) };
    }, ID);
    assert(r.paused === true, "rule not paused: " + JSON.stringify(r));
    assert(r.ms < 2500, "the page was blocked for " + r.ms + " ms");
    return r.msg.slice(0, 60);
  });

  // ---------------------------------------------------------- uninstall Better Word Count
  const sameDays = (file) => {
    if (!source) return 0;
    const after = JSON.parse(fs.readFileSync(file, "utf8"));
    let n = 0;
    for (const [k, v] of Object.entries(source.history)) {
      if (k === today) continue;
      assert(JSON.stringify(after.history[k]) === JSON.stringify(v), "day changed or lost: " + k);
      n++;
    }
    return n;
  };
  const today = await ev(`${P}.statsManager.today`);
  const typeWords = async (text, note = "Extrema") => {
    await cdp.call((n) => app.workspace.openLinkText(n, "", false), note);
    await sleep(400);
    await cdp.call(() => {
      const leaf = app.workspace.activeLeaf;
      return leaf.setViewState({ type: "markdown", state: { ...leaf.getViewState().state, mode: "source" } });
    });
    await sleep(300);
    await cdp.call(() => {
      const ed = app.workspace.activeEditor.editor;
      ed.focus();
      ed.setCursor({ line: ed.lastLine(), ch: ed.getLine(ed.lastLine()).length });
    });
    await sleep(150);
    await cdp.send("Input.insertText", { text });
  };

  await check("folders that do not count: + in the settings, the folder menu, rename, remove", async () => {
    if (!(await ev(`${P}.statsManager.canWrite()`))) return "skipped: Better Word Count is on";
    const stats = () =>
      cdp.call(async (id) => {
        const p = app.plugins.plugins[id];
        await p.statsManager.recalcTotals();
        const s = p.statsManager;
        return { total: s.getTotal("words"), files: s.getTotalFiles(), daily: s.getDaily("words"), list: [...p.settings.excludedFolders] };
      }, ID);
    // The folder menu as Obsidian builds it: returns the titles, or runs the item with this title.
    const folderMenu = (folder, run) =>
      cdp.call(
        async (f, r) => {
          const items = [];
          // A stand-in menu: the other plugins' menu code may call any method, so unknown ones do nothing.
          const loose = (obj) => {
            const px = new Proxy(obj, { get: (t, k) => (k in t ? t[k] : k === "then" ? undefined : () => px) });
            return px;
          };
          const menu = loose({
            addItem(cb) {
              const it = loose({ title: "", fn: null, setTitle(t) { this.title = t; return this; }, onClick(fn) { this.fn = fn; return this; } });
              cb(it);
              items.push(it);
              return this;
            },
          });
          app.workspace.trigger("file-menu", menu, app.vault.getAbstractFileByPath(f), "file-explorer-context-menu");
          if (r) {
            const it = items.find((i) => i.title === r);
            if (!it) throw new Error(`no "${r}" in the menu of ${f}: ${items.map((i) => i.title).join(", ")}`);
            await it.fn();
            await new Promise((res) => setTimeout(res, 600));
          }
          return items.map((i) => i.title);
        },
        folder,
        run || ""
      );
    await cdp.call(async () => {
      await app.vault.createFolder("Clippings/Old");
      await app.vault.create("Clippings/Article.md", "A pasted article with exactly eight words here.");
      await app.vault.create("Clippings/Old/Older.md", "Two words.");
    });
    await sleep(600);
    const s0 = await stats();
    assert(s0.list.length === 0, "the list is not empty at the start: " + s0.list.join(", "));

    // 1. "+" in the settings opens a folder search; the pick leaves out both notes at once.
    await openSettings(cdp, ID);
    await openPage(cdp, "Folders");
    const picked = await cdp.call(async () => {
      const m = app.setting.modalEl;
      const doc = m.ownerDocument;
      m.querySelector("[aria-label='Add folder']").click();
      await new Promise((r) => setTimeout(r, 500));
      const input = doc.querySelector(".prompt-input");
      input.value = "Clipp";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 400));
      const items = Array.from(doc.querySelectorAll(".suggestion-item"));
      const it = items.find((i) => i.innerText.trim() === "Clippings");
      if (!it) throw new Error("the search offers: " + items.map((i) => i.innerText).join(", "));
      it.click();
      await new Promise((r) => setTimeout(r, 1200));
      return m.querySelector(".vertical-tab-content").innerText;
    });
    const s1 = await stats();
    assert(JSON.stringify(s1.list) === '["Clippings"]', "list after +: " + s1.list.join(", "));
    assert(s1.total === s0.total - 10 && s1.files === s0.files - 2, `total ${s0.total} -> ${s1.total}, notes ${s0.files} -> ${s1.files}`);
    assert(/2 notes do not count/.test(picked), "the row does not say 2 notes: " + picked.slice(0, 200));
    await toRoot(cdp);
    const value = await cdp.call(() => app.setting.modalEl.innerText);
    assert(/1 folder does not count/.test(value), "the Folders entry does not show the count");

    // 2. Writing in a left-out note adds nothing to Daily.
    await cdp.call(() => app.setting.close());
    await typeWords(" Five more words typed here.", "Clippings/Article");
    await sleep(1500);
    const s2 = await stats();
    assert(s2.daily === s1.daily, `Daily changed from ${s1.daily} to ${s2.daily}`);
    const entry = await ev(`!!${P}.statsManager.vaultStats.modifiedFiles["Clippings/Article.md"]`);
    assert(!entry, "the left-out note was stored for today");

    // 3. The folder menu: a folder inside a listed folder has no switch; the listed folder counts again.
    const inner = await folderMenu("Clippings/Old");
    assert(!inner.some((t) => /this folder/.test(t)), "a folder in a listed folder offers: " + inner.join(", "));
    await folderMenu("Clippings", "Count words in this folder again");
    const s3 = await stats();
    assert(s3.list.length === 0 && s3.total === s0.total + 5 && s3.files === s0.files, `after "count again": ${JSON.stringify(s3)}`);
    await folderMenu("Clippings/Old", "Do not count words in this folder");
    const s4 = await stats();
    assert(JSON.stringify(s4.list) === '["Clippings/Old"]' && s4.total === s3.total - 2, `after "do not count": ${JSON.stringify(s4)}`);

    // 4. A renamed folder stays in the list with its new path.
    await cdp.call(async () => {
      await app.fileManager.renameFile(app.vault.getAbstractFileByPath("Clippings"), "Web clips");
    });
    await sleep(1200);
    const s5 = await stats();
    assert(JSON.stringify(s5.list) === '["Web clips/Old"]' && s5.total === s4.total, `after the rename: ${JSON.stringify(s5)}`);

    // 5. The settings search finds the page; the x of a row takes the folder off the list.
    await openSettings(cdp, ID);
    const found = await cdp.call(async () => {
      const m = app.setting.modalEl;
      const input = m.querySelector('input[type="search"]');
      input.value = "folders that do not count";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 800));
      const text = m.innerText;
      input.value = "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 300));
      return /Right-click a folder/.test(text);
    });
    assert(found, "the settings search does not find the Folders page");
    await openPage(cdp, "Folders");
    await cdp.call(async () => {
      app.setting.modalEl.querySelector(".mod-list [aria-label='Delete']").click();
      await new Promise((r) => setTimeout(r, 1200));
    });
    const s6 = await stats();
    assert(s6.list.length === 0 && s6.total === s3.total && s6.files === s0.files, `after x: ${JSON.stringify(s6)}`);
    await cdp.call(() => app.setting.close());

    await cdp.call(async () => {
      await app.vault.delete(app.vault.getAbstractFileByPath("Web clips"), true);
    });
    await sleep(500);
    return `total ${s0.total} -> ${s1.total} -> ${s6.total}; Daily stays ${s2.daily}; menu, rename, search, x`;
  });

  if (!args.inside) {
    await check("uninstalling Better Word Count keeps the stats file and every day", async () => {
      if (!args.bwc) return "skipped";
      const before = sha(dirs.statsFile);
      await cdp.call(() => app.plugins.uninstallPlugin("better-word-count"));
      await sleep(500);
      assert(!fs.existsSync(dirs.bwcDir), "Better Word Count's folder is still there");
      assert(fs.existsSync(dirs.statsFile), "the stats file is gone");
      assert(sha(dirs.statsFile) === before, "the stats file changed during the uninstall");
      assert(fs.existsSync(dirs.backup), "the backup is gone");
      const kept = sameDays(dirs.statsFile);
      await typeWords(" Still counting.");
      await waitFor(() => sha(dirs.statsFile) !== before, { timeout: 8000, message: "a write after the uninstall" });
      sameDays(dirs.statsFile);
      const on = await ev(`${P}.bwcIsOn()`);
      assert(on === false, "bwcIsOn is still true");
      return `folder removed, stats file unchanged, ${kept} old days kept, writes go on`;
    });
  } else {
    await check("stats in Better Word Count's folder: warning at start and in the settings", async () => {
      const notices = await cdp.call(() => Array.from(document.querySelectorAll(".notice")).map((n) => n.textContent).join(" | "));
      assert(/inside a plugin folder/.test(notices), "no start notice: " + notices);
      const warn = await cdp.call((id) => {
        const tab = app.setting.pluginTabs.find((t) => t.id === id);
        tab.display();
        const box = Array.from(tab.containerEl.querySelectorAll(".bbwc-callout.mod-warning")).find((b) => /(in|inside) a plugin folder/.test(b.textContent));
        return box ? box.querySelector("button").textContent : null;
      }, ID);
      assert(warn, "no warning in the settings");
      return warn;
    });

    await check("the move waits until Better Word Count is off", async () => {
      // Better Word Count was turned off by the takeover check: turn it on again for this case.
      await cdp.call(() => app.plugins.enablePluginAndSave("better-word-count"));
      await sleep(600);
      const r = await cdp.call(async (id) => {
        const tab = app.setting.pluginTabs.find((t) => t.id === id);
        tab.display();
        const box = Array.from(tab.containerEl.querySelectorAll(".bbwc-callout.mod-warning")).find((b) => /(in|inside) a plugin folder/.test(b.textContent));
        box.querySelector("button").click();
        await new Promise((res) => setTimeout(res, 500));
        return app.plugins.plugins[id].settings.statsPath;
      }, ID);
      assert(r === ".obsidian/plugins/better-word-count/vault-stats.json", "moved while Better Word Count was on: " + r);
      assert(!fs.existsSync(dirs.safeFile), "a file was written to the new place");
      return "refused while on";
    });

    await check("move to .obsidian/vault-stats.json, then uninstall: every day stays", async () => {
      await cdp.call(() => app.plugins.disablePluginAndSave("better-word-count"));
      await sleep(400);
      const r = await cdp.call(async (id) => {
        const tab = app.setting.pluginTabs.find((t) => t.id === id);
        tab.display();
        const box = Array.from(tab.containerEl.querySelectorAll(".bbwc-callout.mod-warning")).find((b) => /(in|inside) a plugin folder/.test(b.textContent));
        box.querySelector("button").click();
        await new Promise((res) => setTimeout(res, 600));
        tab.display();
        const still = Array.from(tab.containerEl.querySelectorAll(".bbwc-callout.mod-warning")).some((b) => /(in|inside) a plugin folder/.test(b.textContent));
        return { path: app.plugins.plugins[id].settings.statsPath, still };
      }, ID);
      assert(r.path === ".obsidian/vault-stats.json", "stats path after the move: " + r.path);
      assert(!r.still, "the warning is still shown");
      assert(sha(dirs.safeFile) === sha(dirs.statsFile), "the copy differs from the original");
      await cdp.call(() => app.plugins.uninstallPlugin("better-word-count"));
      await sleep(500);
      assert(!fs.existsSync(dirs.bwcDir), "Better Word Count's folder is still there");
      assert(fs.existsSync(dirs.backup), "the backup was deleted with the folder");
      const before = sha(dirs.safeFile);
      const kept = sameDays(dirs.safeFile);
      await typeWords(" Still counting.");
      await waitFor(() => sha(dirs.safeFile) !== before, { timeout: 8000, message: "a write to the moved file" });
      sameDays(dirs.safeFile);
      return `moved, folder removed with the old copy, ${kept} old days kept in the new file, writes go on`;
    });
  }

  await check("the first start put a Word stats tab in the right sidebar", async () => {
    const r = await cdp.call((id) => {
      const leaves = app.workspace.getLeavesOfType("bbwc-word-stats");
      return { n: leaves.length, right: leaves.some((l) => l.getRoot() === app.workspace.rightSplit), placed: app.plugins.plugins[id].settings.sidebarPlaced };
    }, ID);
    assert(r.n >= 1 && r.right && r.placed, JSON.stringify(r));
    return `${r.n} tab in the right sidebar`;
  });

  await check("settings: overview, five pages, native controls, settings search", async () => {
    await openSettings(cdp, ID);
    const root = await cdp.call(() => {
      const m = app.setting.modalEl;
      return {
        header: !!m.querySelector(".bbwc-header"),
        pages: Array.from(m.querySelectorAll(".setting-item.mod-navigable .setting-item-name")).map((e) => e.textContent),
        links: Array.from(m.querySelectorAll(".bbwc-links a")).map((a) => a.getAttribute("href")),
      };
    });
    assert(root.header, "no overview header");
    assert(JSON.stringify(root.pages) === JSON.stringify(["What counts", "Folders", "Status bar", "Charts", "Your data"]), "pages: " + root.pages.join(", "));
    assert(root.links.length === 3 && root.links.every((h) => h.startsWith("https://github.com/Saiki77/better-better-word-count")), "links: " + root.links.join(", "));
    await openPage(cdp, "Status bar");
    const toggled = await cdp.call(async (id) => {
      const p = app.plugins.plugins[id];
      const m = app.setting.modalEl;
      const row = Array.from(m.querySelectorAll(".setting-item")).find((i) => (i.querySelector(".setting-item-name") || {}).textContent === "Section word counts");
      const before = p.settings.displaySectionCounts;
      row.querySelector(".checkbox-container").click();
      await new Promise((r) => setTimeout(r, 300));
      const after = p.settings.displaySectionCounts;
      row.querySelector(".checkbox-container").click();
      await new Promise((r) => setTimeout(r, 300));
      return { before, after, restored: p.settings.displaySectionCounts };
    }, ID);
    assert(toggled.after === !toggled.before && toggled.restored === toggled.before, "the toggle did not change the setting: " + JSON.stringify(toggled));
    await toRoot(cdp);
    const found = await cdp.call(async () => {
      const m = app.setting.modalEl;
      const input = m.querySelector('input[type="search"]');
      input.value = "words per page";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 800));
      const text = m.innerText;
      input.value = "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return /Words per page/.test(text);
    });
    assert(found, "the settings search does not find \"Words per page\"");
    await cdp.call(() => app.setting.close());
    return `${root.pages.join(" | ")}; toggle works; search finds "Words per page"`;
  });

  await check(args.update ? "What's new: shows once after an update" : "What's new: no popup on a fresh install", async () => {
    const seen = await ev(`${P}.settings.whatsNewSeen`);
    const version = await ev(`${P}.manifest.version`);
    if (args.update) {
      assert(popupAtStart, "no popup after the update");
      assert(seen === version, "not recorded as seen: " + seen);
      // Off and on again: no second popup.
      await cdp.call(async (id) => {
        await app.plugins.disablePlugin(id);
        await app.plugins.enablePlugin(id);
      }, ID);
      await sleep(2500);
      const again = await cdp.call(() => !!document.querySelector(".bbwc-whatsnew-modal"));
      assert(!again, "the popup shows again after a reload");
    } else {
      assert(!popupAtStart, "a fresh install shows the popup");
      assert(seen === version, "a fresh install is not recorded as seen: " + seen);
    }
    // The command shows every slide; the heights stay the same; the action opens the settings.
    const r = await cdp.call(async (id) => {
      app.commands.executeCommandById(id + ":show-whats-new");
      await new Promise((res) => setTimeout(res, 500));
      const m = document.querySelector(".bbwc-whatsnew-modal");
      const slides = m.querySelectorAll(".bbwc-whatsnew-slide").length;
      const heights = [];
      for (let i = 0; i < slides; i++) {
        heights.push(Math.round(m.getBoundingClientRect().height));
        if (i < slides - 1) m.querySelector(".bbwc-whatsnew-next").click();
        await new Promise((res) => setTimeout(res, 150));
      }
      const imgs = Array.from(m.querySelectorAll(".bbwc-whatsnew-stage img")).map((i) => i.naturalWidth);
      m.querySelector(".bbwc-whatsnew-try").click();
      await new Promise((res) => setTimeout(res, 1200));
      const tab = app.setting.activeTab && app.setting.activeTab.id;
      app.setting.close();
      return { slides, heights, imgs, tab };
    }, ID);
    assert(r.slides === 2, "slides: " + r.slides);
    assert(new Set(r.heights).size === 1, "the height changes between slides: " + r.heights.join(", "));
    assert(r.imgs.every((w) => w === 1280), "pictures not loaded: " + r.imgs.join(", "));
    assert(r.tab === ID, "the action did not open this plugin's settings: " + r.tab);
    return `seen ${seen}; ${r.slides} slides, ${r.heights[0]} px high; pictures 1280 px; action opens the settings`;
  });

  await check("command: Insert word chart", async () => {
    const has = await cdp.call((id) => !!app.commands.commands[id + ":insert-word-chart"] && !!app.commands.commands[id + ":open-word-stats"], ID);
    assert(has, "commands missing");
  });

  if (args.settings) {
    fs.mkdirSync(shots, { recursive: true });
    await openSettings(cdp, ID);
    await settingsShot(cdp, path.join(shots, "settings-0-overview.png"));
    const pages = ["What counts", "Folders", "Status bar", "Charts", "Your data"];
    for (let i = 0; i < pages.length; i++) {
      await openPage(cdp, pages[i]);
      const height = await cdp.call(() => {
        const el = app.setting.modalEl.querySelector(".vertical-tab-content");
        el.scrollTop = 0;
        return [el.scrollHeight, el.clientHeight];
      });
      let part = 0;
      for (let y = 0; y < height[0] && part < 6; y += height[1] - 40, part++) {
        await cdp.call((top) => (app.setting.modalEl.querySelector(".vertical-tab-content").scrollTop = top), y);
        await settingsShot(cdp, path.join(shots, `settings-${i + 1}-${pages[i].replace(/\W+/g, "-").toLowerCase()}-${part + 1}.png`));
      }
    }
    await cdp.call(() => app.setting.close());
    console.log(`Settings screenshots: ${shots}`);
  }

  fs.mkdirSync(shots, { recursive: true });
  await cdp.call(() => app.setting && app.setting.close && app.setting.close());
  await sleep(600);
  await cdp.screenshot(path.join(shots, "charts-and-sidebar.png"));
  await cdp.call(() => app.workspace.openLinkText("Extrema", "", false));
  await sleep(700);
  await cdp.screenshot(path.join(shots, "note-with-section-counts.png"));
  console.log(`\nScreenshots: ${shots}`);
  }
} catch (e) {
  fail("smoke run", e);
} finally {
  const taken = focus.stop();
  if (args.show) console.log("(windows shown: --show)");
  else if (taken) fail("the test Obsidian never takes the focus", `it was the front app ${taken} times (checked every 250 ms)`);
  else pass("the test Obsidian never takes the focus", "invisible windows, checked every 250 ms");
  if (!args.keep) await quit();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
