/* Plasmid editor Undo/Redo wiring: inline buttons beside Replace/Delete, tooltips, workspace shortcuts that skip text fields. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const src = fs.readFileSync(path.join(__dirname, "..", "js/tools/plasmid-editor.js"), "utf8");

test("inline Undo and Redo are built next to Replace and Delete", () => {
  const i = src.indexOf('btn("Delete"');
  assert.ok(i > 0);
  const tail = src.slice(i, i + 400);
  assert.ok(tail.includes("undoBtn(false)") && tail.includes("undoBtn(true)"));
});

test("tooltips name the shortcuts and the buttons are disabled when nothing can be undone", () => {
  assert.ok(src.includes('"Redo (Ctrl+Y)" : "Undo (Ctrl+Z)"'));
  assert.ok(src.includes("b.disabled = !(n || closable || reopen)"));
});

test("shortcuts are bound on the document and skip text inputs", () => {
  assert.ok(src.includes('document.addEventListener("keydown", onUndoKey)'));
  assert.ok(/INPUT\|TEXTAREA\|SELECT/.test(src.slice(src.indexOf("const onUndoKey"))));
  assert.ok(src.includes("ev.shiftKey"));
});
