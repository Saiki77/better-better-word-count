import { test } from "node:test";
import assert from "node:assert/strict";
import { compareVersions, slidesFor, WHATS_NEW_VERSION, whatsNewSeen } from "../src/whatsnew";
import manifest from "../manifest.json";

test("versions compare part by part", () => {
  assert.equal(compareVersions("1.0.10", "1.0.9"), 1);
  assert.equal(compareVersions("1.0.5", "1.0.5"), 0);
  assert.equal(compareVersions("1.0", "1.0.1"), -1);
});

test("the popup counts as seen only for its own version or newer", () => {
  assert.equal(whatsNewSeen(""), false);
  assert.equal(whatsNewSeen(undefined), false);
  assert.equal(whatsNewSeen("1.0.4"), false);
  assert.equal(whatsNewSeen(WHATS_NEW_VERSION), true);
});

test("an update shows the slides newer than the popup seen last", () => {
  assert.ok(slidesFor().length >= 1);
  assert.equal(slidesFor("1.0.4").length, slidesFor().length);
  assert.ok(slidesFor("1.0.4").every((s) => compareVersions(s.since, "1.0.4") > 0));
});

test("the popup's version is not newer than the plugin", () => {
  assert.ok(compareVersions(WHATS_NEW_VERSION, manifest.version) <= 0, "raise manifest.json to the popup's version");
});
