/* Serial dilution series. */
(function (XK) {
  "use strict";
  const { h, numberField, workbench, pills, unitPills, compute } = XK.ui;
  const U = XK.units, S = XK.solutions;

  XK.registerPanel({
    id: "serial-dilution", title: "Serial dilution", symbol: "Sd", category: "Solutions & Cell Culture",
    summary: "A dilution series: concentration, transfer and diluent volume for every tube.",
    needs: ["benchdiagrams"],
    keywords: "series standard curve log titration fold 1:10 1:2",
    render(root) {
      const upd = () => run();
      const stock = numberField({ label: "Starting concentration", value: "1", units: U.CONC, unit: "mg/mL", onChange: upd });
      const factor = numberField({ label: "Dilution factor per step", value: "10", hint: "Read by the ratio convention below", onChange: upd });
      // Factor mode: 10 = 1 in 10 total. Mixing mode: 9 = 1 part to 9 parts diluent. Switching converts the box.
      const toggle = XK.ui.ratioToggle((mode, prev) => {
        const v = factor.value();
        if (!isNaN(v)) factor.set(String(XK.guard.fromFactor(XK.guard.toFactor(v, prev), mode)));
        run();
      });
      const fac = () => XK.guard.toFactor(factor.value(), toggle.mode());
      let planOpen = false;
      const steps = numberField({ label: "Number of dilutions", value: "6", onChange: upd });
      const vol = numberField({ label: "Volume in each tube", value: "1", units: U.VOLUME, unit: "mL", onChange: upd });
      unitPills(stock, ["M", "mM", "µM", "nM", "mg/mL", "µg/mL", "X", "% (w/v)"]); unitPills(vol, ["mL", "µL"]);
      // Common fold changes as pills; Custom puts the cursor in the factor box.
      const FACTORS = ["2", "5", "10"];
      const shown = (x) => String(XK.guard.fromFactor(x, toggle.mode()));
      const factorPills = pills("Dilution factor per step", [{ value: "2", label: "1:2" }, { value: "5", label: "1:5" }, { value: "10", label: "1:10" },
        { value: "custom", label: "Custom", title: "Type any factor above 1" }], (v) => {
        if (v === "custom") { factor.input.focus(); factor.input.select(); } else { factor.set(shown(+v)); run(); }
      }, "wb-factor");
      factor.el.querySelector(".input-group").after(factorPills.el);
      const syncFactor = () => { const f = String(fac()); factorPills.set(FACTORS.includes(f) ? f : "custom"); };
      let csvText = "";
      const csvBtn = h("button", { type: "button", class: "btn-copy wb-csv", title: "Copy the tube table as comma-separated text" }, "Copy CSV");
      csvBtn.addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(csvText); }
        catch (e) { const t = h("textarea", null); t.value = csvText; document.body.appendChild(t); t.select(); try { document.execCommand("copy"); } catch (_) { /* no clipboard */ } t.remove(); }
        csvBtn.textContent = "Copied"; csvBtn.classList.add("ok");
        setTimeout(() => { csvBtn.textContent = "Copy CSV"; csvBtn.classList.remove("ok"); }, 1400);
      });
      const wb = workbench(root, {
        inputs: [stock.el, toggle.el, factor.el, steps.el, vol.el],
        method: "<p>Transfer = volume ÷ factor; diluent = volume − transfer. Tube <i>n</i> = start ÷ factor<sup>n</sup>.</p>" +
          "<p>Put the diluent in every tube first, then transfer from the stock to tube 1, mix, tube 1 to tube 2, and so on. " +
          "Each tube holds the stated volume before its transfer to the next tube; the last tube keeps it all.</p>" +
          "<p class=\"hint\">Scope: ideal volumes that add up and complete mixing at every step. Pipetting error compounds down the series, " +
          "so change tips between tubes. The drawing is a schematic, not to scale.</p>",
      });
      const result = wb.result;
      function run() {
        compute(result, () => {
          const n = steps.value();
          syncFactor();
          if ([stock.value(), factor.value(), n, vol.value()].some(isNaN)) { wb.diagram.innerHTML = XK.benchDiagrams.empty("Fill in the inputs to draw the dilution series."); return { empty: "Fill in the inputs to see the series." }; }
          const unit = stock.unit();
          wb.diagram.innerHTML = XK.benchDiagrams.empty("Fix the inputs to draw the dilution series.");
          if (!(stock.value() > 0) || !(vol.base() > 0)) return { error: "The starting concentration and the tube volume have to be greater than zero." };
          if (!(fac() > 1)) return { error: "The dilution factor has to be greater than 1: a factor of 1 or less does not dilute anything." };
          if (!(n >= 1) || n > 30 || Math.floor(n) !== n) return { error: "Enter a whole number of dilutions between 1 and 30." };
          const rows = S.serialDilution({ stock: stock.value(), factor: fac(), steps: n, volume: vol.base() });
          const uL = (v) => U.fmt(v * 1e6, 4), fmtV = (v) => U.best(v, U.VOLUME).text;
          wb.diagram.innerHTML = XK.benchDiagrams.serial({
            header: "Serial 1 : " + U.fmt(fac()) + ", " + n + " tube" + (n === 1 ? "" : "s") + ", " + fmtV(vol.base()) + " each",
            stock: { conc: U.fmt(stock.value()) + " " + unit },
            arrow: "+" + fmtV(rows[0].transfer),
            tubes: rows.map((r) => ({ n: r.tube, conc: U.fmt(r.conc) + " " + unit, frac: r.transfer / vol.base() })),
          });
          csvText = XK.benchDiagrams.csv([["Tube", "Concentration (" + unit + ")", "Total dilution", "Transfer (uL)", "Diluent (uL)"]]
            .concat(rows.map((r) => [r.tube, U.fmt(r.conc), "1:" + U.fmt(r.totalFactor), uL(r.transfer), uL(r.diluent)])));
          return {
            primary: { label: "In every tube", value: U.best(rows[0].diluent, U.VOLUME).text + " diluent + " + U.best(rows[0].transfer, U.VOLUME).text + " from the previous tube" },
            table: { head: ["Tube", "Concentration", "Total dilution", "Transfer", "Diluent"],
              rows: rows.map((r) => [String(r.tube), U.fmt(r.conc) + " " + unit, "1 : " + U.fmt(r.totalFactor), fmtV(r.transfer), fmtV(r.diluent)]) },
            // One tube of the series for the tube view: the diluent that is already in it and the transfer that arrives.
            recipe: { tube: { components: [{ name: "Diluent in each tube", ul: rows[0].diluent * 1e6 }, { name: "Transfer from previous tube", ul: rows[0].transfer * 1e6 }],
              totalUl: vol.base() * 1e6 } },
            equation: "transfer = V / F; C(n) = C(0) / F^n", basis: "Geometric series of a constant dilution factor F (a definition, so there is no paper to cite).",
            formula: "Transfer = " + U.fmt(vol.base() * 1e3, 4) + " mL / " + U.fmt(fac()) + " = "
              + U.fmt(rows[0].transfer * 1e6, 4) + " uL; tube n = " + U.fmt(stock.value()) + " " + unit + " / "
              + U.fmt(fac()) + "^n; last tube = " + U.fmt(rows[rows.length - 1].conc) + " " + unit,
            // The same series, pipetted on a plate: opens the liquid handler with it filled in (up to 12 steps, one row).
            note: h("span", { class: "wb-note-row" }, [csvBtn, n <= 12 ? XK.pipeSendRow([{ target: "liquid-handler", label: "Liquid handler simulator", build: () => XK.pipeData.fromSerialDilution({
              stock: stock.value(), unit: stock.unit(), factor: fac(), steps: n, volumeUl: vol.base() * 1e6 }) }]) : null]),
            extra: XK.guard.dilutionExtras({ takeUl: rows[0].transfer * 1e6, totalUl: vol.base() * 1e6, what: "from the previous tube", open: planOpen, onToggle: (o) => { planOpen = o; run(); } }),
            alerts: [
              fac() > 100 ? "A " + U.fmt(fac()) + "-fold step carries the pipetting error of one small transfer into every later tube. Use two smaller steps." : null].filter(Boolean),
            // At the bench the series is an order of operations, not a table: the diluent goes into
            // every tube first, and each transfer is one action with one volume to read.
            bench: ["Put " + U.best(rows[0].diluent, U.VOLUME).text + " of diluent into each of the "
              + rows.length + " tube" + (rows.length === 1 ? "" : "s")].concat(rows.map((r) =>
              "Tube " + r.tube + " \u2014 " + U.best(r.transfer, U.VOLUME).text + " from "
                + (r.tube === 1 ? "the stock" : "tube " + (r.tube - 1)) + ", then mix \u2014 gives "
                + U.fmt(r.conc) + " " + unit)),
          };
        });
      }
      run();
    },
  });
})(window.XK);
