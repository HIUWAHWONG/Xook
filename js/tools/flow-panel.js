/* Flow cytometry panel & compensation: pick 2-8 fluorophores for your antigens, see an estimated
   spillover heat map, get bench alerts and a compensation controls checklist. The maths lives in
   js/lib/flowpanel.js; this file is only the screen. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;
  const F = XK.figui, P = XK.plot, FP = XK.flowPanel;

  /** White to amber to red as the estimated spillover rises; 20% and above is full red. */
  function heatColor(s) {
    const t = Math.max(0, Math.min(1, s / 20));
    const mix = (a, b, k) => Math.round(a + (b - a) * k);
    const lo = [247, 247, 250], mid = [250, 196, 90], hi = [214, 62, 62];
    const [from, to, k] = t < 0.5 ? [lo, mid, t / 0.5] : [mid, hi, (t - 0.5) / 0.5];
    return "rgb(" + [0, 1, 2].map((i) => mix(from[i], to[i], k)).join(",") + ")";
  }

  XK.registerTool({
    id: "flow-panel",
    title: "Flow cytometry panel & compensation",
    symbol: "Fp",
    category: "Cell culture & bench",
    needs: ["plot", "figui", "flowpanel"],
    remember: false,
    summary: "Pick fluorophores for 2-8 antigens, see estimated spillover as a heat map, get bench alerts and a compensation controls checklist.",
    keywords: "flow cytometry facs panel design fluorophore spillover spreading compensation matrix fmo single stain beads tandem dye bv421 fitc pe apc pecy7 percp brightness antigen density multicolor",
    render(root) {
      const store = XK.store("flow-panel", { channels: FP.EXAMPLE.map((c) => Object.assign({}, c)), yg: false });
      const st = store.data;
      if (!Array.isArray(st.channels) || st.channels.length < FP.MIN_CHANNELS) st.channels = FP.EXAMPLE.map((c) => Object.assign({}, c));
      let svg = null;

      const rowsHost = h("div");
      const stage = h("div", { class: "fig-stage" });
      const notes = h("div");
      const check = h("div", { class: "card" });
      const dyeInfo = h("details", { class: "card" });

      const opts = () => ({ yg: !!st.yg });
      const dyeOptions = FP.DYES.map((d) => ({ value: d.id, label: d.name }));

      function buildRows() {
        rowsHost.textContent = "";
        st.channels.forEach((ch, i) => {
          const n = i + 1;
          const dye = F.select(ch.dye, dyeOptions, (e) => { ch.dye = e.target.value; store.touch(); update(); });
          const antigen = F.textInput(ch.antigen, "e.g. CD4", (e) => { ch.antigen = e.target.value; store.touch(); update(); });
          const abun = F.select(ch.abundance, FP.ABUNDANCE, (e) => { ch.abundance = e.target.value; store.touch(); update(); });
          const rm = h("button", { type: "button", class: "btn", "aria-label": "Remove channel " + n }, "Remove");
          rm.disabled = st.channels.length <= FP.MIN_CHANNELS;
          rm.addEventListener("click", () => { st.channels.splice(i, 1); store.touch(); buildRows(); update(); });
          rowsHost.appendChild(h("div", { class: "card" },
            h("strong", null, "Channel " + n),
            h("div", { class: "fig-opts" },
              F.field("Channel " + n + " fluorophore", dye),
              F.field("Channel " + n + " antigen", antigen),
              F.field("Channel " + n + " abundance", abun)),
            h("p", { class: "tally-actions" }, rm)));
        });
        add.disabled = st.channels.length >= FP.MAX_CHANNELS;
      }

      const add = h("button", { type: "button", class: "btn btn-primary" }, "Add channel");
      add.addEventListener("click", () => {
        if (st.channels.length >= FP.MAX_CHANNELS) return;
        const used = new Set(st.channels.map((c) => c.dye));
        const next = FP.DYES.find((d) => !used.has(d.id)) || FP.DYES[0];
        st.channels.push({ dye: next.id, antigen: "", abundance: "Medium" });
        store.touch(); buildRows(); update();
      });
      const reset = h("button", { type: "button", class: "btn" }, "Load example panel");
      reset.addEventListener("click", () => { st.channels = FP.EXAMPLE.map((c) => Object.assign({}, c)); store.touch(); buildRows(); update(); });
      const ygBox = F.checkbox("Instrument has a 561 nm yellow-green laser", st.yg, (e) => { st.yg = e.target.checked; store.touch(); update(); });

      function drawMatrix(M, cs) {
        const n = cs.length, cell = n <= 5 ? 74 : n <= 7 ? 62 : 54;
        const left = 130, top = 110, W = left + cell * n + 20, H = top + cell * n + 54;
        const { svg: el, ctx } = P.svgContext(W, H, { font: P.FONTS.sans });
        ctx.fillStyle = "#1a1a1a"; ctx.font = "bold 14px sans"; ctx.textAlign = "left";
        ctx.fillText("Estimated spillover (% of own-channel signal)", 12, 22);
        ctx.font = "11px sans"; ctx.fillStyle = "#555";
        ctx.fillText("Row = dye that spills; column = detector it spills into. Model estimate, not a measurement.", 12, 40);
        cs.forEach((c, j) => {
          const x = left + j * cell + cell / 2;
          ctx.save(); ctx.translate(x, top - 8); ctx.rotate(-Math.PI / 4);
          ctx.fillStyle = "#1a1a1a"; ctx.font = "12px sans"; ctx.textAlign = "left";
          ctx.fillText(c.dye.name, 0, 0); ctx.restore();
        });
        cs.forEach((a, i) => {
          ctx.fillStyle = "#1a1a1a"; ctx.font = "12px sans"; ctx.textAlign = "right";
          ctx.fillText(a.dye.name, left - 8, top + i * cell + cell / 2 + 4);
          cs.forEach((b, j) => {
            const x = left + j * cell, y = top + i * cell;
            if (i === j) { ctx.fillStyle = "#e4e6ea"; ctx.fillRect(x, y, cell - 2, cell - 2); return; }
            const s = M[i][j];
            ctx.fillStyle = heatColor(s); ctx.fillRect(x, y, cell - 2, cell - 2);
            if (s >= FP.SPILL_HIGH) { ctx.strokeStyle = "#8a1c1c"; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, cell - 4, cell - 4); }
            ctx.fillStyle = s >= 14 ? "#ffffff" : "#1a1a1a"; ctx.font = "12px sans"; ctx.textAlign = "center";
            ctx.fillText(FP.pct(s), x + (cell - 2) / 2, y + cell / 2 + 3);
          });
        });
        // Legend strip
        const ly = top + n * cell + 18;
        ctx.textAlign = "left"; ctx.font = "11px sans"; ctx.fillStyle = "#555";
        ctx.fillText("0%", left, ly + 24);
        for (let k = 0; k < 10; k++) { ctx.fillStyle = heatColor((k + 0.5) * 2); ctx.fillRect(left + 24 + k * 16, ly + 8, 16, 14); }
        ctx.fillStyle = "#555"; ctx.fillText("20%+  (outlined: " + FP.SPILL_HIGH + "% or more)", left + 24 + 10 * 16 + 6, ly + 24);
        return el;
      }

      function buildChecklist(cl) {
        check.textContent = "";
        const copy = h("button", { type: "button", class: "btn btn-primary" }, "Copy checklist");
        copy.addEventListener("click", async () => {
          try { await navigator.clipboard.writeText(cl.text); } catch (_) {}
          copy.textContent = "Copied";
          setTimeout(() => { copy.textContent = "Copy checklist"; }, 1400);
        });
        const WARN_BG = "background:rgba(214,138,0,.18)";
        check.append(
          h("strong", { style: "display:block;margin-bottom:.4rem" }, "Compensation controls checklist"),
          h("div", { class: "table-wrap" }, h("table", null,
            h("thead", null, h("tr", null, ["#", "Tube", "Type", "Use", "Priority", "Note"].map((t) => h("th", null, t)))),
            h("tbody", null, cl.rows.map((r, k) => h("tr", { style: r.priority === "Essential" ? WARN_BG : "" },
              h("td", null, String(k + 1)), h("td", null, r.name), h("td", null, r.type), h("td", null, r.method),
              h("td", null, r.priority), h("td", null, r.note)))))),
          h("p", { class: "tally-actions" }, copy));
      }

      function buildDyeInfo() {
        dyeInfo.textContent = "";
        dyeInfo.append(h("summary", null, "Fluorophore database (approximate values)"),
          h("div", { class: "table-wrap" }, h("table", null,
            h("thead", null, h("tr", null, ["Dye", "Laser", "Excitation / emission peak (nm)", "Detector (nm)", "Brightness 1-5", "Tandem"].map((t) => h("th", null, t)))),
            h("tbody", null, FP.DYES.map((d) => {
              const det = FP.detectorFor(d, {});
              const ex = d.ex.reduce((m, c) => (c.w * 1 > m.w ? c : m), d.ex[0]).p;
              const em = d.em.reduce((m, c) => (c.w > m.w ? c : m), d.em[0]).p;
              const yg = d.det[561] ? " (561: " + d.det[561].c + "/" + d.det[561].w + ")" : "";
              return h("tr", null, h("td", null, d.name), h("td", null, String(d.laser)), h("td", null, ex + " / " + em),
                h("td", null, det.c + "/" + det.w + yg), h("td", null, String(d.brightness)), h("td", null, d.tandem ? "yes" : ""));
            })))),
          h("p", { class: "fig-hint" }, "Peaks and detector filters are typical catalogue values rounded; brightness is a qualitative 1-5 grade (5 brightest) and varies with vendor, clone and antigen density. Treat all of it as a starting point and check your own instrument configuration and the vendor spectrum viewer."));
      }

      function update() {
        const o = opts();
        const cs = st.channels.map(FP.normaliseChannel);
        const M = FP.spilloverMatrix(st.channels, o);
        stage.textContent = ""; notes.textContent = ""; svg = null;
        if (cs.length < FP.MIN_CHANNELS) { stage.appendChild(h("p", { class: "fig-error" }, "Add at least two channels.")); return; }
        svg = drawMatrix(M, cs);
        stage.appendChild(svg);

        const sc = FP.scorePanel(st.channels, o);
        const alerts = FP.panelAlerts(st.channels, o).map((a) => ({ level: a.level, text: a.text }));
        const cl = FP.compensationChecklist(st.channels, o);
        const worst = sc.worst[0];
        notes.append(
          h("div", { class: "card" }, h("strong", null, "Panel score " + sc.score + " / 100 (" + sc.grade + ")"),
            h("p", { class: "fig-hint" }, "A rough ranking of how forgiving the panel is: spillover into low-abundance markers from bright dyes costs the most. "
              + (worst ? "Worst estimated pair: " + cs[worst.from].dye.name + " → " + cs[worst.to].dye.name + " " + FP.pct(worst.spill) + "."
                : "No pair above 1% spillover."))),
          XK.benchAlerts(alerts) || h("p", { class: "fig-hint" }, "No bench alerts for this panel."));
        buildChecklist(cl);
        const fEl = XK.formulaBar(FP.summaryLine(st.channels, o));
        if (fEl) notes.appendChild(fEl);
      }

      F.frame(root, {
        controls: [
          h("section", { class: "card fig-data" },
            h("p", { class: "fig-hint" }, "Choose 2 to 8 channels. Abundance is how strongly the antigen is expressed: High, Medium, Low, or Tertiary (the lowest tier: rare or very dim)."),
            rowsHost,
            h("p", { class: "tally-actions" }, add, reset),
            ygBox),
        ],
        stage: [stage, F.exportBar(() => svg || h("svg"), "flow-spillover-matrix"), notes, check, dyeInfo],
      });

      buildDyeInfo();
      buildRows();
      update();
    },
  });
})(window.XK);
