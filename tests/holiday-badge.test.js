/* Holiday badge: perpetual date matching (fixed, Easter, Thanksgiving, lunar), the query override and the icon contract. */
const test = require("node:test");
const assert = require("node:assert");
require("../js/lib/site-config.js");
const S = globalThis.XK.site;
const id = (y, m, d) => { const h = S.getActiveHoliday(new Date(y, m - 1, d)); return h && h.id; };

test("fixed MM-DD dates recur every year", () => {
  for (const y of [2026, 2031]) {
    assert.strictEqual(id(y, 1, 2), "new-year");
    assert.strictEqual(id(y, 2, 11), "women-in-science");
    assert.strictEqual(id(y, 2, 14), "valentines-day");
    assert.strictEqual(id(y, 3, 14), "pi-day");
    assert.strictEqual(id(y, 3, 17), "st-patricks-day");
    assert.strictEqual(id(y, 4, 22), "earth-day");
    assert.strictEqual(id(y, 4, 25), "dna-day");
    assert.strictEqual(id(y, 7, 4), "independence-day");
    assert.strictEqual(id(y, 10, 4), "nobel-week");
    assert.strictEqual(id(y, 10, 11), "nobel-week");
    assert.strictEqual(id(y, 10, 12), null);
    assert.strictEqual(id(y, 10, 31), "halloween");
    assert.strictEqual(id(y, 12, 24), "winter-holidays");
    assert.strictEqual(id(y, 12, 27), null);
  }
});

test("Easter Sunday and Monday follow the Meeus/Jones/Butcher dates", () => {
  const known = { 2024: [3, 31], 2025: [4, 20], 2026: [4, 5], 2027: [3, 28], 2028: [4, 16] };
  for (const y in known) {
    const [m, d] = known[y], sun = new Date(+y, m - 1, d), mon = new Date(+y, m - 1, d + 1);
    assert.strictEqual(S.getActiveHoliday(sun).id, "easter", y);
    assert.strictEqual(S.getActiveHoliday(mon).id, "easter", y);
    assert.notStrictEqual((S.getActiveHoliday(new Date(+y, m - 1, d + 2)) || {}).id, "easter", y);
  }
});

test("Thanksgiving is the 4th Thursday of November", () => {
  const known = { 2024: 28, 2025: 27, 2026: 26, 2027: 25, 2028: 23 };
  for (const y in known) assert.strictEqual(id(+y, 11, known[y]), "thanksgiving", y);
  assert.strictEqual(id(2026, 11, 19), null);
});

const hasChinese = (() => { try { return new Intl.DateTimeFormat("en-u-ca-chinese").resolvedOptions().calendar === "chinese"; } catch (e) { return false; } })();

test("lunar holidays resolve to published dates", { skip: !hasChinese }, () => {
  // Lunar New Year: eve through day 3.
  assert.strictEqual(id(2026, 2, 16), "lunar-new-year");
  assert.strictEqual(id(2026, 2, 17), "lunar-new-year");
  assert.strictEqual(id(2026, 2, 19), "lunar-new-year");
  assert.notStrictEqual(id(2026, 2, 20), "lunar-new-year");
  assert.strictEqual(id(2025, 1, 29), "lunar-new-year");
  // 2027: official Lunar New Year is 6 Feb (corrected where the runtime data is a day off).
  assert.strictEqual(id(2027, 2, 5), "lunar-new-year");
  assert.strictEqual(id(2027, 2, 8), "lunar-new-year");
  assert.notStrictEqual(id(2027, 2, 9), "lunar-new-year");
  // Qixi and Mid-Autumn.
  assert.strictEqual(id(2026, 8, 19), "qixi-festival");
  assert.strictEqual(id(2027, 8, 8), "qixi-festival");
  assert.strictEqual(id(2025, 10, 6), "mid-autumn-festival");
  assert.strictEqual(id(2026, 9, 25), "mid-autumn-festival");
  assert.strictEqual(id(2027, 9, 15), "mid-autumn-festival");
});

test("a runtime without the Chinese calendar degrades to no lunar badge", () => {
  const Orig = Intl.DateTimeFormat;
  Intl.DateTimeFormat = function () { throw new RangeError("unsupported"); };
  try { assert.strictEqual(id(2026, 8, 19), null); assert.strictEqual(id(2026, 3, 14), "pi-day"); }
  finally { Intl.DateTimeFormat = Orig; }
});

test("every theme has a tooltip, an accent and decoration fragments for the original mark", () => {
  assert.strictEqual(S.holidays.length, 16);
  for (const t of S.holidays) {
    assert.ok(t.tooltip && /^#[0-9A-F]{6}$/i.test(t.accentColor), t.id);
    assert.ok(Array.isArray(t.variants) && t.variants.length >= 1, t.id);
    for (const v of t.variants) {
      assert.ok(v.startsWith('<g class="holiday-deco"') && v.endsWith("</g>"), t.id + " is a decoration fragment");
      assert.ok(v.includes('stroke-linecap="round"'), t.id + " uses rounded caps");
      assert.ok(!/<script|\son\w+=|href=/i.test(v), t.id + " is inert markup");
      assert.ok(!/<svg/.test(v), t.id + " layers onto the original mark, not a new svg");
    }
  }
  for (const id of ["winter-holidays", "new-year", "lunar-new-year", "valentines-day", "easter", "mid-autumn-festival", "halloween", "thanksgiving"]) {
    assert.ok(S.holidays.find((t) => t.id === id).variants.length >= 2, id + " has two designs");
  }
});

test("variant choice: ?variant= previews, otherwise random once per session", () => {
  const theme = { id: "x", variants: ["a", "b", "c"] };
  const store = {}; 
  globalThis.window = { location: { search: "", hash: "" }, sessionStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } } };
  try {
    const first = S.getHolidayVariant(theme);
    assert.ok(["a", "b", "c"].includes(first));
    for (let i = 0; i < 20; i++) assert.strictEqual(S.getHolidayVariant(theme), first);
    globalThis.window.location.search = "?holiday=x&variant=4";
    assert.strictEqual(S.getHolidayVariant(theme), "b");
    assert.strictEqual(S.getHolidayVariant({ id: "y", variants: [] }), "");
  } finally { delete globalThis.window; }
});

test("?holiday=<id> overrides the date", () => {
  globalThis.window = { location: { search: "?holiday=halloween", hash: "" } };
  try {
    assert.strictEqual(S.getActiveHoliday(new Date(2026, 5, 1)).id, "halloween");
    globalThis.window.location.search = "?holiday=nope";
    assert.strictEqual(S.getActiveHoliday(new Date(2026, 11, 25)), null);
  } finally { delete globalThis.window; }
});
