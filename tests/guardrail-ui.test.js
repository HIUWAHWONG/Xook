/* Bench Guardrail Banner: tiers, ordering, cap, dedupe, one-click fix and the export lock. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

// A tiny DOM stand-in: enough for element creation, text, attributes, events and querySelectorAll.
function makeDoc() {
  class El {
    constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.className = ""; this.textContent = ""; this.listeners = {}; this.disabled = false; this.parentNode = null;
      this.classList = { add: (c) => { if (!this.className.split(" ").includes(c)) this.className = (this.className + " " + c).trim(); }, remove: (c) => { this.className = this.className.split(" ").filter((x) => x !== c).join(" "); }, contains: (c) => this.className.split(" ").includes(c) }; }
    get tagName() { return this.tag.toUpperCase(); }
    setAttribute(k, v) { this.attrs[k] = String(v); } getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; } removeAttribute(k) { delete this.attrs[k]; }
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
    insertBefore(c, ref) { c.parentNode = this; this.children.splice(this.children.indexOf(ref), 0, c); return c; }
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((x) => x !== this); }
    addEventListener(t, f) { this.listeners[t] = f; } click() { if (!this.disabled && this.listeners.click) this.listeners.click(); }
    walk(out) { this.children.forEach((c) => { out.push(c); c.walk && c.walk(out); }); return out; }
    querySelectorAll(sel) { return this.walk([]).filter((n) => sel.split(",").some((s) => { const p = s.trim().split(" ").pop(); return p.startsWith(".") ? n.classList.contains(p.slice(1)) : p === n.tag; })); }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }
  return { createElementNS: (ns, t) => new El(t), createElement: (t) => new El(t), createTextNode: (t) => ({ textContent: t, children: [], walk() {}, classList: { contains: () => false } }), El };
}
const root = { document: makeDoc() };
new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", "js/lib/guardrail-ui.js"), "utf8"))(root);
const G = root.XK.guardrailUI;

test("items sort error, warn, info and repeats collapse", () => {
  const out = G.prepare(["a", { level: "info", text: "i" }, { level: "err", text: "e" }, "a"]);
  assert.deepStrictEqual(out.map((x) => x.level), ["error", "warn", "info"]);
});
test("at most three banners show, the rest sit behind a +N more button", () => {
  const stack = G.render(["1", "2", "3", "4", "5"]);
  assert.strictEqual(stack.querySelectorAll(".bench-alert").length, 3);
  const more = stack.querySelector(".gr-more");
  assert.strictEqual(more.textContent, "+2 more");
  more.click();
  assert.strictEqual(stack.querySelectorAll(".bench-alert").length, 5);
});
test("an error marks the stack as blocking; warnings do not", () => {
  assert.strictEqual(G.render([{ level: "err", text: "x" }]).getAttribute("data-blocked"), "1");
  assert.strictEqual(G.render(["x"]).getAttribute("data-blocked"), "0");
  assert.ok(G.hasBlocker([{ level: "error", text: "x" }]));
});
test("a fix button runs its callback once and then reads Applied", () => {
  let n = 0;
  const b = root.XK.renderBenchGuardrail({ level: "warn", text: "t", fixLabel: "Fix it", onFix: () => n++ });
  const btn = b.querySelector(".gr-fix");
  btn.click(); btn.click();
  assert.strictEqual(n, 1);
  assert.strictEqual(btn.textContent, "Applied");
});
test("lock disables export buttons and unlock restores them", () => {
  const scope = new root.document.El("div"), bar = new root.document.El("div"), btn = new root.document.El("button");
  bar.className = "result-actions"; btn.tag = "button"; bar.appendChild(btn); scope.appendChild(bar);
  G.lock(scope, true); assert.strictEqual(btn.disabled, true);
  G.lock(scope, false); assert.strictEqual(btn.disabled, false);
});
test("the renderer carries the three tier colours in the stylesheet", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "css/app.css"), "utf8");
  for (const c of ["#fff1f2", "#fecdd3", "#be123c", "#fffbeb", "#fde68a", "#b45309", "#f8fafc", "#e2e8f0", "#475569"]) assert.ok(css.includes(c), c);
});
