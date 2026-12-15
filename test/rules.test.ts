import { test } from "node:test";
import assert from "node:assert/strict";
import { Counter } from "../src/rules/Counter";
import { buildRanges, engineFor, plainEngine, rxEsc } from "../src/rules/engine";
import { defaultRules, makeRule, type Rule } from "../src/rules/types";
import { getSentenceCount, getWordCount } from "../src/utils/StatUtils";

const TIKZ = "```easy-tikz\nshow x from -3 to 3 and y from -3 to 3\nplot $f(x) = x^2$ in blue, thick\n```";
const words = (rules: Rule[], text: string) => new Counter(rules).words(text);
const only = (r: Rule) => [r];

test("word count matches Better Word Count's rule", () => {
  assert.equal(getWordCount("One two three four five."), 5);
  assert.equal(getWordCount("f(x) = x^2 and 3.14 and 1,000"), 8);
  assert.equal(getWordCount(""), 0);
  // The compiled pattern is shared: repeated calls must not depend on lastIndex.
  for (let i = 0; i < 3; i++) assert.equal(getWordCount("a b c"), 3);
});

test("Bengali word and sentence counts", () => {
  assert.equal(getWordCount("বাংলা"), 1);
  assert.equal(getWordCount("আমার সোনার বাংলা"), 3);
  assert.equal(getWordCount("আমি বাংলায় গান গাই।"), 4);
  assert.equal(getWordCount("আমি বাংলায় গান গাই।"), 4);
  assert.equal(getWordCount("শিক্ষা স্বাধীনতা বাংলাদেশ"), 3);
  assert.equal(getWordCount("র\u200d্যাব র্\u200dযাব উৎ\u200cস"), 3);
  assert.equal(getWordCount("১২৩৪ এবং ১২,৩৪৫.৬৭ এবং ৳৫০০"), 5);
  assert.equal(getWordCount("Hello বাংলা 2026!"), 3);
  assert.equal(getSentenceCount("আমি ভাত খাই। তুমি কী খাও? হ্যাঁ!"), 3);
  assert.equal(getSentenceCount("প্রথম বাক্য। দ্বিতীয় বাক্য॥"), 2);
  const excludeWord = makeRule("words", { words: "কত" });
  assert.equal(words(only(excludeWord), "কত কথা আর কতা"), 3);
});

test("code block rule: one language, fences, callouts, unclosed", () => {
  const r = makeRule("code", { langs: "easy-tikz" });
  assert.equal(words(only(r), "One two.\n" + TIKZ + "\nThree."), 3);
  assert.equal(words(only(r), "One.\n~~~easy-tikz\nshow x\n~~~\nTwo."), 2);
  assert.equal(words(only(r), "One.\n````easy-tikz\n```\nshow x\n````\nTwo."), 2);
  assert.equal(words(only(r), "> [!note]\n> Text here\n> ```easy-tikz\n> show x\n> ```\nAfter."), 4);
  assert.equal(words(only(r), "One.\n```easy-tikz\nshow x from 1 to 2"), 1);
  assert.equal(words(only(r), "```python\nprint hello\n```"), 3, "other languages still count");
  assert.equal(words(only(r), "I use easy-tikz daily."), 4, "the word itself in prose still counts");
  // A fence inside another language's block does not open a new block.
  assert.equal(words(only(r), "````markdown\n```easy-tikz\ninside\n```\n````"), 3);
});

test("code block rule: every code block", () => {
  const r = makeRule("code", { every: true, langs: "" });
  assert.equal(words(only(r), "A b.\n```\nno lang\n```\n```python\nx = 1\n```\nC."), 3);
});

test("section rule: begins with, ends at the next empty line", () => {
  const r = makeRule("section", { startMode: "begins", start: "> [!solution]", endMode: "empty" });
  const text = "Task text.\n\n> [!solution]\n> The answer is four.\n\nNext part.";
  assert.equal(words(only(r), text), 4);
});

test("section rule: end modes", () => {
  const base = { startMode: "begins" as const, start: "%% start" };
  const text = "Keep one.\n%% start\nhidden words here\n%% stop\nKeep two.\n## Head\nKeep three.";
  assert.equal(words(only(makeRule("section", { ...base, endMode: "begins", end: "%% stop" })), text), 7);
  assert.equal(words(only(makeRule("section", { ...base, endMode: "heading" })), text), 5, "heading is not left out");
  assert.equal(words(only(makeRule("section", { ...base, endMode: "noteEnd" })), text), 2);
  // Display math on one line and over several lines.
  const math = makeRule("section", { startMode: "begins", start: "$$", endMode: "ends", end: "$$" });
  assert.equal(words(only(math), "Before.\n$$ x + y $$\nAfter."), 2);
  assert.equal(words(only(math), "Before.\n$$\nf(x) = 2x\n$$\nAfter."), 2);
});

