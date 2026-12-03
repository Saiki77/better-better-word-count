// Bundles each test/*.test.ts file with esbuild and runs it with Node's own test runner.
import esbuild from "esbuild";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const out = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "bbwc-tests-"));
const filter = process.argv[2] || "";
const files = fs.readdirSync(path.join(root, "test")).filter((f) => f.endsWith(".test.ts") && f.includes(filter));

await esbuild.build({
  entryPoints: files.map((f) => path.join(root, "test", f)),
  bundle: true,
  platform: "node",
  format: "cjs",
  outdir: out,
  logLevel: "warning",
  loader: { ".webp": "dataurl" },
  alias: { src: path.join(root, "src"), obsidian: path.join(root, "test", "obsidian-stub.ts") },
});

const built = fs.readdirSync(out).filter((f) => f.endsWith(".js")).map((f) => path.join(out, f));
const r = spawnSync(process.execPath, ["--test", ...built], { stdio: "inherit" });
fs.rmSync(out, { recursive: true, force: true });
process.exit(r.status ?? 1);
