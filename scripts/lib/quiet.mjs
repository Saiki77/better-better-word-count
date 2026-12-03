/* eslint-env node */
// A quiet test Obsidian: it never takes the focus, never switches Spaces, and its windows are
// invisible and let clicks through. So a test run does not pull you out of what you are doing.
//
// How: Obsidian's loader starts the newest obsidian-<version>.asar in the profile folder. In the
// throwaway test profile, that file is a tiny loader that changes the window functions of this
// one process (show without focus, no focus calls, no Dock icon), then starts the real app
// file. Obsidian itself and your own profile stay as they are. Pictures over the DevTools
// protocol still work: they come from the page, not from the screen.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/** An asar archive with one file (the format: a size pickle, a JSON header pickle, the data). */
function writeAsar(file, name, content) {
  const data = Buffer.from(content);
  const json = Buffer.from(JSON.stringify({ files: { [name]: { size: data.length, offset: "0" } } }));
  const pad = (4 - (json.length % 4)) % 4;
  const header = Buffer.alloc(8 + json.length + pad);
  header.writeUInt32LE(4 + json.length + pad, 0);
  header.writeUInt32LE(json.length, 4);
  json.copy(header, 8);
  const size = Buffer.alloc(8);
  size.writeUInt32LE(4, 0);
  size.writeUInt32LE(header.length, 4);
  fs.writeFileSync(file, Buffer.concat([size, header, data]));
}

const LOADER = (real) => `
const { app, BrowserWindow } = require("electron");
const quiet = (w) => {
  try {
    w.setOpacity(0);
    w.setIgnoreMouseEvents(true);
  } catch (e) {}
};
const P = BrowserWindow.prototype;
const showInactive = P.showInactive;
const set = (name, fn) => Object.defineProperty(P, name, { value: fn, writable: true, configurable: true });
set("show", function () { quiet(this); showInactive.call(this); });
set("focus", function () {});
set("moveTop", function () {});
app.focus = function () {};
app.on("browser-window-created", (_e, w) => quiet(w));
app.whenReady().then(() => {
  if (app.dock) app.dock.hide();
});
const REAL = ${JSON.stringify(real)};
module.exports = function (_asarPath, updateEvents) {
  return require(REAL + "/main.js")(REAL, updateEvents);
};
`;

/**
 * Puts the newest app file of your Obsidian profile into the test profile: as it is (show = true),
 * or behind the quiet loader. Returns the file name.
 */
export function installApp(profile, userData, { show = false } = {}) {
  const asars = fs.readdirSync(profile).filter((n) => /^obsidian-\d+\.\d+\.\d+\.asar$/.test(n)).sort((a, b) => {
    const v = (n) => n.match(/\d+/g).map(Number);
    const [x, y] = [v(a), v(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  });
  if (!asars.length) return null;
  const name = asars[asars.length - 1];
  if (show) {
    fs.copyFileSync(path.join(profile, name), path.join(userData, name));
    return name;
  }
  // The real file lives in a subfolder, where Obsidian's loader does not look for app files.
  const realDir = path.join(userData, "app");
  fs.mkdirSync(realDir, { recursive: true });
  const real = path.join(realDir, name);
  fs.copyFileSync(path.join(profile, name), real);
  writeAsar(path.join(userData, name), "main.js", LOADER(real));
  return name;
}

/**
 * Watches the frontmost app while the test runs. stop() returns how often the test Obsidian
 * (process pid) was in front: 0 means it never took the focus.
 */
export function watchFocus(pid) {
  let taken = 0;
  let busy = false;
  const timer = setInterval(() => {
    if (busy) return;
    busy = true;
    execFile("lsappinfo", ["front"], (e1, asn) => {
      if (e1 || !asn.trim()) return (busy = false);
      execFile("lsappinfo", ["info", "-only", "pid", asn.trim()], (e2, out) => {
        busy = false;
        const m = !e2 && out.match(/pid\s*=\s*(\d+)/);
        if (m && Number(m[1]) === pid) taken++;
      });
    });
  }, 250);
  return {
    stop() {
      clearInterval(timer);
      return taken;
    },
  };
}