test("lines rule: begin, contain, end, exactly, tags", () => {
  const text = "TODO fix this\nKeep this line\nDone: TODO\n#tag #other\n# Heading";
  assert.equal(words(only(makeRule("lines", { mode: "begins", text: "TODO" })), text), 8);
  assert.equal(words(only(makeRule("lines", { mode: "contains", text: "TODO" })), text), 6);
  assert.equal(words(only(makeRule("lines", { mode: "ends", text: "TODO" })), text), 9);
  assert.equal(words(only(makeRule("lines", { mode: "exactly", text: "Keep this line" })), text), 8);
  assert.equal(words(only(makeRule("lines", { mode: "tags" })), text), 9, "headings are not tag lines");
});

test("between rule: same line and across lines, special characters", () => {
  const inline = makeRule("between", { from: "$", to: "$", across: false });
  assert.equal(words(only(inline), "The value $f(x) = x^2$ is small."), 4);
  const comments = makeRule("between", { from: "%%", to: "%%", across: true });
  assert.equal(words(only(comments), "One %% two\nthree %% four"), 2);
  const html = makeRule("between", { from: "<!--", to: "-->", across: true });
  assert.equal(words(only(html), "a <!-- b c --> d"), 2);
  const paren = makeRule("between", { from: "(", to: ")", across: false });
  assert.equal(words(only(paren), "keep (drop these) keep"), 2, "regex characters are escaped");
});

test("words rule: whole words only, any case", () => {
  const r = makeRule("words", { words: "e.g., etc." });
  assert.equal(words(only(r), "Fruits, e.g. apples, etc. And E.G. pears."), 4);
  assert.equal(words(only(makeRule("words", { words: "cat" })), "cat concat cats Cat"), 2);
});

test("front matter only at the start of the note", () => {
  const r = makeRule("frontmatter", {});
  assert.equal(words(only(r), "---\ntags: [a, b]\n---\nBody text."), 2);
  assert.equal(words(only(r), "Body.\n---\nnot: front\n---\n"), 5, "--- counts as a word, as in Better Word Count");
});

test("empty fields give a message, not a rule", () => {
  assert.match(plainEngine(makeRule("lines", { mode: "begins", text: "" })).error ?? "", /Type the text/);
  assert.match(plainEngine(makeRule("section", { start: " " })).error ?? "", /first line/);
  assert.match(plainEngine(makeRule("between", { from: "$" })).error ?? "", /both marks/);
  const c = new Counter([makeRule("lines", { mode: "begins", text: "" })]);
  assert.equal(c.engines.length, 0);
  assert.equal(c.problems.size, 1);
});

test("custom regex: used when valid, error when not, paused rules do not count", () => {
  const r = makeRule("lines", { mode: "contains", text: "x", advanced: true, rx: { pattern: "^\\d+$" } });
  assert.equal(engineFor(r).custom, true);
  assert.equal(words([r], "123\nkeep this"), 2);
  const bad = makeRule("lines", { advanced: true, rx: { pattern: "(" } });
  assert.match(engineFor(bad).error ?? "", /not a valid regex/);
  const paused = { ...r, paused: true };
  assert.equal(words([paused], "123\nkeep this"), 3);
});

test("counts: characters leave out the removed text, pages use the page size", () => {
  const c = new Counter(only(makeRule("code", { langs: "easy-tikz" })));
  const text = "ab\n" + TIKZ + "\ncd";
  const n = c.counts(text, 300);
  assert.equal(n.characters, "ab\n\ncd".length);
  assert.equal(n.words, 2);
  assert.equal(c.counts("word ".repeat(450), 300).pages, 1.5);
});

test("line words keep line positions for section counts", () => {
  const c = new Counter(only(makeRule("code", { langs: "easy-tikz" })));
  assert.deepEqual(c.lineWords("# H\nWord word.\n" + TIKZ + "\nMore."), [1, 2, 0, 0, 0, 0, 1]);
});

test("default rules: easy-tikz and comments", () => {
  const c = new Counter(defaultRules(true));
  const note = "Text one. %% hidden %%\n<!-- gone -->\n" + TIKZ + "\nEnd.";
  assert.equal(c.words(note), 3);
  const off = new Counter(defaultRules(false));
  assert.equal(off.words(note), 7, "<!-- and --> each hold a -- word");
});

test("perRule reports words per rule", () => {
  const rules = defaultRules(true);
  const c = new Counter(rules);
  const per = c.perRule("A %% b c %% d\n" + TIKZ);
  assert.equal(per.get(rules[0].id), 21);
  assert.equal(per.get(rules[1].id), 2);
});

test("buildRanges stays self-contained for the worker", () => {
  const src = buildRanges.toString();
  const fn = new Function("return " + src)();
  const r = fn("a\n```easy-tikz\nx\n```\nb", [{ id: "t", kind: "code", langs: "easy-tikz" }]);
  assert.equal(r.length, 1);
  assert.equal(rxEsc("a.b*c"), "a\\.b\\*c");
});

test("speed: 3,000-line note with 20 blocks", () => {
  const c = new Counter(defaultRules(true));
  let big = "";
  for (let i = 0; i < 20; i++) big += "Prose line here.\n".repeat(140) + TIKZ + "\n";
  const t0 = performance.now();
  for (let i = 0; i < 10; i++) c.lineWords(big + i);
  const ms = (performance.now() - t0) / 10;
  assert.ok(ms < 40, `lineWords took ${ms.toFixed(1)} ms`);
});
