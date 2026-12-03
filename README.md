# Better Better Word Count

**Word counts for Obsidian that you control.** Leave out code blocks, comments, math or anything else, in plain words. Keep every setting and every day of history from [Better Word Count](https://github.com/lukeleppan/better-word-count). See your writing as charts in notes and in the sidebar.

![A note with three writing charts, and the Word stats tab in the sidebar](docs/images/charts-and-sidebar.png)

<sub>All pictures use made-up demo data.</sub>

## At a glance

| | |
|---|---|
| **Choose what counts** | Rules in plain words: "code blocks: easy-tikz", "from `%%` to `%%`", "lines that contain TODO". No regex needed. |
| **Leave out folders** | Templates, clipped articles or an archive: right-click a folder, or add it in the settings. |
| **Keep your history** | Uses Better Word Count's stats file in place. Every day stays, and you can go back at any time. |
| **Keep your settings** | Takes over your status bar layout, section counts and page size at the first start. |
| **See your writing** | A calendar, the words in your vault, the words per day and today's numbers, in any note and in the sidebar. |
| **Same counts everywhere** | The rules apply to the status bar, the section counts, Daily, Total, folder counts and the API. |

## Your data and settings stay

This plugin is made to replace Better Word Count without losing anything.

| When | What the plugin does |
|---|---|
| **First start** | Copies Better Word Count's settings: status bar layouts, section counts, words per page and the stats file path. "Exclude comments" becomes two comment rules. |
| **Always** | Uses the same stats file (`.obsidian/vault-stats.json`) in place, with the same fields. It copies and converts nothing. Fields it does not know stay in the file. Better Word Count can read the file again at any time. |
| **Before its first write** | Makes one backup: `vault-stats.before-bbwc.json`. |
| **While Better Word Count is on** | Only reads the stats file. Two writers would overwrite each other's numbers for today. |
| **When you turn Better Word Count off** | Reads the file again, then recounts today's start values with your rules. Daily does not jump. |
| **When you change a rule** | Recounts today's start values again. Daily does not jump. |
| **When you leave out a folder** | Recounts today's words and the vault total without it. Past days keep their numbers. |
| **If the file cannot be read** | Never writes over it. A notice tells you. |
| **When you uninstall Better Word Count** | Nothing happens to your stats. Obsidian deletes only the plugin's own folder, and the stats file is not in it. If you moved the stats file into a plugin folder, the plugin warns you and moves it to a safe place with one click. |
| **If you want to go back** | Turn Better Word Count on again. It continues with the same file, including the days this plugin wrote. |

![The "Your data" settings page: what the plugin did with your history](docs/images/settings-your-data.png)

**How this is tested.** 44 unit tests cover the stats file: old days and unknown fields stay, nothing is written while Better Word Count is on, the takeover, rule changes, a broken file, and a stats file in a plugin folder. A second test starts a separate Obsidian with a throwaway vault and a real stats file, and checks the plugin in the real app. It covers the settings import, the read-only mode, the takeover (every old day unchanged, backup equal to the original), an uninstall of Better Word Count (the stats file stays), and folders that do not count.

### Switch from Better Word Count

1. Install Better Better Word Count and turn it on. It takes over your settings and reads your stats.
2. Check the status bar and the sidebar tab "Word stats". Your numbers are there.
3. Turn off Better Word Count in Settings → Community plugins. Better Better Word Count now saves your stats.
4. Optional: uninstall Better Word Count. Your stats file stays.

## Settings

The settings use Obsidian's own pages, and Obsidian's settings search finds them. The overview shows if your stats are saved, your days of history, and links to this page.

![The settings: overview and five pages](docs/images/settings-overview.png)

After an update with new features, a short "What's new" popup shows them once. It loads nothing from the internet. Turn it off with "Show what's new after updates".

## Choose what counts

Each rule leaves out a part of your notes. Click a rule to change it. You type the text that a part begins and ends with, and the plugin builds the pattern.

![The rules: compact rows, one open](docs/images/settings-what-counts.png)

| Rule | What you fill in | Example |
|---|---|---|
| Code block | Languages, or every code block | `easy-tikz`, `mermaid` |
| Section | The first line (begins with, is exactly, contains) and the end (a line, the next empty line, the next heading, the end of the note) | from `> [!solution]` to the next empty line |
| Lines | Lines that begin with, contain, end with or are a text, or lines with only #tags | lines that contain `TODO` |
| Text between two marks | From and to, on one line or across lines | `%%` to `%%`, `$` to `$` |
| Words and phrases | A list with commas | `e.g., i.e., etc.` |
| Front matter | Nothing | the properties block at the top |

New vaults start with rules for Easy TikZ charts and comments, and with ready rules (off) for front matter, math, tag lines and all code blocks.

**Try your rules.** Paste a note, and see at once what the rules leave out:

![Try your rules: the left-out parts are struck through](docs/images/try-your-rules.png)

**For experts.** Each rule can use your own regex ("Write my own regex"). Before the plugin uses it, it runs the regex on a long test note in a worker with a 300 ms limit. A regex that is too slow is paused, so it cannot freeze Obsidian.

## Folders that do not count

Leave a whole folder out of today's words, the vault total, the notes count and the charts. Right-click the folder in the file list and choose **Do not count words in this folder**.

![The folder menu in the file list, with "Do not count words in this folder"](docs/images/folder-menu.png)

The settings page **Folders** lists them: **+** adds a folder from a search, **×** counts it again. A renamed folder stays in the list. Past days keep their numbers, and a note in such a folder still shows its own words in the status bar.

![The Folders settings page with two folders that do not count](docs/images/settings-folders.png)

## Charts in notes and the sidebar

Put a chart in any note with the command **Insert word chart**, or write a `word-stats` code block in plain words:

````
```word-stats
words written per day
last 30 days
goal 500
```
````

| Chart | First line | Default range |
|---|---|---|
| Today's numbers | `today's numbers` | words today, in the vault, in the open note |
| Calendar | `calendar of words written` | last 12 months |
| Words in the vault | `words in the vault` | all days |
| Words per day | `words written per day` | last 30 days |

Ranges: `last 30 days`, `last 3 months`, `last 2 years`, `this month`, `this year`, `since 2025-01-01`, `all`. A daily goal: `goal 500`. The charts use your theme's colors and show the days that Better Word Count recorded too.

The **Word stats** tab in the right sidebar shows the items you choose, for example only your graphs. It has no buttons: you add, sort and remove the items in the settings (page "Charts"). New vaults start with today's numbers, a calendar and the words in the vault. The first start adds the tab. The ribbon icon, the command "Open word stats in the sidebar" and a click on the status bar open it too. Each chart in a note has a button that adds it to the sidebar.

![The sidebar items in the settings, with a live preview](docs/images/sidebar-charts-settings.png)

## Status bar and section counts

Your status bar layout from Better Word Count, with a live preview. Each item counts words, characters, sentences, pages, footnotes, citations or notes, in the open note, written today, or in the whole vault.

![The status bar layouts](docs/images/settings-status-bar.png)

Section counts next to the headings use the same rules: the easy-tikz block and the comment below are not counted.

![The editor with section counts and the status bar](docs/images/editor.png)

## Fixes compared with Better Word Count 0.10.1

- Stats start after the vault has loaded, so a day no longer stores a total of 0.
- The words of the first edit of a note in a day now count.
- Footnote and citation totals no longer use the sentence count.
- The word pattern is built one time: a full recount of a 2,881-line note takes about 5 ms instead of 28 ms.
- Totals count each note one time and keep a cache by modification time.
- The status bar updates when you open a note, not only after you type.

## Install

Needs Obsidian 1.13.0 or newer.

The plugin is not in Obsidian's community list yet.

- **With BRAT:** add the repository `Saiki77/better-better-word-count`.
- **By hand:** copy `main.js`, `manifest.json` and `styles.css` from the latest release into `.obsidian/plugins/better-better-word-count/` in your vault. Then turn the plugin on in Settings → Community plugins.

## Build and test

```bash
npm install
npm test
npm run build
```

- `npm test` runs the unit tests (rules, stats file, charts).
- `node scripts/smoke.mjs --stats <vault-stats.json> --bwc <better-word-count folder>` starts a separate Obsidian with a throwaway vault and checks the plugin in the real app. It never opens your vaults. The test Obsidian is invisible and never takes the focus, so you can keep working; add `--show` to see it.
- `node scripts/smoke.mjs --readme docs/images --stats demo.json --bwc-data scripts/demo-bwc-data.json` makes the pictures in this README. Make `demo.json` with `node scripts/demo-stats.mjs demo.json`.

Problems and ideas: [open an issue](https://github.com/Saiki77/better-better-word-count/issues).

## Credits and license

Based on [Better Word Count](https://github.com/lukeleppan/better-word-count) by Luke Leppan. MIT license: copyright (c) 2022 Luke Leppan, and 2026 Saiki77 for the changes in this fork.
