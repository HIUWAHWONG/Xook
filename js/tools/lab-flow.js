/* A protocol as a graph: blocks for the steps, wires for the tubes. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  const TYPES = {
    stock: { label: "Stock / Sample", outs: ["out"], ins: 0,
      fields: [["name", "Name", "text"], ["volume", "Volume (µL)", "number"], ["conc", "Concentration", "number"],
        ["kind", "Kind", "select"], ["temp", "Stored at (°C)", "number"], ["bp", "Fragment length (bp)", "number"],
        ["cutsTo", "Cut into (bp, comma separated)", "text"]] },
    mix: { label: "Mix / Combine", outs: ["out"], ins: 99,
      fields: [["name", "Label", "text"], ["finalVolume", "Make up to (µL, 0 = just combine)", "number"]] },
    incubate: { label: "Incubate / Thermal", outs: ["out"], ins: 99,
      fields: [["name", "Label", "text"], ["temp", "Temperature (°C)", "number"], ["minutes", "Time (min)", "number"]] },
    spin: { label: "Centrifuge", outs: ["sup", "pellet"], ins: 99,
      fields: [["name", "Label", "text"], ["rcf", "Speed (× g)", "number"], ["minutes", "Time (min)", "number"],
        ["pelletVolume", "Volume left on the pellet (µL)", "number"]] },
    readout: { label: "Readout / Virtual gel", outs: [], ins: 99,
      fields: [["name", "Label", "text"], ["ladder", "Ladder (bp, comma separated)", "text"]] },
  };
  const KIND_OPTIONS = [["dna", "DNA"], ["enzyme", "Enzyme"], ["protein", "Protein"], ["cells", "Cells"], ["buffer", "Buffer / water"]];

  const NODE_W = 164, NODE_H = 64, PORT_R = 6;

  /** The three starting points, each a protocol someone actually runs. */
  const PRESETS = {
    dilution: {
      label: "Serial dilution & assay prep",
      nodes: [
        { id: "s1", type: "stock", x: 30, y: 30, params: { name: "Stock", volume: 20, conc: 1000, kind: "dna", bp: 0 } },
        { id: "b1", type: "stock", x: 30, y: 130, params: { name: "Buffer", volume: 180, conc: 0, kind: "buffer" } },
        { id: "m1", type: "mix", x: 250, y: 80, params: { name: "1:10", finalVolume: 200 } },
        { id: "b2", type: "stock", x: 250, y: 190, params: { name: "Buffer", volume: 90, conc: 0, kind: "buffer" } },
        { id: "m2", type: "mix", x: 470, y: 140, params: { name: "1:100", finalVolume: 100 } },
        { id: "r1", type: "readout", x: 690, y: 140, params: { name: "Assay plate" } },
      ],
      edges: [{ from: "s1", to: "m1" }, { from: "b1", to: "m1" }, { from: "m1", to: "m2" }, { from: "b2", to: "m2" }, { from: "m2", to: "r1" }],
    },
    digest: {
      label: "Restriction digest & virtual gel",
      nodes: [
        { id: "p", type: "stock", x: 30, y: 30, params: { name: "Plasmid", volume: 10, conc: 100, kind: "dna", bp: 5400, cutsTo: "3400, 2000" } },
        { id: "e1", type: "stock", x: 30, y: 130, params: { name: "EcoRI", volume: 1, conc: 20, kind: "enzyme", tInact: 65 } },
        { id: "e2", type: "stock", x: 30, y: 230, params: { name: "BamHI", volume: 1, conc: 20, kind: "enzyme", tInact: 80 } },
        { id: "buf", type: "stock", x: 30, y: 330, params: { name: "10x buffer", volume: 3, conc: 0, kind: "buffer" } },
        { id: "mx", type: "mix", x: 250, y: 160, params: { name: "Digest", finalVolume: 30 } },
        { id: "inc", type: "incubate", x: 470, y: 120, params: { name: "37 C, 1 h", temp: 37, minutes: 60 } },
        { id: "stop", type: "incubate", x: 470, y: 230, params: { name: "Heat kill", temp: 65, minutes: 20 } },
        { id: "gel", type: "readout", x: 690, y: 170, params: { name: "Gel", ladder: "10000, 5000, 3000, 2000, 1000, 500" } },
      ],
      edges: [{ from: "p", to: "mx" }, { from: "e1", to: "mx" }, { from: "e2", to: "mx" }, { from: "buf", to: "mx" },
        { from: "mx", to: "inc" }, { from: "inc", to: "stop" }, { from: "stop", to: "gel" }],
    },
    harvest: {
      label: "Cell harvest & lysis spin",
      nodes: [
        { id: "c", type: "stock", x: 30, y: 60, params: { name: "Culture", volume: 1000, conc: 2, kind: "cells" } },
        { id: "sp", type: "spin", x: 250, y: 60, params: { name: "300 x g, 5 min", rcf: 300, minutes: 5, pelletVolume: 20 } },
        { id: "ly", type: "stock", x: 250, y: 220, params: { name: "Lysis buffer", volume: 200, conc: 0, kind: "buffer" } },
        { id: "rs", type: "mix", x: 500, y: 140, params: { name: "Resuspend", finalVolume: 0 } },
        { id: "cl", type: "spin", x: 700, y: 140, params: { name: "16000 x g, 10 min", rcf: 16000, minutes: 10, pelletVolume: 10 } },
        { id: "rd", type: "readout", x: 900, y: 110, params: { name: "Cleared lysate" } },
      ],
      edges: [{ from: "c", to: "sp" }, { from: "sp", to: "rs", fromPort: "pellet" }, { from: "ly", to: "rs" },
        { from: "rs", to: "cl" }, { from: "cl", to: "rd", fromPort: "sup" }],
    },
  };

  XK.registerTool({
    id: "lab-flow", title: "Wet-lab flow simulator", symbol: "Fw", category: "Proteins, Assays & Plots",
    needs: ["flow", "figui"],
    remember: false,
    summary: "Wire up a protocol as blocks and run it: volumes, concentrations, heat kills and a virtual gel.",
    keywords: "protocol simulator flow graph labview node editor dilution digest virtual gel agarose dag workflow pipeline wet lab",
    render(root) {
      const F = XK.figui, FL = XK.flow;
      const state = { nodes: [], edges: [], selected: null, selectedEdge: null, pending: null };
      let svg = null, result = null;

      const stage = h("div", { class: "fig-stage flow-stage" });
      const panel = h("div", { class: "card flow-panel" });
      const report = h("div", { class: "card" });

      const load = (key) => {
        const p = PRESETS[key];
        state.nodes = p.nodes.map((n) => ({ id: n.id, type: n.type, x: n.x, y: n.y, params: Object.assign({}, n.params) }));
        state.edges = p.edges.map((e) => ({ from: e.from, to: e.to, fromPort: e.fromPort || "out", toPort: "in" }));
        state.selected = null; state.selectedEdge = null; state.pending = null;
        run();
        renderPanel(true);
      };

      const presetSel = F.select("digest", Object.entries(PRESETS).map(([k, v]) => ({ value: k, label: v.label })),
        (e) => load(e.target.value));
      const addSel = F.select("stock", Object.entries(TYPES).map(([k, v]) => ({ value: k, label: "Add: " + v.label })), () => {});
      const btn = (label, fn, cls) => { const b = h("button", { type: "button", class: cls || "btn" }, label); b.addEventListener("click", fn); return b; };

      const addNode = () => {
        const type = addSel.value;
        const id = type + "-" + Date.now().toString(36);
        const params = type === "stock" ? { name: "Reagent", volume: 10, conc: 100, kind: "dna", bp: 0 }
          : type === "mix" ? { name: "Mix", finalVolume: 0 }
            : type === "incubate" ? { name: "Incubate", temp: 37, minutes: 30 }
              : type === "spin" ? { name: "Spin", rcf: 10000, minutes: 5, pelletVolume: 10 }
                : { name: "Readout", ladder: "10000, 5000, 3000, 2000, 1000, 500" };
        state.nodes.push({ id, type, x: 40 + (state.nodes.length % 5) * 30, y: 40 + (state.nodes.length % 7) * 24, params });
        state.selected = id;
        run();
      };

      /**
       * Bring a saved value in as a stock block, so a flow can start from a real measurement instead
       * of a typed-in one. A volume tube becomes the block's volume (converted to the microlitres the
       * simulator works in); anything else becomes its concentration.
       */
      const tubeSel = F.select("", [{ value: "", label: "Import from Active Tubes\u2026" }], () => {});
      const refreshTubes = () => {
        const T = XK.tubes;
        const list = T ? T.all() : [];
        tubeSel.innerHTML = "";
        tubeSel.appendChild(h("option", { value: "" }, list.length ? "Import from Active Tubes\u2026" : "Active Tubes is empty"));
        list.forEach((t) => tubeSel.appendChild(h("option", { value: t.id }, t.name + " \u00b7 " + t.value + (t.unit ? " " + t.unit : ""))));
        tubeSel.disabled = !list.length;
      };
      const microlitres = (value, unit) => {
        const T = XK.tubes, V = XK.units.VOLUME;
        const key = Object.keys(V).find((k) => T.normUnit(k) === T.normUnit(unit));
        return key ? (value * V[key]) / V["\u00b5L"] : value;
      };
      tubeSel.addEventListener("change", () => {
        const T = XK.tubes;
        const tube = (T ? T.all() : []).find((x) => x.id === tubeSel.value);
        tubeSel.value = "";
        if (!tube) return;
        const value = XK.units.num(tube.value);
        if (isNaN(value)) return;
        const isVolume = T.unitKind(tube.unit) === "volume";
        const params = { name: tube.name, kind: "dna", bp: 0,
          volume: isVolume ? Math.round(microlitres(value, tube.unit) * 1000) / 1000 : 10,
          conc: isVolume ? 0 : value };
        const id = "stock-" + Date.now().toString(36);
        state.nodes.push({ id, type: "stock", x: 30, y: 30 + (state.nodes.length % 8) * 24, params });
        state.selected = id;
        run();
        if (XK.toast) XK.toast("Added " + tube.name + " as a stock block");
      });
      refreshTubes();
      // The rack can change while this page is open (another tab, or a tube deleted from the drawer),
      // and the menu is built once: keep it in step, and stop listening when the tool goes away.
      const unsubscribe = XK.tubes.onChange(() => {
        if (!root.isConnected) { unsubscribe(); return; }
        refreshTubes();
      });
      tubeSel.addEventListener("pointerdown", refreshTubes);

      /**
       * The graph as a list of actions, in the order the evaluator runs them. A flow on screen is a
       * picture to reason about; at the bench the same thing is a protocol to work through.
       */
      const benchSteps = () => {
        if (!result || result.cyclic) return [];
        const node = (id) => state.nodes.find((n) => n.id === id);
        const feeding = (id) => state.edges.filter((e) => e.to === id).map((e) => node(e.from))
          .filter(Boolean).map((n) => n.params.name || n.id);
        return result.order.map((id) => {
          const n = node(id);
          if (!n) return null;
          const p = n.params, name = p.name || n.type;
          if (n.type === "stock") return "Set out " + name + " \u2014 " + p.volume + " \u00b5L"
            + (p.conc > 0 ? " at " + p.conc + "/\u00b5L" : "");
          if (n.type === "mix") return "Combine into " + name + ": " + (feeding(id).join(" + ") || "its inputs")
            + (p.finalVolume > 0 ? ", made up to " + p.finalVolume + " \u00b5L" : "");
          if (n.type === "incubate") return name + " \u2014 " + p.temp + " \u00b0C for " + p.minutes + " min";
          if (n.type === "spin") return name + " \u2014 " + p.rcf + " \u00d7 g for " + p.minutes + " min, keep "
            + (p.pelletVolume > 0 ? "both the supernatant and the " + p.pelletVolume + " \u00b5L pellet" : "the supernatant");
          if (n.type === "readout") return name + " \u2014 load the gel and read the lanes";
          return name;
        }).filter(Boolean);
      };
      /** Copy a link that rebuilds this exact canvas for whoever opens it. */
      const shareWorkflow = async () => {
        const url = location.href.split("#")[0] + "#/lab-flow?w=" + FL.pack(state);
        if (url.length > 8000) { if (XK.toast) XK.toast("This flow is too large to put in a link"); return; }
        try { await navigator.clipboard.writeText(url); if (XK.toast) XK.toast("Workflow link copied"); }
        catch (e) { window.prompt("Copy this link:", url); }
      };

      const openBench = () => {
        const list = XK.benchMode.steps({ bench: benchSteps() });
        if (!list.length) { if (XK.toast) XK.toast("Run the flow first"); return; }
        XK.benchMode.start(list, { title: "Lab flow" });
      };

      const removeSelected = () => {
        if (state.selectedEdge !== null) {
          state.edges.splice(state.selectedEdge, 1);
          state.selectedEdge = null;
        } else if (state.selected) {
          state.nodes = state.nodes.filter((n) => n.id !== state.selected);
          state.edges = state.edges.filter((e) => e.from !== state.selected && e.to !== state.selected);
          state.selected = null;
        }
        run();
        renderPanel(true);
      };

      // Delete removes whatever is selected, but never while a field is being typed into.
      function onKey(e) {
        if (!root.isConnected) { document.removeEventListener("keydown", onKey); return; }
        const t = document.activeElement && document.activeElement.tagName;
        if (t === "INPUT" || t === "TEXTAREA" || t === "SELECT") return;
        if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removeSelected(); }
        else if (e.key === "Escape") { state.pending = null; draw(); }
      }
      document.addEventListener("keydown", onKey);

      F.frame(root, {
        controls: [F.field("Template", presetSel),
          h("p", { class: "tally-actions" }, addSel, btn("Add step", addNode)),
          h("p", { class: "tally-actions" }, tubeSel),
          h("p", { class: "tally-actions" }, btn("Run flow", run, "btn btn-primary"), btn("Reset", () => load(presetSel.value)),
            btn("Delete selected", removeSelected)),
          h("p", { class: "tally-actions" }, btn("Start Bench Mode", openBench, "btn bench-start"),
            btn("Share workflow", shareWorkflow)),
          h("p", { class: "hint" }, "Drag a block to move it. Click an output port, then an input port, to connect them. "
            + "Click a wire or a block and press Delete to remove it."),
          panel],
        stage: [stage, F.exportBar(() => svg, "protocol-flow")],
        below: report,
      });

      /* ---------------- drawing ---------------- */

      const NS = "http://www.w3.org/2000/svg";
      const el = (name, attrs, text) => {
        const n = document.createElementNS(NS, name);
        for (const k in attrs) if (attrs[k] !== null && attrs[k] !== undefined) n.setAttribute(k, String(attrs[k]));
        if (text !== undefined) n.textContent = text;
        return n;
      };
      const portPos = (node, port) => {
        const t = TYPES[node.type];
        if (port === "in") return { x: node.x, y: node.y + NODE_H / 2 };
        const i = t.outs.indexOf(port);
        const n = Math.max(1, t.outs.length);
        return { x: node.x + NODE_W, y: node.y + (NODE_H * (i + 1)) / (n + 1) };
      };

      function draw() {
        stage.textContent = "";
        const pad = 40;
        const width = Math.max(900, ...state.nodes.map((n) => n.x + NODE_W + pad));
        const height = Math.max(380, ...state.nodes.map((n) => n.y + NODE_H + pad));
        svg = el("svg", { viewBox: `0 0 ${width} ${height}`, width: "100%", height,
          xmlns: NS, class: "flow-svg", "font-family": "system-ui, sans-serif" });
        const bg = el("rect", { x: 0, y: 0, width, height, fill: "#fff" });
        svg.appendChild(bg);

        const byId = new Map(state.nodes.map((n) => [n.id, n]));
        const errored = new Set((result ? result.issues : []).filter((i) => i.level === "err").map((i) => i.nodeId));
        const warned = new Set((result ? result.issues : []).filter((i) => i.level !== "err").map((i) => i.nodeId));

        // Wires first, so a block always sits on top of them.
        state.edges.forEach((e, i) => {
          const a = byId.get(e.from), b = byId.get(e.to);
          if (!a || !b) return;
          const p1 = portPos(a, e.fromPort || "out"), p2 = portPos(b, "in");
          const dx = Math.max(40, Math.abs(p2.x - p1.x) * 0.5);
          const path = el("path", {
            d: `M ${p1.x} ${p1.y} C ${p1.x + dx} ${p1.y}, ${p2.x - dx} ${p2.y}, ${p2.x} ${p2.y}`,
            fill: "none", stroke: state.selectedEdge === i ? "#d4342c" : "#9aa0a6",
            "stroke-width": state.selectedEdge === i ? 3 : 2, class: "flow-wire" });
          path.style.cursor = "pointer";
          path.addEventListener("click", (ev) => { ev.stopPropagation(); state.selectedEdge = i; state.selected = null; draw(); });
          svg.appendChild(path);
        });

        for (const n of state.nodes) {
          const t = TYPES[n.type];
          const g = el("g", { class: "flow-node", transform: `translate(${n.x} ${n.y})` });
          const stroke = errored.has(n.id) ? "#d4342c" : warned.has(n.id) ? "#f0b429" : state.selected === n.id ? "#0a66ff" : "#d2d4d7";
          g.appendChild(el("rect", { x: 0, y: 0, width: NODE_W, height: NODE_H, rx: 10,
            fill: errored.has(n.id) ? "#fff5f5" : "#fbfbfc", stroke, "stroke-width": errored.has(n.id) || state.selected === n.id ? 2.5 : 1.5 }));
          g.appendChild(el("text", { x: 10, y: 19, "font-size": 11, fill: "#6e6e73" }, t.label));
          g.appendChild(el("text", { x: 10, y: 37, "font-size": 13, "font-weight": 600, fill: "#1a1a1a" },
            String(n.params.name || n.type).slice(0, 20)));
          g.appendChild(el("text", { x: 10, y: 54, "font-size": 11, fill: "#6e6e73" }, summary(n)));

          if (t.ins) {
            const p = { x: 0, y: NODE_H / 2 };
            const c = el("circle", { cx: p.x, cy: p.y, r: PORT_R, fill: "#fff", stroke: "#6e6e73", "stroke-width": 1.5, class: "flow-port" });
            c.style.cursor = "crosshair";
            c.addEventListener("click", (ev) => { ev.stopPropagation(); finishLink(n.id); });
            g.appendChild(c);
          }
          t.outs.forEach((port) => {
            const p = portPos(n, port);
            const c = el("circle", { cx: p.x - n.x, cy: p.y - n.y, r: PORT_R,
              fill: state.pending && state.pending.from === n.id && state.pending.port === port ? "#0a66ff" : "#6e6e73",
              stroke: "#fff", "stroke-width": 1.5, class: "flow-port" });
            c.style.cursor = "crosshair";
            c.addEventListener("click", (ev) => { ev.stopPropagation(); state.pending = { from: n.id, port }; state.selectedEdge = null; draw(); });
            g.appendChild(c);
            if (t.outs.length > 1) g.appendChild(el("text", { x: NODE_W - 12, y: p.y - n.y + 4, "font-size": 9,
              fill: "#6e6e73", "text-anchor": "end" }, port === "sup" ? "sup" : "pellet"));
          });

          g.style.cursor = "grab";
          g.addEventListener("pointerdown", (ev) => startDrag(ev, n));
          g.addEventListener("click", (ev) => ev.stopPropagation());
          svg.appendChild(g);
        }

        svg.addEventListener("click", (ev) => {
          // Only a click that landed on the canvas itself, not one that bubbled up from a block.
          if (ev.target !== svg && ev.target !== bg) return;
          state.pending = null; state.selectedEdge = null; state.selected = null;
          draw(); renderPanel();
        });
        stage.appendChild(svg);
      }

      function summary(n) {
        const p = n.params;
        if (n.type === "stock") return [p.volume + " µL", p.conc > 0 ? p.conc + "/µL" : "no solute", p.bp > 0 ? p.bp + " bp" : null].filter(Boolean).join(" · ");
        if (n.type === "mix") return p.finalVolume > 0 ? "to " + p.finalVolume + " µL" : "combine";
        if (n.type === "incubate") return p.temp + " °C, " + p.minutes + " min";
        if (n.type === "spin") return Number(p.rcf).toLocaleString() + " × g, " + p.minutes + " min";
        return "endpoint";
      }

      /** Dragging a block, in SVG user units so it tracks the pointer at any zoom. */
      const DRAG_SLOP = 4;   // a press that moves less than this is a click, not a drag

      function startDrag(ev, node) {
        if (ev.target.classList && ev.target.classList.contains("flow-port")) return;
        ev.preventDefault();
        ev.stopPropagation();
        const changed = state.selected !== node.id;
        state.selected = node.id; state.selectedEdge = null;
        const box = svg.viewBox.baseVal, rect = svg.getBoundingClientRect();
        const scale = box.width / rect.width;
        const sx = ev.clientX, sy = ev.clientY, ox = node.x, oy = node.y;
        let moved = false;
        const move = (m) => {
          if (!moved && Math.abs(m.clientX - sx) < DRAG_SLOP && Math.abs(m.clientY - sy) < DRAG_SLOP) return;
          moved = true;
          node.x = Math.max(0, ox + (m.clientX - sx) * scale);
          node.y = Math.max(0, oy + (m.clientY - sy) * scale);
          draw();
        };
        const up = () => {
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
          if (!moved) draw();          // show the selection, without rebuilding the panel's fields
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        if (changed) renderPanel();
      }

      function finishLink(toId) {
        if (!state.pending) { state.selected = toId; draw(); renderPanel(); return; }
        const { from, port } = state.pending;
        state.pending = null;
        if (from === toId) { draw(); return; }
        const exists = state.edges.some((e) => e.from === from && e.to === toId && (e.fromPort || "out") === port);
        if (!exists) state.edges.push({ from, to: toId, fromPort: port, toPort: "in" });
        run();
      }

      /* ---------------- parameters ---------------- */

      let panelFor = null;
      function renderPanel(force) {
        const n = state.nodes.find((x) => x.id === state.selected);
        const want = n ? n.id : null;
        if (!force && want === panelFor) return;      // same block: leave the fields, and the focus, alone
        panelFor = want;
        panel.textContent = "";
        if (!n) { panel.appendChild(h("p", { class: "hint" }, "Select a block to edit its settings.")); return; }
        panel.appendChild(h("h3", null, TYPES[n.type].label));
        for (const [key, label, kind] of TYPES[n.type].fields) {
          if (kind === "select") {
            const sel = F.select(n.params.kind || "dna", KIND_OPTIONS.map(([v, l]) => ({ value: v, label: l })),
              (e) => { n.params[key] = e.target.value; run(); renderPanel(true); });
            panel.appendChild(F.field(label, sel));
            continue;
          }
          const input = h("input", { type: kind === "number" ? "number" : "text", step: "any",
            value: n.params[key] === undefined || n.params[key] === null ? "" : String(n.params[key]) });
          input.addEventListener("change", () => {
            n.params[key] = kind === "number" ? (input.value === "" ? "" : Number(input.value)) : input.value;
            run();
          });
          panel.appendChild(F.field(label, input));
        }
        if (n.type === "stock" && n.params.kind === "enzyme") {
          const input = h("input", { type: "number", step: "any", value: n.params.tInact === undefined ? 65 : n.params.tInact });
          input.addEventListener("change", () => { n.params.tInact = Number(input.value); run(); });
          panel.appendChild(F.field("Inactivated at (°C)", input));
        }
      }

      /* ---------------- running ---------------- */

      function run() {
        result = FL.evaluate({ nodes: state.nodes, edges: state.edges });
        draw();
        renderPanel();
        renderReport();
      }

      function renderReport() {
        report.textContent = "";
        report.appendChild(h("h3", null, "Result"));

        const alerts = result.issues.map((i) => {
          const node = state.nodes.find((n) => n.id === i.nodeId);
          const where = node ? (node.params.name || TYPES[node.type].label) + ": " : "";
          return i.level === "err" ? { level: "err", text: where + i.text } : where + i.text;
        });
        const aEl = XK.benchAlerts(alerts);
        if (aEl) report.appendChild(aEl);

        const readouts = state.nodes.filter((n) => n.type === "readout");
        if (!readouts.length) { report.appendChild(h("p", { class: "hint" }, "Add a readout block to see what ends up in the tube.")); return; }

        const lines = [];
        for (const n of readouts) {
          const tube = result.ports[n.id] && result.ports[n.id].out;
          if (!tube) continue;
          const conc = FL.concentrations(tube);
          report.appendChild(h("h4", null, n.params.name || "Readout"));
          const pair = h("div", { class: "flow-readout" });
          report.appendChild(pair);
          pair.appendChild(h("table", { class: "tk-table" }, h("tbody", null,
            h("tr", null, h("th", null, "Final volume"), h("td", null, tube.volume.toFixed(2) + " µL")),
            ...conc.map((s) => h("tr", null,
              h("th", null, s.name + (s.bp ? " (" + s.bp + " bp)" : "") + (s.active ? "" : " — inactivated")),
              h("td", null, s.conc.toFixed(4) + " /µL · " + s.amount.toFixed(2) + " total"))))));
          lines.push((n.params.name || "Readout") + ": " + tube.volume.toFixed(2) + " uL; "
            + (conc.length ? conc.map((s) => s.name + " " + s.conc.toFixed(4) + "/uL" + (s.active ? "" : " (inactivated)")).join(", ") : "nothing in it"));

          const bands = conc.filter((s) => s.bp > 0);
          if (bands.length) pair.appendChild(gel(bands, String(n.params.ladder || "")));
        }

        const fEl = XK.formulaBar("Flow (" + result.order.length + " steps, run in order "
          + result.order.join(" -> ") + "). " + lines.join(" | "));
        if (fEl) report.appendChild(fEl);
      }

      /**
       * A lane of agarose, drawn from the fragment lengths in the tube.
       *
       * Migration goes as the logarithm of length over the usable range of a gel, so the lane is
       * laid out on a log scale between the largest and smallest band on it. It shows which
       * fragments would resolve, not how a particular percentage gel would actually run.
       */
      function gel(bands, ladderText) {
        const ladder = ladderText.split(/[\s,;]+/).map(Number).filter((x) => x > 0).sort((a, b) => b - a);
        const all = ladder.concat(bands.map((b) => b.bp));
        const hi = Math.max(...all), lo = Math.min(...all);
        const W = 260, H = 240, top = 24, bottom = 18;
        const y = (bp) => {
          if (hi === lo) return top + (H - top - bottom) / 2;
          return top + ((Math.log10(hi) - Math.log10(bp)) / (Math.log10(hi) - Math.log10(lo))) * (H - top - bottom);
        };
        const g = el("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, xmlns: NS, class: "flow-gel" });
        g.appendChild(el("rect", { x: 0, y: 0, width: W, height: H, fill: "#15171a" }));
        const lanes = [["Ladder", ladder.map((bp) => ({ bp, amount: 1 }))], ["Sample", bands]];
        lanes.forEach(([name, items], i) => {
          const x = 40 + i * 110;
          g.appendChild(el("text", { x: x + 35, y: 15, "font-size": 10, fill: "#cfd2d6", "text-anchor": "middle" }, name));
          const top5 = Math.max(1, ...items.map((b) => b.amount || 1));
          for (const b of items) {
            const intensity = 0.45 + 0.55 * Math.sqrt((b.amount || 1) / top5);
            g.appendChild(el("rect", { x, y: y(b.bp) - 3, width: 70, height: 6, rx: 2,
              fill: "#eaf2ff", "fill-opacity": intensity.toFixed(3) }));
            if (i === 0) g.appendChild(el("text", { x: x - 6, y: y(b.bp) + 3, "font-size": 9, fill: "#9aa0a6", "text-anchor": "end" }, String(b.bp)));
          }
        });
        return g;
      }

      // A shared link wins over the default template: the recipient opened it to see that flow, and
      // it runs itself, so the gel is on screen before they touch anything.
      const shared = XK.linkParams && XK.linkParams.get && XK.linkParams.get("w");
      const graph = shared ? FL.unpack(shared) : null;
      if (graph) {
        state.nodes = graph.nodes;
        state.edges = graph.edges;
        state.selected = null; state.selectedEdge = null; state.pending = null;
        run();
        renderPanel(true);
        if (XK.toast) XK.toast("Opened a shared workflow");
      } else {
        load("digest");
      }
    },
  });
})(window.XK);
