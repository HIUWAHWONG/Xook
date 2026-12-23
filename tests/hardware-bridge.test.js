/* Hardware bridge: serial/protocol payload formatting, the virtual device, the interlocks, STOP and the companion rules. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const holder = {};
new Function("globalThis", fs.readFileSync(path.join(root, "js/lib/hardware-bridge.js"), "utf8"))(holder);
const B = holder.XK.bridge;
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

test("command lines drop comments and blanks", () => {
  assert.deepStrictEqual(B.parseLines("G28 ; home\n\n  G1 X10  \r\n; only a comment\nM105"), ["G28", "G1 X10", "M105"]);
});

test("line endings and Marlin checksums are formatted exactly", () => {
  assert.strictEqual(B.frameLine("G28"), "G28\n");
  assert.strictEqual(B.frameLine("G28", { eol: "crlf" }), "G28\r\n");
  assert.strictEqual(B.frameLine("G28", { eol: "cr" }), "G28\r");
  // The checksum is the XOR of every character before the star.
  let x = 0; for (const c of "N7 G1 X10") x ^= c.charCodeAt(0);
  assert.strictEqual(B.checksumLine("G1 X10", 7), "N7 G1 X10*" + x);
  assert.strictEqual(B.frameLine("M105", { checksum: true, n: 1, eol: "lf" }), B.checksumLine("M105", 1) + "\n");
});

test("command lists are checked for length, characters and emergency stops", () => {
  assert.deepStrictEqual(B.checkLines(["G28", "G1 X1"]), []);
  assert.ok(B.checkLines([]).length);
  assert.ok(B.checkLines(["G".repeat(200)]).length);
  assert.ok(B.checkLines(["G1 X\u00e9"]).length);
  assert.match(B.checkLines(["G28", "M112"])[0], /STOP/);
  assert.match(B.checkLines(["ESTOP"], { stopCommand: "estop" })[0], /STOP/);
});

test("hash is stable and sensitive to every character", () => {
  assert.strictEqual(B.hash("abc"), B.hash("abc"));
  assert.notStrictEqual(B.hash("abc"), B.hash("abd"));
  assert.match(B.hash("G28"), /^[0-9a-f]{8}$/);
  assert.strictEqual(B.hash(""), "811c9dc5");
});

test("the virtual device moves, heats, reports and halts", () => {
  const d = B.makeSimulator();
  assert.deepStrictEqual(d.handle("G28").lines, ["ok"]);
  d.handle("G1 X30 Y40 F3000");
  assert.deepStrictEqual([d.telemetry().x, d.telemetry().y], [30, 40]);
  assert.strictEqual(d.telemetry().clock, 1, "50 mm at 50 mm/s");
  assert.match(d.handle("M114").lines[0], /X:30 Y:40/);
  d.handle("M109 S37");
  assert.strictEqual(d.telemetry().temp, 37);
  assert.match(d.handle("M105").lines[0], /T:37 \/37/);
  assert.match(d.handle("NOPE").lines[0], /Unknown command/);
  assert.deepStrictEqual(d.handle("G1 X0").lines, ["ok"]);
  d.handle("M112");
  assert.ok(d.telemetry().halted);
  assert.match(d.handle("G1 X5").lines[0], /halted/i);
  assert.strictEqual(d.telemetry().x, 0, "a halted device does not move");
  d.handle("M999");
  assert.deepStrictEqual(d.handle("G1 X5").lines, ["ok"]);
});

test("the dry-run plan reports duration, end point and risky commands, and fingerprints the text", () => {
  const p = B.plan(["G28", "G1 X60 F3600", "M104 S80", "FOO"]);
  assert.strictEqual(p.count, 4);
  assert.strictEqual(p.end.x, 60);
  assert.strictEqual(p.end.maxTemp, 80);
  assert.strictEqual(p.seconds, 1);
  assert.ok(p.notes.some((n) => /homes/.test(n)) && p.notes.some((n) => /80/.test(n)) && p.notes.some((n) => /FOO/.test(n)));
  assert.strictEqual(p.hash, B.hash(["G28", "G1 X60 F3600", "M104 S80", "FOO"].join("\n")));
});

test("interlocks: a real device needs a connection, a matching preview, a confirmation and no STOP", () => {
  const ok = { mode: "serial", connected: true, previewHash: "aa", hash: "aa", confirmed: true, stopped: false };
  assert.strictEqual(B.canSend(ok).ok, true);
  assert.match(B.canSend(Object.assign({}, ok, { connected: false })).reason, /Connect/);
  assert.match(B.canSend(Object.assign({}, ok, { previewHash: "" })).reason, /preview/);
  assert.match(B.canSend(Object.assign({}, ok, { hash: "bb" })).reason, /preview/, "an edit after the preview cancels it");
  assert.match(B.canSend(Object.assign({}, ok, { confirmed: false })).reason, /Confirm/);
  assert.match(B.canSend(Object.assign({}, ok, { stopped: true })).reason, /STOP/);
  assert.strictEqual(B.canSend({ mode: "companion", connected: true, previewHash: "aa", hash: "aa", confirmed: true }).ok, true);
  assert.strictEqual(B.canSend({ mode: "companion", connected: false }).ok, false);
  assert.strictEqual(B.canSend({ mode: "virtual" }).ok, true, "the virtual device needs nothing");
  assert.strictEqual(B.canSend({ mode: "virtual", stopped: true }).ok, false, "but STOP still latches");
});

test("streaming waits for ok and sends every line in order", async () => {
  const sim = B.makeSimulator(), tx = [];
  const r = await B.stream(["G28", "G1 X10 F600", "M105"], B.simTransport(sim), { onTx: (l) => tx.push(l) });
  assert.deepStrictEqual(tx, ["G28", "G1 X10 F600", "M105"]);
  assert.deepStrictEqual([r.sent, r.acked, r.aborted, r.error], [3, 3, false, ""]);
  assert.strictEqual(sim.telemetry().x, 10);
});

test("streaming writes what the line ending and checksum options say", async () => {
  const wire = [];
  const t = { write: (x) => { wire.push(x); return Promise.resolve(); }, onLine(f) { setTimeout(() => f("ok"), 0); setTimeout(() => f("ok"), 5); return () => {}; } };
  await B.stream(["G28", "M105"], t, { eol: "crlf", checksum: true, waitOk: false, delayMs: 1 });
  assert.deepStrictEqual(wire, [B.checksumLine("G28", 1) + "\r\n", B.checksumLine("M105", 2) + "\r\n"]);
});

test("an error reply ends the run", async () => {
  const subs = [];
  const t = { write: () => { setTimeout(() => subs.forEach((f) => f("Error:Printer halted")), 0); return Promise.resolve(); }, onLine(f) { subs.push(f); return () => {}; } };
  const r = await B.stream(["G28", "G1 X1"], t, {});
  assert.strictEqual(r.sent, 1);
  assert.match(r.error, /line 1/);
});

test("a device that never answers times out instead of hanging", async () => {
  const t = { write: () => Promise.resolve(), onLine() { return () => {}; } };
  const r = await B.stream(["G28"], t, { ackTimeoutMs: 30 });
  assert.match(r.error, /No answer to line 1/);
});

test("STOP aborts a run between lines and while waiting, and sends no more", async () => {
  const sim = B.makeSimulator(), signal = B.makeSignal(), tx = [];
  const run = B.stream(["G1 X1", "G1 X2", "G1 X3", "G1 X4"], B.simTransport(sim), { signal, paceMs: 20, onTx: (l) => { tx.push(l); if (tx.length === 2) setTimeout(() => signal.abort(), 5); } });
  const r = await run;
  assert.ok(r.aborted);
  assert.ok(r.sent >= 2 && r.sent < 4, "sent " + r.sent);
  assert.ok(sim.telemetry().x < 4);
  // A stop while the device is silent also ends the wait at once.
  const s2 = B.makeSignal();
  const t0 = Date.now();
  const hung = B.stream(["G28"], { write: () => Promise.resolve(), onLine() { return () => {}; } }, { signal: s2, ackTimeoutMs: 5000 });
  setTimeout(() => s2.abort(), 20);
  const r2 = await hung;
  assert.ok(r2.aborted && Date.now() - t0 < 1000);
});

test("only this computer is accepted as a companion", () => {
  assert.strictEqual(B.companionUrl("localhost:8765").http, "http://localhost:8765");
  assert.strictEqual(B.companionUrl("127.0.0.1").ws, "ws://127.0.0.1:8765");
  assert.strictEqual(B.companionUrl("http://localhost:9000").http, "http://localhost:9000");
  assert.ok(B.companionUrl("192.168.1.20:8765").error);
  assert.ok(B.companionUrl("evil.example.com").error);
  assert.ok(B.companionUrl("ftp://localhost").error);
});

test("the companion payload carries the script, its fingerprint and its length", () => {
  const p = B.companionPayload({ text: "print(1)\nprint(2)", title: "T", format: "opentrons", version: "4.6.0" });
  assert.deepStrictEqual([p.schema, p.kind, p.language, p.title, p.lines, p.sha], ["xook.bridge-send/1", "protocol-script", "python", "T", 2, B.hash("print(1)\nprint(2)")]);
  assert.strictEqual(p.source, "xook.uk");
});

test("postCompanion posts JSON to /run and reports the answer", async () => {
  let seen = null;
  const fake = async (url, o) => { seen = { url, o }; return { ok: true, status: 200, json: async () => ({ ok: true, file: "received/1.py" }) }; };
  const r = await B.postCompanion("http://localhost:8765/", "/run", { a: 1 }, fake);
  assert.strictEqual(seen.url, "http://localhost:8765/run");
  assert.strictEqual(seen.o.method, "POST");
  assert.strictEqual(JSON.parse(seen.o.body).a, 1);
  assert.deepStrictEqual([r.ok, r.status, r.body.file], [true, 200, "received/1.py"]);
});

test("the receiver snippet is 15 lines or fewer, local only, and never runs the file", () => {
  assert.ok(B.snippetLines(B.HTTP_SNIPPET) <= 15, "lines: " + B.snippetLines(B.HTTP_SNIPPET));
  assert.match(B.HTTP_SNIPPET, /127\.0\.0\.1", 8765/);
  assert.match(B.HTTP_SNIPPET, /Access-Control-Allow-Private-Network/);
  assert.doesNotMatch(B.HTTP_SNIPPET, /exec\(|eval\(|subprocess|os\.system/);
  assert.doesNotMatch(B.WS_SNIPPET, /exec\(|eval\(|subprocess|os\.system/);
  assert.match(B.WS_SNIPPET, /127\.0\.0\.1", 8765/);
});

test("the Bench Log line says what was run and whether it was stopped", () => {
  assert.match(B.logLine({ mode: "serial", baud: "115200", sent: 3, total: 10, aborted: true, hash: "ab12" }), /serial device at 115200 baud: 3 of 10 commands sent; STOPPED by operator; command hash ab12/);
  assert.match(B.logLine({ mode: "companion", title: "Plate fill", lines: 120, sha: "ff00ff00", target: "http://localhost:8765" }), /local companion \(http:\/\/localhost:8765\): protocol "Plate fill" \(120 lines, sha ff00ff00\) sent; finished/);
  assert.match(B.logLine({ mode: "virtual", sent: 2, total: 2, error: "No answer" }), /ended with an error/);
});

test("the tool, the compiler button and the SEO are in place", () => {
  const seo = JSON.parse(read("seo/tools.json"))["hardware-bridge"];
  assert.ok(seo.title.length >= 50 && seo.title.length <= 60, "title is " + seo.title.length);
  assert.ok(seo.faq.length >= 5 && seo.related.every((r) => JSON.parse(read("seo/tools.json"))[r]));
  assert.match(read("js/tools/robot-protocol-compiler.js"), /Send to Hardware Bridge/);
  assert.match(read("js/tools/thermocycler-builder.js"), /XK\.sendTo\("hardware-bridge"/);
  assert.match(read("js/tools/hardware-bridge.js"), /Send Protocol to Local Robot/);
  assert.match(read("js/tools/hardware-bridge.js"), /navigator\.serial/);
});
