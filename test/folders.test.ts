import { test } from "node:test";
import assert from "node:assert/strict";
import { addFolder, cleanFolder, folderOf, isLeftOut, renameFolder } from "../src/utils/folders";

test("a folder holds its notes and subfolders, not a folder with a longer name", () => {
  const list = ["Templates", "Archive/2023"];
  assert.equal(isLeftOut("Templates/a.md", list), true);
  assert.equal(isLeftOut("Templates/Sub/b.md", list), true);
  assert.equal(isLeftOut("Templates", list), true);
  assert.equal(isLeftOut("Templates old/a.md", list), false);
  assert.equal(isLeftOut("templates/a.md", list), false, "paths are case-sensitive like the vault");
  assert.equal(isLeftOut("Archive/2023/x.md", list), true);
  assert.equal(isLeftOut("Archive/2024/x.md", list), false);
  assert.equal(folderOf("Archive/2023/q/x.md", list), "Archive/2023");
});

test("the vault root and empty entries never leave out every note", () => {
  assert.equal(isLeftOut("a.md", ["", "/", "  "]), false);
  assert.deepEqual(addFolder([], "/"), []);
});

test("paths are cleaned, and a folder is in the list only once", () => {
  assert.equal(cleanFolder(" /Notes//Daily/ "), "Notes/Daily");
  assert.equal(cleanFolder("Notes\\Daily"), "Notes/Daily");
  assert.deepEqual(addFolder(["Templates"], "/Templates/"), ["Templates"]);
  assert.deepEqual(addFolder(["Templates"], "Archive"), ["Archive", "Templates"]);
  assert.equal(isLeftOut("Notes/Daily/x.md", ["/Notes/Daily/"]), true);
});

test("a renamed or moved folder stays in the list with its new path", () => {
  const list = ["Templates", "Templates/Old", "Clippings"];
  assert.deepEqual(renameFolder(list, "Templates", "Meta/Templates"), ["Meta/Templates", "Meta/Templates/Old", "Clippings"]);
  assert.deepEqual(renameFolder(list, "Templates old", "X"), list, "a folder with a longer name is a different folder");
  assert.deepEqual(renameFolder(list, "Clippings", "Web"), ["Templates", "Templates/Old", "Web"]);
});
