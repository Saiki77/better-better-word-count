import { DAY, dayKey, dayMs, type ChartSpec } from "./parse";

// The three writing charts, drawn as SVG with the theme's own colors (see styles.css).

export interface ChartData {
  /** Words written per day, by "YYYY-MM-DD". */
  words: Map<string, number>;
  /** [date, words written, words in the vault], oldest first. */
  series: [string, number, number][];
  first: number;
  last: number;
}

export function chartData(series: [string, number, number][], today: string): ChartData {
  const words = new Map<string, number>();
  for (const s of series) words.set(s[0], s[1]);
  const last = dayMs(today);
  const first = series.length ? Math.min(dayMs(series[0][0]), last) : last;
  return { words, series, first, last };
}

const NS = "http://www.w3.org/2000/svg";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmt = (n: number) => n.toLocaleString("en-US");

function el(tag: string, attrs: Record<string, string | number>, parent: Element, text?: string): SVGElement {
  const node = document.createElementNS(NS, tag);
  for (const k in attrs) node.setAttribute(k, String(attrs[k]));
  if (text !== undefined) node.textContent = text;
  parent.appendChild(node);
  return node;
}

function tip(node: Element, text: string) {
  el("title", {}, node, text);
}

function svgRoot(host: HTMLElement, w: number, h: number, label: string): SVGSVGElement {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  svg.setAttribute("width", String(w));
  svg.setAttribute("height", String(h));
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", label);
  svg.setAttribute("class", "bbwc-chart");
  host.appendChild(svg);
  return svg;
}

function niceStep(x: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(x)));
  const f = x / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

function shortNum(g: number): string {
  if (g === 0) return "0";
  if (g >= 1e6) return +(g / 1e6).toFixed(2) + "M";
  if (g >= 1e3) return +(g / 1e3).toFixed(1) + "k";
  return String(g);
}

function axisDates(svg: SVGSVGElement, from: number, last: number, X: (t: number) => number, h: number) {
  const span = (last - from) / DAY;
  const y = h - 6;
  if (span > 800) {
    for (let yr = new Date(from).getUTCFullYear() + 1; yr <= new Date(last).getUTCFullYear(); yr++) {
      el("text", { x: X(Date.UTC(yr, 0, 1)), y, "text-anchor": "middle", class: "bbwc-axis" }, svg, String(yr));
    }
  } else if (span < 45) {
    el("text", { x: X(from), y, "text-anchor": "start", class: "bbwc-axis" }, svg, dayKey(from).slice(5));
    el("text", { x: X(last), y, "text-anchor": "end", class: "bbwc-axis" }, svg, dayKey(last).slice(5));
  } else {
    // Year labels (at January) first, then months where there is room, so a reader always sees the year.
    const every = span > 400 ? 3 : span > 200 ? 2 : 1;
    const d = new Date(from);
    const starts: number[] = [];
    for (let m = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); m <= last; m = Date.UTC(new Date(m).getUTCFullYear(), new Date(m).getUTCMonth() + 1, 1)) starts.push(m);
    const placed: number[] = [];
    const free = (x: number) => placed.every((p) => Math.abs(p - x) >= 34);
    const put = (m: number, text: string) => {
      const x = X(m);
      if (!free(x)) return;
      placed.push(x);
      el("text", { x, y, "text-anchor": "middle", class: "bbwc-axis" }, svg, text);
    };
    for (const m of starts) if (new Date(m).getUTCMonth() === 0) put(m, String(new Date(m).getUTCFullYear()));
    starts.forEach((m, n) => {
      const mo = new Date(m).getUTCMonth();
      if (mo !== 0 && !(n % every)) put(m, MONTHS[mo]);
    });
  }
}

