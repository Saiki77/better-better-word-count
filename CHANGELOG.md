# Changelog

## 1.0.5

- Folders that do not count: their notes stay out of today's words, the vault total, the notes count and the charts. Right-click a folder and choose "Do not count words in this folder", or use the new settings page "Folders" (+ adds a folder from a search). Past days keep their numbers. A renamed folder stays in the list.
- "Count words" on a folder says when the folder does not count.
- A "What's new" popup shows new features once after an update (never on a fresh install). Turn it off with "Show what's new after updates"; the command "Show what's new" opens it at any time.

## 1.0.4

- Settings: four native settings pages (What counts, Status bar, Charts, Your data) with Obsidian's settings search. "Section word counts", "Words per page", "Collect statistics" and "Stats file" can be found from the search.
- The words rule works on iOS before 16.4 (no lookbehind in its pattern).
- No Svelte and no Chart.js any more: the folder word count ("Count words" on a folder) is a list with bars, and the plugin file is 73 KB instead of 235 KB. This removes the Svelte security advisory.
- The folder word count no longer counts notes of a folder with a longer name ("Notes" no longer includes "Notes old").
- The default stats file path comes from Obsidian's configuration folder, which is not always `.obsidian`.
- Needs Obsidian 1.13.0 or newer.
- Releases have notes and GitHub build attestations for `main.js`, `manifest.json` and `styles.css`.

## 1.0.3

- The sidebar draws a line only between two items.

## 1.0.2

- The sidebar only shows items; add, sort and remove them in the settings. "Today's numbers" is an item like a chart.

## 1.0.1

- Settings in four tabs, a "Word stats" tab in the sidebar at the first start, and a README with pictures.

## 1.0.0

- First version of the fork: rules in plain words, Better Word Count's stats used in place, charts in notes and the sidebar.
