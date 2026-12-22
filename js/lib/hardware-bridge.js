/*
 * Xook - hardware bridge: the pure logic behind the live device console.
 *
 * Three ways to reach a device, one set of rules:
 *   - a virtual device (makeSimulator) that answers G-code style commands, so a command list can be tried with nothing plugged in;
 *   - a serial device, reached from the browser through WebSerial (serialTransport, browser only);
 *   - a local companion, a small receiver on 127.0.0.1:8765 that saves a protocol file for the person to read and run.
 *
 * Interlocks (canSend): a real device is never written to until the exact commands on screen have been previewed
 * (dry run) and a person has confirmed they are at the instrument, and nothing is sent after STOP until it is reset.
 * A software STOP is not an emergency stop: it asks the device to halt and stops sending, and a machine that can hurt
 * someone needs a hardware stop as well.
 *
 * No DOM here, except serialTransport which needs the browser's WebSerial objects.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const SCHEMA = "xook.bridge-send/1";
  const BAUDS = [9600, 115200];
  const COMPANION_PORT = 8765;
  const DEFAULT_STOP = "M112";
  const MAX_LINES = 5000, MAX_LINE_LEN = 120;

  /** Seconds as "45 s" or "3 min 20 s". */
  function fmtSeconds(sec) {
    const s = Math.round(sec);
    return s < 60 ? s + " s" : Math.floor(s / 60) + " min" + (s % 60 ? " " + (s % 60) + " s" : "");
  }

  /** A short stable hash (FNV-1a, 8 hex digits) of the command text; ties a preview to what is sent. */
  function hash(text) {
    let h = 0x811c9dc5;
    const s = String(text);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return ("00000000" + h.toString(16)).slice(-8);
  }

  /** Command lines from text: comments (; ...) and blank lines are dropped, the rest is trimmed. */
  function parseLines(text) {
    return String(text || "").split(/\r?\n/).map((l) => l.replace(/;.*$/, "").trim()).filter(Boolean);
  }

  /** Problems that stop a command list from being sent. */
  function checkLines(lines, o) {
    const errors = [], stop = ((o && o.stopCommand) || DEFAULT_STOP).toUpperCase();
    if (!lines.length) errors.push("Add at least one command.");
    if (lines.length > MAX_LINES) errors.push("A command list is limited to " + MAX_LINES + " lines.");
    lines.forEach((l, i) => {
      if (l.length > MAX_LINE_LEN) errors.push("Line " + (i + 1) + " is longer than " + MAX_LINE_LEN + " characters.");
      else if (/[^\x20-\x7e]/.test(l)) errors.push("Line " + (i + 1) + " has a character that is not plain ASCII.");
      else if (l.toUpperCase().split(/\s+/)[0] === stop || /^M112\b/i.test(l)) errors.push("Line " + (i + 1) + " is an emergency stop (" + l.split(/\s+/)[0] + "). Use the STOP button instead.");
    });
    return errors.slice(0, 5);
  }

  /** Marlin-style line number and checksum: "N<n> <cmd>*<xor of every character before the star>". */
  function checksumLine(cmd, n) {
    const body = "N" + n + " " + cmd;
    let x = 0;
    for (let i = 0; i < body.length; i++) x ^= body.charCodeAt(i);
    return body + "*" + x;
  }

  /** What goes down the wire for one command. */
  function frameLine(cmd, o) {
    const opt = o || {}, eol = opt.eol === "crlf" ? "\r\n" : opt.eol === "cr" ? "\r" : "\n";
    return (opt.checksum ? checksumLine(cmd, opt.n || 0) : cmd) + eol;
  }

  // ---------------------------------------------------------------- the virtual device
  const fnum = (s) => (s === undefined ? NaN : parseFloat(s));
  const word = (line, ch) => { const m = new RegExp("(?:^|\\s)" + ch + "(-?\\d*\\.?\\d+)", "i").exec(line); return m ? fnum(m[1]) : NaN; };

  /** A deterministic virtual device: G-code motion, a heater, a fan, a dwell and an emergency stop. */
  function makeSimulator() {
    const s = { x: 0, y: 0, z: 0, e: 0, feed: 1500, temp: 22, target: 0, fan: 0, relative: false, halted: false, clock: 0, commands: 0, maxTemp: 22 };
    const f1 = (v) => Math.round(v * 100) / 100;
    function telemetry() { return { x: f1(s.x), y: f1(s.y), z: f1(s.z), e: f1(s.e), temp: f1(s.temp), target: s.target, fan: s.fan, halted: s.halted, clock: f1(s.clock), commands: s.commands, maxTemp: f1(s.maxTemp) }; }
    function handle(raw) {
      const line = String(raw).replace(/;.*$/, "").replace(/\*\d+$/, "").replace(/^N\d+\s+/i, "").trim();
      const up = line.toUpperCase(), code = up.split(/\s+/)[0];
      if (!line) return { lines: [], dt: 0 };
      s.commands++;
      if (code === "M999") { s.halted = false; return { lines: ["echo:Reset after emergency stop", "ok"], dt: 0 }; }
      if (code === "M112") { s.halted = true; s.target = 0; return { lines: ["echo:EMERGENCY STOP", "Error:Printer halted. kill() called!"], dt: 0 }; }
      if (s.halted) return { lines: ["Error:Printer halted. kill() called!"], dt: 0 };
      let dt = 0;
      if (code === "G28") { dt = (Math.abs(s.x) + Math.abs(s.y) + Math.abs(s.z)) / (s.feed / 60) || 0; s.x = s.y = s.z = 0; }
      else if (code === "G0" || code === "G1") {
        const f = word(up, "F"); if (f > 0) s.feed = f;
        const d = { x: word(up, "X"), y: word(up, "Y"), z: word(up, "Z"), e: word(up, "E") };
        let dist = 0;
        for (const k of ["x", "y", "z", "e"]) if (isFinite(d[k])) { const nv = s.relative ? s[k] + d[k] : d[k]; dist += k === "e" ? 0 : (nv - s[k]) ** 2; s[k] = nv; }
        dt = Math.sqrt(dist) / (s.feed / 60);
      } else if (code === "G4") { dt = (isFinite(word(up, "P")) ? word(up, "P") / 1000 : 0) + (isFinite(word(up, "S")) ? word(up, "S") : 0); }
      else if (code === "G90") s.relative = false;
      else if (code === "G91") s.relative = true;
      else if (code === "M104" || code === "M109") {
        const t = word(up, "S"); if (isFinite(t)) s.target = t;
        if (code === "M109") { dt = Math.abs(s.target - s.temp) / 1.5; s.temp = s.target; }
        s.maxTemp = Math.max(s.maxTemp, s.target);
      } else if (code === "M106") s.fan = isFinite(word(up, "S")) ? word(up, "S") : 255;
      else if (code === "M107") s.fan = 0;
      else if (code === "M105") return { lines: ["ok T:" + f1(s.temp) + " /" + f1(s.target)], dt: 0 };
      else if (code === "M114") return { lines: ["X:" + f1(s.x) + " Y:" + f1(s.y) + " Z:" + f1(s.z) + " E:" + f1(s.e) + " Count X:0 Y:0 Z:0", "ok"], dt: 0 };
      else if (code === "M115") return { lines: ["FIRMWARE_NAME:Xook virtual device 1.0 PROTOCOL_VERSION:1.0", "ok"], dt: 0 };
      else if (code === "PING") return { lines: ["PONG", "ok"], dt: 0 };
      else if (!["M17", "M18", "M84", "M400", "M110", "M114", "M0", "M1"].includes(code)) return { lines: ["echo:Unknown command: \"" + line + "\"", "ok"], dt: 0 };
      s.clock += dt;
      // The heater drifts toward its target while time passes.
      if (s.target > s.temp && code !== "M109") s.temp = Math.min(s.target, s.temp + 1.5 * dt);
      else if (s.target < s.temp) s.temp = Math.max(Math.max(22, s.target), s.temp - 0.5 * dt);
      return { lines: ["ok"], dt };
    }
    return { handle, telemetry, state: s };
  }

  /** A rough, offline preview of a command list: duration, end position, hottest heater target and the commands worth a second look. */
  function plan(lines) {
    const sim = makeSimulator(), notes = [], seen = {};
    let unknown = 0;
    lines.forEach((l, i) => {
      const r = sim.handle(l), code = l.toUpperCase().split(/\s+/)[0];
      if (r.lines.some((x) => /Unknown command/.test(x))) { unknown++; if (unknown <= 3) notes.push("Line " + (i + 1) + " (" + l + ") is not a command the preview knows; it is sent unchanged."); }
      if (!seen[code]) {
        seen[code] = 1;
        if (code === "G28") notes.push("G28 homes the axes: keep the work area clear.");
        if ((code === "M104" || code === "M109") && sim.state.target >= 60) notes.push(code + " sets a heater to " + sim.state.target + " \u00b0C.");
        if (code === "G91") notes.push("G91 switches to relative moves: a repeated move keeps going the same way.");
      }
    });
    const t = sim.telemetry();
    return { count: lines.length, seconds: t.clock, end: t, notes, hash: hash(lines.join("\n")) };
  }

  /** May this send go ahead? Returns {ok, reason}. A virtual device needs nothing; a real one needs a matching preview, a confirmation and no STOP. */
  function canSend(o) {
    if (o.stopped) return { ok: false, reason: "STOP was pressed. Reset the stop latch before sending again." };
    if (o.mode === "virtual") return { ok: true, reason: "" };
    if (!o.connected) return { ok: false, reason: o.mode === "serial" ? "Connect a serial device first." : "Check the connection to the local companion first." };
    if (!o.previewHash || o.previewHash !== o.hash) return { ok: false, reason: "Run the dry-run preview on exactly these commands first." };
    if (!o.confirmed) return { ok: false, reason: "Confirm that you are at the instrument and it is safe to move." };
    return { ok: true, reason: "" };
  }

  // ---------------------------------------------------------------- streaming a command list
  function makeSignal() {
    const cbs = [];
    return { aborted: false, abort() { if (!this.aborted) { this.aborted = true; cbs.slice().forEach((f) => f()); } }, onAbort(f) { cbs.push(f); } };
  }

  /**
   * Send lines one at a time through a transport {write(text) -> Promise, onLine(fn) -> unsubscribe}.
   * With waitOk the next line goes out only after the device answers ok (an error line ends the run).
   * The signal stops it between lines and while waiting. Returns {sent, acked, aborted, error, replies}.
   */
  async function stream(lines, transport, o) {
    const opt = Object.assign({ eol: "lf", checksum: false, waitOk: true, ackTimeoutMs: 15000, delayMs: 50, paceMs: 0 }, o || {});
    const signal = opt.signal || makeSignal();
    const out = { sent: 0, acked: 0, aborted: false, error: "", replies: [] };
    const waiters = [];
    const off = transport.onLine((line) => {
      out.replies.push(line);
      if (opt.onRx) opt.onRx(line);
      const w = waiters[0];
      if (w && (/^ok\b/i.test(line) || /^error/i.test(line))) { waiters.shift(); w(/^error/i.test(line) ? line : ""); }
    });
    const wake = () => { while (waiters.length) waiters.shift()("__abort__"); };
    signal.onAbort(wake);
    try {
      for (let i = 0; i < lines.length; i++) {
        if (signal.aborted) { out.aborted = true; break; }
        const text = frameLine(lines[i], { eol: opt.eol, checksum: opt.checksum, n: i + 1 });
        let timer = null;
        const answer = opt.waitOk ? new Promise((resolve) => {
          const done = (v) => { clearTimeout(timer); resolve(v); };
          waiters.push(done);
          timer = setTimeout(() => { const k = waiters.indexOf(done); if (k >= 0) { waiters.splice(k, 1); resolve("__timeout__"); } }, opt.ackTimeoutMs);
        }) : null;
        if (opt.onTx) opt.onTx(lines[i], i);
        await transport.write(text);
        out.sent++;
        if (opt.onProgress) opt.onProgress(i + 1, lines.length);
        if (!opt.waitOk) { await new Promise((r) => setTimeout(r, opt.delayMs)); continue; }
        const a = await answer;
        if (a === "__abort__" || signal.aborted) { out.aborted = true; break; }
        if (a === "__timeout__") { out.error = "No answer to line " + (i + 1) + " (" + lines[i] + ") within " + Math.round(opt.ackTimeoutMs / 1000) + " s."; break; }
        if (a) { out.error = "The device reported an error on line " + (i + 1) + ": " + a; break; }
        out.acked++;
        if (opt.paceMs) await new Promise((r) => setTimeout(r, opt.paceMs));
      }
    } catch (e) { out.error = "Write failed: " + (e && e.message ? e.message : e); }
    off();
    return out;
  }

  /** A transport that talks to a virtual device. */
  function simTransport(sim) {
    const subs = [];
    return { write(text) { return Promise.resolve().then(() => { text.split(/\r\n|\r|\n/).filter(Boolean).forEach((l) => { const r = sim.handle(l); r.lines.forEach((x) => Promise.resolve().then(() => subs.slice().forEach((f) => f(x)))); }); }); },
      onLine(f) { subs.push(f); return () => { const k = subs.indexOf(f); if (k >= 0) subs.splice(k, 1); }; } };
  }

  /** WebSerial transport (browser only): newline-delimited lines in, text out. Needs an opened port. */
  function serialTransport(port) {
    const subs = [], enc = new TextEncoder(), dec = new TextDecoder();
    let writer = port.writable.getWriter(), reader = port.readable.getReader(), buf = "", closed = false;
    (async () => {
      try {
        while (!closed) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let k;
          while ((k = buf.search(/\r\n|\n|\r/)) >= 0) { const line = buf.slice(0, k).trim(); buf = buf.slice(buf.charAt(k) === "\r" && buf.charAt(k + 1) === "\n" ? k + 2 : k + 1); if (line) subs.slice().forEach((f) => f(line)); }
        }
      } catch (e) { /* the port was closed or unplugged */ }
    })();
    return {
      write: (text) => writer.write(enc.encode(text)),
      onLine(f) { subs.push(f); return () => { const k = subs.indexOf(f); if (k >= 0) subs.splice(k, 1); }; },
      async close() { closed = true; try { await reader.cancel(); } catch (e) { /* already closed */ } try { reader.releaseLock(); writer.releaseLock(); await port.close(); } catch (e) { /* ignore */ } },
    };
  }

  // ---------------------------------------------------------------- local companion
  /** Only this computer is a valid companion: localhost, 127.0.0.1 or [::1]. Returns {http, ws, error}. */
  function companionUrl(raw, scheme) {
    let u;
    try { u = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : "http://" + raw); } catch (e) { return { error: "That is not a web address." }; }
    if (!/^(http|ws)s?:$/.test(u.protocol)) return { error: "Use an http or ws address." };
    if (!["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)) return { error: "For safety Xook only talks to a companion on this computer (localhost or 127.0.0.1)." };
    const port = u.port || String(COMPANION_PORT), host = u.hostname;
    return { http: "http://" + host + ":" + port, ws: "ws://" + host + ":" + port, error: "", scheme: scheme || (u.protocol.startsWith("ws") ? "ws" : "http") };
  }

  /** The JSON a companion receives. */
  function companionPayload(o) {
    const text = String(o.text || "");
    return { schema: SCHEMA, kind: o.kind || "protocol-script", language: o.language || "python", format: o.format || "", title: o.title || "Xook protocol",
      filename: o.filename || "", text, sha: hash(text), lines: text ? text.split("\n").length : 0, source: "xook.uk", version: o.version || "" };
  }

  /** POST a payload to the companion: path /run (or /stop for a stop request). fetchFn is injected for tests. */
  async function postCompanion(base, path, body, fetchFn) {
    const r = await fetchFn(base.replace(/\/+$/, "") + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    let j = {};
    try { j = await r.json(); } catch (e) { /* an empty reply is fine */ }
    return { ok: !!r.ok, status: r.status, body: j };
  }

  // The two receivers a person can paste. They save the protocol under ./received and never run it.
  const HTTP_SNIPPET = [
    "# xook_receiver.py: saves what Xook sends to ./received. It never runs it. Stop with Ctrl+C.",
    "import json, os, time",
    "from http.server import BaseHTTPRequestHandler, HTTPServer",
    "class H(BaseHTTPRequestHandler):",
    "    def reply(self, code, body):",
    "        self.send_response(code); self.send_header(\"Access-Control-Allow-Origin\", \"*\"); self.send_header(\"Access-Control-Allow-Headers\", \"Content-Type\")",
    "        self.send_header(\"Access-Control-Allow-Private-Network\", \"true\"); self.end_headers(); self.wfile.write(json.dumps(body).encode())",
    "    def do_OPTIONS(self): self.reply(204, {})",
    "    def do_GET(self): self.reply(200, {\"ok\": True, \"app\": \"xook-receiver\"})",
    "    def do_POST(self):",
    "        data = json.loads(self.rfile.read(int(self.headers.get(\"Content-Length\", 0))) or b\"{}\")",
    "        if self.path == \"/stop\": print(\"STOP requested: stop your robot here\"); return self.reply(200, {\"ok\": True})",
    "        os.makedirs(\"received\", exist_ok=True); name = \"received/%d.%s\" % (time.time(), \"py\" if data.get(\"language\") == \"python\" else \"txt\")",
    "        open(name, \"w\").write(data.get(\"text\", \"\")); print(\"saved\", name, \"- read it, then run it yourself\"); self.reply(200, {\"ok\": True, \"file\": name})",
    "HTTPServer((\"127.0.0.1\", 8765), H).serve_forever()",
  ].join("\n") + "\n";

  const WS_SNIPPET = [
    "# xook_ws_receiver.py: pip install websockets. Saves what Xook sends to ./received. It never runs it.",
    "import asyncio, json, os, time, websockets",
    "async def handler(ws):",
    "    async for msg in ws:",
    "        data = json.loads(msg)",
    "        if data.get(\"type\") == \"stop\": print(\"STOP requested: stop your robot here\"); continue",
    "        os.makedirs(\"received\", exist_ok=True); name = \"received/%d.py\" % time.time()",
    "        open(name, \"w\").write(data.get(\"text\", \"\")); print(\"saved\", name, \"- read it, then run it yourself\")",
    "        await ws.send(json.dumps({\"ok\": True, \"file\": name}))",
    "async def main():",
    "    async with websockets.serve(handler, \"127.0.0.1\", 8765): await asyncio.Future()",
    "asyncio.run(main())",
  ].join("\n") + "\n";

  /** Lines of code in a snippet, not counting the leading comment. */
  const snippetLines = (t) => t.split("\n").filter((l) => l.trim() && !l.trim().startsWith("#")).length;

  /** The one-line Bench Log entry for a hardware run. */
  function logLine(r) {
    const where = r.mode === "serial" ? "serial device at " + r.baud + " baud" : r.mode === "companion" ? "local companion (" + (r.target || "localhost:" + COMPANION_PORT) + ")" : "virtual device";
    const what = r.mode === "companion" ? "protocol \"" + (r.title || "protocol") + "\" (" + (r.lines || 0) + " lines, sha " + (r.sha || "") + ") sent" : (r.sent || 0) + " of " + (r.total || 0) + " commands sent";
    return "Hardware run on " + where + ": " + what + (r.aborted ? "; STOPPED by operator" : r.error ? "; ended with an error (" + r.error + ")" : "; finished") + (r.hash ? "; command hash " + r.hash : "");
  }

  XK.bridge = { SCHEMA, BAUDS, COMPANION_PORT, DEFAULT_STOP, MAX_LINES, fmtSeconds, hash, parseLines, checkLines, checksumLine, frameLine, makeSimulator, plan, canSend, makeSignal, stream, simTransport, serialTransport,
    companionUrl, companionPayload, postCompanion, HTTP_SNIPPET, WS_SNIPPET, snippetLines, logLine };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.bridge;
})(typeof globalThis !== "undefined" ? globalThis : this);
