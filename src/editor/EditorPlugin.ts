import { EditorState, Line, RangeSetBuilder, StateEffect, StateField, Transaction } from "@codemirror/state";
import {
  ViewUpdate,
  PluginValue,
  EditorView,
  ViewPlugin,
  DecorationSet,
  Decoration,
  WidgetType,
} from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import type BetterWordCount from "src/main";

export const settingsChanged = StateEffect.define<void>();

export const pluginField = StateField.define<BetterWordCount>({
  create() {
    return null;
  },
  update(state) {
    return state;
  },
});

class StatusBarEditorPlugin implements PluginValue {
  view: EditorView;

  constructor(view: EditorView) {
    this.view = view;
  }

  update(update: ViewUpdate): void {
    const tr = update.transactions[0];

    if (!tr) {
      return;
    }

    const plugin = update.view.state.field(pluginField);

    // When selecting text with Shift+Home the userEventType is undefined.
    // This is probably a bug in codemirror, for the time being doing an explict check
    // for the type allows us to update the stats for the selection.
    const userEventTypeUndefined = tr.annotation(Transaction.userEvent) === undefined;

    if (
      (tr.isUserEvent("select") || userEventTypeUndefined) &&
      tr.newSelection.ranges[0].from !== tr.newSelection.ranges[0].to
    ) {
      let text = "";
      const selection = tr.newSelection.main;
      const textIter = tr.newDoc.iterRange(selection.from, selection.to);
      while (!textIter.done) {
        text = text + textIter.next().value;
      }
      plugin.statusBar.debounceStatusBarUpdate(text);
    } else if (
      tr.isUserEvent("input") ||
      tr.isUserEvent("delete") ||
      tr.isUserEvent("move") ||
      tr.isUserEvent("undo") ||
      tr.isUserEvent("redo") ||
      tr.isUserEvent("select")
    ) {
      const textIter = tr.newDoc.iter();
      let text = "";
      while (!textIter.done) {
        text = text + textIter.next().value;
      }
      if (tr.docChanged && plugin.statsManager) {
        plugin.statsManager.noteEdit(tr.startState.doc, text);
      }
      plugin.statusBar.debounceStatusBarUpdate(text);
    }
  }

  destroy() {}
}

export const statusBarEditorPlugin = ViewPlugin.fromClass(StatusBarEditorPlugin);

interface SectionCountData {
  line: number;
  level: number;
  self: number;
  total: number;
  pos: number;
}

class SectionWidget extends WidgetType {
  data: SectionCountData;

  constructor(data: SectionCountData) {
    super();
    this.data = data;
  }

  eq(widget: this): boolean {
    const { pos, self, total } = this.data;
    return pos === widget.data.pos && self === widget.data.self && total === widget.data.total;
  }

  getDisplayText() {
    const { self, total } = this.data;
    if (self && self !== total) {
      return `${self} / ${total}`;
    }
    return total.toString();
  }

  toDOM() {
    return createSpan({ cls: "bwc-section-count", text: this.getDisplayText() });
  }
}

class SectionWordCountEditorPlugin implements PluginValue {
  decorations: DecorationSet;
  lineCounts: number[] = [];

  constructor(view: EditorView) {
    const plugin = view.state.field(pluginField);
    if (!plugin.settings.displaySectionCounts) {
      this.decorations = Decoration.none;
      return;
    }

    this.calculateLineCounts(view.state, plugin);
    this.decorations = this.mkDeco(view);
  }

  /** Words per line, with the rules applied to the whole note (a block can span many lines). */
  calculateLineCounts(state: EditorState, plugin: BetterWordCount) {
    this.lineCounts = plugin.counter.lineWords(state.doc.toString());
  }

