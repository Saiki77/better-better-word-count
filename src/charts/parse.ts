// A `word-stats` code block in plain words, for example:
//   calendar of words written
//   last 12 months
// The first line names the chart; other lines give the range and a daily goal.

export type ChartType = "numbers" | "calendar" | "total" | "bars";

export interface ChartSpec {
  type: ChartType | null;
  /** First day shown, as UTC milliseconds at midnight. */
  from: number;
  /** The range in words, for titles. */
  range: string;
  goal: number | null;
  /** Lines that were not understood. */
  bad: string[];
}

export const DAY = 86400000;

export const CHART_TITLES: Record<ChartType, string> = {
  numbers: "Today's numbers",
  calendar: "Calendar of words written",
  total: "Words in the vault",
  bars: "Words written per day",
};

export const CHART_EXAMPLES: Record<ChartType, string> = {
  numbers: "today's numbers",
  calendar: "calendar of words written\nlast 12 months",
  total: "words in the vault\nsince 2025",
  bars: "words written per day\nlast 30 days\ngoal 500",
};

export const CHART_HELP = "Ranges: last 30 days, last 3 months, last 2 years, this month, this year, since 2025-01-01, all. Goal: goal 500.";

/** "YYYY-MM-DD" as UTC midnight, so days never shift with summer time. */
export function dayMs(key: string): number {
  return Date.parse(key + "T00:00:00Z");
}

export function dayKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function parseChart(src: string, first: number, last: number): ChartSpec {
  const spec: ChartSpec = { type: null, from: NaN, range: "", goal: null, bad: [] };
  const lines = src.split("\n").map((s) => s.trim()).filter(Boolean);
  for (const line of lines) {
    const l = line.toLowerCase();
    let used = false;
    let m: RegExpExecArray | null;
    if (/\bnumbers?\b|summary|today'?s? stats/.test(l)) {
      spec.type = "numbers";
      used = true;
    } else if (/calendar|heatmap/.test(l)) {
      spec.type = "calendar";
      used = true;
    } else if (/vault|total/.test(l)) {
      spec.type = "total";
      used = true;
    } else if (/per day|bars|daily|written/.test(l)) {
      spec.type = "bars";
      used = true;
    }
    if ((m = /last\s+(\d+)\s*(day|week|month|year)s?/.exec(l))) {
      const n = Math.max(1, Number(m[1]));
      const d = new Date(last);
      if (m[2] === "day") spec.from = last - (n - 1) * DAY;
      else if (m[2] === "week") spec.from = last - (n * 7 - 1) * DAY;
      else if (m[2] === "month") {
        d.setUTCMonth(d.getUTCMonth() - n);
        spec.from = d.getTime() + DAY;
      } else {
        d.setUTCFullYear(d.getUTCFullYear() - n);
        spec.from = d.getTime() + DAY;
      }
      spec.range = `last ${n} ${m[2]}${n > 1 ? "s" : ""}`;
      used = true;
    } else if (/this year/.test(l)) {
      spec.from = Date.UTC(new Date(last).getUTCFullYear(), 0, 1);
      spec.range = "this year";
      used = true;
    } else if (/this month/.test(l)) {
      const d = new Date(last);
      spec.from = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
      spec.range = "this month";
      used = true;
    } else if ((m = /since\s+(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?/.exec(l))) {
      spec.from = Date.UTC(Number(m[1]), (Number(m[2]) || 1) - 1, Number(m[3]) || 1);
      spec.range = "since " + m[0].slice(6);
      used = true;
    } else if (/\ball\b|every day/.test(l)) {
      spec.from = first;
      spec.range = "all days";
      used = true;
    }
    if ((m = /goal\s+([\d,.]+)/.exec(l))) {
      spec.goal = Number(m[1].replace(/[,.]/g, "")) || null;
      used = true;
    }
    if (!used) spec.bad.push(line);
  }
  // "words written per day" also matched the calendar words "written": keep calendar if it was named.
  if (spec.type !== "numbers" && lines.some((x) => /calendar|heatmap/i.test(x))) spec.type = "calendar";
  if (isNaN(spec.from)) {
    const d = new Date(last);
    if (spec.type === "bars") {
      spec.from = last - 29 * DAY;
      spec.range = "last 30 days";
    } else if (spec.type === "total") {
      spec.from = first;
      spec.range = "all days";
    } else {
      d.setUTCMonth(d.getUTCMonth() - 12);
      spec.from = d.getTime() + DAY;
      spec.range = "last 12 months";
    }
  }
  if (spec.from < first) spec.from = first;
  if (spec.from > last) spec.from = last;
  return spec;
}

/** One line under a chart that says what it shows. */
export function describe(spec: ChartSpec): string {
  if (!spec.type) return "";
  if (spec.type === "numbers") return CHART_TITLES.numbers;
  return `${CHART_TITLES[spec.type]}, ${spec.range}${spec.goal ? `, goal ${spec.goal.toLocaleString("en-US")} words a day` : ""}`;
}
