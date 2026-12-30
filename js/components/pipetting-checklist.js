/*
 * Xook - Bench Pipetting Checklist & Tube Visualizer.
 *
 * One shared component for the solution, buffer and master mix calculators. For a finished recipe it
 *   - turns each reagent line into a tap-to-check row ("Added": muted, struck through, soft check badge),
 *     with a compact "Reset checks" button;
 *   - flags any single pipetting volume under 1.0 uL and offers a 1:10 pre-dilution toggle that shows
 *     the adjusted 10x volume and takes the extra diluent out of the water line;
 *   - warns when the total leaves the vessel it is mixed in (1.5 mL microcentrifuge tube, 0.2 mL PCR tube);
 *   - draws a schematic tube whose stacked layers are proportional to each volume, with a dashed line at
 *     the target total.
 *
 * The planning functions are pure (no DOM) so they can be unit tested. decorate() reads the amounts that
 * the result card already shows, so a tool needs no change to take part; a tool whose table does not read
 * as a recipe passes r.recipe = { components: [{ name, text, ul }], totalUl, reactionUl }.
 * Checks are kept in memory only (never stored), so a recalculation with the same amounts keeps them.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const MU = "\u00b5L";
  const LOW_UL = 1;
  const PRE_FACTOR = 10;

  // Tools that take part, and how their vessel is treated. vessel: "micro" warns above 1.5 mL;
  // noPre leaves the sub-microliter toggle to a tool that already has its own two-step plan.
  const TOOLS = {
    "pcr-mix": { vessel: "micro" },
    "transfection-mix": { vessel: "micro" },
    "dilution": { vessel: "micro", noPre: true },
    "serial-dilution": { noPre: true, rowChecks: true },
    "molarity": { noPre: true },
    "percent-molarity": { noPre: true },
    "buffers": {},
    "antibiotic-working": { noPre: true },
  };

  // ---------- amounts ----------
  const UNIT_UL = { "\u00b5l": 1, "\u03bcl": 1, "ul": 1, "ml": 1000, "l": 1e6 };
  const UNIT_MG = { "ng": 1e-6, "\u00b5g": 1e-3, "\u03bcg": 1e-3, "ug": 1e-3, "mg": 1, "g": 1000 };

  /** The leading amount of a cell: {ul} for a volume, {mg} for a mass, or null for any other text. */
  function parseAmount(text) {
    const m = String(text == null ? "" : text).replace(/\u00a0/g, " ").trim().match(/^(\d[\d,]*\.?\d*|\.\d+)\s*(\u00b5l|\u03bcl|ul|ml|l|ng|\u00b5g|\u03bcg|ug|mg|g)(?![a-z\u00b5\u03bc])/i);
    if (!m) return null;
    const v = parseFloat(m[1].replace(/,/g, "")), u = m[2].toLowerCase();
    if (!isFinite(v)) return null;
    return UNIT_UL[u] ? { ul: v * UNIT_UL[u] } : { mg: v * UNIT_MG[u] };
  }
  const TOTAL_RE = /^(total|final volume|final)\b/i;

  /** Plain volume text: 12.5 uL, or mL from 1000 uL up. */
  function fmtUl(ul) {
    if (ul >= 1000) return (+(ul / 1000).toPrecision(4)) + " mL";
    if (ul >= 10) return (+ul.toPrecision(4)) + " " + MU;
    return (+ul.toPrecision(3)) + " " + MU;
  }

  // ---------- roles and colours ----------
  const ROLE_RANK = { water: 0, buffer: 1, reagent: 2, enzyme: 3 };
  const COLORS = { water: "#BFDBFE", buffer: "#A7F3D0", reagent: "#FDE68A", enzyme: "#FBCFE8" };
  /** water/diluent at the base, then buffers, then primers and other reagents, enzymes on top. */
  function classify(name) {
    const n = String(name || "");
    if (/water|diluent|solvent|ddh2o|dh2o|balance|\bpbs\b|medium|\bto final\b/i.test(n)) return "water";
    if (/polymerase|enzyme|ligase|kinase|master mix|transfection reagent|\breagent\b|lipo|pei\b/i.test(n)) return "enzyme";
    if (/primer|template|dna|plasmid|probe|rna|stock|antibiotic|dye|sample/i.test(n)) return "reagent";
    return "buffer";
  }

  // ---------- planning ----------
  /**
   * rows: [{name, text, ul?}]. Returns { comps, totalUl } where a comp is
   * {name, text, ul|null, mg|null, role, total:false}; a "Total"/"Final volume" row only sets totalUl.
   */
  function plan(rows, hint) {
    const comps = [];
    let totalUl = null;
    (rows || []).forEach((r, i) => {
      const name = String(r.name == null ? "" : r.name).replace(/\s+/g, " ").trim();
      if (!name) return;
      const amt = r.noTube ? null : r.ul != null ? { ul: r.ul } : parseAmount(r.text);
      if (TOTAL_RE.test(name)) { if (amt && amt.ul != null) totalUl = amt.ul; return; }
      comps.push({ name, text: String(r.text == null ? "" : r.text), ul: amt && amt.ul != null ? amt.ul : null,
        mg: amt && amt.mg != null ? amt.mg : null, role: classify(name), index: i });
    });
    const sum = comps.reduce((s, c) => s + (c.ul || 0), 0);
    const hinted = hint && hint.totalUl > 0 ? hint.totalUl : null;
    return { comps, totalUl: totalUl != null ? totalUl : hinted != null ? hinted : (sum > 0 ? sum : null), sumUl: sum };
  }

  /** The line that carries the water or diluent a pre-dilution takes its extra volume from. */
  function diluentIndex(comps) {
    let best = -1;
    comps.forEach((c, i) => { if (c.ul != null && c.role === "water" && (best < 0 || c.ul > comps[best].ul)) best = i; });
    return best;
  }

  /**
   * Apply 1:10 pre-dilution to the named components. A pre-diluted line is pipetted at 10x its volume, and
   * the 9x extra volume that carries comes out of the diluent line (never below zero).
   * Returns { comps, notes } with each changed comp marked pre:true and orig kept.
   */
  function predilute(comps, names) {
    const out = comps.map((c) => Object.assign({}, c));
    const notes = [];
    const di = diluentIndex(out);
    (names || []).forEach((nm) => {
      const c = out.find((x) => x.name === nm && x.ul != null && x.ul > 0 && x.ul < LOW_UL);
      if (!c) return;
      const extra = c.ul * (PRE_FACTOR - 1);
      if (di >= 0 && out[di] !== c && out[di].ul - extra >= 0) {
        out[di].ul -= extra; out[di].adj = true;
      } else if (di >= 0 && out[di] !== c) { notes.push(c.name + ": the diluent line is too small to give up " + fmtUl(extra) + "."); return; }
      c.orig = c.ul; c.ul = c.ul * PRE_FACTOR; c.pre = true;
    });
    return { comps: out, notes };
  }
  const canPredilute = (comps, c) => {
    const di = diluentIndex(comps);
    return di < 0 || comps[di] === c || comps[di].ul - c.ul * (PRE_FACTOR - 1) >= 0;
  };
  const isLow = (c) => c.ul != null && c.ul > 0 && c.ul < LOW_UL;

  // ---------- vessels ----------
  const TUBES = [
    { id: "pcr", label: "0.2 mL PCR tube", cap: 200, w: 30, body: 58, cone: 30 },
    { id: "micro", label: "1.5 mL microcentrifuge tube", cap: 1500, w: 40, body: 70, cone: 36 },
    { id: "c15", label: "15 mL conical tube", cap: 15000, w: 36, body: 84, cone: 24 },
    { id: "c50", label: "50 mL conical tube", cap: 50000, w: 44, body: 78, cone: 28 },
  ];
  /** The vessel to draw: the 1.5 mL tube up to 1.5 mL, then conical tubes; null above 50 mL (a bottle, not a tube). */
  function tubeFor(totalUl, kind) {
    if (!(totalUl > 0)) return null;
    if (kind === "pcr") return TUBES[0];
    return TUBES.slice(1).find((t) => totalUl <= t.cap) || null;
  }
  const num = (n) => Number(n).toLocaleString("en-US", { maximumFractionDigits: 1 });
  /** Capacity notes: the mixing tube (micro vessel only) and a single reaction in a PCR tube. */
  function capacityWarnings(o) {
    const out = [];
    o = o || {};
    if (o.vessel === "micro" && o.totalUl > 1500)
      out.push("Total " + num(o.totalUl) + " " + MU + " is more than a 1.5 mL microcentrifuge tube holds (1,500 " + MU + "). Split it across tubes or mix in a conical tube.");
    if (o.reactionUl > 200)
      out.push("A " + num(o.reactionUl) + " " + MU + " reaction is more than a 0.2 mL PCR tube holds (200 " + MU + "). Use a larger tube or split the reaction.");
    return out;
  }

  // ---------- tube drawing ----------
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  /**
   * Schematic tube as an SVG string. Layers stack from the bottom (water, buffers, reagents, enzymes) in
   * proportion to their volume; the dashed line is the target total. Heights are proportional to volume
   * relative to the total, not to the vessel scale.
   */
  function tubeSvg(comps, totalUl, tube) {
    const W = 118, H = 150, cx = 30, top = 22;
    const w = tube.w, half = w / 2, bodyEnd = top + tube.body, tip = bodyEnd + tube.cone, tipHalf = Math.max(3, half * 0.22);
    const x0 = cx - half, x1 = cx + half;
    const inner = "M" + x0 + " " + top + " L" + x0 + " " + bodyEnd + " L" + (cx - tipHalf) + " " + tip + " Q" + cx + " " + (tip + 4) + " " + (cx + tipHalf) + " " + tip
      + " L" + x1 + " " + bodyEnd + " L" + x1 + " " + top + " Z";
    const fillTop = top + 10, fillH = tip - fillTop;                 // the total fills the same share of every tube
    const layers = comps.filter((c) => c.ul > 0).slice().sort((a, b) => ROLE_RANK[a.role] - ROLE_RANK[b.role]);
    const sum = layers.reduce((s, c) => s + c.ul, 0) || 1;
    const scale = Math.max(totalUl || sum, sum);
    let y = tip, rects = "";
    layers.forEach((c) => {
      const hgt = fillH * c.ul / scale;
      y -= hgt;
      rects += '<rect x="' + (x0 - 1) + '" y="' + y.toFixed(2) + '" width="' + (w + 2) + '" height="' + (hgt + 0.4).toFixed(2) + '" fill="' + COLORS[c.role] + '"'
        + (c.pre ? ' data-pre="1"' : "") + "><title>" + esc(c.name + ": " + fmtUl(c.ul)) + "</title></rect>";
      if (hgt > 0.8) rects += '<line x1="' + (x0 - 1) + '" x2="' + (x1 + 1) + '" y1="' + y.toFixed(2) + '" y2="' + y.toFixed(2) + '" stroke="#FFFFFF" stroke-width="0.8" opacity="0.9"/>';
    });
    const targetY = tip - fillH * (totalUl || sum) / scale;
    const over = totalUl > tube.cap;
    return '<svg class="pc-tube-svg" viewBox="0 0 ' + W + " " + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="Tube fill: '
      + esc(layers.map((c) => c.name + " " + fmtUl(c.ul)).join(", ") || "no liquid volumes") + '">'
      + '<defs><clipPath id="pc-clip"><path d="' + inner + '"/></clipPath></defs>'
      + '<rect x="' + (x0 - 3) + '" y="' + (top - 9) + '" width="' + (w + 6) + '" height="9" rx="2.5" fill="#F1F5F9" stroke="#CBD5E1" stroke-width="1"/>'
      + '<g clip-path="url(#pc-clip)">' + rects + "</g>"
      + '<path d="' + inner + '" fill="none" stroke="#94A3B8" stroke-width="1.4" stroke-linejoin="round"/>'
      + '<line class="pc-meniscus" x1="' + (x0 - 5) + '" x2="' + (x1 + 5) + '" y1="' + targetY.toFixed(2) + '" y2="' + targetY.toFixed(2) + '" stroke="'
      + (over ? "#B45309" : "#1E293B") + '" stroke-width="1" stroke-dasharray="3 2"/>'
      + '<text x="' + (x1 + 8) + '" y="' + (targetY + 3).toFixed(2) + '" font-size="9.5" fill="#1E293B" class="pc-tube-total">' + esc(fmtUl(totalUl || sum)) + "</text>"
      + "</svg>";
  }

  // ---------- state (memory only) ----------
  const doneByTool = {}, preByTool = {};
  const keyOf = (c) => c.name.toLowerCase() + "|" + c.text.replace(/\s+/g, " ").trim();
  const setOf = (m, id) => m[id] || (m[id] = new Set());

  // ---------- DOM ----------
  const SVG_CHECK = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function readRows(el, toolId, r) {
    if (r && r.recipe && Array.isArray(r.recipe.components)) {
      return { rows: r.recipe.components.map((c) => ({ name: c.name, text: c.text != null ? c.text : (c.ul != null ? fmtUl(c.ul) : ""), ul: c.ul })), cells: null, hint: r.recipe };
    }
    const table = el.querySelector(".table-wrap table");
    if (table) {
      const trs = Array.from(table.querySelectorAll("tbody tr"));
      const cols = Math.max.apply(null, trs.map((tr) => tr.children.length).concat([0]));
      // The amount column is the right-most one that reads as an amount on most rows (the master mix, not per reaction).
      let col = -1;
      for (let c = cols - 1; c >= 1; c--) {
        const ok = trs.filter((tr) => tr.children[c] && parseAmount(tr.children[c].textContent)).length;
        if (ok >= Math.max(1, Math.ceil(trs.length / 2))) { col = c; break; }
      }
      return { rows: trs.map((tr) => ({ name: tr.children[0] ? tr.children[0].textContent : "", text: col >= 0 && tr.children[col] ? tr.children[col].textContent : "" })),
        cells: trs.map((tr) => ({ name: tr.children[0] || null, amt: col >= 0 ? tr.children[col] || null : null, row: [tr] })), hint: (r && r.recipe) || null };
    }
    const dl = el.querySelector("dl.rows");
    if (dl) {
      const dts = Array.from(dl.querySelectorAll("dt"));
      const rows = dts.map((dt) => ({ name: dt.textContent, text: dt.nextElementSibling ? dt.nextElementSibling.textContent : "" }));
      return { rows, cells: dts.map((dt) => ({ name: dt, amt: dt.nextElementSibling, row: [dt, dt.nextElementSibling] })), hint: (r && r.recipe) || null };
    }
    return null;
  }

  /**
   * Add the checklist, guardrails and tube to a result card. el = the card showResult filled; r = the
   * tool's result; toolId picks the tool's options. Returns the panel element, or null when the result
   * holds no recipe.
   */
  function decorate(r, el, toolId) {
    const opt = TOOLS[toolId];
    if (!opt || !el || !r || r.error || r.empty) return null;
    const h = XK.ui && XK.ui.h;
    if (!h) return null;
    const src = readRows(el, toolId, r);
    if (!src) return null;
    const base = plan(src.rows, src.hint);
    if (!base.comps.length) return null;
    const tubePlan = src.hint && src.hint.tube ? plan(src.hint.tube.components, src.hint.tube) : null;
    const hasVol = !!tubePlan || (base.comps.some((c) => c.ul > 0) && !opt.rowChecks);
    const done = setOf(doneByTool, toolId), pre = setOf(preByTool, toolId);
    const reactionUl = src.hint && src.hint.reactionUl;
    const list = !src.cells ? h("ul", { class: "pc-list" }) : null;
    const doneBadge = () => h("span", { class: "pc-added", "aria-hidden": "true" }, h("span", { html: SVG_CHECK }), "Added");

    const status = h("span", { class: "pc-status", "aria-live": "polite" });
    const reset = h("button", { type: "button", class: "pc-reset", title: "Clear every check" }, "Reset checks");
    const warns = h("ul", { class: "pc-warns" });
    const tubeHost = h("div", { class: "pc-tube" });
    const capt = h("div", { class: "pc-caption muted" });
    const panel = h("div", { class: "pc-panel", "data-pc": toolId },
      hasVol ? h("div", { class: "pc-left" }, tubeHost, capt) : null,
      h("div", { class: "pc-right" }, h("div", { class: "pc-bar" }, status, reset), warns, list));

    // One entry per recipe line: a row element set, the checkbox and the amount cell.
    const lines = base.comps.map((c) => ({ c, cell: src.cells ? src.cells[c.index] : null }));
    const boxes = [];
    const toggle = (c) => {
      const k = keyOf(c);
      if (done.has(k)) done.delete(k); else done.add(k);
      refresh();
    };
    lines.forEach(({ c, cell }) => {
      const box = h("button", { type: "button", class: "pc-box", role: "checkbox", "aria-checked": "false", "aria-label": "Mark " + c.name + " as added" }, h("span", { html: SVG_CHECK }));
      let rows, nameEl, amtEl;
      if (cell && cell.name) {
        rows = cell.row; nameEl = cell.name; amtEl = cell.amt;
        nameEl.insertBefore(box, nameEl.firstChild);
        nameEl.appendChild(doneBadge());
      } else {
        const nm = h("span", { class: "pc-name" }, c.name);
        amtEl = h("span", { class: "pc-amt-wrap" });
        const li = h("li", { class: "pc-item" }, box, h("span", { class: "pc-swatch", style: "background:" + COLORS[c.role] }), nm, amtEl, doneBadge());
        list.appendChild(li); rows = [li]; nameEl = nm;
      }
      rows.forEach((x) => x && x.classList.add("pc-row"));
      const amtSpan = h("span", { class: "pc-amt" }, c.text || (c.ul != null ? fmtUl(c.ul) : ""));
      const flag = h("span", { class: "pc-flag" });
      if (amtEl) { amtEl.textContent = ""; amtEl.append(amtSpan, flag); }
      const onToggle = () => toggle(c);
      box.addEventListener("click", (e) => { e.stopPropagation(); onToggle(); });
      rows.forEach((x) => x && x.addEventListener("click", (e) => { if (!e.target.closest("a, button, input, select, textarea, .pc-flag")) onToggle(); }));
      boxes.push({ c, box, rows, amtSpan, flag, amtEl, nameEl });
    });

    function refresh() {
      const names = Array.from(pre);
      const res = predilute(base.comps, names);
      const cur = res.comps;
      let nDone = 0;
      boxes.forEach((b, i) => {
        const c = cur[i], k = keyOf(base.comps[i]);
        const isDone = done.has(k);
        if (isDone) nDone++;
        b.box.setAttribute("aria-checked", isDone ? "true" : "false");
        b.rows.forEach((x) => x && x.classList.toggle("pc-done", isDone));
        b.amtSpan.textContent = c.pre ? fmtUl(c.ul) + " of 1:10 pre-dilution" : c.adj ? fmtUl(c.ul) : base.comps[i].text || (c.ul != null ? fmtUl(c.ul) : "");
        b.flag.textContent = "";
        if (isLow(base.comps[i]) && !opt.noPre) {
          const low = base.comps[i];
          const badge = h("span", { class: "pc-badge" }, c.pre ? "10\u00d7 pipetting volume" : "< 1 " + MU + " \u2014 low accuracy");
          const can = c.pre || canPredilute(base.comps, low);
          const tg = h("button", { type: "button", class: "pc-pre", "aria-pressed": c.pre ? "true" : "false", disabled: can ? null : "disabled",
            title: can ? "Pipette 10\u00d7 the volume of a 1:10 pre-dilution (1 part stock + 9 parts diluent)" : "Not enough diluent in this recipe to give up" },
            c.pre ? "Undo pre-dilution" : "Use 1:10 pre-dilution");
          tg.addEventListener("click", (e) => { e.stopPropagation(); if (pre.has(low.name)) pre.delete(low.name); else pre.add(low.name); refresh(); });
          b.flag.append(badge, tg);
          if (c.pre) {
            b.flag.appendChild(h("span", { class: "pc-hint" }, "First mix 1 part stock + 9 parts diluent." + (c.ul < LOW_UL ? " Still under 1 " + MU + ": dilute again or scale up." : "")));
          }
        } else if (isLow(base.comps[i]) && opt.noPre) {
          b.flag.appendChild(h("span", { class: "pc-badge" }, "< 1 " + MU + " \u2014 low accuracy"));
        }
      });
      const allDone = nDone === base.comps.length && nDone > 0;
      status.textContent = (allDone ? "\u2713 " : "") + nDone + " of " + base.comps.length + " added";
      status.classList.toggle("pc-status-done", allDone);
      status.appendChild(h("span", { class: "pc-tap" }, "Tap steps to check off"));
      reset.disabled = nDone === 0;
      // Volumes that change with the pre-dilution show in the diluent line too.
      cur.forEach((c, i) => { if (c.adj && !c.pre) boxes[i].amtSpan.textContent = fmtUl(c.ul) + " (reduced for pre-dilution)"; });
      warns.textContent = "";
      const totalUl = base.totalUl;
      capacityWarnings({ vessel: opt.vessel, totalUl: (totalUl || base.sumUl), reactionUl }).concat(res.notes).forEach((t) => warns.appendChild(h("li", { class: "pc-warn" }, t)));
      if (hasVol) {
        const shown = tubePlan ? tubePlan.comps : cur, shownTotal = tubePlan ? tubePlan.totalUl : (totalUl || base.sumUl);
        const tube = tubeFor(shownTotal, null);
        if (tube) {
          tubeHost.innerHTML = tubeSvg(shown, shownTotal, tube);
          capt.textContent = tube.label + ", schematic: layer heights follow volume" + (base.comps.some((c) => c.mg != null) ? "; solids not shown" : "");
          panel.classList.remove("pc-no-tube");
        } else { tubeHost.textContent = ""; capt.textContent = ""; panel.classList.add("pc-no-tube"); }
      }
    }
    reset.addEventListener("click", () => { done.clear(); refresh(); });
    refresh();

    const anchor = el.querySelector(".table-wrap") || el.querySelector("dl.rows");
    const primary = el.querySelector(".primary");
    if (anchor) anchor.parentNode.insertBefore(panel, anchor);
    else if (primary && primary.nextSibling) primary.parentNode.insertBefore(panel, primary.nextSibling);
    else el.appendChild(panel);
    return panel;
  }

  XK.pipettingChecklist = { TOOLS, parseAmount, fmtUl, classify, plan, predilute, tubeFor, capacityWarnings, tubeSvg, decorate, COLORS, LOW_UL, PRE_FACTOR };
  XK.resultDecorators = XK.resultDecorators || [];
  if (typeof module !== "undefined" && module.exports) module.exports = XK.pipettingChecklist;
})(typeof globalThis !== "undefined" ? globalThis : this);