  update(update: ViewUpdate) {
    const plugin = update.view.state.field(pluginField);
    const rulesChanged = update.transactions.some((tr) => tr.effects.some((e) => e.is(settingsChanged)));

    if (!plugin.settings.displaySectionCounts) {
      if (this.lineCounts.length || rulesChanged) {
        this.lineCounts = [];
        this.decorations = Decoration.none;
      }
      return;
    }

    let recounted = false;
    if (!this.lineCounts.length || update.docChanged || rulesChanged) {
      // The counter keeps a cache of line counts, so a full pass stays fast (about 5 ms for 3,000 lines).
      this.calculateLineCounts(update.state, plugin);
      recounted = true;
    }

    if (recounted || update.viewportChanged) {
      this.decorations = this.mkDeco(update.view);
    }
  }

  mkDeco(view: EditorView) {
    const plugin = view.state.field(pluginField);
    const b = new RangeSetBuilder<Decoration>();
    if (!plugin.settings.displaySectionCounts) return b.finish();

    const tree = syntaxTree(view.state);
    const getHeaderLevel = (line: Line) => {
      const token = tree.resolve(line.from, 1);
      if (/code-?block|math/.test(token?.type?.name)) return null;
      
      const match = line.text.match(/^(#+)[ \t]/);
      return match ? match[1].length : null;
    };

    if (!view.visibleRanges.length) return b.finish();

    // Start processing from the beginning of the first visible range
    const { from } = view.visibleRanges[0];
    const doc = view.state.doc;
    const lineStart = doc.lineAt(from);
    const lineCount = doc.lines;
    const sectionCounts: SectionCountData[] = [];
    const nested: SectionCountData[] = [];

    for (let i = lineStart.number; i <= lineCount; i++) {
      let line: Line;
      if (i === lineStart.number) line = lineStart;
      else line = doc.line(i);

      const level = getHeaderLevel(line);
      const prevHeading = nested.last();
      if (level) {
        if (!prevHeading || level > prevHeading.level) {
          // The first heading or moving to a higher level eg. ## -> ###
          nested.push({
            line: i,
            level,
            self: 0,
            total: 0,
            pos: line.to,
          });
        } else if (prevHeading.level === level) {
          // Same level as the previous heading
          const nestedHeading = nested.pop();
          sectionCounts.push(nestedHeading);
          nested.push({
            line: i,
            level,
            self: 0,
            total: 0,
            pos: line.to,
          });
        } else if (prevHeading.level > level) {
          // Traversing to lower level heading (eg. ### -> ##)
          for (let j = nested.length - 1; j >= 0; j--) {
            const nestedHeading = nested[j];

            if (level < nestedHeading.level) {
              // Continue traversing to lower level heading
              const nestedHeading = nested.pop();
              sectionCounts.push(nestedHeading);
              if (j === 0) {
                nested.push({
                  line: i,
                  level,
                  self: 0,
                  total: 0,
                  pos: line.to,
                });
              }
              continue;
            }

            if (level === nestedHeading.level) {
              // Stop because we found an equal level heading
              const nestedHeading = nested.pop();
              sectionCounts.push(nestedHeading);
              nested.push({
                line: i,
                level,
                self: 0,
                total: 0,
                pos: line.to,
              });
              break;
            }

            if (level > nestedHeading.level) {
              // Stop because we found an higher level heading
              nested.push({
                line: i,
                level,
                self: 0,
                total: 0,
                pos: line.to,
              });
              break;
            }
          }
        }
      } else if (nested.length) {
        // Not in a heading, so add the word count of the line to the headings containing this line
        const count = this.lineCounts[i - 1];
        for (const heading of nested) {
          if (heading === prevHeading) {
            heading.self += count;
          }
          heading.total += count;
        }
      }
    }

    if (nested.length) sectionCounts.push(...nested);

    sectionCounts.sort((a, b) => a.line - b.line);

    for (const data of sectionCounts) {
      b.add(
        data.pos,
        data.pos,
        Decoration.widget({
          side: 1,
          widget: new SectionWidget(data),
        })
      );
    }

    return b.finish();
  }
}

export const sectionWordCountEditorPlugin = ViewPlugin.fromClass(SectionWordCountEditorPlugin, {
  decorations: (v) => v.decorations,
});
