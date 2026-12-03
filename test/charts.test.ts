import { test } from "node:test";
import assert from "node:assert/strict";
import { DAY, dayMs, describe, parseChart } from "../src/charts/parse";

const LAST = dayMs("2026-12-03");
const FIRST = dayMs("2023-07-13");
const p = (src: string) => parseChart(src, FIRST, LAST);

test("chart type from plain words", () => {
  assert.equal(p("calendar of words written").type, "calendar");
  assert.equal(p("heatmap").type, "calendar");
  assert.equal(p("words in the vault").type, "total");
  assert.equal(p("total words").type, "total");
  assert.equal(p("words written per day").type, "bars");
  assert.equal(p("bars").type, "bars");
  assert.equal(p("something else").type, null);
});

test("ranges", () => {
  assert.equal(p("bars\nlast 30 days").from, LAST - 29 * DAY);
  assert.equal(p("bars\nlast 2 weeks").from, LAST - 13 * DAY);
  assert.equal(p("calendar\nlast 3 months").from, dayMs("2026-09-04"));
  assert.equal(p("calendar\nlast 1 year").from, dayMs("2025-12-04"));
  assert.equal(p("total\nthis year").from, dayMs("2026-01-01"));
  assert.equal(p("total\nthis month").from, dayMs("2026-12-01"));
  assert.equal(p("total\nsince 2025").from, dayMs("2025-01-01"));
  assert.equal(p("total\nsince 2025-06-15").from, dayMs("2025-06-15"));
  assert.equal(p("total\nall").from, FIRST);
  assert.equal(p("total\nsince 2001").from, FIRST, "never before the first day");
});

test("defaults per chart", () => {
  assert.equal(p("calendar").range, "last 12 months");
  assert.equal(p("vault total").range, "all days");
  assert.equal(p("words written per day").range, "last 30 days");
});

test("goal and lines that are not understood", () => {
  const s = p("words written per day\nlast 30 days\ngoal 1,500\nmake it pretty");
  assert.equal(s.goal, 1500);
  assert.deepEqual(s.bad, ["make it pretty"]);
  assert.equal(describe(s), "Words written per day, last 30 days, goal 1,500 words a day");
});

test("today's numbers", () => {
  assert.equal(p("today's numbers").type, "numbers");
  assert.equal(p("numbers").type, "numbers");
  assert.equal(p("summary").type, "numbers");
  assert.equal(describe(p("today's numbers")), "Today's numbers");
  assert.equal(p("words written per day").type, "bars", "not numbers");
});
