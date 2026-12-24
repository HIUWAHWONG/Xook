/* Antibiotic stocks and working concentrations.

   A daily lookup that is mostly a table, with one piece of arithmetic — how much stock goes into a
   volume of medium — and several things that go wrong often enough to be worth saying every time:
   the two that are dissolved in ethanol and precipitate in hot agar, the two that die in the light,
   and the one sold by powder weight when the protocol means base weight. */
(function (XK) {
  "use strict";
  const { h, numberField, selectField, segmented, layout, compute } = XK.ui;

  XK.registerTool({
    id: "antibiotics",
    title: "Antibiotic stocks",
    symbol: "Ab",
    category: "Solutions & Cell Culture",
    summary: "Stock and working concentrations for the usual antibiotics, and how much stock to add.",
    keywords: "antibiotic stock concentration working ampicillin kanamycin chloramphenicol tetracycline carbenicillin spectinomycin gentamicin puromycin hygromycin blasticidin g418 geneticin zeocin lb agar plate selection dilution",
    render(root) {
      const L = XK.labdata, S = XK.solutions;
      const st = { drug: "amp", host: "ecoli", working: "", stock: "", volume: "500", volUnit: "1" };
      const upd = () => run();

      const current = () => L.ANTIBIOTICS.find((a) => a.id === st.drug) || L.ANTIBIOTICS[0];
      const drug = selectField({ label: "Antibiotic", value: st.drug,
        options: L.ANTIBIOTICS.map((a) => ({ value: a.id, label: a.name })),
        onChange: () => {
          st.drug = drug.value();
          const a = current();
          if (!a.working[st.host]) st.host = a.working.ecoli ? "ecoli" : "mammalian";
          st.working = ""; st.stock = "";
          working.input.value = ""; stock.input.value = ""; 
          upd();
        } });
      const host = segmented({ label: "", value: st.host,
        options: [{ value: "ecoli", label: "Bacteria" }, { value: "mammalian", label: "Mammalian cells" }],
        onChange: (v) => { st.host = v; upd(); } });
      const mk = (key, label, units, hint) => {
        const f = numberField({ label, value: st[key], units: units || undefined, hint, placeholder: "default",
          onChange: () => { st[key] = f.raw(); upd(); } });
        return f;
      };
      const stock = mk("stock", "Stock", { "mg/mL": 1 }, "blank uses the usual");
      const working = mk("working", "Working", { "µg/mL": 1 }, "blank uses the usual");
      const volume = mk("volume", "Volume of medium");
      const volUnit = selectField({ label: "", value: st.volUnit,
        options: [{ value: "1", label: "mL" }, { value: "1000", label: "L" }],
        onChange: () => { st.volUnit = volUnit.value(); upd(); } });

      const result = layout(root, {
        inputs: [drug.el, host.el, h("div", { class: "row-2" }, stock.el, working.el),
          h("div", { class: "row-2" }, volume.el, volUnit.el)],
        method:
          "<p>Stock and working concentrations are in the same units once the thousand is accounted for: a 100 mg/mL stock " +
          "is 100,000 µg/mL, so 100 µg/mL is a 1 in 1000 dilution — 1 µL per mL of medium. The volume of stock is " +
          "working ÷ stock × volume.</p>" +
          "<p>The figures here are the common ones. A resistance marker on a high-copy plasmid tolerates less than a " +
          "genomic one, and for mammalian selection a kill curve on the parental line beats any table: the right " +
          "puromycin concentration ranges from under 1 to over 10 µg/mL between cell lines.</p>" +
          "<p><b>Agar plates.</b> Antibiotics go in below about 55 °C. Hotter and the heat-labile ones degrade, and the two " +
          "dissolved in ethanol can come out of solution as it flashes off, leaving a plate that looks right and selects " +
          "nothing.</p>",
      });

      function run() {
        compute(result, () => {
          const num = (v) => { const n = parseFloat(v); return isFinite(n) ? n : NaN; };
          const a = current();
          const hostKey = a.working[st.host] ? st.host : (a.working.ecoli ? "ecoli" : "mammalian");
          const stockMg = num(st.stock) > 0 ? num(st.stock) : a.stockMgML;
          const workUg = num(st.working) > 0 ? num(st.working) : a.working[hostKey];
          const vol = num(st.volume) * parseFloat(st.volUnit);
          if (!(workUg > 0)) return { error: `${a.name} has no usual working concentration for this host — enter one.` };

          const fold = (stockMg * 1000) / workUg;
          const rows = [
            ["Stock", stockMg + " mg/mL in " + a.solvent],
            ["Working", workUg + " µg/mL" + (hostKey !== st.host ? " (this one is used in " + (hostKey === "ecoli" ? "bacteria" : "mammalian cells") + ")" : "")],
            ["Dilution", "1 in " + Math.round(fold)],
            ["Storage", a.storage],
          ];
          const alerts = [];
          let table = null, formula = null;
          if (!(vol > 0)) alerts.push("Enter a volume of medium to get the amount of stock to add.");
          if (vol > 0) {
            const uL = (workUg * vol) / (stockMg * 1000) * 1000;
            table = { head: ["Medium", "Add stock"], rows: [[
              vol >= 1000 ? (vol / 1000) + " L" : vol + " mL",
              uL >= 1000 ? (uL / 1000).toFixed(2) + " mL" : uL.toFixed(uL < 10 ? 2 : 1) + " µL"]] };
            if (uL < 2) rows.push(["Note", "under 2 µL — make an intermediate dilution rather than pipetting this"]);
            alerts.push(XK.benchAlerts.pipette(uL, "The stock to add"));
            if (workUg > stockMg * 1000) alerts.push({ level: "err", text: "The working concentration is higher than the stock: no volume of this stock reaches it. Use a more concentrated stock." });
            formula = "Stock to add = working " + workUg + " ug/mL x " + vol + " mL / stock " + stockMg * 1000 + " ug/mL = " + uL.toFixed(2) + " uL";
          }
          const notes = [];
          if (a.note) notes.push(a.note);
          if (/ethanol|methanol|DMSO/.test(a.solvent)) {
            notes.push(`Dissolved in ${a.solvent}, so it does not keep in aqueous medium as well as the water-soluble ones, and it goes into agar only once the flask is below about 55 °C.`);
          }
          if (/dark/.test(a.storage)) notes.push("Light-sensitive: foil the stock tube and keep the plates in the dark.");
          return {
            primary: { label: a.name, value: `${stockMg} mg/mL → ${workUg} µg/mL` },
            rows, table, note: notes.length ? notes.join(" ") : null, formula,
            alerts: alerts.filter(Boolean),
          };
        });
      }
      run();
    },
  });
})(window.XK);
