/*
 * Xook - FCS suite glue: the Panel stage and the Stain Index view (Results stage) of the FCS workbench.
 *
 * The two views mount the existing Flow cytometry panel & compensation tool and the Flow cytometry MFI
 * calculator unchanged; this file only adds the two hand-overs between them and the loaded .fcs samples:
 *   - matchDye / panelFromFcs: read fluorophores, antigens and the $SPILLOVER matrix of a loaded sample.
 *   - applyPlan: turn the panel matrix (plus the cells you chose) into a compensation matrix that goes
 *     through the workbench's normal compensation path.
 *   - populationStats: median / geometric mean MFI, robust SD, Stain Index and signal-to-noise of one
 *     channel for a positive and a negative gate.
 * Honesty: a $SPILLOVER value in a file is a measurement made by the acquisition software; a panel value
 * that nobody typed is a model estimate. Applying keeps the two apart (see applyPlan `mode`).
 *
 * The pure functions need XK.flowPanel and XK.fcsGate only; the mount functions also need the DOM.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  // ---------------------------------------------------------------- dye matching
  const norm = (s) => String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9.]/g, "");
  // Normalised spellings of every dye in XK.flowPanel.DYES (ids are the keys).
  const ALIAS = {
    "BV421": ["bv421", "brilliantviolet421"],
    "Pacific Blue": ["pacificblue", "pacblue"],
    "FITC": ["fitc"],
    "AF488": ["af488", "alexafluor488", "alexa488"],
    "PE": ["pe", "rpe", "rphycoerythrin"],
    "PE-Texas Red": ["petexasred", "petr"],
    "PerCP-Cy5.5": ["percpcy5.5", "percpcy55", "percp5.5", "percp"],
    "PE-Cy7": ["pecy7"],
    "APC": ["apc"],
    "AF647": ["af647", "alexafluor647", "alexa647"],
    "APC-Cy7": ["apccy7"],
  };
  const LOOKUP = {};
  Object.keys(ALIAS).forEach((id) => ALIAS[id].forEach((a) => { LOOKUP[a] = id; }));

  /** Split a name into words; detector suffixes -A / -H / -W are dropped from the last word. */
  function words(text) {
    return String(text == null ? "" : text).split(/[\s/,;:|_]+/).filter(Boolean)
      .map((w) => w.replace(/-(a|h|w)$/i, ""));
  }

  /**
   * Find a known fluorophore in a channel name or stain name ("CD4 PE-Cy7", "Alexa Fluor 488", "FITC-A").
   * Returns {dye: id, antigen: the remaining words} or null. Words are tried as 1-3 word runs, longest first.
   */
  function dyeInText(text) {
    const w = words(text);
    for (let len = Math.min(3, w.length); len >= 1; len--) {
      for (let at = 0; at + len <= w.length; at++) {
        const id = LOOKUP[norm(w.slice(at, at + len).join(""))];
        if (id) return { dye: id, antigen: w.slice(0, at).concat(w.slice(at + len)).join(" ").trim() };
      }
    }
    return null;
  }

  /** Match one FCS channel ({name, stain}) to a dye of the panel database. Stain name first, then detector name. */
  function matchDye(ch) {
    if (!ch) return null;
    const fromStain = ch.stain ? dyeInText(ch.stain) : null;
    if (fromStain) return fromStain;
    const fromName = dyeInText(ch.name);
    // The dye is in the detector name ($PnN) and the stain ($PnS) names only the antigen.
    if (fromName && ch.stain && norm(ch.stain) !== norm(ch.name)) fromName.antigen = ch.stain.trim();
    return fromName;
  }

  const isFluor = (c) => !!c && !c.isScatter && !c.isTime && !c.synthetic;

  // ---------------------------------------------------------------- FCS -> panel
  /**
   * Read a panel from a loaded sample: every fluorescence channel whose name or stain names a known dye
   * (first channel per dye, at most MAX_CHANNELS). `spill` is {names, matrix} (fractions, row = stain). The result carries
   * `overrides` in percent, keyed "FROM>TO" by dye id, for every pair of recognised channels the matrix covers.
   */
  function panelFromFcs(ds, spill) {
    const FP = XK.flowPanel, out = { channels: [], overrides: {}, unmatched: [], skipped: 0, nValues: 0 };
    const seen = new Set();
    (ds && ds.channels || []).filter(isFluor).forEach((c) => {
      const m = matchDye(c);
      if (!m || seen.has(m.dye)) { if (!m) out.unmatched.push(c.label || c.name); return; }
      if (out.channels.length >= FP.MAX_CHANNELS) { out.skipped++; return; }
      seen.add(m.dye);
      out.channels.push({ dye: m.dye, antigen: m.antigen, abundance: "Medium", fcs: c.name });
    });
    if (spill && spill.names && spill.matrix) {
      out.channels.forEach((a, i) => out.channels.forEach((b, j) => {
        if (i === j) return;
        const r = spill.names.indexOf(a.fcs), c = spill.names.indexOf(b.fcs);
        if (r < 0 || c < 0) return;
        const v = spill.matrix[r] && spill.matrix[r][c];
        if (typeof v !== "number" || !isFinite(v)) return;
        out.overrides[FP.overrideKey(a.dye, b.dye)] = Math.round(Math.min(1, Math.max(0, v)) * 10000) / 100;
        out.nValues++;
      }));
    }
    return out;
  }

  // ---------------------------------------------------------------- panel -> FCS
  /** Label shown on FCS axes for a panel channel: "Fluorophore \u00b7 Antigen" (the dye alone without an antigen). */
  function channelLabel(dyeName, antigen) { return antigen ? dyeName + " \u00b7 " + antigen : dyeName; }

  /**
   * Turn the panel into a compensation matrix for the workbench.
   *   channels  panel channels [{dye, antigen, abundance}]
   *   overrides cells typed or imported (percent, "FROM>TO")
   *   mapping   FCS channel name per panel channel ("" = not mapped)
   *   base      matrix of the loaded sample {names, matrix} (fractions) or null; cells that are not applied keep its values
   *   mode      "edited" (default): only cells that were typed or imported replace the base; "all": the whole panel
   *             matrix, including model estimates, replaces it
   * Returns {names, matrix, labels, nCells, nEstimate, warnings, error}; matrix values are fractions, diagonal 1.
   */
  function applyPlan(spec) {
    const FP = XK.flowPanel, channels = spec.channels || [], mapping = spec.mapping || [];
    const mode = spec.mode === "all" ? "all" : "edited";
    const o = { overrides: spec.overrides || {}, yg: !!spec.yg };
    const used = mapping.filter(Boolean);
    if (used.length < 2) return { error: "Map at least two panel channels to FCS detectors." };
    if (new Set(used).size !== used.length) return { error: "Two panel channels point at the same FCS detector." };
    const M = FP.spilloverMatrix(channels, o), custom = FP.customCells(channels, o);
    const names = spec.base ? spec.base.names.slice() : [];
    const matrix = spec.base ? spec.base.matrix.map((r) => r.slice()) : [];
    const at = (nm) => {
      let k = names.indexOf(nm);
      if (k >= 0) return k;
      k = names.length; names.push(nm);
      matrix.forEach((r) => r.push(0));
      matrix.push(names.map((_, j) => (j === k ? 1 : 0)));
      return k;
    };
    let nCells = 0, nEstimate = 0;
    channels.forEach((a, i) => channels.forEach((b, j) => {
      if (i === j || !mapping[i] || !mapping[j] || M[i][j] == null) return;
      if (mode === "edited" && !custom[i][j]) return;
      matrix[at(mapping[i])][at(mapping[j])] = M[i][j] / 100;
      nCells++;
      if (!custom[i][j]) nEstimate++;
    }));
    // Detectors that were mapped but received no cell still need a row so the label and matrix names line up.
    used.forEach(at);
    const labels = {};
    const cs = channels.map(FP.normaliseChannel);
    cs.forEach((c, i) => { if (mapping[i] && c.dye) labels[mapping[i]] = { label: channelLabel(c.dye.name, c.antigen), stain: c.antigen || c.dye.name }; });
    const warnings = [];
    if (!nCells) warnings.push("No cell was applied: " + (mode === "edited" ? "nothing in the panel was typed or imported, so the compensation matrix is unchanged. Choose the whole panel matrix to use model estimates." : "no pair of mapped channels."));
    if (nEstimate) warnings.push(nEstimate + " applied cell" + (nEstimate === 1 ? " is a model estimate" : "s are model estimates") + ", not a measurement.");
    return { names, matrix, labels, nCells, nEstimate, warnings, mode };
  }

  // ---------------------------------------------------------------- MFI / Stain Index
  function sortedFor(col, mask) {
    let n = 0;
    for (let i = 0; i < col.length; i++) if (!mask || mask[i]) n++;
    const out = new Float64Array(n);
    let k = 0;
    for (let i = 0; i < col.length; i++) if (!mask || mask[i]) out[k++] = col[i];
    return out.sort();
  }

  /**
   * One channel, one positive and one negative population (masks of the same events). `stat` is "median" or "gmean"
   * and sets the MFI shown, the fold change and the signal-to-noise numerator. The Stain Index always uses medians:
   *   SI  = (median pos - median neg) / (2 x rSD neg),   rSD = 1.4826 x MAD of the negative events
   *   S/N = (MFI pos - MFI neg) / rSD neg
   * SI and S/N are NaN with fewer than 30 events on either side or a zero negative spread.
   */
  function populationStats(col, posMask, negMask, stat) {
    const G = XK.fcsGate;
    const sp = G.channelStats(col, posMask), sn = G.channelStats(col, negMask);
    const rs = G.robustScale(sortedFor(col, negMask));
    const g = stat === "gmean";
    const mfiPos = g ? sp.gmean : sp.median, mfiNeg = g ? sn.gmean : sn.median;
    const ok = sp.n >= 30 && sn.n >= 30 && rs.rsd > 0;
    return { nPos: sp.n, nNeg: sn.n, mfiPos, mfiNeg, rsdNeg: rs.rsd,
      si: ok ? (sp.median - sn.median) / (2 * rs.rsd) : NaN,
      snr: ok ? (mfiPos - mfiNeg) / rs.rsd : NaN,
      fold: mfiNeg > 0 && isFinite(mfiPos) ? mfiPos / mfiNeg : NaN };
  }

  // ---------------------------------------------------------------- loading the two stand-alone tools
  const pending = {};
  /** Resolve the definition of a registered tool, loading its script first when it is not on the page yet. */
  function ensureTool(id) {
    const have = () => (XK.toolDefs || {})[id];
    if (have()) return Promise.resolve(have());
    if (pending[id]) return pending[id];
    return (pending[id] = new Promise((resolve, reject) => {
      const el = document.createElement("script");
      el.src = "js/tools/" + id + ".js" + (XK.buildId ? "?v=" + XK.buildId : "");
      el.onload = () => (have() ? resolve(have()) : reject(new Error(id + " did not register")));
      el.onerror = () => { delete pending[id]; reject(new Error("js/tools/" + id + ".js could not be downloaded")); };
      document.head.appendChild(el);
    }));
  }

  // ---------------------------------------------------------------- views
  const fnum = (v, d) => (isFinite(v) ? (Math.abs(v) >= 1000 ? v.toFixed(0) : v.toFixed(d == null ? 1 : d)) : "\u2013");

  /**
   * Panel stage. `ctx` is supplied by the FCS workbench:
   *   tubes(), activeTube(), activeMatrix(), apply(spec) -> {ok, error, tubes}, undo(), canUndo(), goSetup().
   * Returns {refresh, accept}.
   */
  function mountPanel(host, ctx) {
    const { h } = XK.ui, FP = XK.flowPanel;
    const PANEL = "flow-panel";
    const state = { mapByDye: {}, mode: "edited" };
    const status = h("p", { class: "fig-hint", role: "status" });
    const importBtn = h("button", { type: "button", class: "btn", title: "Read the dyes and the spillover matrix of the sample on screen" }, "Import from Loaded FCS");
    const panelHost = h("div", { class: "fcs-suite-tool" });
    const applyHost = h("div", { class: "card fcs-suite-card" });

    // ---- Spillover spreading (SSM) heatmap beside the spillover matrix ----
    const ssmCard = h("div", { class: "card fcs-ssm-card" });
    const ssmState = { on: false, src: "model" };
    const heatCell = (v, mx) => {
      const f = v != null && isFinite(v) && mx > 0 ? v / mx : 0;
      return h("td", { style: "text-align:right;background:hsl(8,75%," + Math.round(97 - 52 * f) + "%);color:" + (f > 0.6 ? "#fff" : "#111") }, v != null && isFinite(v) ? (+v.toFixed(2)).toString() : "\u2013");
    };
    function buildSsm() {
      ssmCard.textContent = "";
      const measured = ctx.measuredSsm ? ctx.measuredSsm() : null;
      if (ssmState.src === "measured" && !measured) ssmState.src = "model";
      const tog = h("button", { type: "button", class: "btn" + (ssmState.on ? " btn-primary" : ""), "aria-pressed": ssmState.on ? "true" : "false",
        title: "Show or hide the spillover spreading heatmap" }, "Spillover Spreading (SSM) Heatmap");
      tog.addEventListener("click", () => { ssmState.on = !ssmState.on; buildSsm(); });
      ssmCard.appendChild(h("p", { class: "tally-actions" }, tog));
      if (!ssmState.on) return;
      let names, matrix, kind;
      if (ssmState.src === "measured" && measured) { names = measured.names; matrix = measured.matrix; kind = "measured"; }
      else {
        const d = store().data, cs = (d.channels || []).map(FP.normaliseChannel);
        if (cs.length < FP.MIN_CHANNELS || cs.some((c) => !c.dye)) { ssmCard.appendChild(h("p", { class: "fig-hint" }, "Choose a dye for every channel to see the spreading estimate.")); return; }
        matrix = FP.shotNoiseSpread(FP.spilloverMatrix(d.channels, { yg: !!d.yg, overrides: d.overrides }));
        names = cs.map((c) => channelLabel(c.dye.name, c.antigen)); kind = "model";
      }
      if (measured) {
        const src = h("select", { "aria-label": "SSM source" }, [h("option", { value: "model" }, "Model estimate from this panel"), h("option", { value: "measured" }, "Measured from single-stain FCS samples")]);
        src.value = ssmState.src; src.addEventListener("change", () => { ssmState.src = src.value; buildSsm(); });
        ssmCard.appendChild(h("label", { class: "fcs-suite-lbl" }, h("span", null, "Source"), src));
      }
      let mx = 0;
      matrix.forEach((r) => r.forEach((v) => { if (v != null && isFinite(v) && v > mx) mx = v; }));
      ssmCard.appendChild(h("div", { class: "table-wrap" }, h("table", { class: "fcs-matrix fcs-ssm" },
        h("thead", null, h("tr", null, h("th", null, "Stain \u2192 detector"), names.map((n) => h("th", null, n)))),
        h("tbody", null, matrix.map((r, i) => h("tr", null, h("th", null, names[i]), r.map((v) => heatCell(v, mx))))))));
      ssmCard.appendChild(h("p", { class: "fig-hint fcs-scope-line" }, kind === "model"
        ? "Scope: a relative index, \u221a(spillover fraction), for ranking detector pairs by photon shot-noise spreading risk (Roederer 2001; the SSM itself is Nguyen et al. 2013). It is a model estimate from the panel matrix above, not a measured SSM, and it ignores detector noise and voltages. Use single-stain controls of your own run for the measured value."
        : "Measured SSM from the single-stain FCS samples (Nguyen et al. 2013): \u221a(\u03c3\u00b2pos,P \u2212 \u03c3\u00b2neg,P) / \u221a(MFIpos,C \u2212 MFIneg,C), computed in QC diagnostics; it needs a bright positive per control and compensated values."));
      const csv = h("button", { type: "button", class: "btn" }, "Export SSM (.csv)");
      csv.addEventListener("click", () => XK.data.download(kind === "model" ? "panel-ssm-model.csv" : "fcs-ssm.csv", XK.fcsGate.ssmCSV({ names, matrix: matrix.map((r) => r.map((v) => (v == null ? NaN : v))) }), "text/csv;charset=utf-8"));
      ssmCard.appendChild(h("p", { class: "tally-actions" }, csv));
    }

    const sel = (opts, value, label) => {
      const s = h("select", { "aria-label": label }, opts.map((o) => h("option", { value: o.value }, o.label)));
      s.value = value; return s;
    };
    const store = () => XK.store(PANEL, { channels: FP.EXAMPLE.map((c) => Object.assign({}, c)), yg: false });

    function mountTool() {
      return ensureTool(PANEL).then((def) => {
        panelHost.textContent = ""; def.render(panelHost);
        const stage = panelHost.querySelector(".fig-main > .fig-stage");
        if (stage) stage.after(ssmCard); else panelHost.appendChild(ssmCard);
        buildApply(); buildSsm();
      })
        .catch((e) => { panelHost.textContent = ""; panelHost.appendChild(h("p", { class: "fig-error" }, e.message)); });
    }

    function importFromFcs() {
      const t = ctx.activeTube();
      if (!t) { status.textContent = "Load an FCS sample first."; return; }
      const plan = panelFromFcs(t.ds, ctx.activeMatrix());
      if (plan.channels.length < FP.MIN_CHANNELS) {
        status.textContent = "Fewer than two fluorophores of the panel database were recognised in " + t.name
          + (plan.unmatched.length ? " (not recognised: " + plan.unmatched.slice(0, 6).join(", ") + ")" : "") + ". Name the dyes in the stain ($PnS) field or build the panel by hand.";
        return;
      }
      const s = store();
      s.data.channels = plan.channels.map((c) => ({ dye: c.dye, antigen: c.antigen, abundance: c.abundance }));
      s.data.overrides = plan.overrides;
      s.touch();
      state.mapByDye = {};
      plan.channels.forEach((c) => { state.mapByDye[c.dye] = c.fcs; });
      const src = ctx.sourceOfMatrix ? ctx.sourceOfMatrix() : "the matrix of the sample";
      status.textContent = "Imported " + plan.channels.length + " channels from " + t.name + ". "
        + (plan.nValues ? plan.nValues + " spillover values come from " + src + " (a measurement made outside Xook) and show as typed values; cells the file does not cover remain model estimates."
          : "The sample has no spillover matrix, so every cell is still a model estimate.")
        + (plan.skipped ? " " + plan.skipped + " further recognised channel(s) were left out (panel limit " + FP.MAX_CHANNELS + ")." : "")
        + (plan.unmatched.length ? " Not recognised: " + plan.unmatched.slice(0, 6).join(", ") + "." : "");
      mountTool();
    }

    /** Draw the mapping card again (detector labels change with every apply and undo); `said` is the line shown under its buttons. */
    function buildApply(said) {
      applyHost.textContent = "";
      const t = ctx.activeTube(), data = store().data;
      const channels = (data.channels || []).map((c) => Object.assign({}, c));
      const cs = channels.map(FP.normaliseChannel);
      const fl = t ? t.ds.channels.filter(isFluor) : [];
      const opts = [{ value: "", label: "not mapped" }].concat(fl.map((c) => ({ value: c.name, label: c.label || c.name })));
      const guess = (c, i) => {
        const prev = state.mapByDye[channels[i].dye];
        if (prev && fl.some((f) => f.name === prev)) return prev;
        const hit = fl.find((f) => { const m = matchDye(f); return m && m.dye === channels[i].dye; });
        return hit ? hit.name : "";
      };
      const sels = cs.map((c, i) => sel(opts, guess(c, i), "FCS detector for panel channel " + (i + 1)));
      const modeSel = sel([{ value: "edited", label: "Cells you typed or imported (keep the file matrix elsewhere)" }, { value: "all", label: "Whole panel matrix (includes model estimates)" }], state.mode, "Cells to apply");
      modeSel.addEventListener("change", () => { state.mode = modeSel.value; });
      const msg = h("p", { class: "fig-hint", role: "status" }, said || "");
      const go = h("button", { type: "button", class: "btn btn-primary" }, "Apply Panel & Matrix to FCS");
      const undo = h("button", { type: "button", class: "btn", disabled: ctx.canUndo() ? null : "" }, "Undo last apply");
      const back = h("button", { type: "button", class: "btn btn-arrow" }, "Continue to Set up");
      go.disabled = !t || cs.filter((c) => c.dye).length < 2;
      go.addEventListener("click", () => {
        const mapping = sels.map((s) => s.value);
        mapping.forEach((m, i) => { if (m && channels[i]) state.mapByDye[channels[i].dye] = m; });
        const base = ctx.activeMatrix();
        const plan = applyPlan({ channels, overrides: data.overrides, yg: data.yg, mapping, base, mode: state.mode });
        if (plan.error) { msg.textContent = plan.error; return; }
        const res = ctx.apply({ names: plan.names, matrix: plan.matrix, labels: plan.labels,
          note: plan.nCells + " cell" + (plan.nCells === 1 ? "" : "s") + (plan.mode === "all" ? " (whole panel)" : " (typed or imported)") });
        if (!res.ok) { msg.textContent = "Not applied: " + res.error; return; }
        buildApply("Applied to " + res.tubes + " FCS sample" + (res.tubes === 1 ? "" : "s") + ": compensation is on and uses this matrix; axis labels read Fluorophore \u00b7 Antigen. "
          + plan.warnings.join(" "));
      });
      undo.addEventListener("click", () => { ctx.undo(); buildApply("Restored the matrix, compensation setting and channel labels from before the last apply."); });
      back.addEventListener("click", () => ctx.goSetup());
      importBtn.disabled = !t;
      applyHost.append(
        h("strong", { style: "display:block;margin-bottom:.4rem" }, "Apply to the loaded FCS samples"),
        h("p", { class: "fig-hint" }, t ? "Detectors of " + t.name + ". Match each panel channel to the detector that carries it."
          : "The plan needs no file. Once .fcs files are open in Set up, map each dye to its detector here and use this matrix for compensation."),
        t ? h("div", null,
        h("div", { class: "table-wrap" }, h("table", null,
          h("thead", null, h("tr", null, ["Panel channel", "FCS detector"].map((x) => h("th", null, x)))),
          h("tbody", null, cs.map((c, i) => h("tr", null,
            h("td", null, c.dye ? channelLabel(c.dye.name, c.antigen) : "no dye"), h("td", null, sels[i])))))),
        h("label", { class: "fcs-suite-lbl" }, h("span", null, "Cells to apply"), modeSel)) : null,
        h("p", { class: "tally-actions" }, t ? go : null, t ? undo : null, back), msg,
        h("p", { class: "fig-hint fcs-scope-line" }, "Scope: this matrix is a model estimate (rounded spectra, assumed tandem leak) unless a cell was typed or imported from a file. Compensation from single-stain controls of your own run is the measured route; applied cells go through the usual compensation path and can be undone."));
    }

    importBtn.addEventListener("click", importFromFcs);
    host.classList.add("fcs-split", "fcs-split-panel");
    host.append(
      h("div", { class: "card fcs-suite-card" },
        h("p", { class: "fig-hint" }, "Plan dyes and spillover before the experiment, or read them from an open sample. Samples and gates stay as they are."),
        h("p", { class: "tally-actions" }, importBtn), status),
      panelHost, applyHost);
    mountTool();
    // The mounted tool saves every edit to its store: rebuild the mapping table after any interaction inside it.
    const later = () => setTimeout(() => { buildApply(); buildSsm(); }, 0);
    panelHost.addEventListener("change", later);
    panelHost.addEventListener("click", later);

    return {
      refresh: () => { buildApply(); buildSsm(); },
      /** Take a panel handed over from the stand-alone tool: {channels, overrides, yg}. */
      accept(p) {
        const s = store();
        s.data.channels = (p.channels || []).map((c) => ({ dye: c.dye, antigen: c.antigen || "", abundance: c.abundance || "Medium" }));
        s.data.overrides = FP.sanitiseOverrides(p.overrides); s.data.yg = !!p.yg;
        s.touch(); mountTool();
      },
    };
  }

  /**
   * Stain Index view of the Results stage. `ctx`: tubes(), gates(), columns(t), mask(t, gateId), parentOf(gateId), fluor(ds), activeTube(),
   * gate() / setGate(id) and channel() / setChannel(name), which are shared with the by-condition view.
   * The hand calculator (the stand-alone MFI tool, with cells per microlitre from counting beads) sits in a fold below.
   * Returns {refresh, accept}.
   */
  function mountMfi(host, ctx) {
    const { h } = XK.ui;
    const MFI = "flow-cytometry-mfi";
    const optSel = (label) => { const s = h("select", { "aria-label": label }); s.setAttribute("data-no-remember", "1"); return s; };
    const posSel = optSel("Positive population"), negSel = optSel("Negative population"), chSel = optSel("Fluorescence channel"), statSel = optSel("MFI statistic");
    [["median", "median"], ["gmean", "geometric mean"]].forEach(([v, l]) => statSel.appendChild(h("option", { value: v }, l)));
    const sentence = h("div", { class: "fcs-sentence" }, h("span", null, "Compare"), posSel, h("span", null, "with"), negSel, h("span", null, "in"), chSel, h("span", null, "by"), statSel);
    const out = h("div", { class: "fcs-res" }), calcHost = h("div", { class: "fcs-suite-tool" });
    const calcBox = h("details", { class: "card fcs-handcalc" }, h("summary", null, h("b", null, "Calculate by hand"), h("span", { class: "fig-hint" }, " type the MFI values yourself, or get cells/\u00b5L from counting beads")), calcHost);
    let lastRows = [];

    function fill(sel, items, want) {
      sel.textContent = "";
      items.forEach((it) => sel.appendChild(h("option", { value: it.value }, it.label)));
      sel.value = items.some((it) => it.value === want) ? want : (items[0] ? items[0].value : "");
    }
    function refresh() {
      const gates = ctx.gates(), t = ctx.activeTube(), neg = negSel.value;
      fill(posSel, gates.map((g) => ({ value: g.id, label: g.name })), ctx.gate());
      const parent = gates.find((g) => g.id === ctx.parentOf(posSel.value));
      fill(negSel, [{ value: "__rest", label: parent ? "the rest of " + parent.name : "all other events" }, { value: "__all", label: "all events" }]
        .concat(gates.filter((g) => g.id !== posSel.value).map((g) => ({ value: g.id, label: g.name }))), neg);
      fill(chSel, (t ? ctx.fluor(t.ds) : []).map((c) => ({ value: c.name, label: c.label || c.name })), ctx.channel());
      compute();
    }
    /** Mask of the negative events; "__rest" is the positive gate's parent population without the positive events. */
    function negMask(t, pos) {
      if (negSel.value === "__all") return null;
      if (negSel.value !== "__rest") return ctx.mask(t, negSel.value);
      const pid = ctx.parentOf(posSel.value), pm = pid ? ctx.mask(t, pid) : null, m = new Uint8Array(t.ds.count);
      for (let i = 0; i < m.length; i++) m[i] = (!pm || pm[i]) && !(pos && pos[i]) ? 1 : 0;
      return m;
    }
    function compute() {
      out.textContent = ""; lastRows = [];
      const tubes = ctx.tubes(), ready = tubes.length && posSel.value && chSel.value;
      sentence.hidden = !ready;
      if (!ready) {
        calcBox.open = calcBox.open || !tubes.length;
        out.appendChild(h("p", { class: "fig-hint" }, !tubes.length ? "No FCS sample is open. Calculate by hand below, or open .fcs files in Set up."
          : !posSel.value ? "Draw a gate on the positive population in Gate; its Stain Index in every sample appears here." : "These samples have no fluorescence channel."));
        return;
      }
      const rows = tubes.map((t) => {
        const ci = t.ds.channels.findIndex((c) => c.name === chSel.value);
        if (ci < 0) return { sample: t.name, missing: true };
        try {
          const col = ctx.columns(t)[ci], pos = ctx.mask(t, posSel.value);
          return Object.assign({ sample: t.name }, populationStats(col, pos, negMask(t, pos), statSel.value));
        } catch (e) { return { sample: t.name, missing: true }; }
      });
      lastRows = rows;
      const best = rows.reduce((b, r) => (isFinite(r.si) && (!b || r.si > b.si) ? r : b), null), multi = rows.length > 1;
      const calc = (r) => { const api = (XK.toolApi || {})[MFI]; if (api) api.set({ pos: r.mfiPos, neg: r.mfiNeg, sd: r.rsdNeg }); calcBox.open = true; calcBox.scrollIntoView({ block: "nearest" }); };
      const num = (v) => h("td", { class: "is-num" }, v);
      const bar = (r) => h("td", { class: "is-num fcs-si" }, h("span", { class: "fcs-si-bar", "aria-hidden": "true" }, h("i", { style: "width:" + (best && best.si > 0 && r.si > 0 ? Math.round((r.si / best.si) * 100) : 0) + "%" })), h("b", null, fnum(r.si, 2)));
      const head = ["Sample", "Stain Index", "S/N", "Fold change", "MFI pos.", "MFI neg.", "rSD neg.", "n pos.", "n neg.", ""];
      const csv = h("button", { type: "button", class: "btn" }, "Table (.csv)");
      csv.addEventListener("click", () => {
        const q = (v) => '"' + String(v).replace(/"/g, '""') + '"';
        const lines = [["Sample", "Channel", "Statistic", "n pos", "n neg", "MFI pos", "MFI neg", "rSD neg", "Stain Index", "S/N", "Fold change"].join(",")]
          .concat(lastRows.filter((r) => !r.missing).map((r) => [q(r.sample), q(chSel.value), statSel.value, r.nPos, r.nNeg, r.mfiPos, r.mfiNeg, r.rsdNeg, r.si, r.snr, r.fold].join(",")));
        XK.data.download("fcs-mfi-stain-index.csv", lines.join("\n"), "text/csv;charset=utf-8");
      });
      out.append(
        h("div", { class: "table-wrap" }, h("table", { class: "fcs-tt fcs-rt fcs-sitable" },
          h("thead", null, h("tr", null, head.map((x, i) => h("th", { class: i && i < 9 ? "is-num" : null }, x)))),
          h("tbody", null, rows.map((r) => r.missing
            ? h("tr", null, h("td", null, r.sample), h("td", { colspan: "9" }, "channel not in this sample"))
            : h("tr", { class: r === best && multi ? "is-best" : null },
              h("td", null, r.sample, r === best && multi ? h("span", { class: "fcs-si-best" }, "highest") : null), bar(r), num(fnum(r.snr, 2)), num(fnum(r.fold, 2)), num(fnum(r.mfiPos)), num(fnum(r.mfiNeg)), num(fnum(r.rsdNeg)),
              num(r.nPos.toLocaleString("en-US")), num(r.nNeg.toLocaleString("en-US")),
              h("td", null, (() => { const b = h("button", { type: "button", class: "fcs-link" }, "Use in calculator"); b.addEventListener("click", () => calc(r)); return b; })())))))),
        h("p", { class: "fig-hint fcs-scope-line" }, "SI = (median pos. \u2212 median neg.) / (2 \u00d7 rSD neg.), S/N = (MFI pos. \u2212 MFI neg.) / rSD neg., rSD = 1.4826 \u00d7 MAD, on linear values with the compensation now in use. Blank under 30 events on either side. Compare samples only at the same detector gains."),
        h("div", { class: "result-actions" }, csv));
    }
    posSel.addEventListener("change", () => { ctx.setGate(posSel.value); refresh(); });
    chSel.addEventListener("change", () => { ctx.setChannel(chSel.value); compute(); });
    [negSel, statSel].forEach((s) => s.addEventListener("change", compute));

    host.append(sentence, out, calcBox);
    ensureTool(MFI).then((def) => def.render(calcHost)).catch((e) => calcHost.appendChild(h("p", { class: "fig-error" }, e.message)));
    refresh();
    return {
      refresh,
      accept(p) { calcBox.open = true; ensureTool(MFI).then(() => { const api = (XK.toolApi || {})[MFI]; if (api) api.set(p); }); },
    };
  }

  XK.fcsSuite = { matchDye, dyeInText, panelFromFcs, applyPlan, channelLabel, populationStats, mountPanel, mountMfi, ensureTool };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.fcsSuite;
})(typeof globalThis !== "undefined" ? globalThis : this);