/** Words written per day as a calendar: one square per day, one column per week. */
export function drawCalendar(host: HTMLElement, spec: ChartSpec, data: ChartData, width: number) {
  const { last } = data;
  const dowL = (new Date(last).getUTCDay() + 6) % 7;
  const dowF = (new Date(spec.from).getUTCDay() + 6) % 7;
  const start = spec.from - dowF * DAY;
  const weeks = Math.round((last - dowL * DAY - start) / (7 * DAY)) + 1;
  const left = 30;
  const top = 16;
  const gap = 2;
  const cell = Math.max(6, Math.min(14, Math.floor((width - left - 16) / weeks) - gap));
  const W = left + weeks * (cell + gap) + 16;
  const H = top + 7 * (cell + gap);
  const svg = svgRoot(host, W, H, "Calendar of words written per day");
  let prevMonth = new Date(start).getUTCMonth();
  let lastLabel = -9;
  for (let c = 0; c < weeks; c++) {
    const colStart = new Date(start + c * 7 * DAY);
    if (colStart.getUTCMonth() !== prevMonth && (c - lastLabel) * (cell + gap) >= 28) {
      el("text", { x: left + c * (cell + gap), y: 10, class: "bbwc-axis" }, svg, MONTHS[colStart.getUTCMonth()]);
      lastLabel = c;
    }
    prevMonth = colStart.getUTCMonth();
    for (let r = 0; r < 7; r++) {
      const t = start + (c * 7 + r) * DAY;
      if (t > last || t < spec.from) continue;
      const key = dayKey(t);
      const v = data.words.get(key);
      const x = left + c * (cell + gap);
      const y = top + r * (cell + gap);
      if (v === undefined) {
        const rect = el("rect", { x: x + 0.5, y: y + 0.5, width: cell - 1, height: cell - 1, rx: 2, class: "bbwc-heat-none" }, svg);
        tip(rect, `${key}: no stats`);
      } else {
        const lvl = v === 0 ? 0 : v < 150 ? 1 : v < 1000 ? 2 : v < 5000 ? 3 : 4;
        const rect = el("rect", { x, y, width: cell, height: cell, rx: 2, class: `bbwc-heat-${lvl}` }, svg);
        tip(rect, `${key}: ${fmt(v)} words`);
      }
    }
  }
  ["Mon", "Wed", "Fri"].forEach((d, i) => el("text", { x: 0, y: top + i * 2 * (cell + gap) + cell - 1, class: "bbwc-axis" }, svg, d));
}

