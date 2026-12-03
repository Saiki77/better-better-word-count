# Better Better Word Count

A fork of [Better Word Count](https://github.com/lukeleppan/better-word-count) by Luke Leppan. You decide what counts, in plain words. Your stats history stays, and your writing charts can go into notes and the sidebar.

## You decide what counts

Each rule leaves out a part of your notes. You type the text that a part begins and ends with; the plugin builds the pattern. No regex needed.

| Rule | What you fill in | Example |
|---|---|---|
| Code block | Languages, or every code block | `easy-tikz`, `mermaid` |
| Section | The start line (begins with, is exactly, contains) and the end (a line, the next empty line, the next heading, the end of the note) | from `> [!solution]` to the next empty line |
| Lines | Lines that begin with, contain, end with or are a text, or lines with only #tags | lines that contain `TODO` |
| Text between two marks | From and to, on one line or across lines | `%%` to `%%`, `$` to `$` |
| Words and phrases | A list with commas | `e.g., i.e., etc.` |
| Front matter | Nothing | the properties block |

The rules apply to every count: the status bar, the section counts next to headings, Daily, Total, folder counts and the API.

Experts can still write a regex ("Write my own regex" on a rule). The plugin first runs it on a long test note in a worker with a 300 ms limit. A slow regex is paused, so it cannot freeze Obsidian.

The settings have a box to try your rules on a pasted note.

## Your history stays

- At the first start, the plugin takes over Better Word Count's settings (status bar, section counts, words per page, stats file).
- It uses Better Word Count's stats file (`.obsidian/vault-stats.json`) in place, with the same fields. Nothing is copied or converted. Better Word Count can read the file again at any time.
- Before its first write, it makes one backup: `vault-stats.before-bbwc.json`.
- While Better Word Count is turned on, this plugin only reads the file. Two writers would overwrite each other's numbers for today.
- When it takes over, and when you change a rule, it recounts today's start values. Daily does not jump.
- It never writes over a stats file that it cannot read.

## Writing charts in notes and the sidebar

Put a chart in any note with a `word-stats` code block, or with the command "Insert word chart":

````
```word-stats
calendar of words written
last 12 months
```
````

| Chart | First line | Default range |
|---|---|---|
| Calendar | `calendar of words written` | last 12 months |
| Words in the vault | `words in the vault` | all days |
| Words per day | `words written per day` | last 30 days |

Ranges: `last 30 days`, `last 3 months`, `last 2 years`, `this month`, `this year`, `since 2025-01-01`, `all`. A daily goal: `goal 500`.

The sidebar panel "Word stats" (ribbon icon, the command "Open word stats in the sidebar", or a click on the status bar) shows Daily, Total, the words of the open note and your sidebar charts. Each chart in a note has a button to add it to the sidebar.

The charts use your theme's colors.

## Fixes compared with Better Word Count 0.10.1

- Stats start after the vault has loaded, so a day no longer stores a total of 0.
- The first edit of a note in a day now counts.
- Footnote and citation totals no longer use the sentence count.
- The word pattern is built one time, not again for every line: a full recount of a 2,881-line note takes about 5 ms instead of 28 ms.
- Totals count each note one time and keep a cache by modification time.
- The status bar updates when you open a note, not only after you type.

## Build and test

```bash
npm install
npm test
npm run build
```

`npm test` runs the unit tests (rules, stats file, charts). `node scripts/smoke.mjs --stats <vault-stats.json> --bwc <better-word-count folder>` starts an isolated Obsidian with a throwaway vault and checks the plugin in the real app.

## License

MIT. Copyright (c) 2022 Luke Leppan for Better Word Count, and 2026 Saiki77 for the changes in this fork.
