// The header counter falls back to data/stats.json, and the divider never dangles.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");

test("data/stats.json holds a valid view count", () => {
  const d = JSON.parse(fs.readFileSync(path.join(ROOT, "data/stats.json"), "utf8"));
  assert.ok(Number.isInteger(d.views) && d.views >= 0);
  assert.match(d.updated, /^\d{4}-\d{2}-\d{2}$/);
});

test("app.js reads the fallback and ties the divider to both neighbours", () => {
  const s = fs.readFileSync(path.join(ROOT, "js/app.js"), "utf8");
  assert.ok(s.includes("data/stats.json") && s.includes("1500"));
  assert.ok(s.includes("have.badges && have.count"));
});

test("sync-stats workflow runs every 6 hours and can be dispatched", () => {
  const w = fs.readFileSync(path.join(ROOT, ".github/workflows/sync-stats.yml"), "utf8");
  assert.ok(w.includes("*/6") && w.includes("workflow_dispatch") && w.includes("data/stats.json"));
});
