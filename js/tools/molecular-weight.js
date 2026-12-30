/* Molecular weight from a chemical formula, and the grams that follow from it.

   The reason this exists rather than a lookup table is hydrates. The bottle on the shelf is usually
   the hydrate, the protocol usually quotes the anhydrous weight, and MgCl2·6H2O against MgCl2 is a
   factor of 2.1. Nothing about weighing out the wrong one looks wrong until the experiment does. */
(function (XK) {
  "use strict";
  const { h, numberField, selectField, textArea, layout, compute } = XK.ui;
  const fmtG = (g) => (g < 0.1 ? (g * 1000).toFixed(1) + " mg" : g.toFixed(4) + " g");

  // Pills shown per category: the most common bottles first, the rest are reachable by typing a name.
  const PILL_LIMIT = 8;
    // Muted element colours for the composition bar; any other element takes the next colour of the cycle.
  const EL_COLOR = { C: "#64748B", H: "#B6C2D1", N: "#5B7DB1", O: "#C9695F", S: "#D2B04C", Na: "#8E7CC3", Cl: "#5FAE8B", K: "#B07CC3",
    Ca: "#7FA650", Mg: "#4FA3A5", P: "#D98C4A", Cu: "#B5754A", Fe: "#A5573E", Zn: "#7A8CA3", B: "#D9A28A", Mn: "#9B6B9E" };
  const EL_CYCLE = ["#6F8FAF", "#B38B6D", "#7DA087", "#A28BB5", "#C2A15F", "#8A9BA8"];

  /** Formula text to nodes with subscript counts: CuSO4·5H2O -> CuSO<sub>4</sub>·5H<sub>2</sub>O (hydrate coefficients stay plain). */
  function typesetFormula(text) {
    const out = [];
    const s = String(text);
    let i = 0, plain = "";
    while (i < s.length) {
      const m = /^[0-9.]+/.exec(s.slice(i));
      const prev = i ? s[i - 1] : "";
      if (m && /[A-Za-z)\]]/.test(prev)) {
        if (plain) { out.push(plain); plain = ""; }
        out.push(h("sub", null, m[0])); i += m[0].length;
      } else if (m) { plain += m[0]; i += m[0].length; }
      else { plain += s[i]; i++; }
    }
    if (plain) out.push(plain);
    return out;
  }

  XK.registerTool({
    id: "molecular-weight",
    title: "Molecular weight",
    symbol: "MW",
    category: "Solutions & Cell Culture",
    needs: ["chem", "reagents"],
    summary: "Molecular weight from a formula or a reagent name, hydrates and purity included, and the grams to weigh out.",
    keywords: "molecular weight molar mass formula weight calculator hydrate anhydrous pentahydrate hexahydrate chemical formula grams to weigh molarity percent composition reagent library tris edta hepes sds dtt iptg purity",
    render(root) {
      const C = XK.chem, R = XK.reagents;
      const st = { formula: "CuSO4·5H2O", molar: "100", molarUnit: "0.001", volume: "500", purity: "100", cat: R.CATEGORIES[0], stock: null };
      let lastEntry = null;
      // Any edit by hand ends a "Make 10x stock" suggestion; only the button itself keeps it.
      const edited = () => { st.stock = null; run(); };

      const formula = textArea({ label: "Formula or reagent name", value: st.formula, rows: 1,
        placeholder: "CuSO4·5H2O, Tris, EDTA, SDS, Ca(NO3)2 …",
        onChange: () => { st.formula = formula.value(); edited(); } });
      formula.el.classList.add("mw-formula");
      const badge = h("div", { class: "mw-badge", "aria-live": "polite" });
      const hydrates = h("div", { class: "mw-hydrates" });
      const useFormula = (f) => { st.formula = f; formula.input.value = f; edited(); };

      // Reagent library: category tabs and single-line pills.
      const tabs = h("div", { class: "wb-pills mw-tabs", role: "tablist", "aria-label": "Reagent category" },
        R.CATEGORIES.map((c) => {
          const b = h("button", { type: "button", class: "wb-pill", role: "tab", "data-cat": c, title: c }, c);
          b.addEventListener("click", () => { st.cat = c; drawLibrary(); });
          return b;
        }));
      const grid = h("div", { class: "mw-presets-grid", role: "group", "aria-label": "Reagents" });
      const drawLibrary = (resolved) => {
        for (const b of tabs.children) { const on = b.dataset.cat === st.cat; b.classList.toggle("on", on); b.setAttribute("aria-selected", on ? "true" : "false"); }
        const cur = resolved === undefined ? R.resolve(st.formula) : resolved;
        grid.textContent = "";
        R.LIBRARY.filter((e) => e.category === st.cat).slice(0, PILL_LIMIT).forEach((e) => {
          const name = e.name;
          const b = h("button", { type: "button", class: "mw-preset", title: e.name + " (" + e.formula + ")", "data-id": e.id },
            h("span", { class: "mw-preset-name" }, name), h("span", { class: "mw-preset-f" }, ["(", ...typesetFormula(e.formula), ")"]));
          b.classList.toggle("is-active", !!cur && cur.entry === e);
          b.setAttribute("aria-pressed", cur && cur.entry === e ? "true" : "false");
          b.addEventListener("click", () => useFormula(R.formulaFor(e, e.def)));
          grid.appendChild(b);
        });
      };
      const library = h("div", { class: "mw-presets" }, h("span", { class: "mw-presets-label" }, "Reagent library"), tabs, grid);

      const mk = (key, label, units) => {
        const f = numberField({ label, value: st[key], units: units || undefined,
          onChange: () => { st[key] = f.raw(); edited(); } });
        return f;
      };
      const molar = mk("molar", "Make up at");
      const molarUnit = selectField({ label: "", value: st.molarUnit,
        options: [{ value: "1", label: "M" }, { value: "0.001", label: "mM" }, { value: "0.000001", label: "µM" }],
        onChange: () => { st.molarUnit = molarUnit.value(); edited(); } });
      const volume = mk("volume", "Volume", { "mL": 1 });
      const purity = mk("purity", "Purity (%)");

      const result = layout(root, {
        inputs: [formula.el, badge, hydrates, library, h("div", { class: "row-2" }, molar.el, molarUnit.el), h("div", { class: "row-2" }, volume.el, purity.el)],
        method:
          "<p>Standard atomic weights, IUPAC 2021, summed over the formula. Brackets nest to any depth &mdash; Ca(NO<sub>3</sub>)<sub>2</sub>, " +
          "K<sub>3</sub>[Fe(CN)<sub>6</sub>] &mdash; and the dot that separates a salt from its water is understood, written as &middot;, &bull;, * or a full stop. " +
          "A fractional count works too, for the bottles that need it: CaSO<sub>4</sub>&middot;0.5H<sub>2</sub>O. Common bench names and abbreviations " +
          "(Tris, EDTA, HEPES, SDS, DTT, IPTG, glucose, sucrose and others) are looked up in a built-in table and shown with the formula they resolved to. " +
          "A formula typed on its own is always taken literally, so CaCl<sub>2</sub> is the anhydrous salt.</p>" +
          "<p><b>Hydrates are what this is for.</b> The bottle on the shelf is usually the hydrate and the protocol usually " +
          "quotes the anhydrous weight. MgCl<sub>2</sub>&middot;6H<sub>2</sub>O is 203.3 against 95.2 for MgCl<sub>2</sub> &mdash; weigh by the wrong one and the solution " +
          "is 2.1&times; out, with nothing to show for it until the experiment fails. When a reagent comes in several hydrate states, one click " +
          "switches between them.</p>" +
          "<p>Theoretical mass = molecular weight &times; concentration &times; volume. Mass to weigh = theoretical mass &divide; (purity &divide; 100), " +
          "for a reagent that is, say, 98% pure by assay. The assay is a property of the lot on your shelf; read it from the bottle label.</p>",
      });

      function run() {
        const resolved = R.resolve(st.formula);
        // Typing a name jumps the library to that reagent's category; picking a tab by hand sticks until the reagent changes.
        if (resolved && resolved.entry !== lastEntry) st.cat = resolved.entry.category;
        lastEntry = resolved ? resolved.entry : null;
        badge.textContent = "";
        badge.hidden = !resolved;
        if (resolved) badge.appendChild(h("span", { class: "mw-badge-text" }, [resolved.entry.name + (resolved.waters ? " " + R.hydrateName(resolved.waters) : "") + " \u00B7 ", ...typesetFormula(resolved.formula)]));
        // Hydrate switch: only for a reagent that exists in more than one hydrate state.
        hydrates.textContent = "";
        hydrates.hidden = !(resolved && resolved.entry.waters.length > 1);
        if (!hydrates.hidden) {
          const grp = h("div", { class: "wb-pills", role: "group", "aria-label": "Hydrate state" });
          resolved.entry.waters.forEach((n) => {
            const b = h("button", { type: "button", class: "wb-pill", "aria-pressed": n === resolved.waters ? "true" : "false",
              title: n ? R.hydrateName(n) + ": " + R.formulaFor(resolved.entry, n) : "Anhydrous: " + resolved.entry.formula },
              h("span", null, n ? typesetFormula("\u00B7" + (n === 1 ? "" : n) + "H2O") : "Anhydrous"));
            b.classList.toggle("on", n === resolved.waters);
            b.addEventListener("click", () => useFormula(R.formulaFor(resolved.entry, n)));
            grp.appendChild(b);
          });
          hydrates.appendChild(h("span", { class: "mw-presets-label" }, "Bottle on your shelf"));
          hydrates.appendChild(grp);
        }
        drawLibrary(resolved);

        let tip = null;
        compute(result, () => {
          const num = (v) => { const n = parseFloat(v); return isFinite(n) ? n : NaN; };
          if (!String(st.formula).trim()) return { empty: "Enter a chemical formula or a reagent name." };
          const text = resolved ? resolved.formula : st.formula;
          let r;
          try { r = C.molecularWeight(text); }
          catch (e) { return { error: e.message + " Type a formula such as CuSO4\u00B75H2O, or a reagent name such as Tris, EDTA or SDS." }; }

          const conc = num(st.molar) * parseFloat(st.molarUnit), vol = num(st.volume);
          const hasMass = conc > 0 && vol > 0;
          const alerts = [];
          let pur = String(st.purity).trim() === "" ? 100 : num(st.purity);
          if (!(pur > 0 && pur <= 100)) { alerts.push("Purity has to be greater than 0 and at most 100%; it is ignored until it is."); pur = 100; }

          const rows = [["Molecular weight", r.mw.toFixed(4) + " g/mol"]];
          if (r.hydrate) {
            rows.push(["Anhydrous", r.anhydrousMW.toFixed(4) + " g/mol"]);
            if (r.waterCount) rows.push(["Water", `${r.waterCount} × H2O = ${(r.mw - r.anhydrousMW).toFixed(2)} g/mol, ${(((r.mw - r.anhydrousMW) / r.mw) * 100).toFixed(1)}% of the weight`]);
          }
          rows.push(["Atoms", String(r.atoms)]);

          let primary = { label: "Molecular weight", value: r.mw.toFixed(3) + " g/mol" };
          let table = null, formulaLine = "MW " + text.trim() + " = " + r.mw.toFixed(3) + " g/mol", grams = NaN;
          if (hasMass) {
            const theo = C.massFor({ mw: r.mw, molar: conc, litres: vol / 1000 });
            grams = R.adjustForPurity(theo, pur);
            primary = { label: `For ${vol} mL of ${conc >= 0.1 ? conc + " M" : (conc * 1000).toFixed(3) + " mM"}${pur < 100 ? " at " + pur + "% purity" : ""}`, value: fmtG(grams) };
            if (pur < 100) rows.push(["Theoretical mass", fmtG(theo) + " at 100% purity"]);
            if (r.hydrate) {
              const dry = R.adjustForPurity(C.massFor({ mw: r.anhydrousMW, molar: conc, litres: vol / 1000 }), pur);
              table = { head: ["If your bottle is", "Weigh"],
                rows: [[text.replace(/\s+/g, "") + " (hydrate)", fmtG(grams)], [r.parts[0] + " (anhydrous)", fmtG(dry)]] };
            }
            formulaLine += "; mass = " + r.mw.toFixed(3) + " g/mol x " + conc + " mol/L x " + (vol / 1000) + " L" +
              (pur < 100 ? " / " + (pur / 100) : "") + " = " + grams.toPrecision(4) + " g";
            if (grams > 1000) alerts.push("Over 1 kg to weigh: check the volume is in mL and the concentration unit is right.");
            if (conc > 10) alerts.push("A " + (conc >= 1 ? conc.toFixed(1) + " M" : conc) + " solution is beyond the solubility of almost every solid: check the concentration unit (M or mM).");
          } else if (st.molar !== "" && !(conc > 0)) alerts.push("Concentration has to be greater than zero to give a mass.");
          if (r.hydrate) {
            alerts.push(`This formula carries water. Check which bottle you have: the hydrate is ${r.mw.toFixed(2)} g/mol and the anhydrous salt is ` +
              `${r.anhydrousMW.toFixed(2)}, a factor of ${(r.mw / r.anhydrousMW).toFixed(2)}. The label on the bottle, not the protocol, decides which to weigh.`);
          }

          tip = hasMass ? weighingTip(grams, conc) : null;
          return { primary, rows, table, extra: composition(r), note: null, alerts, formula: formulaLine };
        });
        // The tip sits directly under the mass it is about.
        const prim = result.querySelector(".primary");
        if (tip && prim) prim.after(tip);
      }

      /** The callout under the mass: a tiny mass or a very large one, plus the 10x stock note once that was chosen. */
      function weighingTip(grams, conc) {
        const kind = R.weighingTip(grams);
        if (!kind && !st.stock) return null;
        const box = h("div", { class: "mw-tip", role: "status" });
        if (st.stock) {
          box.appendChild(h("p", null, `10\u00D7 stock at ${st.stock.at}. Dilute 1 part stock with 9 parts solvent to get back to ${st.stock.back}.`));
        }
        if (kind === "low") {
          box.appendChild(h("p", null, `Only ${(grams * 1000).toFixed(2)} mg to weigh. An analytical balance reads to about 0.1 mg at best, which is 1% or more of anything under 10 mg, before static and draughts. ` +
            "Weigh a larger amount and dilute."));
          const btn = h("button", { type: "button", class: "btn mw-tip-btn" }, "Make 10\u00D7 Stock");
          btn.addEventListener("click", () => {
            const v = parseFloat(st.molar);
            if (!(v > 0)) return;
            const unit = (molarUnit.select.options[molarUnit.select.selectedIndex] || {}).text || "";
            st.molar = String(+(v * 10).toPrecision(6));
            st.stock = { at: st.molar + " " + unit, back: v + " " + unit };
            molar.set(st.molar);
            run();
          });
          box.appendChild(btn);
        } else if (kind === "high") {
          box.appendChild(h("p", null, "Over 50 g: dissolve in about 80% of the final volume, then top up to the mark. A large mass of solute takes up real volume, so adding it to the full volume overshoots."));
        }
        return box;
      }

      /** Element composition: a thin stacked bar over the breakdown table, linked by hover and keyboard focus. */
      function composition(r) {
        let extraIdx = 0;
        const color = (el) => EL_COLOR[el] || EL_CYCLE[extraIdx++ % EL_CYCLE.length];
        const items = r.breakdown.map((b) => ({ el: b.element, color: color(b.element), b }));
        const segs = [], trs = [];
        const setHl = (el, on) => {
          segs.forEach((s) => s.classList.toggle("is-hl", on && s.dataset.el === el));
          trs.forEach((t) => t.classList.toggle("is-hl", on && t.dataset.el === el));
          bar.classList.toggle("has-hl", on);
        };
        const bar = h("div", { class: "mw-bar", role: "img", "aria-label": "Element composition by weight: " + items.map((i) => i.el + " " + i.b.percent.toFixed(1) + "%").join(", ") });
        items.forEach((i) => {
          const s = h("span", { class: "mw-seg", tabindex: "0", "data-el": i.el, title: i.el + " " + i.b.percent.toFixed(2) + "%", style: `flex: ${i.b.percent} 1 0; background: ${i.color}` });
          for (const ev of ["mouseenter", "focus"]) s.addEventListener(ev, () => setHl(i.el, true));
          for (const ev of ["mouseleave", "blur"]) s.addEventListener(ev, () => setHl(i.el, false));
          segs.push(s); bar.appendChild(s);
        });
        const body = h("tbody", null, items.map((i) => {
          const tr = h("tr", { "data-el": i.el },
            h("td", null, h("span", { class: "mw-swatch", style: "background:" + i.color }), i.el), h("td", null, String(i.b.count)),
            h("td", null, i.b.mass.toFixed(3) + " g/mol"), h("td", null, i.b.percent.toFixed(2) + "%"));
          tr.addEventListener("mouseenter", () => setHl(i.el, true));
          tr.addEventListener("mouseleave", () => setHl(i.el, false));
          trs.push(tr); return tr;
        }));
        return h("div", { class: "mw-comp" }, bar,
          h("div", { class: "table-wrap" }, h("table", null,
            h("thead", null, h("tr", null, ["Element", "Atoms", "Mass", "% of weight"].map((c) => h("th", null, c)))), body)));
      }
      run();
    },
  });
})(window.XK);
