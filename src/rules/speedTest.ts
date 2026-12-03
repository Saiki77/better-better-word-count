import { buildRanges } from "./engine";
import type { Engine } from "./types";

/** A custom regex must finish on the long test note within this time, or it is paused. */
export const SPEED_LIMIT_MS = 300;

/** A long note with the lines that make bad patterns slow: many words, long runs, long space runs. */
export function stressText(sample: string): string {
  const words = Array(29).join("word ") + "!";
  return [
    sample,
    words,
    Array(4001).join("a") + "!",
    Array(3001).join(" ") + "x",
    "# " + Array(2001).join("x"),
    Array(60).fill(sample).join("\n"),
  ].join("\n");
}

let workerUrl: string | null | undefined;

function getWorkerUrl(): string | null {
  if (workerUrl !== undefined) return workerUrl;
  try {
    const src =
      "var buildRanges = " +
      buildRanges.toString() +
      ";\nself.onmessage = function (e) {" +
      " try { buildRanges(e.data.text, e.data.engines); self.postMessage({ ok: true }); }" +
      " catch (err) { self.postMessage({ ok: false, error: String((err && err.message) || err) }); } };";
    workerUrl = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
  } catch {
    workerUrl = null;
  }
  return workerUrl;
}

export type SpeedResult = { status: "ok" } | { status: "slow" } | { status: "unavailable" } | { status: "error"; error: string };

/**
 * Runs one custom regex rule on the long test note in a worker. A worker can be stopped,
 * so a pattern that would run for minutes cannot freeze Obsidian.
 */
export function testEngineSpeed(engine: Engine, sample: string): Promise<SpeedResult> {
  return new Promise((resolve) => {
    const url = getWorkerUrl();
    let worker: Worker | null = null;
    try {
      if (url) worker = new Worker(url);
    } catch {
      worker = null;
    }
    if (!worker) {
      resolve({ status: "unavailable" });
      return;
    }
    const w = worker;
    let done = false;
    const finish = (r: SpeedResult) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      w.terminate();
      resolve(r);
    };
    const timer = window.setTimeout(() => finish({ status: "slow" }), SPEED_LIMIT_MS);
    w.onmessage = (e: MessageEvent<{ ok?: boolean; error?: string } | null>) => {
      const data = e.data;
      finish(data && data.ok ? { status: "ok" } : { status: "error", error: String(data?.error ?? "error") });
    };
    w.onerror = (e: ErrorEvent) => finish({ status: "error", error: e.message || "error" });
    w.postMessage({ text: stressText(sample), engines: [engine] });
  });
}
