/* XK.sendTo / XK.consumePipe: the sessionStorage hand-over between tools. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

function load() {
  const data = new Map();
  const root = { location: { hash: "" }, sessionStorage: {
    getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) } };
  root.globalThis = root;
  new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", "js/lib/pipe.js"), "utf8"))(root);
  return { XK: root.XK, root, data };
}
const SRC = { id: "dilution", title: "Dilution calculator" };

test("sendTo writes source, title and payload, and navigates to the target", () => {
  const { XK, root, data } = load();
  const p = XK.sendTo("pcr-mix", { conc: 12.5 }, SRC);
  assert.strictEqual(root.location.hash, "#/pcr-mix");
  const stored = JSON.parse(data.get("xk.pipe"));
  assert.deepStrictEqual([stored.target, stored.sourceId, stored.sourceTitle], ["pcr-mix", "dilution", "Dilution calculator"]);
  assert.deepStrictEqual(stored.payload, { conc: 12.5 });
  assert.ok(p.ts > 0);
});

test("the source defaults to XK.pipeSource and a bad target is refused", () => {
  const { XK, data } = load();
  XK.pipeSource = () => SRC;
  XK.sendTo("pcr-mix", 1);
  assert.strictEqual(JSON.parse(data.get("xk.pipe")).sourceTitle, "Dilution calculator");
  assert.strictEqual(XK.sendTo("../evil", 1), null);
  assert.strictEqual(XK.sendTo("", 1), null);
});

test("consumePipe returns the packet once and destroys it", () => {
  const { XK, data } = load();
  XK.sendTo("pcr-mix", { a: 1 }, SRC);
  assert.ok(XK.pipe.hasPipe("pcr-mix"));
  const got = XK.consumePipe("pcr-mix");
  assert.deepStrictEqual(got, { sourceId: "dilution", sourceTitle: "Dilution calculator", payload: { a: 1 }, summary: "" });
  assert.strictEqual(data.has("xk.pipe"), false);
  assert.strictEqual(XK.consumePipe("pcr-mix"), null, "second read finds nothing");
});

test("a packet is isolated to its target and survives another tool's visit", () => {
  const { XK } = load();
  XK.sendTo("pcr-mix", { a: 1 }, SRC);
  assert.strictEqual(XK.consumePipe("qpcr"), null);
  assert.ok(XK.consumePipe("pcr-mix"), "still there for its own tool");
});

test("a new send replaces the old packet", () => {
  const { XK } = load();
  XK.sendTo("pcr-mix", 1, SRC);
  XK.sendTo("qpcr", 2, SRC);
  assert.strictEqual(XK.consumePipe("pcr-mix"), null);
  assert.strictEqual(XK.consumePipe("qpcr").payload, 2);
});

test("a packet older than ten minutes is expired and cleaned up", () => {
  const { XK, data } = load();
  const real = Date.now;
  try {
    XK.sendTo("pcr-mix", 1, SRC);
    const t0 = real();
    Date.now = () => t0 + 10 * 60 * 1000 - 1000;
    assert.ok(XK.pipe.hasPipe("pcr-mix"), "just inside the window");
    Date.now = () => t0 + 10 * 60 * 1000 + 1000;
    assert.strictEqual(XK.pipe.hasPipe("pcr-mix"), false);
    assert.strictEqual(XK.consumePipe("qpcr"), null, "any visit sweeps an expired packet");
    assert.strictEqual(data.has("xk.pipe"), false);
    assert.strictEqual(XK.consumePipe("pcr-mix"), null);
  } finally { Date.now = real; }
});

test("corrupt storage is ignored", () => {
  const { XK, data } = load();
  data.set("xk.pipe", "{not json");
  assert.strictEqual(XK.consumePipe("pcr-mix"), null);
});

test("the status bar is built with XK.ui.h, is closable and sits first in the container", () => {
  const { XK, root } = load();
  const made = [];
  const mk = (tag, attrs, ...kids) => { const el = { tag, attrs: attrs || {}, kids: [], listeners: {},
    appendChild(c) { this.kids.push(c); }, addEventListener(t, f) { this.listeners[t] = f; }, remove() { this.removed = true; } };
    kids.flat().forEach((k) => el.kids.push(k)); made.push(el); return el; };
  root.document = {};
  XK.ui = { h: mk };
  const container = { first: "old", insertBefore(n, ref) { this.inserted = [n, ref]; }, firstChild: "old" };
  XK.sendTo("pcr-mix", 1, SRC);
  XK.consumePipe("pcr-mix", container);
  const bar = container.inserted[0];
  assert.strictEqual(bar.attrs.class, "pipe-bar");
  assert.strictEqual(container.inserted[1], "old");
  assert.ok(bar.kids[0].kids.includes("Loaded from Dilution calculator"));
  bar.kids.find((k) => k.attrs && k.attrs.class === "pipe-x").listeners.click();
  assert.ok(bar.removed, "the close button removes the bar");
});

// ---- the four one-click pipelines: payload shapes and what each target prefills ----
function loadAll() {
  const env = load();
  new Function("globalThis", fs.readFileSync(path.join(__dirname, "..", "js/lib/pipe-payloads.js"), "utf8"))(env.root);
  return Object.assign(env, { D: env.XK.pipeData });
}

test("nucleic-acid -> ligation / copy-number: concentration and length survive the pipe", () => {
  const { XK, D } = loadAll();
  const payload = D.fromNucleicAcid({ conc: 125.5, length: 1200, kind: "dsDNA" });
  XK.sendTo("ligation", payload, { id: "nucleic-acid", title: "DNA & RNA quantity" });
  const got = XK.consumePipe("ligation");
  assert.strictEqual(got.sourceId, "nucleic-acid");
  assert.deepStrictEqual(D.ligationFill(got.payload), { insConc: "125.5", insLen: "1200" });
  assert.deepStrictEqual(D.copyNumberFill(D.fromNucleicAcid({ conc: 20, length: null, kind: "RNA" })), { massNg: "20", length: "", type: "ssrna" });
  assert.strictEqual(D.copyNumberFill(payload).type, "dsdna");
  assert.strictEqual(D.fromNucleicAcid({ conc: 0 }), null, "no concentration, nothing to send");
  assert.strictEqual(D.fromNucleicAcid({ conc: NaN }), null);
});

const QROWS = [
  { sample: "Ctrl", gene: "VEGFA", fold: 1 }, { sample: "Treat", gene: "VEGFA", fold: 4.25 },
  { sample: "Ctrl", gene: "IL6", fold: 1 }, { sample: "Treat", gene: "IL6", fold: 0.5 },
  { sample: "Treat", gene: "BAD", fold: NaN },
];

test("qpcr-plate -> barplot / heatmap: a gene x sample fold-change matrix", () => {
  const { XK, D } = loadAll();
  const p = D.fromQpcr(QROWS, "Ctrl");
  assert.deepStrictEqual(p.samples, ["Ctrl", "Treat"]);
  assert.deepStrictEqual(p.genes, ["VEGFA", "IL6"], "a gene with no finite fold is left out");
  XK.sendTo("heatmap", p, { id: "qpcr-plate", title: "Multi-gene qPCR plate analyzer" });
  const got = XK.consumePipe("heatmap").payload;
  assert.deepStrictEqual(D.heatmapMatrix(got), [["Gene", "Ctrl", "Treat"], ["VEGFA", "1", "4.25"], ["IL6", "1", "0.5"]]);
  assert.deepStrictEqual(D.barplotMatrix(got), [["Ctrl / VEGFA", "Treat / VEGFA", "Ctrl / IL6", "Treat / IL6"], ["1", "4.25", "1", "0.5"]]);
  assert.deepStrictEqual(D.barplotMatrix(D.fromQpcr([QROWS[0], QROWS[1]]))[0], ["Ctrl", "Treat"], "one gene: bars are named by sample");
  assert.strictEqual(D.fromQpcr([{ sample: "a", gene: "g", fold: NaN }]), null);
  assert.strictEqual(D.heatmapMatrix(D.fromQpcr([QROWS[0]])), null, "a heatmap needs at least two samples");
});

test("qpcr-plate payload strips separators that would break a CSV grid", () => {
  const { D } = loadAll();
  const m = D.heatmapMatrix(D.fromQpcr([{ sample: "a,b", gene: "G\t1", fold: 2 }, { sample: "c", gene: "G\t1", fold: 3 }]));
  assert.deepStrictEqual(m, [["Gene", "a b", "c"], ["G 1", "2", "3"]]);
});

test("de-analysis -> venn / upset-plot: significant genes as one or two named lists", () => {
  const { XK, D } = loadAll();
  const res = [{ gene: "A", st: "Up" }, { gene: "B", st: "Down" }, { gene: "C", st: "NS" }, { gene: "D", st: "Up" }];
  assert.deepStrictEqual(D.fromDE(res, "up").lists, [{ name: "DE up", genes: ["A", "D"] }]);
  assert.deepStrictEqual(D.fromDE(res, "down").lists, [{ name: "DE down", genes: ["B"] }]);
  const both = D.fromDE(res, "both", { fdr: 0.05, log2FC: 1 });
  assert.strictEqual(both.lists.length, 2);
  XK.sendTo("upset-plot", both, { id: "de-analysis", title: "DE analysis & volcano" });
  const got = XK.consumePipe("upset-plot").payload;
  assert.deepStrictEqual(got.cutoffs, { fdr: 0.05, log2FC: 1 });
  assert.strictEqual(got.lists[0].genes.join("\n"), "A\nD");
  assert.strictEqual(D.fromDE([{ gene: "C", st: "NS" }], "both"), null, "nothing significant, nothing to send");
});

test("protein-wb -> blot-composer: lane labels in order, with the loading in a note", () => {
  const { XK, D } = loadAll();
  const p = D.fromWestern([{ name: "Ctrl", conc: 2.5, vSample: 12 }, { name: "Treat-1", conc: 3, vSample: 10 },
    { name: "Blank", conc: -1, vSample: Infinity }], 30);
  assert.deepStrictEqual(p.lanes.map((l) => l.name), ["Ctrl", "Treat-1"], "a sample below the blank is not a lane");
  XK.sendTo("blot-composer", p, { id: "protein-wb", title: "Protein assay & Western loading" });
  const got = XK.consumePipe("blot-composer").payload;
  assert.strictEqual(D.laneLabels(got), "Ctrl, Treat-1");
  assert.strictEqual(D.laneNote(got), "2 lanes, 30 µg protein per lane.");
  assert.strictEqual(got.lanes[1].vSample, 10, "Infinity is not JSON-safe and must not survive");
  assert.strictEqual(D.fromWestern([], 30), null);
});

test("every pipeline target is a real tool and every source wires its button", () => {
  const root = path.join(__dirname, "..");
  const read = (f) => fs.readFileSync(path.join(root, "js/tools", f + ".js"), "utf8");
  const pipes = { "nucleic-acid": ["ligation", "copy-number"], "qpcr-plate": ["barplot", "heatmap"],
    "de-analysis": ["venn", "upset-plot"], "protein-wb": ["blot-composer"] };
  for (const [src, targets] of Object.entries(pipes)) {
    assert.ok(read(src).includes("pipeSendRow"), src + " has a Send to row");
    for (const t of targets) {
      assert.ok(read(src).includes('target: "' + t + '"'), src + " sends to " + t);
      assert.ok(fs.existsSync(path.join(root, "js/tools", t + ".js")), t + " exists");
      assert.ok(read(t).includes('consumePipe("' + t + '"'), t + " consumes its packet");
    }
  }
});

test("plate-reader-parser -> doseresponse: normalized viability arrives as a ready-to-fit grid", () => {
  const { XK, D } = loadAll();
  const norm = D.normalizeToControl([
    { label: "Vehicle", values: [1.0, 1.0] }, { label: "0.1", values: [0.9, 0.8] },
    { label: "1", values: [0.5, 0.5] }, { label: "10", values: [0.1, 0.1] },
  ], "Vehicle");
  XK.sendTo("doseresponse", D.fromViability(norm), { id: "plate-reader-parser", title: "Plate reader parser" });
  const got = XK.consumePipe("doseresponse");
  assert.strictEqual(got.sourceId, "plate-reader-parser");
  const fill = D.doseresponseFill(got.payload);
  assert.deepStrictEqual(fill.data.split("\n").slice(0, 3), ["Dose\tViability (% of control)", "0.1\t90", "0.1\t80"]);
  assert.strictEqual(XK.consumePipe("doseresponse"), null, "single use");
});

test("a keeper's state is held at send time and returned once after a rewind", () => {
  const { XK } = load();
  XK.pipe.keep("fcs-viewer", () => ({ n: 3 }));
  XK.sendTo("barplot", { a: 1 }, { id: "fcs-viewer", title: "FCS" });
  assert.strictEqual(XK.pipe.takeHeld("fcs-viewer"), null, "not handed back before stepping back");
  XK.consumePipe("barplot");
  assert.ok(XK.pipe.rewind(0));
  assert.deepStrictEqual(XK.pipe.takeHeld("fcs-viewer"), { n: 3 });
  assert.strictEqual(XK.pipe.takeHeld("fcs-viewer"), null, "single use");
});
