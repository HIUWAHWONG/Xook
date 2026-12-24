/* Western Blot & Gel Suite: protein assay and equal-loading volumes, band densitometry with a loading control,
 * and the publication bar plot as three steps of one page. Each step is the calculator that has its own page
 * (protein-wb, gel-densitometry, barplot), rendered by the same code, so the maths and exports are not duplicated. */
(function (XK) {
  "use strict";

  XK.registerTool({
    id: "wb-gel-workbench", title: "Western Blot & Gel Suite", symbol: "Wg", category: "Proteins, Assays & Plots",
    summary: "Protein assay and loading volumes, band densitometry with a loading control, and a bar plot with statistics in three steps.",
    needs: ["workflowsuite", "stats", "grid", "datatable", "plot", "figui", "gelnorm", "biostats"],
    keywords: "western blot workflow bca bradford protein quantification equal loading lysate loading buffer densitometry band intensity rolling baseline loading control actin gapdh total protein fold change bar plot dot plot sd sem significance publication figure gel quantification",
    remember: false,
    method: "<p>Step 1 fits a standard curve to the protein assay standards and back-calculates each lysate; the sample, loading buffer and water volumes follow from the target mass per lane. Step 2 integrates each band after a background model, divides the target by the loading control of the same lane and divides again by the mean of the control group. Step 3 plots those fold changes and applies the test chosen there.</p>" +
      "<p class=\"note\">Scope: densitometry is only quantitative inside the linear range of the detection method; a saturated band under-reports. The steps share data only where a button says so (the fold changes go from Step 2 to Step 3); the loading volumes of Step 1 are not read back into Step 2.</p>",
    render(root, link) {
      XK.workflowSuite.mount(root, link, {
        id: "wb-gel-workbench", title: "Western blot workflow", prefKey: "wbGelStep",
        steps: [
          { id: "assay", label: "Protein assay & loading", title: "the protein assay", tool: "protein-wb",
            hint: "Step 1. Fit the standard curve, then get the lysate, loading buffer and water volume for each lane." },
          { id: "bands", label: "Band densitometry", title: "band densitometry", tool: "gel-densitometry",
            hint: "Step 2. Enter band intensities (or integrate a lane profile with a rolling baseline), choose the loading control and the control group." },
          { id: "plot", label: "Bar plot & statistics", title: "the bar plot", tool: "barplot",
            hint: "Step 3. Fold changes sent from Step 2 arrive here with mean, SD or SEM, a test and export as SVG, PNG or PDF." },
        ],
      });
    },
  });
})(window.XK);
