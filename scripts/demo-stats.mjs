/* eslint-env node */
// Made-up writing history in Better Word Count's vault-stats.json format, for the README pictures.
// Deterministic: the same date gives the same file.
//
//   node scripts/demo-stats.mjs <out.json> [days]
import fs from "node:fs";

export function demoStats(days = 640, today = new Date()) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const history = {};
  let total = 182000;
  let files = 410;
  for (let i = days; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    if (i > 3 && rnd() < 0.14) continue; // Obsidian was not open
    const weekend = d.getDay() === 0 || d.getDay() === 6;
    const trend = 1 + (days - i) / days;
    const r = rnd();
    let words = r < 0.22 ? 0 : r < 0.62 ? 20 + rnd() * 380 : r < 0.86 ? 400 + rnd() * 1100 : r < 0.97 ? 1500 + rnd() * 2500 : 4000 + rnd() * 5000;
    words = Math.round(words * trend * (weekend ? 0.55 : 1));
    if (i === 0) words = 1240;
    total += Math.round(words * 0.92) - (rnd() < 0.04 ? Math.round(rnd() * 6000) : 0);
    if (words > 300 && rnd() < 0.5) files += 1;
    history[key(d)] = {
      words,
      characters: words * 6,
      sentences: Math.round(words / 16),
      pages: Math.round((words / 300) * 10) / 10,
      files,
      footnotes: 0,
      citations: 0,
      totalWords: total,
      totalCharacters: total * 6,
      totalSentences: Math.round(total / 16),
      totalFootnotes: 0,
      totalCitations: 0,
      totalPages: Math.round((total / 300) * 10) / 10,
    };
  }
  return { history, modifiedFiles: {} };
}

if (process.argv[1] && process.argv[1].endsWith("demo-stats.mjs")) {
  const out = process.argv[2];
  if (!out) {
    console.error("Usage: node scripts/demo-stats.mjs <out.json> [days]");
    process.exit(1);
  }
  fs.writeFileSync(out, JSON.stringify(demoStats(Number(process.argv[3]) || 640)));
  console.log("Wrote", out);
}
