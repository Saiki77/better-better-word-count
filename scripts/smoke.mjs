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
import { connect, sleep, waitFor } from "./lib/cdp.mjs";

const { values: args } = parseArgs({
  options: {
    stats: { type: "string" },
    bwc: { type: "string" },
    port: { type: "string", default: "9361" },
    shots: { type: "string" },
    keep: { type: "boolean", default: false },
    // The risky case: the stats file lies in Better Word Count's own folder.
    inside: { type: "boolean", default: false },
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
  const asars = fs.readdirSync(PROFILE).filter((n) => /^obsidian-\d+\.\d+\.\d+\.asar$/.test(n)).sort();
  if (asars.length) fs.copyFileSync(path.join(PROFILE, asars[asars.length - 1]), path.join(userData, asars[asars.length - 1]));
  const id = crypto.createHash("sha1").update(vault).digest("hex").slice(0, 16);
  fs.writeFileSync(path.join(userData, "obsidian.json"), JSON.stringify({ vaults: { [id]: { path: vault, ts: Date.now(), open: true } }, updateDisabled: true }));
  const backup = args.inside ? path.join(cfg, "vault-stats.before-bbwc.json") : statsFile.replace(/\.json$/, ".before-bbwc.json");
  return { vault, userData, statsFile, safeFile: path.join(cfg, "vault-stats.json"), bwcDir, backup };
}

const sha = (f) => (fs.existsSync(f) ? crypto.createHash("sha1").update(fs.readFileSync(f)).digest("hex") : null);

// ------------------------------------------------------------ run
const dirs = prepare();
const source = args.stats ? JSON.parse(fs.readFileSync(args.stats, "utf8")) : null;
const child = spawn(BIN, [`--remote-debugging-port=${port}`, `--user-data-dir=${dirs.userData}`, "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--force-device-scale-factor=2"], { stdio: "ignore" });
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
  await ready();
  if (await cdp.call(() => !app.plugins.isEnabled())) {
    await cdp.call(() => app.plugins.setEnable(true));
    await cdp.send("Page.reload");
    await sleep(500);
    await ready();
  }
  await waitFor(() => cdp.call((id) => !!(app.plugins.plugins[id] && app.plugins.plugins[id].statsManager && app.plugins.plugins[id].statsManager.vaultStats), ID), { timeout: 30000, interval: 100, message: "plugin and stats" });
  await cdp.call(() => document.querySelectorAll(".modal-container .modal-close-button").forEach((b) => b.click()));
  const P = `app.plugins.plugins["${ID}"]`;
  const ev = (expr) => cdp.evaluate(expr);
  const statsBefore = sha(dirs.statsFile);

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

  await check("sidebar shows today and the charts", async () => {
    await cdp.call((id) => app.plugins.plugins[id].openSidebar(), ID);
    await waitFor(() => cdp.call(() => document.querySelectorAll(".bbwc-side svg.bbwc-chart").length >= 2), { timeout: 8000, message: "sidebar charts" });
    return cdp.call(() => document.querySelector(".bbwc-side-facts").innerText.replace(/\n/g, " "));
  });

  await check("settings: rules editor and try box", async () => {
    return cdp.call((id) => {
      const tab = app.setting.pluginTabs.find((t) => t.id === id);
      tab.display();
      const rules = tab.containerEl.querySelectorAll(".bbwc-rule").length;
      const result = tab.containerEl.querySelector(".bbwc-rule-result").textContent;
      if (rules < 8) throw new Error("rules shown: " + rules);
      return `${rules} rules; ${result}`;
    }, ID);
  });

  await check("a slow regex is paused, Obsidian stays responsive", async () => {
    const r = await cdp.call(async (id) => {
      const tab = app.setting.pluginTabs.find((t) => t.id === id);
      tab.display();
      const rules = Array.from(tab.containerEl.querySelectorAll(".bbwc-rule"));
      const tag = rules.find((el) => el.querySelector(".bbwc-rule-name").value === "Tag lines");
      const adv = tag.querySelector(".bbwc-rule-adv input[type=checkbox]");
      adv.checked = true;
      adv.dispatchEvent(new Event("change"));
      const fresh = Array.from(tab.containerEl.querySelectorAll(".bbwc-rule")).find((el) => el.querySelector(".bbwc-rule-name").value === "Tag lines");
      const input = fresh.querySelector(".bbwc-rule-row input");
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
  const typeWords = async (text) => {
    await cdp.call(() => app.workspace.openLinkText("Extrema", "", false));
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
        const box = Array.from(tab.containerEl.querySelectorAll(".bbwc-callout.mod-warning")).find((b) => /inside a plugin folder/.test(b.textContent));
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
        const box = Array.from(tab.containerEl.querySelectorAll(".bbwc-callout.mod-warning")).find((b) => /inside a plugin folder/.test(b.textContent));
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
        const box = Array.from(tab.containerEl.querySelectorAll(".bbwc-callout.mod-warning")).find((b) => /inside a plugin folder/.test(b.textContent));
        box.querySelector("button").click();
        await new Promise((res) => setTimeout(res, 600));
        tab.display();
        const still = Array.from(tab.containerEl.querySelectorAll(".bbwc-callout.mod-warning")).some((b) => /inside a plugin folder/.test(b.textContent));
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

  await check("command: Insert word chart", async () => {
    const has = await cdp.call((id) => !!app.commands.commands[id + ":insert-word-chart"] && !!app.commands.commands[id + ":open-word-stats"], ID);
    assert(has, "commands missing");
  });

  fs.mkdirSync(shots, { recursive: true });
  await cdp.call(() => app.setting && app.setting.close && app.setting.close());
  await sleep(600);
  await cdp.screenshot(path.join(shots, "charts-and-sidebar.png"));
  await cdp.call(() => app.workspace.openLinkText("Extrema", "", false));
  await sleep(700);
  await cdp.screenshot(path.join(shots, "note-with-section-counts.png"));
  console.log(`\nScreenshots: ${shots}`);
} catch (e) {
  fail("smoke run", e);
} finally {
  if (!args.keep) await quit();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
