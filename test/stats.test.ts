import { test } from "node:test";
import assert from "node:assert/strict";
import { TFile, notices } from "obsidian";
import StatsManager, { todayKey } from "../src/stats/StatsManager";
import { statsInPluginFolder } from "../src/stats/bwc";
import { Counter } from "../src/rules/Counter";
import { defaultRules, makeRule } from "../src/rules/types";

const TIKZ = "```easy-tikz\nshow x from -3 to 3\nplot $f(x) = x^2$ in blue\n```";
const TODAY = todayKey();

interface Fake {
  files: Map<string, string>;
  mtimes: Map<string, number>;
  notes: Map<string, string>;
  bwcOn: boolean;
  active: string;
  events: string[];
  settingsSaved: number;
}

function setup(statsJson: unknown | string | null, opts: { bwcOn?: boolean; notes?: Record<string, string>; bwcData?: unknown; lastWriteMtime?: number; excluded?: string[] } = {}) {
  const fake: Fake = { files: new Map(), mtimes: new Map(), notes: new Map(Object.entries(opts.notes ?? {})), bwcOn: !!opts.bwcOn, active: "", events: [], settingsSaved: 0 };
  let clock = 1000;
  const write = (p: string, data: string) => {
    fake.files.set(p, data);
    fake.mtimes.set(p, ++clock);
  };
  if (statsJson !== null) write(".obsidian/vault-stats.json", typeof statsJson === "string" ? statsJson : JSON.stringify(statsJson));
  if (opts.bwcData) write(".obsidian/plugins/better-word-count/data.json", JSON.stringify(opts.bwcData));
  const tfiles = () => [...fake.notes.keys()].map((p) => new TFile(p, p.length, fake.notes.get(p)!.length));
  const plugin = {
    settings: { statsPath: ".obsidian/vault-stats.json", pageWords: 300, backupDone: false, lastWriteMtime: opts.lastWriteMtime ?? 0, excludedFolders: opts.excluded ?? [] },
    counter: new Counter(defaultRules(true)),
    bwcIsOn: () => fake.bwcOn,
    saveSettings: async () => {
      fake.settingsSaved++;
    },
    registerEvent: () => undefined,
    app: {
      vault: {
        configDir: ".obsidian",
        on: () => ({}),
        adapter: {
          exists: async (p: string) => fake.files.has(p),
          read: async (p: string) => {
            if (!fake.files.has(p)) throw new Error("missing " + p);
            return fake.files.get(p)!;
          },
          write: async (p: string, d: string) => write(p, d),
          stat: async (p: string) => (fake.files.has(p) ? { mtime: fake.mtimes.get(p)!, size: fake.files.get(p)!.length } : null),
        },
        getMarkdownFiles: tfiles,
        cachedRead: async (f: TFile) => fake.notes.get(f.path) ?? "",
        getAbstractFileByPath: (p: string) => (fake.notes.has(p) ? new TFile(p) : null),
      },
      workspace: {
        trigger: (e: string) => fake.events.push(e),
        getActiveFile: () => (fake.active ? new TFile(fake.active) : null),
        getLeavesOfType: () => [],
      },
    },
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sm = new StatsManager(plugin as any);
  const stored = () => JSON.parse(fake.files.get(".obsidian/vault-stats.json")!);
  return { fake, plugin, sm, stored };
}

const day = (words: number, totalWords: number, extra: Record<string, unknown> = {}) => ({
  words, characters: 0, sentences: 0, pages: 0, files: 1, footnotes: 0, citations: 0,
  totalWords, totalCharacters: 0, totalSentences: 0, totalFootnotes: 0, totalCitations: 0, totalPages: 0, ...extra,
});

test("keeps every old day and unknown fields, adds today, writes the same format", async () => {
  const history = { "2023-07-13": day(2816, 3392, { custom: "kept" }), "2026-12-01": day(156, 1006765) };
  const { sm, stored, fake } = setup({ history, modifiedFiles: {}, futureField: { a: 1 } }, { notes: { "a.md": "One two three." } });
  await sm.load();
  const s = stored();
  assert.deepEqual(s.history["2023-07-13"], history["2023-07-13"]);
  assert.deepEqual(s.history["2026-12-01"], history["2026-12-01"]);
  assert.deepEqual(s.futureField, { a: 1 });
  assert.equal(s.history[TODAY].totalWords, 3);
  assert.equal(sm.series().length, 3);
  assert.ok(fake.files.has(".obsidian/vault-stats.before-bbwc.json"), "one backup before the first write");
  assert.deepEqual(JSON.parse(fake.files.get(".obsidian/vault-stats.before-bbwc.json")!).history, history);
});

test("writes nothing while Better Word Count is on, and rereads its file", async () => {
  const before = { history: { [TODAY]: day(10, 500) }, modifiedFiles: {} };
  const { sm, fake } = setup(before, { bwcOn: true, notes: { "a.md": "x" } });
  await sm.load();
  const raw = fake.files.get(".obsidian/vault-stats.json");
  fake.active = "a.md";
  await sm.change("one two three");
  await sm.recalcTotals();
  assert.equal(fake.files.get(".obsidian/vault-stats.json"), raw, "file untouched");
  assert.equal(sm.readOnly, true);
  // Better Word Count writes a new number; the plugin shows it.
  fake.files.set(".obsidian/vault-stats.json", JSON.stringify({ history: { [TODAY]: day(42, 500) }, modifiedFiles: {} }));
  await sm.reload();
  assert.equal(sm.getDaily("words"), 42);
  assert.ok(!fake.files.has(".obsidian/vault-stats.before-bbwc.json"));
});

test("takes over when Better Word Count is turned off: rereads, then writes", async () => {
  const { sm, fake, stored } = setup({ history: { [TODAY]: day(0, 100) }, modifiedFiles: {} }, { bwcOn: true, notes: { "a.md": "Start here." } });
  await sm.load();
  fake.files.set(".obsidian/vault-stats.json", JSON.stringify({ history: { [TODAY]: day(7, 100), "2026-01-01": day(5, 50) }, modifiedFiles: {} }));
  fake.bwcOn = false;
  fake.active = "a.md";
  await sm.change("Start here.");
  const s = stored();
  assert.ok(s.history["2026-01-01"], "a day that Better Word Count wrote while on is kept");
  assert.ok(s.modifiedFiles["a.md"]);
});

test("Daily counts new words; rules leave easy-tikz out of Daily and Total", async () => {
  const { sm, fake, stored } = setup({ history: {}, modifiedFiles: {} }, { notes: { "a.md": "Hello there." } });
  await sm.load();
  fake.active = "a.md";
  await sm.change("Hello there.");
  await sm.change("Hello there. Two more.\n" + TIKZ);
  assert.equal(sm.getDaily("words"), 2);
  assert.equal(stored().history[TODAY].words, 2);
  assert.equal(stored().history[TODAY].totalWords, 4);
});

test("a rule change recounts today's start values, so Daily does not jump", async () => {
  const note = "Prose words here.\n" + TIKZ;
  const noTikz = new Counter([makeRule("between", { from: "%%", to: "%%", across: true })]);
  const { sm, fake, plugin } = setup({ history: {}, modifiedFiles: {} }, { notes: { "a.md": note } });
  plugin.counter = noTikz; // counts the easy-tikz words
  await sm.load();
  fake.active = "a.md";
  await sm.change(note);
  await sm.change(note + "\nNew words.");
  fake.notes.set("a.md", note + "\nNew words.");
  assert.equal(sm.getDaily("words"), 2);
  const withRules = new Counter(defaultRules(true));
  plugin.counter = withRules;
  await sm.rebaseToday(noTikz, withRules);
  assert.equal(sm.getDaily("words"), 2, "still the two new words");
  assert.equal(sm.getTotal("words"), 5, "total without easy-tikz");
});

test("takes over today's start values from Better Word Count's counting", async () => {
  // Better Word Count (no easy-tikz rule) stored a start of 20 words for a.md; 4 of them are prose.
  const note = "Four words of prose.\n" + TIKZ;
  const oldCount = new Counter([]).words(note);
  const stats = {
    history: { [TODAY]: day(0, oldCount) },
    modifiedFiles: { "a.md": { words: { initial: oldCount, current: oldCount }, characters: { initial: 0, current: 0 }, sentences: { initial: 0, current: 0 }, footnotes: { initial: 0, current: 0 }, citations: { initial: 0, current: 0 }, pages: { initial: 0, current: 0 } } },
  };
  const { sm, fake, stored } = setup(stats, { notes: { "a.md": note }, bwcData: { countComments: true } });
  await sm.load();
  const s = stored();
  assert.equal(s.modifiedFiles["a.md"].words.initial, 4);
  assert.equal(s.modifiedFiles["a.md"].words.current, 4);
  fake.active = "a.md";
  await sm.change(note + "\nfive six");
  assert.equal(sm.getDaily("words"), 2, "only the new words count, no jump");
});

test("never writes over a stats file it cannot read", async () => {
  const { sm, fake } = setup("{ broken json", { notes: { "a.md": "x" } });
  await sm.load();
  fake.active = "a.md";
  await sm.change("one two");
  assert.equal(fake.files.get(".obsidian/vault-stats.json"), "{ broken json");
  assert.ok(notices.some((n) => n.includes("cannot read")));
});

test("the first edit of a note counts from the text before it", async () => {
  const { sm, fake } = setup({ history: {}, modifiedFiles: {} }, { notes: { "a.md": "One two." } });
  await sm.load();
  fake.active = "a.md";
  sm.noteEdit("One two.", "One two. Three four five.");
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(sm.getDaily("words"), 3);
  assert.equal(sm.getTotal("words"), 5);
});

test("creates a new stats file when there is none", async () => {
  const { sm, stored } = setup(null, { notes: { "a.md": "One two." } });
  await sm.load();
  assert.equal(stored().history[TODAY].totalWords, 2);
});

test("stats file in a plugin folder: detected, and moved to a safe place with every day", async () => {
  const app = { vault: { configDir: ".obsidian" } };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  assert.equal(statsInPluginFolder(app as any, ".obsidian/plugins/better-word-count/vault-stats.json"), true);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  assert.equal(statsInPluginFolder(app as any, ".obsidian/vault-stats.json"), false);
  const history = { "2024-01-02": day(10, 100), "2025-03-04": day(20, 200) };
  const { sm, fake, plugin } = setup({ history, modifiedFiles: {} }, { notes: { "a.md": "One." } });
  plugin.settings.statsPath = ".obsidian/plugins/better-word-count/vault-stats.json";
  fake.files.set(plugin.settings.statsPath, fake.files.get(".obsidian/vault-stats.json")!);
  fake.files.delete(".obsidian/vault-stats.json");
  await sm.load();
  assert.equal(await sm.moveTo(".obsidian/vault-stats.json"), null);
  assert.equal(plugin.settings.statsPath, ".obsidian/vault-stats.json");
  const moved = JSON.parse(fake.files.get(".obsidian/vault-stats.json")!);
  assert.deepEqual(moved.history["2024-01-02"], history["2024-01-02"]);
  assert.deepEqual(moved.history["2025-03-04"], history["2025-03-04"]);
  assert.ok(fake.files.has(".obsidian/plugins/better-word-count/vault-stats.json"), "the old file stays");
  assert.ok(fake.files.has(".obsidian/vault-stats.before-bbwc.json"), "the backup is outside the plugin folder");
  assert.ok(!fake.files.has(".obsidian/plugins/better-word-count/vault-stats.before-bbwc.json"));
  // Uninstalling the plugin removes its folder: the moved file is not in it.
  for (const k of [...fake.files.keys()]) if (k.startsWith(".obsidian/plugins/better-word-count/")) fake.files.delete(k);
  fake.active = "a.md";
  await sm.change("One. Two three.");
  assert.ok(JSON.parse(fake.files.get(".obsidian/vault-stats.json")!).history["2025-03-04"]);
  assert.match((await sm.moveTo(".obsidian/plugins/x/stats.json")) ?? "", /inside a plugin folder/);
});

test("no move while Better Word Count is on, and never over an existing file", async () => {
  const { sm, fake, plugin } = setup({ history: {}, modifiedFiles: {} }, { bwcOn: true });
  await sm.load();
  assert.match((await sm.moveTo(".obsidian/other.json")) ?? "", /Turn Better Word Count off/);
  fake.bwcOn = false;
  fake.files.set(".obsidian/other.json", "{}");
  assert.match((await sm.moveTo(".obsidian/other.json")) ?? "", /exists already/);
  assert.equal(plugin.settings.statsPath, ".obsidian/vault-stats.json");
});

test("a takeover never lowers Daily when the file has no per-note values for today", async () => {
  const { sm } = setup({ history: { [TODAY]: day(50, 500) }, modifiedFiles: {} }, { notes: { "a.md": "One two." } });
  await sm.load();
  assert.equal(sm.getDaily("words"), 50);
});

test("folders that do not count: their notes add nothing to Daily, Total or the notes count", async () => {
  const notes = { "Notes/a.md": "One two three.", "Templates/t.md": "Four five six seven.", "Templates/Sub/u.md": "Eight nine." };
  const { sm, fake, stored } = setup({ history: {}, modifiedFiles: {} }, { notes, excluded: ["Templates"] });
  await sm.load();
  assert.equal(stored().history[TODAY].totalWords, 3, "only Notes/a.md counts");
  assert.equal(stored().history[TODAY].files, 1);
  fake.active = "Templates/t.md";
  sm.noteEdit("Four five six seven.", "Four five six seven. Many more words here.");
  await sm.change("Four five six seven. Many more words here.");
  assert.equal(sm.getDaily("words"), 0, "an edit in a left-out folder adds nothing");
  assert.equal(stored().modifiedFiles["Templates/t.md"], undefined);
  fake.active = "Notes/a.md";
  await sm.change("One two three.");
  await sm.change("One two three. Four.");
  assert.equal(sm.getDaily("words"), 1);
});

test("changing the folder list recounts today only; past days stay", async () => {
  const past = { "2025-05-05": day(321, 9999) };
  const notes = { "Notes/a.md": "One two three.", "Clippings/c.md": "A pasted article of six words." };
  const { sm, fake, plugin, stored } = setup({ history: { ...past }, modifiedFiles: {} }, { notes });
  await sm.load();
  fake.active = "Clippings/c.md";
  await sm.change("A pasted article of six words.");
  fake.notes.set("Clippings/c.md", "A pasted article of six words. And four words more.");
  await sm.change("A pasted article of six words. And four words more.");
  assert.equal(sm.getDaily("words"), 4);
  assert.equal(stored().history[TODAY].totalWords, 3 + 10);
  plugin.settings.excludedFolders = ["Clippings"];
  await sm.foldersChanged();
  assert.equal(sm.getDaily("words"), 0, "today's words from the folder are gone");
  assert.equal(stored().history[TODAY].totalWords, 3);
  assert.equal(stored().history[TODAY].files, 1);
  assert.deepEqual(stored().history["2025-05-05"], past["2025-05-05"], "a past day is untouched");
  assert.ok(stored().modifiedFiles["Clippings/c.md"], "the note's entry stays");
  plugin.settings.excludedFolders = [];
  await sm.foldersChanged();
  assert.equal(sm.getDaily("words"), 4, "the words come back when the folder counts again");
  assert.equal(stored().history[TODAY].totalWords, 13);
});