/** Words in the vault for each day with stats. Days that store a total below 1,000 words are skipped (broken totals). */
export function drawTotal(host: HTMLElement, spec: ChartSpec, data: ChartData, width: number): number {
  const kept = data.series.filter((s) => s[2] >= 1000 && dayMs(s[0]) >= spec.from);
  const skipped = data.series.filter((s) => s[2] < 1000 && dayMs(s[0]) >= spec.from).length;
  const W = width;
  const H = Math.round(W * 0.27) + 20;
  const L = 46;
  const R = 10;
  const T = 10;
  const B = 22;
  const svg = svgRoot(host, W, H, "Words in the vault per day");
  if (!kept.length) {
    el("text", { x: L, y: H / 2, class: "bbwc-axis" }, svg, "No days with stats in this range");
    return skipped;
  }
  const pts = kept.map((s) => [dayMs(s[0]), s[2]] as [number, number]);
  const vals = pts.map((p) => p[1]);
  const ymax = Math.max(...vals);
  const ymin = Math.min(...vals);
  let base: number;
  let step: number;
  if (ymin < 0.35 * ymax) {
    base = 0;
    step = niceStep(ymax / 5);
  } else {
    step = niceStep((ymax - ymin) / 4 || ymax / 10);
    base = Math.floor(ymin / step) * step;
  }
  let top = Math.ceil(ymax / step) * step;
  if (top === base) top = base + step;
  const span = Math.max(DAY, data.last - spec.from);
  const X = (t: number) => L + ((t - spec.from) / span) * (W - L - R);
  const Y = (v: number) => T + (1 - (v - base) / (top - base)) * (H - T - B);
  for (let g = base; g <= top + 1; g += step) {
    el("line", { x1: L, x2: W - R, y1: Y(g), y2: Y(g), class: "bbwc-grid" }, svg);
    el("text", { x: L - 6, y: Y(g) + 3, "text-anchor": "end", class: "bbwc-axis" }, svg, shortNum(g));
  }
  axisDates(svg, spec.from, data.last, X, H);
  const line = pts.map((p) => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(" ");
  el("polygon", { points: `${X(pts[0][0]).toFixed(1)},${Y(base)} ${line} ${X(pts[pts.length - 1][0]).toFixed(1)},${Y(base)}`, class: "bbwc-area" }, svg);
  el("polyline", { points: line, class: "bbwc-line" }, svg);
  const lp = pts[pts.length - 1];
  const dot = el("circle", { cx: X(lp[0]), cy: Y(lp[1]), r: 3.5, class: "bbwc-dot" }, svg);
  tip(dot, `${dayKey(lp[0])}: ${fmt(lp[1])} words`);
  return skipped;
}

/** Words written per day as bars, with an optional goal line. One very high day is cut off and labelled. */
export function drawBars(host: HTMLElement, spec: ChartSpec, data: ChartData, width: number) {
  const days = Math.round((data.last - spec.from) / DAY) + 1;
  const W = width;
  const H = Math.round(W * 0.27) + 20;
  const L = 46;
  const R = 10;
  const T = 14;
  const B = 22;
  const svg = svgRoot(host, W, H, "Words written per day");
  const vals: (number | undefined)[] = [];
  for (let i = 0; i < days; i++) vals.push(data.words.get(dayKey(spec.from + i * DAY)));
  const real = vals.filter((v): v is number => v !== undefined).sort((a, b) => b - a);
  let cap = real.length ? real[0] : 0;
  if (real.length > 2 && real[0] > 3 * Math.max(real[1], 1)) cap = real[1] * 1.15;
  cap = Math.max(cap, spec.goal ?? 0, 10);
  const step = niceStep(cap / 4);
  const top = Math.ceil(cap / step) * step;
  const slot = (W - L - R) / days;
  const bw = Math.max(1, slot - (days > 120 ? 0 : Math.min(2, slot * 0.2)));
  const X = (i: number) => L + i * slot;
  const Y = (v: number) => T + (1 - Math.min(v, top) / top) * (H - T - B);
  for (let g = 0; g <= top; g += step) {
    el("line", { x1: L, x2: W - R, y1: Y(g), y2: Y(g), class: "bbwc-grid" }, svg);
    el("text", { x: L - 6, y: Y(g) + 3, "text-anchor": "end", class: "bbwc-axis" }, svg, shortNum(g));
  }
  vals.forEach((v, i) => {
    if (v === undefined || v === 0) return;
    const y = Y(v);
    const cls = spec.goal ? (v >= spec.goal ? "bbwc-bar bbwc-bar-hit" : "bbwc-bar bbwc-bar-miss") : "bbwc-bar";
    const rect = el("rect", { x: X(i).toFixed(1), y: y.toFixed(1), width: bw.toFixed(1), height: (Y(0) - y).toFixed(1), rx: 1, class: cls }, svg);
    tip(rect, `${dayKey(spec.from + i * DAY)}: ${fmt(v)} words`);
    if (v > top) el("text", { x: Math.min(X(i) + bw / 2, W - R), y: T - 4, "text-anchor": "end", class: "bbwc-axis" }, svg, `${shortNum(v)} ↑`);
  });
  if (spec.goal) {
    el("line", { x1: L, x2: W - R, y1: Y(spec.goal), y2: Y(spec.goal), class: "bbwc-goal" }, svg);
    el("text", { x: L + 4, y: Y(spec.goal) - 4, class: "bbwc-goal-label" }, svg, `goal ${fmt(spec.goal)}`);
  }
  axisDates(svg, spec.from, data.last, (t) => X((t - spec.from) / DAY), H);
}

/** Draws the chart a spec asks for. Returns the number of skipped days (total chart only). */
export function drawChart(host: HTMLElement, spec: ChartSpec, data: ChartData, width: number): number {
  const w = Math.max(220, Math.min(900, Math.round(width)));
  let skipped = 0;
  if (spec.type === "calendar") drawCalendar(host, spec, data, w);
  else if (spec.type === "total") skipped = drawTotal(host, spec, data, w);
  else if (spec.type === "bars") drawBars(host, spec, data, w);
  // A chart wider than its place scrolls: start at the newest days.
  host.scrollLeft = host.scrollWidth;
  return skipped;
}
