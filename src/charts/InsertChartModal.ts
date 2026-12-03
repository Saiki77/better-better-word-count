import { SuggestModal, type App, type Editor } from "obsidian";
import { CHART_EXAMPLES, CHART_TITLES, type ChartType } from "./parse";

/** The command "Insert word chart": pick a chart, get a word-stats block at the cursor. */
export class InsertChartModal extends SuggestModal<ChartType> {
  private editor: Editor;

  constructor(app: App, editor: Editor) {
    super(app);
    this.editor = editor;
    this.setPlaceholder("Pick a writing chart");
  }

  getSuggestions(query: string): ChartType[] {
    const q = query.toLowerCase();
    return (Object.keys(CHART_TITLES) as ChartType[]).filter((t) => CHART_TITLES[t].toLowerCase().includes(q));
  }

  renderSuggestion(type: ChartType, el: HTMLElement): void {
    el.createDiv({ text: CHART_TITLES[type] });
    el.createEl("small", { cls: "bbwc-suggest-note", text: CHART_EXAMPLES[type].split("\n").join(", ") });
  }

  onChooseSuggestion(type: ChartType): void {
    this.editor.replaceSelection("```word-stats\n" + CHART_EXAMPLES[type] + "\n```\n");
  }
}
