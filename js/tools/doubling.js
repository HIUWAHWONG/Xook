/* Doubling time from two counts, and what to seed for the cells you need on the day you need them. */
(function (XK) {
  "use strict";
  const { numberField, layout, compute } = XK.ui;
  const U = XK.units;

  const CELLS = { cells: 1, "x10^3": 1e3, "x10^4": 1e4, "x10^5": 1e5, "x10^6": 1e6, "x10^7": 1e7, "x10^8": 1e8 };
  /** A cell count as "9.4 x 10^5", which is how it is written on a flask. */
  function cellCount(n) {
    if (!isFinite(n) || n <= 0) return "—";
    const e = Math.floor(Math.log10(n));
    if (e < 3) return U.fmt(n, 3);
    const m = n / Math.pow(10, e);
    return U.fmt(m, 3) + " × 10^" + e;
  }

  XK.registerTool({
    id: "doubling",
    title: "Doubling time & passage",
    symbol: "Dt",
    category: "Solutions & Cell Culture",
    summary: "Doubling time from two counts, then how many cells to seed to have what you need on the day you need it.",
    keywords: "doubling time population doubling level pdl growth rate split ratio passage planning seeding density confluence cell culture expansion generation time",
    render(root) {
      const seeded = numberField({ label: "Cells seeded", value: "2", units: CELLS, unit: "x10^5", onChange: () => run() });
      const counted = numberField({ label: "Cells counted", value: "9.4", units: CELLS, unit: "x10^5", onChange: () => run() });
      const elapsed = numberField({ label: "Time between them", value: "72", units: { h: 1, days: 24 }, unit: "h", onChange: () => run() });
      const target = numberField({ label: "Cells needed", value: "1", units: CELLS, unit: "x10^7",
        hint: "For the next experiment — leave empty to just get the doubling time", onChange: () => run() });
      const when = numberField({ label: "Days until you need them", value: "4", units: { days: 1 }, onChange: () => run() });

      const result = layout(root, {
        inputs: [seeded.el, counted.el, elapsed.el, target.el, when.el],
        method:
          "<p><b>Doubling time = t × ln2 ÷ ln(N<sub>t</sub> ÷ N<sub>0</sub>)</b>, where t is the time between the two counts. " +
          "Population doublings = log<sub>2</sub>(N<sub>t</sub> ÷ N<sub>0</sub>); add them up over passages to keep a population doubling level (PDL) for the line.</p>" +
          "<p><b>To seed:</b> N<sub>0</sub> = N<sub>target</sub> ÷ 2<sup>(days ÷ doubling time)</sup>. The split ratio is the cells you have now divided by the cells to seed.</p>" +
          "<p>This assumes the cells stay in exponential growth over the whole period, which they do not once they approach confluence or run the medium down. " +
          "Count at a point where the flask is still well below confluent, and treat a doubling time from a single pair of counts as an estimate — " +
          "primary cells and late-passage lines slow down as they go.</p>",
      });

      function run() {
        compute(result, () => {
          const n0 = seeded.base(), n1 = counted.base(), t = elapsed.base();
          if (isNaN(n0) || isNaN(n1) || isNaN(t)) return { empty: "Enter the cells seeded, the cells counted, and the time between them." };
          if (n0 <= 0 || n1 <= 0) return { error: "Both counts have to be above zero." };
          if (t <= 0) return { error: "The time between the counts has to be above zero." };
          if (n1 <= n0) return { error: "The second count is not higher than the first, so there is no doubling time to work out. Check which count is which." };

          const fold = n1 / n0;
          const pd = Math.log2(fold);
          const td = (t * Math.LN2) / Math.log(fold);          // hours
          const mu = (Math.log(fold) / t) * 24;                 // per day
          const rows = [
            ["Population doublings", U.fmt(pd, 3) + " over " + U.fmt(t, 4) + " h"],
            ["Fold increase", U.fmt(fold, 3) + "×"],
            ["Growth rate", U.fmt(mu, 3) + " per day"],
            ["Doubling time", U.fmt(td / 24, 3) + " days"],
          ];

          const want = target.base(), days = when.base();
          const steps = [];
          if (!isNaN(want) && want > 0 && !isNaN(days) && days > 0) {
            const doublings = (days * 24) / td;
            const seed = want / Math.pow(2, doublings);
            rows.push(["Seed now", cellCount(seed) + " cells"]);
            rows.push(["Split ratio from this flask", seed < n1 ? "1 : " + U.fmt(n1 / seed, 3) : "not enough cells — expand first"]);
            steps.push(`In ${U.fmt(days, 3)} days the culture goes through ${U.fmt(doublings, 3)} doublings, a ${U.fmt(Math.pow(2, doublings), 3)}× increase.`);
            steps.push(`To end with ${cellCount(want)} cells, seed ${cellCount(seed)}.`);
            if (seed > n1) steps.push("That is more than the flask holds now — grow it on for " + U.fmt(Math.log2(seed / n1) * td / 24, 2) + " more days first.");
            steps.push("Time from today's count to the target, with no further passage: " + U.fmt(Math.log2(want / n1) * td / 24, 3) + " days.");
          }
          return {
            primary: { label: "Doubling time", value: U.fmt(td, 3) + " h" },
            formula: "Doubling time = t x ln2 / ln(N/N0) = " + U.fmt(t, 4) + " h x 0.6931 / ln("
              + U.fmt(n1, 4) + " / " + U.fmt(n0, 4) + ") = " + U.fmt(td, 4) + " h ("
              + U.fmt(Math.log2(n1 / n0), 3) + " doublings over the interval)",
            alerts: [
              // Under one doubling the measurement is mostly the error on two counts; over about
              // eight the culture has been through the stationary phase and back.
              Math.log2(n1 / n0) < 1 ? "Less than one doubling over this interval, so the answer is "
                + "mostly the error on the two counts. Leave the culture longer before counting again." : null,
              Math.log2(n1 / n0) > 8 ? "More than eight doublings. A culture left this long has probably hit "
                + "confluence or run out of medium partway, so this is an average over two different growth rates." : null,
              td < 6 ? "A doubling time under 6 h is faster than almost any mammalian line; check the counts and the "
                + "interval are the right way round." : null,
            ].filter(Boolean),
            rows, steps,
            note: "Measured over one interval in exponential growth. Confluent or starved cultures give a longer apparent doubling time.",
          };
        });
      }
      run();
    },
  });
})(window.XK);
