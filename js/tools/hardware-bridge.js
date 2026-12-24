/* Hardware bridge: a live console for a virtual device, a serial device (WebSerial) or a local companion, with a dry-run guard and a STOP button. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  XK.registerTool({
    id: "hardware-bridge", title: "Hardware bridge console", symbol: "Hb", category: "Proteins, Assays & Plots",
    needs: ["figui", "hardwarebridge"],
    summary: "Send commands to a serial lab device from the browser, hand a protocol to a local robot companion, or rehearse on a virtual device, with a dry-run guard and STOP.",
    keywords: "hardware bridge webserial web serial usb serial arduino syringe pump peristaltic pump shaker balance g-code gcode command sender serial terminal baud 9600 115200 local companion localhost 8765 "
      + "pylabrobot opentrons websocket virtual device simulator emergency stop interlock dry run lab automation closed loop",
    render(root) {
      const F = XK.figui, B = XK.bridge;
      const store = XK.store("hardware-bridge", { mode: "virtual", baud: "115200", eol: "lf", waitOk: true, checksum: false, stopCmd: B.DEFAULT_STOP, addr: "localhost:8765", wire: "http",
        cmds: "G28\nG1 X20 Y20 F1200\nG1 Z5 F600\nM114", script: "", title: "", filename: "" });
      const st = store.data;
      const hasSerial = typeof navigator !== "undefined" && "serial" in navigator;

      // ---- state ----
      const sim = { dev: B.makeSimulator() };
      let conn = null;          // {transport, port}
      let signal = null, running = false, stopped = false, previewHash = "", previewKind = "", companionOk = false, lastRun = null;

      const btn = (label, fn, cls, title) => { const b = h("button", { type: "button", class: "btn" + (cls ? " " + cls : ""), title: title || null }, label); b.addEventListener("click", fn); return b; };
      const idf = (el, id) => { el.id = el.name = id; return el; };

      // ---- controls ----
      const modeSel = idf(F.select(st.mode, [
        { value: "virtual", label: "Virtual hardware simulator" }, { value: "serial", label: "WebSerial device (USB / serial)" }, { value: "companion", label: "Local companion (localhost:8765)" },
      ], () => { st.mode = modeSel.value; store.touch(); showMode(); }), "hb-mode");
      const baudSel = idf(F.select(st.baud, B.BAUDS.map((b) => ({ value: String(b), label: b + " baud" })), () => { st.baud = baudSel.value; store.touch(); }), "hb-baud");
      const eolSel = idf(F.select(st.eol, [{ value: "lf", label: "LF (\\n)" }, { value: "crlf", label: "CR + LF" }, { value: "cr", label: "CR (\\r)" }], () => { st.eol = eolSel.value; store.touch(); }), "hb-eol");
      const waitBox = F.checkbox("Wait for \u201cok\u201d after each line", st.waitOk, () => { st.waitOk = waitBox.querySelector("input").checked; store.touch(); });
      waitBox.querySelector("input").id = waitBox.querySelector("input").name = "hb-waitok";
      const csBox = F.checkbox("Line numbers and checksum (Marlin style)", st.checksum, () => { st.checksum = csBox.querySelector("input").checked; store.touch(); });
      csBox.querySelector("input").id = csBox.querySelector("input").name = "hb-checksum";
      const stopIn = idf(F.textInput(st.stopCmd, B.DEFAULT_STOP, () => { st.stopCmd = stopIn.value.trim() || B.DEFAULT_STOP; store.touch(); }), "hb-stopcmd");
      const addrIn = idf(F.textInput(st.addr, "localhost:8765", () => { st.addr = addrIn.value; companionOk = false; store.touch(); refresh(); }), "hb-addr");
      const wireSel = idf(F.select(st.wire, [{ value: "http", label: "HTTP (POST /run)" }, { value: "ws", label: "WebSocket" }], () => { st.wire = wireSel.value; companionOk = false; store.touch(); refresh(); }), "hb-wire");
      const connectBtn = btn("Connect", () => connect(), "btn-primary");
      const serialRow = h("div", null,
        h("div", { class: "fig-opts" }, F.field("Baud rate", baudSel), F.field("Line ending", eolSel)),
        waitBox, csBox, F.field("Stop command (sent by STOP)", stopIn),
        hasSerial ? null : h("p", { class: "error", role: "alert" }, "This browser has no WebSerial. Use Chrome or Edge on a computer (not Firefox, Safari or a phone)."));
      const companionRow = h("div", null,
        h("div", { class: "fig-opts" }, F.field("Companion address", addrIn), F.field("Connection", wireSel)),
        h("p", { class: "fig-hint" }, "Only this computer is allowed. Chrome may ask to let this site connect to devices on your network."));
      const connectCard = h("section", { class: "card fig-data" }, h("h2", { class: "card-title" }, "Device"), F.field("Connect to", modeSel), serialRow, companionRow,
        h("p", { class: "result-actions" }, connectBtn));

      // ---- commands and scripts ----
      const EXAMPLES = {
        home: ["Home and move (G-code)", "G28\nG1 X20 Y20 F1200\nG1 Z5 F600\nM114"],
        heat: ["Heat to 37 \u00b0C and hold", "M104 S37\nM105\nG4 S2\nM105\nM104 S0"],
        ping: ["Ping a custom sketch", "PING"],
      };
      const exSel = F.select("", [{ value: "", label: "Insert an example\u2026" }].concat(Object.keys(EXAMPLES).map((k) => ({ value: k, label: EXAMPLES[k][0] }))), () => {
        if (exSel.value) { cmdArea.value = EXAMPLES[exSel.value][1]; st.cmds = cmdArea.value; store.touch(); exSel.value = ""; refresh(); }
      });
      exSel.id = exSel.name = "hb-example";
      const cmdArea = h("textarea", { rows: 8, spellcheck: "false", placeholder: "One command per line. Text after ; is a comment." });
      cmdArea.id = cmdArea.name = "hb-commands"; cmdArea.value = st.cmds;
      cmdArea.addEventListener("input", () => { st.cmds = cmdArea.value; store.touch(); refresh(); });
      const cmdRow = h("div", null, F.field("Example", exSel), F.field("Commands", cmdArea));
      const scriptArea = h("textarea", { rows: 10, spellcheck: "false", placeholder: "Paste a Python protocol, or send one from the Robot protocol compiler or the Thermocycler builder." });
      scriptArea.id = scriptArea.name = "hb-script"; scriptArea.value = st.script;
      scriptArea.addEventListener("input", () => { st.script = scriptArea.value; store.touch(); refresh(); });
      const titleIn = idf(F.textInput(st.title, "Protocol title", () => { st.title = titleIn.value; store.touch(); }), "hb-title");
      const scriptRow = h("div", null, F.field("Protocol title", titleIn), F.field("Protocol script", scriptArea));
      const cmdCard = h("section", { class: "card fig-data" }, h("h2", { class: "card-title" }, "What to send"), cmdRow, scriptRow);

      // ---- safety ----
      const confirmBox = F.checkbox("I am at the instrument, the work area is clear and it is safe to run", false, () => refresh());
      confirmBox.querySelector("input").id = confirmBox.querySelector("input").name = "hb-confirm";
      confirmBox.querySelector("input").setAttribute("data-no-remember", "");
      const previewBtn = btn("Dry-run preview", () => doPreview(), "", "Rehearse these commands offline first. Real devices need this");
      const sendBtn = btn("Send", () => doSend(), "btn-primary");
      const stopBtn = btn("STOP", () => doStop(), "", "Stop sending and ask the device to halt");
      stopBtn.style.cssText = "background:#d70015;border-color:#d70015;color:#fff;font-weight:700;letter-spacing:.04em;padding:10px 22px";
      const resetStopBtn = btn("Reset STOP", () => resetStop(), "", "Clear the software STOP latch once the device is safe");
      const reasonLine = h("p", { class: "fig-hint", role: "status" });
      const safetyCard = h("section", { class: "card fig-data" }, h("h2", { class: "card-title" }, "Before it moves"), confirmBox,
        h("p", { class: "result-actions" }, previewBtn, sendBtn), reasonLine);

      // ---- stage ----
      const statusLine = h("p", { role: "status", style: "margin:0" });
      const telemetry = h("dl", { class: "rows" });
      const preview = h("div"), formulaHost = h("div"), alertHost = h("div");
      const term = h("pre", { class: "lh-script rc-script hb-term", tabindex: "0", "aria-live": "polite", style: "min-height:180px;max-height:340px;overflow:auto;white-space:pre-wrap" });
      const termLines = [];
      function log(kind, text) {
        const t = new Date(), p = (n) => String(n).padStart(2, "0");
        termLines.push("[" + p(t.getHours()) + ":" + p(t.getMinutes()) + ":" + p(t.getSeconds()) + "] " + kind + " " + text);
        if (termLines.length > 500) termLines.shift();
        term.textContent = termLines.join("\n"); term.scrollTop = term.scrollHeight;
      }
      const termCard = h("section", { class: "card" }, h("h2", { class: "card-title" }, "Live terminal"), term,
        h("p", { class: "tally-actions" },
          btn("Clear", () => { termLines.length = 0; term.textContent = ""; }),
          btn("Copy log", async () => { try { await navigator.clipboard.writeText(termLines.join("\n")); XK.toast("Terminal log copied"); } catch (e) { XK.toast("Copy blocked by the browser"); } }),
          btn("Download .txt", () => XK.data.download("xook-hardware-log.txt", termLines.join("\n") + "\n", "text/plain;charset=utf-8")),
          btn("Reset virtual device", () => { sim.dev = B.makeSimulator(); stopped = false; log("##", "Virtual device reset"); showTelemetry(); refresh(); })));

      function showTelemetry() {
        telemetry.textContent = "";
        if (st.mode !== "virtual") return;
        const t = sim.dev.telemetry();
        [["X / Y / Z (mm)", t.x + " / " + t.y + " / " + t.z], ["Heater", t.temp + " \u00b0C (target " + t.target + ")"], ["State", t.halted ? "HALTED" : "ready"], ["Virtual time", t.clock + " s"]]
          .forEach(([a, b]) => { telemetry.appendChild(h("dt", null, a)); telemetry.appendChild(h("dd", null, b)); });
      }

      // ---- helpers ----
      const lines = () => B.parseLines(cmdArea.value);
      const currentText = () => (st.mode === "companion" ? scriptArea.value : lines().join("\n"));
      const currentHash = () => B.hash(currentText());
      const comp = () => B.companionUrl(addrIn.value, wireSel.value);
      function guard() {
        return B.canSend({ mode: st.mode, connected: st.mode === "serial" ? !!conn : companionOk, previewHash, hash: currentHash(), confirmed: confirmBox.querySelector("input").checked, stopped });
      }
      function refresh() {
        const g = guard();
        const nothing = st.mode === "companion" ? !scriptArea.value.trim() : !lines().length;
        sendBtn.textContent = st.mode === "companion" ? "Send Protocol to Local Robot" : "Send commands";
        sendBtn.disabled = running || !g.ok || nothing;
        previewBtn.disabled = running || nothing;
        resetStopBtn.style.display = stopped ? "" : "none";
        reasonLine.textContent = running ? "Running\u2026" : nothing ? "" : g.ok ? "" : g.reason;
        connectBtn.textContent = st.mode === "serial" ? (conn ? "Disconnect" : "Connect serial device") : st.mode === "companion" ? "Check companion" : "Power on virtual device";
        connectBtn.disabled = running || (st.mode === "serial" && !hasSerial);
        confirmBox.style.display = st.mode === "virtual" ? "none" : "";
        statusLine.textContent = stopped ? "STOPPED. Nothing more will be sent until you reset the stop." : st.mode === "virtual" ? "Virtual device ready. Nothing is plugged in; nothing can move."
          : st.mode === "serial" ? (conn ? "Serial device connected at " + st.baud + " baud." : "No serial device connected.") : (companionOk ? "Local companion answered at " + comp().http + "." : "Local companion not checked yet.");
        statusLine.style.color = stopped ? "#d70015" : "";
        statusLine.style.fontWeight = stopped ? "700" : "";
      }
      function showMode() {
        serialRow.style.display = st.mode === "serial" ? "" : "none";
        companionRow.style.display = st.mode === "companion" ? "" : "none";
        cmdRow.style.display = st.mode === "companion" ? "none" : "";
        scriptRow.style.display = st.mode === "companion" ? "" : "none";
        snippetCard.style.display = st.mode === "companion" ? "" : "none";
        preview.textContent = ""; previewHash = "";
        showTelemetry(); refresh();
      }

      // ---- connect ----
      async function connect() {
        if (st.mode === "virtual") { sim.dev = B.makeSimulator(); stopped = false; log("##", "Virtual device powered on: " + B.makeSimulator().handle("M115").lines[0]); showTelemetry(); refresh(); return; }
        if (st.mode === "serial") {
          if (conn) { try { await conn.transport.close(); } catch (e) { /* closed already */ } conn = null; log("##", "Serial device disconnected"); refresh(); return; }
          try {
            const port = await navigator.serial.requestPort();
            await port.open({ baudRate: +st.baud });
            conn = { port, transport: B.serialTransport(port) };
            log("##", "Serial port opened at " + st.baud + " baud");
          } catch (e) { log("!!", "Could not open the serial port: " + (e && e.message ? e.message : e)); }
          refresh(); return;
        }
        const c = comp();
        if (c.error) { log("!!", c.error); return; }
        try {
          if (st.wire === "ws") { await wsRequest(c.ws, null, 4000, false); }
          else { const r = await fetch(c.http + "/", { method: "GET" }); if (!r.ok) throw new Error("HTTP " + r.status); }
          companionOk = true; log("##", "Companion answered at " + (st.wire === "ws" ? c.ws : c.http));
        } catch (e) { companionOk = false; log("!!", "No answer from " + (st.wire === "ws" ? c.ws : c.http) + ". Is the receiver running? " + (e && e.message ? e.message : "")); }
        refresh();
      }
      function wsRequest(url, msg, timeoutMs, expectReply) {
        return new Promise((resolve, reject) => {
          let done = false;
          const ws = new WebSocket(url);
          const fin = (fn, v) => { if (done) return; done = true; clearTimeout(timer); try { ws.close(); } catch (e) { /* closed */ } fn(v); };
          const timer = setTimeout(() => fin(reject, new Error("No answer within " + Math.round(timeoutMs / 1000) + " s.")), timeoutMs);
          ws.onopen = () => { if (msg) ws.send(JSON.stringify(msg)); if (!msg) fin(resolve, {}); else if (!expectReply) setTimeout(() => fin(resolve, {}), 300); };
          ws.onmessage = (e) => { let j = {}; try { j = JSON.parse(e.data); } catch (x) { /* plain text */ } fin(resolve, j); };
          ws.onerror = () => fin(reject, new Error("Could not connect."));
        });
      }

      // ---- preview ----
      function doPreview() {
        preview.textContent = "";
        if (st.mode === "companion") {
          const text = scriptArea.value, p = B.companionPayload({ text, title: titleIn.value });
          previewHash = B.hash(text); previewKind = "script";
          preview.appendChild(h("div", { class: "card" }, h("h2", { class: "card-title" }, "Dry-run preview"),
            h("dl", { class: "rows" }, h("dt", null, "Protocol"), h("dd", null, p.title), h("dt", null, "Size"), h("dd", null, p.lines + " lines, fingerprint " + p.sha),
              h("dt", null, "Goes to"), h("dd", null, comp().error || (st.wire === "ws" ? comp().ws : comp().http + "/run"))),
            h("p", { class: "fig-hint" }, "The companion saves this file and does nothing else. Read it before you run it yourself: Xook cannot tell what a Python file will do."),
            h("pre", { class: "lh-script rc-script", tabindex: "0" }, text.split("\n").slice(0, 25).join("\n") + (p.lines > 25 ? "\n\u2026" : ""))));
          refresh(); return;
        }
        const ls = lines(), errs = B.checkLines(ls, { stopCommand: stopIn.value });
        if (errs.length) { previewHash = ""; preview.appendChild(h("div", { class: "card" }, h("h2", { class: "card-title" }, "Dry-run preview"), h("ul", { class: "steps" }, errs.map((e) => h("li", { class: "error" }, e))))); refresh(); return; }
        const p = B.plan(ls);
        previewHash = p.hash; previewKind = "commands";
        const e = p.end;
        preview.appendChild(h("div", { class: "card" }, h("h2", { class: "card-title" }, "Dry-run preview"),
          h("dl", { class: "rows" }, h("dt", null, "Commands"), h("dd", null, String(p.count)), h("dt", null, "Rough duration"), h("dd", null, B.fmtSeconds(p.seconds)),
            h("dt", null, "Ends at X / Y / Z"), h("dd", null, e.x + " / " + e.y + " / " + e.z + " mm"), h("dt", null, "Hottest heater target"), h("dd", null, e.maxTemp + " \u00b0C")),
          p.notes.length ? h("ul", { class: "steps" }, p.notes.map((n) => h("li", null, n))) : null,
          h("p", { class: "fig-hint" }, "The preview runs the commands on the virtual device. It knows G-code motion, heaters, dwell and fan commands; a custom device may behave differently.")));
        refresh();
      }

      // ---- send and stop ----
      async function doSend() {
        const g = guard();
        if (!g.ok) { XK.toast(g.reason); return; }
        running = true; stopped = false; signal = B.makeSignal(); refresh();
        const meta = { mode: st.mode, baud: st.baud, hash: currentHash() };
        try {
          if (st.mode === "companion") await sendCompanion(meta);
          else await sendCommands(meta);
        } finally { running = false; signal = null; showTelemetry(); refresh(); }
      }
      async function sendCommands(meta) {
        const ls = lines(), errs = B.checkLines(ls, { stopCommand: stopIn.value });
        if (errs.length) { log("!!", errs[0]); return; }
        const virtual = st.mode === "virtual";
        const transport = virtual ? B.simTransport(sim.dev) : conn.transport;
        log("##", "Sending " + ls.length + " command" + (ls.length > 1 ? "s" : "") + " to the " + (virtual ? "virtual device" : "serial device"));
        const r = await B.stream(ls, transport, { eol: st.eol, checksum: st.checksum && !virtual, waitOk: virtual ? true : st.waitOk, signal, paceMs: virtual ? 150 : 0,
          onTx: (l) => log("TX>", l), onRx: (l) => { log("RX<", l); if (virtual) showTelemetry(); }, onProgress: () => { if (virtual) showTelemetry(); } });
        if (r.aborted) log("!!", "Run stopped after " + r.sent + " of " + ls.length + " commands"); else if (r.error) log("!!", r.error); else log("##", "Finished: " + r.acked + " of " + ls.length + " commands acknowledged");
        record(Object.assign(meta, { sent: r.sent, total: ls.length, aborted: r.aborted, error: r.error }), !virtual);
      }
      async function sendCompanion(meta) {
        const c = comp(), p = B.companionPayload({ text: scriptArea.value, title: titleIn.value, format: "", filename: st.filename, version: XK.version });
        if (c.error) { log("!!", c.error); return; }
        log("TX>", "protocol \"" + p.title + "\" (" + p.lines + " lines, sha " + p.sha + ") to " + (st.wire === "ws" ? c.ws : c.http + "/run"));
        let err = "";
        try {
          const r = st.wire === "ws" ? { ok: true, body: await wsRequest(c.ws, Object.assign({ type: "run" }, p), 8000, true) } : await B.postCompanion(c.http, "/run", p, (u, o) => fetch(u, o));
          if (!r.ok) err = "HTTP " + r.status; else log("RX<", JSON.stringify(r.body));
        } catch (e) { err = e && e.message ? e.message : "Could not reach the companion."; }
        if (err) log("!!", err); else log("##", "Handed over. The companion has saved the file; run it there when you are ready.");
        record(Object.assign(meta, { title: p.title, lines: p.lines, sha: p.sha, target: (st.wire === "ws" ? c.ws : c.http), error: err }), true);
      }
      async function doStop() {
        stopped = true;
        if (signal) signal.abort();
        const cmd = (stopIn.value.trim() || B.DEFAULT_STOP);
        log("!!", "STOP pressed");
        try {
          if (st.mode === "virtual") { sim.dev.handle("M112"); log("TX>", "M112 (virtual emergency stop)"); showTelemetry(); }
          else if (st.mode === "serial" && conn) { await conn.transport.write(B.frameLine(cmd, { eol: st.eol })); log("TX>", cmd + " (stop command)"); }
          else if (st.mode === "companion") {
            const c = comp();
            if (!c.error) { if (st.wire === "ws") await wsRequest(c.ws, { type: "stop" }, 3000, false); else await B.postCompanion(c.http, "/stop", { type: "stop", source: "xook.uk" }, (u, o) => fetch(u, o)); log("TX>", "stop request to the companion (it only reaches your receiver)"); }
          }
        } catch (e) { log("!!", "The stop message could not be sent: " + (e && e.message ? e.message : e) + ". Use the hardware stop."); }
        refresh();
      }
      function resetStop() {
        stopped = false;
        if (st.mode === "virtual") { sim.dev.handle("M999"); showTelemetry(); }
        log("##", "STOP latch cleared in Xook. The device may still need its own reset.");
        refresh();
      }

      // ---- Bench Log ----
      function record(r, auto) {
        lastRun = r;
        formulaHost.textContent = "";
        const text = B.logLine(r);
        const bar = XK.formulaBar(text);
        if (!bar) return;
        formulaHost.appendChild(bar);
        if (auto && typeof XK.logHook === "function") {
          let ok = false;
          try { ok = XK.logHook(text, bar); } catch (e) { ok = false; }
          log("##", ok ? "Recorded in the Bench Log" : "Could not record in the Bench Log; press + Log to add it");
        }
      }

      // ---- the companion receiver ----
      const snippetCard = h("details", { class: "card method", open: "" }, h("summary", null, "Run a local receiver (" + B.snippetLines(B.HTTP_SNIPPET) + " lines of Python)"),
        h("div", { class: "method-body" },
          h("p", { class: "fig-hint" }, "Save this as xook_receiver.py and run python3 xook_receiver.py. It listens on 127.0.0.1:8765, saves each protocol under ./received and never runs it. Extend the /stop branch to stop your own robot."),
          h("pre", { class: "lh-script rc-script", tabindex: "0" }, B.HTTP_SNIPPET),
          h("p", { class: "tally-actions" }, btn("Copy receiver", async () => { try { await navigator.clipboard.writeText(B.HTTP_SNIPPET); XK.toast("Receiver copied"); } catch (e) { XK.toast("Copy blocked by the browser"); } }),
            btn("Copy WebSocket receiver", async () => { try { await navigator.clipboard.writeText(B.WS_SNIPPET); XK.toast("WebSocket receiver copied (pip install websockets)"); } catch (e) { XK.toast("Copy blocked by the browser"); } }))));

      const scope = h("p", { class: "hint" }, "Scope: the virtual device and the dry-run preview are exercised in tests. The WebSerial and local companion paths talk to real hardware and have not been tried on a physical instrument by Xook\u2019s authors: test with a dummy load first. "
        + "STOP asks the device to halt and stops Xook sending; it is not an emergency stop, so keep a hardware stop within reach of anything that can move or heat.");

      // ---- a protocol sent from the compiler or the thermocycler builder ----
      const piped = XK.consumePipe("hardware-bridge", root);
      if (piped && piped.payload && piped.payload.kind === "robot-script" && typeof piped.payload.text === "string") {
        st.mode = "companion"; modeSel.value = "companion";
        scriptArea.value = st.script = piped.payload.text.slice(0, 500000); titleIn.value = st.title = String(piped.payload.title || "Xook protocol").slice(0, 120); st.filename = String(piped.payload.filename || "");
        store.touch();
        log("##", "Loaded \u201c" + st.title + "\u201d from " + (piped.sourceTitle || "another tool") + " (" + scriptArea.value.split("\n").length + " lines). Run the dry-run preview, then send it.");
      }

      F.frame(root, { controls: [connectCard, cmdCard, safetyCard], stage: [h("div", { class: "card" }, h("div", { class: "result-actions", style: "align-items:center;gap:16px" }, stopBtn, resetStopBtn, statusLine)), alertHost, telemetryCard(), preview, termCard, formulaHost, snippetCard, scope] });
      function telemetryCard() { return h("div", { class: "card", id: "hb-telemetry" }, h("h2", { class: "card-title" }, "Telemetry"), telemetry); }
      root.appendChild(h("details", { class: "card method" }, h("summary", null, "How it works"),
        h("div", { class: "method-body", html:
          "<p><b>Three ways in.</b> The <i>virtual device</i> answers G-code style commands (G0/G1 moves, G28 home, M104/M109 heater, G4 dwell, M105/M114 status) so a command list can be tried with nothing plugged in. "
          + "<i>WebSerial</i> opens a USB or serial port from Chrome or Edge at 9600 or 115200 baud and streams one line at a time, waiting for the device&rsquo;s <code>ok</code> before the next. "
          + "The <i>local companion</i> is a small receiver on your own computer: Xook posts the protocol to <code>http://localhost:8765/run</code> (or a WebSocket on the same port) and the receiver saves it for you to read and run.</p>"
          + "<p><b>Interlocks.</b> A real device is written to only after the exact commands on screen have been through the dry-run preview and you have confirmed you are at the instrument. Editing a command after the preview cancels it. "
          + "An emergency-stop line typed into the list is refused (use STOP). After STOP, nothing is sent until you reset the latch. Every serial or companion run is written to the Bench Log.</p>"
          + "<p><b>Limits.</b> Browsers allow WebSerial only on Chrome and Edge for desktop, and only on a page you opened yourself. The preview is a model of common G-code, not of your firmware.</p>" })));
      showMode();
      showTelemetry();
      log("##", "Hardware bridge ready (" + (hasSerial ? "WebSerial available" : "no WebSerial in this browser") + ").");
    },
  });
})(XK);
