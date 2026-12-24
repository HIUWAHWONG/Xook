/* 96-Well Assay & IC50 Suite: plate layout and dilution preparation, reader matrix normalisation, and 4PL IC50 fits as three steps.
 * Step 1 is the plate map designer, Step 3 the dose-response tool; Step 2 (js/lib/panel-assay.js) joins them. */
(function (XK) {
  "use strict";

  XK.registerTool({
    id: "assay-plate-workbench", title: "96-Well Assay & IC50 Suite", symbol: "Ap", category: "Proteins, Assays & Plots",
    summary: "Paint a 96-well plate and its dilution series, normalise a plate reader matrix to blank and vehicle, and fit 4PL IC50 curves, then score a two-drug checkerboard for Bliss and Loewe synergy.",
    needs: ["workflowsuite", "assay", "panelassay", "synergy", "panelsynergy", "platemap", "platereader", "plot", "figui", "stats", "grid", "datatable"],
    keywords: "96 well plate assay workflow ic50 ec50 dose response 4pl four parameter logistic hill slope plate layout serial dilution drug screen cell viability blank vehicle control normalization plate reader absorbance luminescence fluorescence z prime",
    remember: false,
    method: "<p>Step 1 paints the plate (controls, blanks and a dilution series per compound) and gives the tube volumes that prepare each series. Step 2 reads a pasted reader matrix through that layout, subtracts the blank and expresses every well as a percentage of the vehicle control. Step 3 fits <code>y = bottom + (top &minus; bottom)/(1 + (IC<sub>50</sub>/x)<sup>hill</sup>)</sup></code> to every compound by unweighted least squares and reports the relative IC<sub>50</sub> with a 95% interval, the absolute IC<sub>50</sub>, the Hill slope and r&sup2;. Step 4 scores a drug combination checkerboard against Bliss independence and Loewe additivity.</p>" +
      "<p class=\"note\">Scope: the synergy scores are a screening summary of one checkerboard, not a fitted interaction model, and carry no significance test. An IC<sub>50</sub> is only trustworthy when the tested doses reach both plateaus; one outside the tested range is an extrapolation, and the page says so. The normalisation is the one stated in Step 2.</p>",
    render(root, link) {
      XK.workflowSuite.mount(root, link, {
        id: "assay-plate-workbench", title: "96-well assay workflow", prefKey: "assayPlateStep",
        steps: [
          { id: "layout", label: "Plate layout & dilutions", title: "the plate layout", panel: "assay-layout",
            hint: "Step 1. Paint blanks, controls and a dilution series per compound; the tube volumes that prepare each series appear below the plate." },
          { id: "normalize", label: "Reader matrix & normalisation", title: "the plate reader step", panel: "assay-normalize",
            hint: "Step 2. Paste the reader grid; wells are mapped by the layout, the blank is subtracted and each well becomes a percentage of the vehicle control." },
          { id: "fit", label: "4PL IC50 fit", title: "the IC50 fit", tool: "doseresponse",
            hint: "Step 3. Four-parameter logistic fits for every compound, with relative and absolute IC50, Hill slope and r\u00b2, and the figure for export." },
          { id: "synergy", label: "Combination synergy", title: "the combination synergy step", panel: "assay-synergy",
            hint: "Step 4. Score a two-drug dose checkerboard against Bliss independence and Loewe additivity, with a synergy heatmap beside the single-agent 4PL curves." },
        ],
      });
    },
  });
})(window.XK);
