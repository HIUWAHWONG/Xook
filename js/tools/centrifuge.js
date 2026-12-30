/* Centrifuge: rpm <-> relative centrifugal force (× g). */
(function (XK) {
  "use strict";
  const { h, numberField, workbench, pills, compute } = XK.ui;
  const U = XK.units, B = XK.bench;

  XK.registerTool({
    id: "centrifuge", title: "Centrifuge speed", symbol: "Rg", category: "Solutions & Cell Culture",
    summary: "Convert rpm to × g (RCF) and back for your rotor.",
    needs: ["benchdiagrams", "equationlock"],
    keywords: "rpm rcf g force xg spin rotor radius centrifugation",
    render(root) {
      let last = "rpm";
      const radius = numberField({ label: "Rotor radius", value: "8.5", units: { cm: 1, mm: 0.1 }, unit: "cm",
        hint: "Distance from the center to the bottom of the tube (r_max); on the rotor or in its manual (microcentrifuges ≈ 7–9 cm)", onChange: () => run() });
      const rpm = numberField({ label: "Speed", value: "13000", units: { rpm: 1 }, onChange: () => { last = "rpm"; run(); } });
      const rcf = numberField({ label: "Force", value: "", units: { "× g": 1 }, placeholder: "enter × g to get rpm", onChange: () => { last = "rcf"; run(); } });
      const rmin = numberField({ label: "Radius to top of liquid (r_min)", value: "5.5", units: { cm: 1, mm: 0.1 }, unit: "cm",
        hint: "Optional, from the rotor manual. It sets r_av and r_min; leave empty to see r_max only.", onChange: () => run() });
      // The radius unit pills drive both radius boxes, so the two never disagree.
      XK.ui.unitPills(radius, ["cm", "mm"]);
      radius.select.addEventListener("change", () => { if (rmin.select.value !== radius.select.value) { rmin.select.value = radius.select.value; run(); } });
      rmin.el.classList.add("wb-unit");

      const presetPills = pills("Common spins", [
        { value: "300", label: "300 \u00d7 g", title: "Cell pellet" }, { value: "12000", label: "12,000 \u00d7 g", title: "Miniprep" },
        { value: "16000", label: "16,000 \u00d7 g", title: "Lysate clear" }], (g) => { rcf.set(g); setMode("rcf", true); }, "wb-presets");
      presetPills.btns.forEach((b) => { b.textContent = ""; });
      const PRESET_NOTES = { "300": "cell pellet", "12000": "miniprep", "16000": "lysate clear" };
      presetPills.btns.forEach((b) => { b.append(Number(b.dataset.v).toLocaleString("en-US") + " \u00d7 g ", h("span", { class: "wb-pill-sub" }, PRESET_NOTES[b.dataset.v])); });
      const presetRow = h("div", { class: "wb-row" }, [h("span", { class: "wb-rowlabel" }, "Quick spins"), presetPills.el]);
      // Solving for Force means the speed is typed, and the other way round.
      const lock = XK.equationLock.attach({ solved: "rcf",
        vars: [{ key: "rpm", field: rpm, name: "Speed" }, { key: "rcf", field: rcf, name: "Force" }],
        onSolve: (k) => setMode(k === "rcf" ? "rpm" : "rcf") });
      let lastG = NaN, lastRpm = NaN;
      function setMode(m, quiet) {
        // Carry the number across, so switching direction restates the same spin instead of starting over.
        if (!quiet && m === "rcf" && last !== "rcf" && isFinite(lastG)) rcf.set(String(Math.round(lastG)));
        if (!quiet && m === "rpm" && last !== "rpm" && isFinite(lastRpm)) rpm.set(String(Math.round(lastRpm)));
        last = m; run();
      }
      const sync = () => {
        lock.set(last === "rpm" ? "rcf" : "rpm");
      };
      const wb = workbench(root, {
        inputs: [radius.el, rpm.el, rcf.el, rmin.el, presetRow],
        method: "<p><b>RCF (× g) = 1.118 &times; 10<sup>&minus;5</sup> &times; r (cm) &times; rpm<sup>2</sup></b>, and rpm = &radic;(RCF &divide; (1.118 &times; 10<sup>&minus;5</sup> &times; r)).</p>" +
          "<p>Protocols that give × g transfer between centrifuges; rpm only means the same thing on the same rotor.</p>" +
          "<p>r_max is the bottom of the tube, r_min the top of the liquid and r_av = (r_min + r_max) / 2. Without a quoted radius, a protocol&rsquo;s × g is normally taken at r_max.</p>" +
          "<p class=\"hint\">Scope: a geometric conversion for a fixed rotor radius. It does not know the rotor&rsquo;s rated limit, tube material or acceleration ramp, and the drawing is a schematic, not to scale.</p>",
      });
      const result = wb.result;
      /**
       * Speeds past what the hardware will do.
       *
       * A microfuge tops out near 21,000 x g and a swinging-bucket plate rotor far lower, so these
       * are about the rotor rather than the sample - at these numbers the tube or the bucket fails
       * first.
       */
      function speedAlerts(g, rpm, radius) {
        const out = [];
        if (g > 21000) out.push({ level: "err", text: U.fmt(Math.round(g), 6) + " x g is past what a fixed-angle "
          + "microfuge rotor is rated for (about 21,000 x g). Check the rotor's own limit before running this." });
        if (rpm > 20000) out.push({ level: "err", text: U.fmt(Math.round(rpm), 6) + " rpm is past the rating of most "
          + "benchtop rotors; a swinging-bucket plate rotor is usually limited to about 4,000 rpm." });
        if (radius > 20 && rpm > 4000) out.push("A radius this large is a swinging-bucket or plate rotor, which is "
          + "rated far below " + U.fmt(Math.round(rpm), 6) + " rpm. Check the rotor, not just the force.");
        return out;
      }

      function run() {
        sync();
        compute(result, () => {
          const r = radius.base();
          const draw = (o) => { wb.diagram.innerHTML = o ? XK.benchDiagrams.centrifuge(o) : XK.benchDiagrams.empty("Enter the rotor radius to draw the rotor schematic."); };
          if (isNaN(r)) { draw(null); return { empty: "Enter the rotor radius." }; }
          // A radius is measured from the spindle to the bottom of the tube, in centimetres. Values
          // outside this range are a unit mistake, and the force scales with the radius directly.
          if (r <= 0) { draw(null); return { error: "The rotor radius has to be greater than zero." }; }
          if (r > 40) { draw(null); return { error: "A radius of " + U.fmt(r) + " cm is larger than any benchtop rotor. "
            + "Measure from the spindle to the bottom of the tube, in centimetres - millimetres here give a tenfold error." }; }
          const rm = rmin.base();
          let speed, g, head, rows, formula, alerts;
          if (last === "rpm" && !isNaN(rpm.value())) {
            speed = rpm.value(); g = B.rpmToRcf(speed, r);
            head = { label: "Force", value: U.fmt(Math.round(g), 6) + " × g" };
            rows = [["Speed", U.fmt(speed, 6) + " rpm"], ["Radius", U.fmt(r) + " cm"]];
            formula = "RCF = 1.118e-5 x " + U.fmt(r) + " cm x (" + U.fmt(speed, 6) + " rpm)^2 = " + U.fmt(Math.round(g), 6) + " x g";
          } else if (last === "rcf" && !isNaN(rcf.value())) {
            g = rcf.value(); speed = B.rcfToRpm(g, r);
            head = { label: "Speed", value: U.fmt(Math.round(speed), 6) + " rpm" };
            rows = [["Force", U.fmt(g, 6) + " × g"], ["Radius", U.fmt(r) + " cm"]];
            formula = "rpm = sqrt(" + U.fmt(g, 6) + " x g / (1.118e-5 x " + U.fmt(r) + " cm)) = " + U.fmt(Math.round(speed), 6) + " rpm";
          } else {
            draw({ rmax: r, rmin: rm, labels: { rmax: "r_max " + U.fmt(r) + " cm", rav: "", rmin: "" } });
            return { empty: last === "rpm" ? "Enter a speed in rpm." : "Enter a force in × g to get rpm." };
          }
          lastG = g; lastRpm = speed;
          alerts = speedAlerts(g, speed, r);
          const R = B.radiiRcf(speed, r, rm);
          const gt = (x) => U.fmt(Math.round(x.g), 6) + " × g";
          draw({ rmax: r, rmin: rm, labels: {
            rmax: "r_max " + U.fmt(r) + " cm \u00b7 " + gt(R.rmax), rav: R.rav ? "r_av " + U.fmt(R.rav.r) + " cm \u00b7 " + gt(R.rav) : "",
            rmin: R.rmin ? "r_min " + U.fmt(R.rmin.r) + " cm \u00b7 " + gt(R.rmin) : "",
            callout: U.fmt(Math.round(speed), 6) + " rpm", callout2: "= " + gt(R.rmax) + " at r_max" } });
          // Side-by-side summary of the force at the three radii.
          const cell = (name, x) => h("span", { class: "wb-sumcell" }, [h("span", { class: "wb-sumname" }, name),
            h("b", {}, x ? gt(x) : "\u2013"), h("span", { class: "hint" }, x ? U.fmt(x.r) + " cm" : "add r_min")]);
          const summary = h("span", { class: "wb-summary", role: "group", "aria-label": "Force at each radius" }, [cell("r_max", R.rmax), cell("r_av", R.rav), cell("r_min", R.rmin)]);
          return { primary: head, rows, formula, alerts, note: summary, equation: last === "rpm" ? "RCF = 1.118e-5 x r x rpm^2" : "rpm = sqrt(RCF / (1.118e-5 x r))",
            basis: "Centripetal acceleration over standard gravity, 1.118e-5 = (2π/60)² / 980.665 for r in cm (a physical identity, so no paper is linked)." };
        });
      }
      run();
    },
  });
})(window.XK);
