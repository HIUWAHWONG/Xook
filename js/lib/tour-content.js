/*
 * Xook - content for the Guided Tour, the Quick Manual drawers and the FCS "How it's calculated" cards.
 *
 * Static, trusted markup written in this repository (SVG diagrams and entity-escaped HTML). Nothing here reads user
 * data. The FCS viewer asks for its config with XK.tourContent.fcs(hooks) so that the tool can supply the closures
 * that load the sample dataset and switch workspaces; the other workbenches are registered right here because their
 * steps only point at controls that every render produces.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const GT = XK.guidedTour;
  const f1 = (v) => (Math.round(v * 10) / 10).toString();

  const BLUE = "#2b6cb0", RED = "#d9534f", GREEN = "#2e9e6b", AMBER = "#d98a1f";
  const svg = (w, h, body) => '<svg viewBox="0 0 ' + w + " " + h + '" width="100%" role="presentation" xmlns="http://www.w3.org/2000/svg" font-family="system-ui,sans-serif" font-size="10" fill="currentColor">' + body + "</svg>";
  // Publication-style schematics (cloning figures): one palette, rounded shapes, no overlapping text. Frame comes from .gt-svg / .wb-diagram.
  const PUB = { blue: "#2563EB", teal: "#0D9488", amber: "#D97706", slate: "#334155", muted: "#64748B", blueTint: "#DBEAFE", amberTint: "#FEF3C7", tealTint: "#CCFBF1", line: "#CBD5E1" };
  const MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";
  const pubSvg = (w, h, label, body) => '<svg viewBox="0 0 ' + w + " " + h + '" width="100%" role="img" aria-label="' + label + '" xmlns="http://www.w3.org/2000/svg" font-family="system-ui,-apple-system,Segoe UI,sans-serif" font-size="11" fill="' + PUB.slate + '" style="font-variant-numeric:tabular-nums;max-width:560px">' + body + "</svg>";
  const pT = (x, y, str, o) => { o = o || {}; return '<text x="' + x + '" y="' + y + '"' + (o.a ? ' text-anchor="' + o.a + '"' : "") + (o.b ? ' font-weight="600"' : "") + (o.c ? ' fill="' + o.c + '"' : "") + (o.s ? ' font-size="' + o.s + '"' : "") + (o.m ? ' font-family="' + MONO + '"' : "") + ">" + str + "</text>"; };
  /** One strand of base letters: cells of 24 px starting at x0, mono, centred on baseline y. */
  const letters = (x0, y, str, col) => str.split("").map((c, i) => pT(x0 + 12 + i * 24, y, c, { a: "middle", m: 1, s: 12, c: col || PUB.slate, b: 1 })).join("");

  const dots = (cx, cy, rx, ry, n, col, seed) => {
    let out = "", a = seed || 7;
    const rnd = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
    for (let i = 0; i < n; i++) {
      const r = Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * 0.45, t = rnd() * 6.2832;
      out += '<circle cx="' + f1(cx + Math.cos(t) * r * rx) + '" cy="' + f1(cy + Math.sin(t) * r * ry) + '" r="1.3" fill="' + col + '" opacity=".55"/>';
    }
    return out;
  };

  // ---------- Quick Manual diagrams ----------
  const gatingSvg = svg(300, 132,
    '<rect x="6" y="6" width="130" height="92" fill="none" stroke="currentColor" opacity=".4"/>' +
    dots(60, 58, 50, 34, 90, BLUE, 3) + dots(112, 80, 10, 10, 14, RED, 5) +
    '<ellipse cx="62" cy="56" rx="48" ry="34" fill="none" stroke="' + AMBER + '" stroke-width="1.8"/>' +
    '<text x="6" y="112">FSC-A vs SSC-A</text><text x="6" y="125" opacity=".7">gate cells, leave debris out</text>' +
    '<path d="M138 56h22" stroke="currentColor"/><path d="M155 52l6 4-6 4" fill="none" stroke="currentColor"/>' +
    '<rect x="164" y="6" width="130" height="92" fill="none" stroke="currentColor" opacity=".4"/>' +
    '<path d="M174 90L286 14" stroke="currentColor" opacity=".25"/>' + dots(224, 52, 36, 7, 70, BLUE, 11) + dots(236, 34, 5, 12, 12, RED, 9) +
    '<polygon points="176,84 284,12 284,28 176,96" fill="none" stroke="' + AMBER + '" stroke-width="1.8"/>' +
    '<text x="164" y="112">FSC-A vs FSC-H</text><text x="164" y="125" opacity=".7">keep the diagonal singlets</text>');
  const stylesSvg = svg(300, 100,
    '<rect x="4" y="4" width="88" height="70" fill="none" stroke="currentColor" opacity=".4"/>' + dots(48, 40, 24, 18, 120, BLUE, 2) + '<text x="4" y="90">Pseudocolor</text>' +
    '<rect x="106" y="4" width="88" height="70" fill="none" stroke="currentColor" opacity=".4"/>' +
    '<ellipse cx="150" cy="40" rx="34" ry="24" fill="none" stroke="' + BLUE + '" opacity=".4"/><ellipse cx="150" cy="40" rx="22" ry="15" fill="none" stroke="' + BLUE + '" opacity=".7"/><ellipse cx="150" cy="40" rx="10" ry="7" fill="none" stroke="' + BLUE + '"/><text x="106" y="90">Contour</text>' +
    '<rect x="208" y="4" width="88" height="70" fill="none" stroke="currentColor" opacity=".4"/>' +
    '<path d="M212 72C226 72 232 30 244 26S256 60 266 66 280 72 292 72" fill="' + BLUE + '" opacity=".35" stroke="' + BLUE + '"/>' +
    '<path d="M262 6v66" stroke="' + RED + '" stroke-width="1.6" stroke-dasharray="4 3"/><text x="266" y="16" fill="' + RED + '">cutoff</text><text x="208" y="90">1D marginal cutoff</text>');
  const compSvg = svg(300, 122,
    '<path d="M6 80C26 80 32 20 50 20S72 80 96 80" fill="none" stroke="' + GREEN + '" stroke-width="1.8"/>' +
    '<path d="M54 80C72 80 80 38 98 38S120 80 144 80" fill="none" stroke="' + AMBER + '" stroke-width="1.8"/>' +
    '<text x="8" y="96">stain A (own detector)</text><text x="62" y="108" fill="' + AMBER + '">spillover into B</text>' +
    '<path d="M164 80C180 80 188 74 200 70S214 40 224 30S238 24 244 24S262 72 286 80" fill="' + BLUE + '" opacity=".25" stroke="' + BLUE + '"/>' +
    '<path d="M164 80C176 80 184 30 196 26S212 62 224 78" fill="' + GREEN + '" opacity=".3" stroke="' + GREEN + '"/>' +
    '<path d="M214 10v70" stroke="' + RED + '" stroke-width="1.6" stroke-dasharray="4 3"/><text x="170" y="12" fill="' + RED + '">FMO 99th percentile</text>' +
    '<text x="164" y="96">FMO (green) sets where</text><text x="164" y="109">positive begins</text>');
  const keysSvg = svg(300, 60,
    '<rect x="6" y="8" width="60" height="22" rx="4" fill="none" stroke="currentColor"/><text x="14" y="23">Ctrl+Z</text><text x="72" y="23">undo</text>' +
    '<rect x="116" y="8" width="60" height="22" rx="4" fill="none" stroke="currentColor"/><text x="124" y="23">Ctrl+Y</text><text x="182" y="23">redo</text>' +
    '<rect x="6" y="36" width="60" height="22" rx="4" fill="none" stroke="currentColor"/><text x="14" y="51">Delete</text><text x="72" y="51">remove gate</text>');

  const heatSvg = svg(300, 110,
    '<g font-size="8">' + [[-1, 0, 1, 0], [1, -1, 0, 1], [0, 1, -1, 0]].map((row, i) => row.map((v, j) => '<rect x="' + (60 + j * 34) + '" y="' + (14 + i * 24) + '" width="32" height="22" fill="' + (v > 0 ? RED : v < 0 ? BLUE : "#e5e7eb") + '" opacity="' + (v ? 0.8 : 0.9) + '"/>').join("") + '<text x="30" y="' + (29 + i * 24) + '">C' + (i + 1) + '</text>').join("") + '<text x="60" y="10">CD3</text><text x="94" y="10">CD4</text><text x="128" y="10">CD8</text><text x="162" y="10">CD19</text><text x="208" y="42">z &gt; 0</text><text x="208" y="58">z &lt; 0</text></g>');
  const overrideSvg = svg(300, 110,
    '<rect x="30" y="14" width="100" height="80" fill="none" stroke="currentColor" opacity=".5"/><rect x="48" y="30" width="56" height="44" fill="none" stroke="' + BLUE + '" stroke-width="1.6"/><text x="36" y="106" font-size="8">global gate</text>' +
    '<rect x="170" y="14" width="100" height="80" fill="none" stroke="currentColor" opacity=".5"/><rect x="190" y="38" width="56" height="44" fill="none" stroke="' + AMBER + '" stroke-width="1.6" stroke-dasharray="4 2"/><text x="176" y="106" font-size="8">this sample only</text>');
  const flowSvg = svg(300, 90,
    '<rect x="10" y="22" width="70" height="42" rx="4" fill="none" stroke="currentColor"/><text x="20" y="40" font-size="8">events</text><text x="20" y="54" font-size="8">gates, axes</text>' +
    '<path d="M84 43H126" stroke="' + BLUE + '"/><rect x="130" y="22" width="60" height="42" rx="4" fill="none" stroke="' + BLUE + '" stroke-width="1.6"/><text x="140" y="46" font-size="9">gzip</text>' +
    '<rect x="214" y="22" width="76" height="42" rx="4" fill="' + GREEN + '" opacity=".18" stroke="' + GREEN + '"/><text x="222" y="46" font-size="9">.xookflow</text>');
  const alignSvg = svg(300, 110,
    '<path d="M20 90C50 90 60 30 130 28" fill="none" stroke="' + BLUE + '" stroke-width="1.6"/><path d="M20 90C40 70 70 36 130 26" fill="none" stroke="' + AMBER + '" stroke-width="1.6" stroke-dasharray="4 2"/>' +
    '<text x="140" y="34" font-size="8" fill="' + BLUE + '">batch 1</text><text x="140" y="46" font-size="8" fill="' + AMBER + '">batch 2</text>' +
    '<path d="M180 90C210 66 240 40 285 28" fill="none" stroke="' + GREEN + '" stroke-width="2"/><text x="184" y="104" font-size="8">aligned (goal)</text>');
  const workflowSvg = svg(300, 56, [["1", "Load"], ["2", "Gate"], ["3", "Cutoff"], ["4", "Export"]].map((q, i) =>
    '<rect x="' + (6 + i * 74) + '" y="8" width="62" height="34" rx="6" fill="none" stroke="' + (i === 2 ? BLUE : "currentColor") + '" stroke-width="1.4"/>' +
    '<text x="' + (14 + i * 74) + '" y="29" font-weight="700">' + q[0] + "  " + q[1] + "</text>" + (i < 3 ? '<path d="M' + (69 + i * 74) + ' 25h10" stroke="currentColor"/>' : "")).join(""));
  const FCS_MANUAL = [
    { id: "workflow", title: "Four steps from file to figure", svg: workflowSvg,
      text: "The shortest route through a typical panel.",
      bullets: [["Step 1 \u2014 Load & Compensate", "Drop .fcs files (or open a demo), tag single-stain, unstained and FMO samples, then switch on Apply Compensation."],
        ["Step 2 \u2014 Gate Debris & Singlets", "Click Auto Gates, or draw a Polygon on FSC-A vs SSC-A and then FSC-A vs FSC-H."],
        ["Step 3 \u2014 Set Threshold / Polygon Gates", "Use Threshold Cutoff (next to the X and Y axis pills) for a positive cutoff, or Rectangle, Polygon and Quadrant for populations. Quick Actions in the left rail applies the gates to every tube."],
        ["Step 4 \u2014 Export Stats & Figures", "Copy or download the statistics table, then pin plots to the Figure Tray or build a panel in Figure Studio."]] },
    { id: "gating", title: "Debris and singlet gating", svg: gatingSvg,
      text: "Gate the live cells first, then keep single cells. Each new gate is drawn inside the selected population and is evaluated on every loaded FCS sample.",
      steps: [["Plot FSC-A vs SSC-A", "and gate the main cell cloud; debris sits near the origin."],
        ["Open the cells gate", "then plot FSC-A vs FSC-H inside it."],
        ["Keep the diagonal", "doublets lie above it, with a larger area for the same height."]] },
    { id: "styles", title: "Pseudocolor, Contour and 1D cutoff lines", svg: stylesSvg,
      text: "The plot-style pills (Pseudocolor, Contour, Zebra, More) under the axis row change how density is drawn; the cutoff line works on 1D data and on the marginal projections.",
      steps: [["Pick a style", "One click on Pseudocolor, Contour or Zebra; More holds KDE, Histogram and ECDF."],
        ["Click Threshold Cutoff", "beside the axis pills: once for a horizontal line, again for a vertical one."],
        ["Drag the line", "the readout shows the share of events above and below as you move it."]] },
    { id: "comp", title: "Compensation and FMO controls", svg: compSvg,
      text: "Compensation removes spillover; an FMO control sets where positive begins.",
      steps: [["Tag the controls", "with the role menu in the sample strip: single-stain, unstained, FMO."],
        ["Estimate or reuse a matrix", "from the single stains (QC & Compensation) or the one embedded in the file."],
        ["Switch on Apply Compensation", "and it applies to every plot, gate and statistic."],
        ["Place the cutoff at the FMO", "the line sits at its 99th percentile inside the same gate path. Estimates need bright, well separated single-stain controls."]] },
    { id: "heatmap", title: "Cluster marker heatmap and differential abundance", svg: heatSvg,
      text: "Run clustering first (Models & High-Dim); the heatmap and the abundance table then use that result.",
      steps: [["Read the heatmap", "each cell is the cluster median asinh value as a Z score (per marker by default, or per cluster); hover for the exact median; export SVG or PNG."],
        ["Name the groups", "with two or more clustered samples, type each sample's group (for example Control, Treated) under Differential cluster abundance."],
        ["Read the table", "percentage per group, log2 fold change against the reference group, and Welch / Mann-Whitney P values (ANOVA / Kruskal-Wallis for three or more groups)."],
        ["Mind the limits", "each sample is one replicate, a test needs two samples per group, and nothing is corrected for the number of clusters."]] },
    { id: "override", title: "Per-sample gate override", svg: overrideSvg,
      text: "Move one gate for one sample without touching the others.",
      steps: [["Select the gate", "then switch on Override for This Sample."],
        ["Edit the boundary", "only the sample on screen changes; every other sample keeps the global gate."],
        ["Look for the pin", "in the Gates list it marks gates with custom boundaries (filled when the open sample uses one)."],
        ["Revert to Global", "drops the custom boundary. Templates keep only the global gate; overrides travel in the .xookflow archive. Record why you overrode: it changes what a population means between samples."]] },
    { id: "xookflow", title: "Save and restore a .xookflow session", svg: flowSvg,
      text: "One gzip file holds the whole analysis; the older .xook.json keeps settings only.",
      steps: [["Save Session (.xookflow)", "in Templates & Merge writes samples (events optional), roles, compensation or unmixing, axis transforms, gates, batch alignment, clustering and Figure Studio."],
        ["Load Session (.xookflow)", "restores samples inside the file and matches the others by name."],
        ["Untick the events", "to share only settings and results; archives with events can be large."]] },
    { id: "align", title: "Batch alignment", svg: alignSvg,
      text: "A simplified per-channel version of CytoNorm; it cannot repair a batch that lost a population, and the .fcs files are never changed.",
      steps: [["Name the batches", "in QC & Compensation > Batch Alignment, one batch name per FCS sample."],
        ["Tick the references", "the control sample of each batch."],
        ["Pick a curve", "each fluorescence channel is mapped in asinh space so reference quantiles land on their average (piecewise-linear or monotone spline)."],
        ["Align before clustering", "switch it on before a pooled UMAP so batch offsets do not become clusters."]] },
    { id: "keys", title: "Keyboard shortcuts", svg: keysSvg,
      text: "Shortcuts work in the Analyze & Gate workspace when no text field has focus. Double-click a gate label to rename it; double-click (or Enter) closes a polygon while drawing. Delete or Backspace removes the selected gate, not a single vertex.",
      keys: [["Ctrl+Z / Ctrl+Y", "Undo / redo a gate edit"], ["Delete / Backspace", "Delete the selected gate"], ["R / P / L / E", "Rectangle, polygon, lasso, ellipse"], ["M", "Magnetic density gate"], ["\u2190 / \u2192", "Previous / next FCS sample"], ["\u2191 / \u2193", "Parent / child gate"], ["Space", "Toggle Compare Overlay"], ["Esc", "Cancel drawing, close popovers"], ["?", "Full shortcut list"]] },
  ];

  // ---------- "How it's calculated" diagrams ----------
  const layoutSvg = svg(345, 70,
    '<rect x="4" y="10" width="60" height="30" fill="none" stroke="currentColor"/><text x="12" y="29">HEADER</text><text x="4" y="52">byte 0\u201357</text>' +
    '<rect x="64" y="10" width="90" height="30" fill="none" stroke="' + BLUE + '" stroke-width="1.6"/><text x="72" y="29">TEXT</text><text x="64" y="52">$BEGINDATA / $ENDDATA</text>' +
    '<rect x="154" y="10" width="110" height="30" fill="' + BLUE + '" opacity=".15" stroke="' + BLUE + '"/><text x="162" y="29">DATA</text><text x="154" y="64">events, masked by $PnR</text>' +
    '<rect x="264" y="10" width="52" height="30" fill="none" stroke="currentColor" stroke-dasharray="3 2"/><text x="268" y="29" font-size="8">ANALYSIS</text>');
  function asinhSvg() {
    const X = 10000, c = 150, W = 150, H = 80, x0 = 20, y0 = 90;
    const pts = (fn) => { const p = []; for (let i = 0; i <= 60; i++) { const x = (X * i) / 60; p.push(f1(x0 + (x / X) * W) + "," + f1(y0 - fn(x) * H)); } return p.join(" "); };
    const lin = (x) => x / X, log = (x) => Math.log10(Math.max(x, 1)) / 4, as = (x) => Math.asinh(x / c) / Math.asinh(X / c);
    return svg(210, 112,
      '<path d="M20 90h150M20 90V8" stroke="currentColor" fill="none" opacity=".5"/>' +
      '<polyline points="' + pts(lin) + '" fill="none" stroke="' + AMBER + '" stroke-width="1.6"/>' +
      '<polyline points="' + pts(log) + '" fill="none" stroke="' + RED + '" stroke-width="1.6"/>' +
      '<polyline points="' + pts(as) + '" fill="none" stroke="' + BLUE + '" stroke-width="1.8"/>' +
      '<text x="120" y="76" fill="' + AMBER + '">linear</text><text x="100" y="22" fill="' + RED + '">log10 (floor at 1)</text><text x="60" y="38" fill="' + BLUE + '">asinh(x/150)</text>' +
      '<text x="20" y="104">raw value 0 \u2192 10,000</text>');
  }
  const raySvg = svg(290, 100,
    '<polygon points="30,70 60,15 130,10 160,60 100,88" fill="' + BLUE + '" opacity=".12" stroke="' + BLUE + '" stroke-width="1.6"/>' +
    '<circle cx="85" cy="48" r="3.5" fill="' + GREEN + '"/><path d="M85 48H200" stroke="' + AMBER + '" stroke-dasharray="4 3"/>' +
    '<circle cx="152" cy="48" r="3" fill="none" stroke="' + AMBER + '"/><circle cx="196" cy="48" r="0" />' +
    '<text x="170" y="42" fill="' + AMBER + '">1 crossing = inside</text><circle cx="190" cy="82" r="3.5" fill="' + RED + '"/><path d="M190 82H214" stroke="' + AMBER + '" stroke-dasharray="4 3"/><text x="130" y="96" fill="' + RED + '">0 crossings = outside</text>');

  const eq = (s) => '<p class="gt-eq">' + s + "</p>";
  const ref = (s) => '<p class="gt-ref">' + s + "</p>";
  const doi = (d) => '<a href="https://doi.org/' + d + '" target="_blank" rel="noopener noreferrer">doi:' + d + "</a>";

  const FCS_METHODS = [
    { id: "fcs-format", title: "ISAC FCS 2.0 / 3.0 / 3.1 layout and log-to-linear conversion",
      html: '<div class="gt-svg">' + layoutSvg + "</div><p>The reader follows the open FCS standard: a fixed HEADER, a delimited TEXT segment and a DATA segment. When the header offsets are 0 (files over 100&nbsp;MB) the byte range comes from <code>$BEGINDATA</code> and <code>$ENDDATA</code>. Integer data are bit-masked with <code>$PnR</code>. A log-amplified integer channel with <code>$PnE = D, F0</code> and range <i>R</i> is converted to a linear value:</p>" +
        eq("<i>x</i><sub>lin</sub> = 10<sup>(<i>x</i><sub>raw</sub> / <i>R</i>) &middot; <i>D</i></sup>") +
        "<p>(the usual offset <i>F</i><sub>0</sub> multiplier applies when it is not 0). Float and double data are used as stored.</p>" +
        ref("Spidlen J, et al. Data File Standard for Flow Cytometry, version FCS 3.1. <i>Cytometry Part A</i> 2010. " + doi("10.1002/cyto.a.20825")) },
    { id: "fcs-comp", title: "Spillover compensation and spectral unmixing",
      html: "<p>Compensation multiplies the linear values of the matrix channels by the inverse of the spillover matrix <b>S</b> (Gauss-Jordan elimination):</p>" +
        eq("<b>X</b><sub>comp</sub> = <b>X</b><sub>raw</sub> <b>S</b><sup>&minus;1</sup>") +
        "<p>A matrix estimated from single-stain controls uses the median difference between positive and negative events:</p>" +
        eq("<i>S</i><sub><i>ij</i></sub> = [Med(<i>X</i><sub><i>j</i>,pos</sub>) &minus; Med(<i>X</i><sub><i>j</i>,neg</sub>)] / [Med(<i>X</i><sub><i>i</i>,pos</sub>) &minus; Med(<i>X</i><sub><i>i</i>,neg</sub>)]") +
        "<p>Spectral unmixing solves <b>y</b> = <b>E</b><sup>T</sup><b>a</b> for the abundances <b>a</b> given measured spectra <b>E</b>, by ordinary or weighted least squares:</p>" +
        eq("<b>&acirc;</b> = (<b>E</b><b>W</b><b>E</b><sup>T</sup>)<sup>&minus;1</sup> <b>E</b><b>W</b><b>y</b>") +
        "<p>with <b>W</b> = identity for ordinary least squares. Scope: estimates are only as good as the single-stain controls (bright, same fluorochrome and gain as the sample); they are not a substitute for instrument-side compensation checks.</p>" +
        ref("Roederer M. Spectral compensation for flow cytometry. <i>Curr Protoc Cytom</i> 2001. " + doi("10.1002/0471142956.cy0114s22") + "<br>Novo D, Gr&eacute;gori G, Rajwa B. Generalized unmixing model for multispectral flow cytometry utilizing nonsquare compensation matrices. <i>Cytometry Part A</i> 2013. " + doi("10.1002/cyto.a.22272")) },
    { id: "fcs-axes", title: "Axis transformations and rolling Time QC",
      html: '<div class="gt-svg">' + asinhSvg() + "</div><p>Axes are Linear, Log10 (values at or below 1 sit on the axis floor) or inverse hyperbolic sine, which is linear near zero and logarithmic for large values so that negative and near-zero events stay visible:</p>" +
        eq("<i>y</i> = asinh(<i>x</i> / <i>c</i>) = ln(<i>x</i>/<i>c</i> + &radic;((<i>x</i>/<i>c</i>)<sup>2</sup> + 1))") +
        "<p>The default cofactor is <i>c</i>&nbsp;=&nbsp;150. Common empirical starting points are about 500 for conventional and 3,000&ndash;6,000 for spectral cytometers; adjust until the negative population is symmetric around zero. Auto Time-QC flags a time bin when its value leaves a rolling band around the rolling median:</p>" +
        eq("|<i>x</i><sub><i>t</i></sub> &minus; median<sub>window</sub>| &gt; <i>k</i> &middot; 1.4826 &middot; MAD<sub>window</sub>") +
        "<p>Scope: Xook uses the plain asinh transform, not a fitted hybrid transform; the display scale never changes the statistics, which are computed on compensated linear values.</p>" +
        ref("Related hybrid linear&ndash;log display transforms: Parks DR, Roederer M, Moore WA. <i>Cytometry Part A</i> 2006. " + doi("10.1002/cyto.a.20258")) },
    { id: "fcs-stats", title: "Population statistics, Stain Index and ray-casting gates",
      html: '<div class="gt-svg">' + raySvg + "</div><p>Statistics use every event of the gated population in the MFI channel (compensated, linear values):</p>" +
        eq("gMFI = exp( (1/<i>n</i>) &sum;<sub><i>x</i><sub><i>i</i></sub>&gt;0</sub> ln <i>x</i><sub><i>i</i></sub> )") +
        eq("rSD = 1.4826 &middot; MAD &nbsp;&nbsp; rCV% = rSD / Median &times; 100") +
        eq("Stain Index = (Median<sub>pos</sub> &minus; Median<sub>neg</sub>) / (2 &middot; rSD<sub>neg</sub>)") +
        "<p>The FMO threshold is the 99th percentile of the FMO sample inside the same gate path. A gate contains an event when a ray from it crosses an odd number of polygon edges (even-odd rule), tested in the axis space the gate was drawn in. The Stain Index is a separation score for titrations and detector settings, not a measure of positivity.</p>" +
        ref("Maecker HT, Frey T, Nomura LE, Trotter J. Selecting fluorochrome conjugates for maximum sensitivity. <i>J Immunol Methods</i> 2004. " + doi("10.1016/j.jim.2004.02.003") + "<br>Maecker HT, Trotter J. Flow cytometry controls, instrument setup, and the determination of positivity. <i>Cytometry Part A</i> 2006. " + doi("10.1002/cyto.a.20333")) },
    { id: "fcs-fits", title: "Cell cycle and proliferation models",
      html: "<p>The cell-cycle fit is a Gaussian G0/G1 peak, a Gaussian G2/M peak (ratio bounded to 1.8&ndash;2.2) and a flat S-phase density broadened by the same Gaussians (a zero-order Dean&ndash;Jett model), fitted by Poisson-weighted non-negative least squares. The proliferation fit models generations as equal-width Gaussians in log10 space at halving intensity. With <i>N</i><sub><i>k</i></sub> events in generation <i>k</i>, the number of original cells is <i>N</i><sub><i>k</i></sub>/2<sup><i>k</i></sup>:</p>" +
        eq("DI = &sum;<sub><i>k</i>=0</sub><sup><i>n</i></sup> <i>k</i>(<i>N</i><sub><i>k</i></sub>/2<sup><i>k</i></sup>) / &sum;<sub><i>k</i>=0</sub><sup><i>n</i></sup> (<i>N</i><sub><i>k</i></sub>/2<sup><i>k</i></sup>)") +
        eq("PI = &sum;<sub><i>k</i>=1</sub><sup><i>n</i></sup> <i>k</i>(<i>N</i><sub><i>k</i></sub>/2<sup><i>k</i></sup>) / &sum;<sub><i>k</i>=1</sub><sup><i>n</i></sup> (<i>N</i><sub><i>k</i></sub>/2<sup><i>k</i></sup>)") +
        "<p>Scope: the cell-cycle model is not the Watson pragmatic model and needs a singlet gate; the proliferation fit needs an undivided-peak reference (control sample, manual value or the brightest peak, which is flagged).</p>" +
        ref("Dean PN, Jett JH. Mathematical analysis of DNA distributions derived from flow microfluorometry. <i>J Cell Biol</i> 1974. " + doi("10.1083/jcb.60.2.523") + "<br>Watson JV, Chambers SH, Smith PJ. A pragmatic approach to the analysis of DNA histograms with a definable G1 peak. <i>Cytometry</i> 1987. " + doi("10.1002/cyto.990080101") + "<br>Roederer M. Interpretation of cellular proliferation data: avoid the panglossian. <i>Cytometry Part A</i> 2011. " + doi("10.1002/cyto.a.21010")) },
    { id: "fcs-hd6", title: "Cluster heatmap, differential abundance and batch alignment",
      html: '<div class="gt-svg">' + heatSvg + "</div><p>The heatmap standardises the cluster medians of asinh-transformed values. Per marker (default) across the <i>k</i> clusters, or per cluster across the <i>d</i> markers:</p>" +
        eq("<i>z</i><sub><i>ij</i></sub> = (<i>m</i><sub><i>ij</i></sub> &minus; <i>m&#772;</i><sub>&middot;<i>j</i></sub>) / <i>s</i><sub>&middot;<i>j</i></sub>") +
        "<p>Differential abundance uses the percentage of each FCS sample in a cluster (the sample is the replicate, never the event) and the log<sub>2</sub> fold change of a group mean against the reference group, with a pseudo-count of 0.01 percentage points:</p>" +
        eq("log<sub>2</sub>FC = log<sub>2</sub>[(<i>p&#772;</i><sub>group</sub> + 0.01) / (<i>p&#772;</i><sub>ref</sub> + 0.01)]") +
        "<p>Two groups are compared with Welch&#39;s t test and the Mann&ndash;Whitney U test, three or more with one-way ANOVA and the Kruskal&ndash;Wallis test (the same code as the Stat Test tool); no correction is made for the number of clusters. Batch alignment fits, per channel, the quantiles <i>q</i><sub><i>b</i></sub>(<i>p</i>) of the reference samples of batch <i>b</i> and maps every value of that batch through a monotone curve to the average quantile function:</p>" +
        eq("<i>g</i>(<i>p</i>) = (1/<i>B</i>) &sum;<sub><i>b</i></sub> <i>q</i><sub><i>b</i></sub>(<i>p</i>), &nbsp; <i>x</i>&prime; = <i>T</i><sub><i>b</i></sub>(<i>x</i>) with <i>T</i><sub><i>b</i></sub>(<i>q</i><sub><i>b</i></sub>(<i>p</i>)) = <i>g</i>(<i>p</i>)") +
        "<p>Values beyond the outer quantiles are shifted, not stretched. Scope: this is a simplified, per-channel form of the spline alignment of Van Gassen et al., which first splits the cells into clusters and aligns each cluster separately; it assumes the reference sample is comparable across batches. The .xookflow archive stores settings, gates, results and optional events as gzip-compressed JSON.</p>" +
        ref("Van Gassen S, Gaudilli&egrave;re B, Angst MS, Saeys Y, Aghaeepour N. CytoNorm: a normalization algorithm for cytometry data. <i>Cytometry Part A</i> 2020. " + doi("10.1002/cyto.a.23904")) },
    { id: "fcs-scope", title: "Scope and limits",
      html: '<p class="note">Xook reads open .fcs files and exports open .csv, .json, .svg and .png only. It is a lightweight in-browser tool for checking, gating and reporting a handful of FCS samples; it is for research use and is not a validated clinical analysis system. Files from instruments that deviate from the standard may need a different export. DOIs are given as supplied by the maintainers; check them against the publisher page before citing.</p>' },
  ];
  const fcsMethodsEl = () => {
    const h = XK.ui.h;
    return h("div", { class: "gt-methods" }, FCS_METHODS.map((c) => h("section", { class: "gt-mcard gt-mcard-flat" }, h("h4", null, c.title), h("div", { class: "gt-html", html: c.html }))));
  };

  /** Config for the FCS viewer: hooks = { load, goTo(ws), plot, comp, tools, export, ensure }. */
  function fcs(hooks) {
    const H = hooks || {};
    return {
      manualTitle: "FCS Quick Manual", manual: FCS_MANUAL,
      prepare: () => { if (H.ensure) H.ensure(); },
      after: () => { if (H.goTo) H.goTo("gate"); },
      steps: [
        { target: () => H.samples && H.samples(), title: "Load or switch FCS samples", text: "Drop .fcs files here or use + Add .fcs. The simulated PBMC dataset is loaded for this tour. Click a sample to make it active; roles (Sample, FMO, Unstained, Single-Stain) are set in the strip.", before: () => H.goTo && H.goTo("gate") },
        { target: () => H.plotStyle && H.plotStyle(), title: "Switch plot styles and projections", text: "The plot-style pills (Pseudocolor, Contour, Zebra, and More for KDE, Histogram and ECDF) change how events are drawn. Flow Rate QC appears beside them when the run has an unsteady event rate. 2D plots also show density marginals on the top and right edges for cutoff lines." },
        { target: () => H.comp && H.comp(), title: "Apply compensation and asinh scaling", text: "Turn on Apply Compensation to use the spillover matrix. Axis scale (Linear, Log10, asinh) is chosen beside each axis; asinh with cofactor 150 is the usual start." },
        { target: () => H.tools && H.tools(), title: "Draw gates with live preview", text: "Pick Rectangle, Polygon or Quadrant, or Threshold Cutoff beside the axis pills, and draw on the plot. The Active Population Preview in the left rail updates as you drag. While you drag, the readout shows events inside or above and below the cutoff, and the gate is applied to every loaded FCS sample." },
        { target: () => H.workspaces && H.workspaces(), title: "Run Cell Cycle, Proliferation and Leiden clustering", text: "Models & High-Dim holds the DNA-content cell-cycle fit, the dye-dilution proliferation fit, and SOM, UMAP and Leiden clustering on the gated events.", before: () => H.goTo && H.goTo("models") },
        { target: () => H.exportBar && H.exportBar(), title: "Export figures or send to Stat Test", text: "Download publication SVG or PNG with Source Data, build multi-panel figures in Figure Studio, or send gate statistics to the Stat Test and bar plot tools.", before: () => H.goTo && H.goTo("gate") },
      ],
    };
  }

  // ---------- other workbenches ----------
  const sel = {
    data: ".fig-side .fig-data, .fig-side", side: ".fig-side", stage: ".fig-main > .fig-stage, .fig-main > :first-child", bar: ".fig-bar", result: ".fig-main > .card:last-child",
  };
  const clickText = (text) => () => { const b = Array.from(document.querySelectorAll(".tool button")).find((x) => x.textContent.trim() === text); if (b && !b.disabled) b.click(); };

  function plain(id, cfg) { GT.register(id, Object.assign({ manualTitle: "Quick Manual" }, cfg)); }

  plain("stat-test", {
    steps: [
      { target: sel.data, title: "Enter or paste your groups", text: "Choose a Design first (independent groups, paired or two factors), then paste a table or type values. Columns become groups." },
      { target: ".fig-side .fig-opts + .fig-opts, .fig-side .fig-opts", title: "Let the advisor propose a test", text: "Xook checks normality (Shapiro-Wilk) and equal variances (Brown-Forsythe), proposes a test, and lets you override the test and post-hoc comparisons." },
      { target: sel.result, title: "Read assumptions, advisor and result", text: "The readout lists assumption checks, the advisor's reasoning and the test result with effect sizes, intervals and adjusted P values." },
      { target: sel.stage, title: "Check the figure", text: "Points, error bars and significance brackets update with your choices." },
      { target: sel.bar, title: "Export with a methods paragraph", text: "Download the figure and Source Data, or use Copy Methods for a paragraph that matches the settings on screen." },
    ],
    manual: [
      { id: "design", title: "Choosing a design", text: "Independent groups: values in different animals or wells. Paired: the same subject measured twice. Two factors: a Type III two-way ANOVA with simple-effect comparisons. Repeated measures with three or more conditions are not covered." },
      { id: "tests", title: "Which test?", text: "Two groups: Student's, Welch's or paired t test, Mann-Whitney U, Wilcoxon signed-rank. Three or more: one-way ANOVA, Welch's ANOVA or Kruskal-Wallis, with Tukey-Kramer, Games-Howell, Dunnett or Dunn comparisons. The advisor starts from normality and variance checks." },
      { id: "scope", title: "Limits", text: "With fewer than eight values per group the assumption checks cannot show that an assumption holds, and rank tests are rough below about five values per group. Treat the advisor as a suggestion, not a verdict." },
      { id: "inputs", title: "Hand-overs from other tools", text: "The FCS analyzer, qPCR plate analyzer, plate reader analyzer and gel densitometry can send values straight to Stat Test with Send to buttons." },
    ],
  });
  plain("survival-analysis", {
    prepare: clickText("Sample: mouse xenograft"),
    steps: [
      { target: sel.data, title: "Enter time, status and group", text: "One row per subject: time to event, status (1 = event, 0 = censored) and group. A sample cohort is loaded for this tour." },
      { target: sel.side + " .fig-opts", title: "Set unit, band and reference", text: "Choose the time unit, the confidence band type (log-log or plain) and the reference group for the hazard ratio." },
      { target: sel.stage, title: "Read the Kaplan-Meier curves", text: "Steps drop at each event; tick marks show censored subjects." },
      { target: sel.result, title: "Median survival, log-rank and hazard ratio", text: "The readout reports median survival with intervals, the log-rank test and the log-rank estimate of the hazard ratio." },
      { target: sel.bar, title: "Export", text: "Download the figure, Source Data or a methods paragraph." },
    ],
    manual: [
      { id: "status", title: "Status coding", text: "Status 1 is an event; 0 is a censored observation (lost to follow-up or event-free at the end)." },
      { id: "km", title: "Kaplan-Meier curve and band", text: "Each group gets a product-limit curve with Greenwood's standard error. The band is the log-log interval (stays inside 0 and 1) or the plain interval S \u00b1 1.96 SE." },
      { id: "lr", title: "Log-rank test and hazard ratio", text: "Groups are compared with the log-rank (Mantel-Cox) test. The hazard ratio is the log-rank estimate, not a Cox model estimate, and nothing is adjusted for covariates." },
      { id: "scope", title: "Limits", text: "Censoring must be unrelated to the outcome. With fewer than about five events per group, intervals and P values are rough." },
    ],
  });
  plain("roc-auc", {
    prepare: clickText("Sample: biomarker (simulated)"),
    steps: [
      { target: sel.data, title: "Enter control and case values", text: "Paste one column for controls and one for cases, or load the simulated biomarker sample used here." },
      { target: sel.side, title: "Direction, cutoff and prevalence", text: "Say whether higher values indicate cases, pick a cutoff (or use the Youden optimum) and optionally enter the prevalence for predictive values." },
      { target: sel.stage, title: "Read the ROC curve", text: "Sensitivity is plotted against 1 \u2212 specificity at every observed value used as a cutoff." },
      { target: sel.result, title: "AUC, cutoff and confusion matrix", text: "The readout gives the AUC with a DeLong standard error, the Youden optimum and the 2 \u00d7 2 table with sensitivity, specificity and predictive values." },
      { target: sel.bar, title: "Export", text: "Download the curve, Source Data or a methods paragraph." },
    ],
    manual: [
      { id: "auc", title: "AUC", text: "The trapezoidal area, equal to the Mann-Whitney U statistic divided by the number of case-control pairs. Standard error is DeLong's; the P value tests AUC = 0.5." },
      { id: "youden", title: "Youden optimum", text: "Maximises J = sensitivity + specificity \u2212 1. A cutoff chosen on the same data it is scored on is optimistic; confirm it in new samples." },
      { id: "table", title: "Confusion matrix", text: "At any cutoff the 2 \u00d7 2 table gives sensitivity and specificity (Wilson intervals), predictive values, likelihood ratios and Fisher's exact P. Predictive values depend on prevalence." },
      { id: "scope", title: "Limits", text: "Comparing two correlated curves and covariate-adjusted ROC analysis are not included." },
    ],
  });
  const GEL_METHODS = [
    { id: "gel-m-bg", title: "Background: local lane or rolling baseline",
      html: "<p>For a lane profile (intensity along the lane) the band is the sum over the pixels you select. The background under it is either a straight line between the mean of a few pixels at each edge of the band (local lane background) or a rolling baseline: a minimum filter followed by a maximum filter over a window wider than the band (a one-dimensional rolling ball), smoothed slightly. The baseline never rises above the profile:</p>" +
        eq("net = &sum;<sub><i>i</i>&isin;band</sub> ( <i>I</i><sub><i>i</i></sub> &minus; <i>B</i><sub><i>i</i></sub> )") +
        "<p>The table receives the raw sum as Intensity and the baseline sum as Background, so net = intensity &minus; background as before. Scope: the choice of model changes the numbers; use the same model, window and band width for every lane of a blot. A rolling window narrower than the band removes real signal.</p>" +
        ref("Sternberg SR. Biomedical image processing. <i>Computer</i> 1983;16(1):22&ndash;34. " + doi("10.1109/MC.1983.1654163")) },
    { id: "gel-m-norm", title: "Loading-control normalisation",
      html: eq("ratio<sub><i>l</i></sub> = net<sub>target,<i>l</i></sub> / net<sub>loading,<i>l</i></sub>") + eq("fold<sub><i>l</i></sub> = ratio<sub><i>l</i></sub> / mean(ratio of control group)") +
        "<p>Each lane is divided by its own loading control, then scaled so that the control group averages 1.00. SD uses <i>n</i>&minus;1 and SEM = SD/&radic;<i>n</i>; the unit of replication is the lane (one biological sample), never the band.</p>" },
    { id: "gel-m-linear", title: "Linearity: Beer&ndash;Lambert and detector range",
      html: "<p>Densitometry assumes the signal is proportional to the amount of protein. For transmitted light the Beer&ndash;Lambert law gives absorbance <i>A</i> = <i>&epsilon;cl</i> = &minus;log<sub>10</sub>(<i>I</i>/<i>I</i><sub>0</sub>), linear in <i>c</i> only at moderate absorbance; film and digital detectors saturate at the top and lose the signal in the noise at the bottom.</p>" +
        "<p>Scope: stay inside the linear range of both the target and the loading control (a dilution series of one sample shows it), avoid saturated pixels, and treat ratios as relative, not absolute, amounts.</p>" +
        ref("Gassmann M, Grenacher B, Rohde B, Vogel J. Quantifying Western blots: pitfalls of densitometry. <i>Electrophoresis</i> 2009;30(11):1845&ndash;1855. " + doi("10.1002/elps.200800720") + "<br>Taylor SC, Posch A. The design of a quantitative Western blot experiment. <i>BioMed Res Int</i> 2014;2014:361590. " + doi("10.1155/2014/361590")) },
  ];
  plain("gel-densitometry", {
    prepare: clickText("Load sample blot (simulated)"),
    steps: [
      { target: sel.data, title: "Paste band intensities", text: "One row per band: sample, group, protein, intensity and optional background. A simulated blot is loaded for this tour." },
      { target: ".gd-profile", title: "Or measure a band from a lane profile", text: "Paste a lane profile, set the band window and choose a rolling baseline or a local lane background. The band is added to the table as intensity and background." },
      { target: sel.side + " .field:nth-of-type(n+3)", title: "Pick loading control and control group", text: "Each target is background-subtracted, divided by the loading control of the same lane, then expressed as fold change against the control group (= 1.00)." },
      { target: sel.stage, title: "Read the figure", text: "The figure shows the fold change of the chosen target by group, with the spread of the replicates." },
      { target: ".fig-main .btn-arrow", title: "Send normalized ratios on", text: "Hand the replicate fold changes to Stat Test for a hypothesis test, or to the bar plot for a custom figure." },
    ],
    manual: [
      { id: "format", title: "Table format", text: "Columns: Sample, Group, Protein, Intensity, Background. Use the same lane name for a target and its loading control." },
      { id: "norm", title: "Normalisation", text: "Corrected intensity = intensity \u2212 background; ratio = target / loading control in the same lane; fold change = ratio / mean ratio of the control group." },
      { id: "profile", title: "Lane profile and background", text: "Select the band window on a pasted lane profile. Rolling baseline follows a sloping background; local lane background draws a line between the band edges. Use one model and one band width for the whole blot." },
      { id: "linear", title: "Linearity", text: "Signal is only proportional to protein inside the linear range of the detector (Beer\u2013Lambert holds at moderate absorbance). Saturated bands read low. Check a dilution series of one sample." },
      { id: "scope", title: "Limits", text: "Xook normalises numbers you give it; it does not find bands in an image. A phospho/total ratio needs the total band as the loading control." },
    ],
  });
  plain("qpcr-plate", {
    prepare: clickText("Load example data"),
    steps: [
      { target: sel.data, title: "Paste a raw Ct table", text: "Paste the exported results (Sample, Target and Ct columns are found by name). The example table is loaded for this tour." },
      { target: sel.side, title: "Reference genes, efficiency and calibrator", text: "Choose one or more reference genes, set the amplification efficiency and pick the calibrator sample." },
      { target: ".fig-main > .card:nth-last-child(2)", title: "Check replicate quality", text: "Wells with a large replicate spread are flagged. Exclude them in one click or restore them." },
      { target: sel.result, title: "Fold changes", text: "The readout reports the \u0394\u0394Ct fold change for every gene with its range." },
      { target: sel.bar, title: "Export or send on", text: "Download the figure and results CSV, copy a methods paragraph, or send delta Ct to Stat Test." },
    ],
    manual: [
      { id: "format", title: "Ct table format", text: "Columns Sample, Target and Ct (or Cq). Undetermined wells are kept out of the calculation." },
      { id: "ddct", title: "Normalisation", text: "\u0394Ct = Ct(target) \u2212 Ct(reference); \u0394\u0394Ct = \u0394Ct(sample) \u2212 \u0394Ct(calibrator); fold change = E^\u2212\u0394\u0394Ct, with E = 2 for 100% efficiency." },
      { id: "qc", title: "Replicate quality", text: "Technical replicates with a spread above the threshold are flagged; excluded wells are listed and can be restored." },
      { id: "scope", title: "Limits", text: "Fold changes assume similar efficiencies for target and reference. Without a validated efficiency, treat small changes with care." },
    ],
  });

  // ---------- CRISPR workbenches: Sanger editing analyzer and sgRNA finder ----------
  const ntBox = (x, y, w, fill, label) => '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="18" fill="' + fill + '" opacity=".85"/><text x="' + (x + w / 2) + '" y="' + (y + 12.5) + '" text-anchor="middle" fill="#fff" font-size="9" font-weight="600">' + label + "</text>";
  const cutSvg = svg(330, 164,
    // Top: the target with the 20 nt spacer, the NGG PAM and the cut 3 bp upstream of the PAM.
    ntBox(10, 12, 204, BLUE, "20-nt spacer (5\u2032 \u2192 3\u2032)") + ntBox(214, 12, 36, RED, "NGG") +
    '<path d="M180 6V38" stroke="' + AMBER + '" stroke-width="1.8" stroke-dasharray="4 3"/><text x="150" y="48" fill="' + AMBER + '">Cas9 cut: 3 bp upstream of PAM</text>' +
    '<text x="214" y="8" fill="' + RED + '" font-size="8">PAM</text>' +
    // Middle: an unedited trace stays clean; an edited pool turns into overlapping peaks after the cut.
    '<text x="10" y="70">Control read</text><path d="M10 100q6-26 12 0t12 0t12 0t12 0t12 0t12 0t12 0t12 0t12 0t12 0t12 0t12 0t12 0t12 0t12 0t12 0t12 0t12 0" fill="none" stroke="' + GREEN + '" stroke-width="1.4"/>' +
    '<text x="10" y="126">Edited pool</text>' +
    '<path d="M10 154q6-26 12 0t12 0t12 0t12 0t12 0t12 0t12 0t12 0t12 0t12 0" fill="none" stroke="' + GREEN + '" stroke-width="1.4"/>' +
    '<path d="M118 154q6-18 12 0t12 0t12 0t12 0t12 0t12 0t12 0t12 0" fill="none" stroke="' + BLUE + '" stroke-width="1.2"/><path d="M121 154q6-12 12 0t12 0t12 0t12 0t12 0t12 0t12 0" fill="none" stroke="' + RED + '" stroke-width="1.2"/>' +
    '<path d="M118 76V160" stroke="' + AMBER + '" stroke-dasharray="4 3"/><text x="326" y="112" text-anchor="end" fill="' + AMBER + '">mixed peaks: shifted copies</text><text x="326" y="124" text-anchor="end" opacity=".7">of the control sequence</text>');
  const ampSvg = svg(320, 70,
    '<path d="M10 40H310" stroke="currentColor" stroke-width="2"/>' +
    '<path d="M10 28l12 12-12 12" fill="none" stroke="' + GREEN + '" stroke-width="2"/><text x="10" y="66" fill="' + GREEN + '">sequencing primer</text>' +
    '<path d="M196 24V56" stroke="' + AMBER + '" stroke-width="1.8" stroke-dasharray="4 3"/><text x="170" y="68" fill="' + AMBER + '">cut</text>' +
    '<path d="M24 22H196M24 18v8M196 18v8" stroke="currentColor" fill="none"/><text x="80" y="14">150\u2013250 bp to the cut</text>');
  const spacerSvg = svg(320, 150,
    ntBox(10, 12, 204, BLUE, "spacer, 20 nt (the guide)") + ntBox(214, 12, 40, RED, "NGG PAM") +
    '<text x="10" y="42">5\u2032</text><text x="296" y="42">3\u2032</text>' +
    '<text x="10" y="62" font-weight="600">Cloning oligos (U6 vector, BbsI or BsmBI)</text>' +
    '<text x="10" y="80" fill="' + AMBER + '" font-family="ui-monospace,monospace">5\u2032-CACC</text><text x="62" y="80" fill="' + BLUE + '" font-family="ui-monospace,monospace">[G]+spacer</text><text x="150" y="80" opacity=".7">forward oligo</text>' +
    '<text x="10" y="102" fill="' + AMBER + '" font-family="ui-monospace,monospace">5\u2032-AAAC</text><text x="62" y="102" fill="' + BLUE + '" font-family="ui-monospace,monospace">rev.comp(spacer)[+C]</text><text x="214" y="102" opacity=".7">reverse oligo</text>' +
    '<text x="10" y="124" opacity=".8">Annealed, the 4-nt 5\u2032 overhangs CACC and AAAC match the</text><text x="10" y="138" opacity=".8">sticky ends of the digested vector; [G] is added when the spacer lacks a 5\u2032 G.</text>');

  const CRISPR_EDIT_MANUAL = [
    { id: "ce-workflow", title: "From two reads to an editing estimate",
      text: "Amplify the target from an unedited control and from the edited pool with the same primers, sequence both, and load the two .ab1 reads with the 20-nt guide. The guide is located on either strand and the cut is placed 3 bp from the PAM.",
      steps: [["Load", "the control and edited reads, or press Load demo traces."], ["Enter", "the 20-nt spacer without the PAM."], ["Check", "the aligned chromatograms and the fit quality (R\u00b2)."], ["Read", "the indel distribution, then export."]] },
    { id: "ce-cut", title: "Why mixed peaks appear after the cut", svg: cutSvg,
      text: "Cas9 cuts 3 bp upstream of the NGG PAM. Repair by end joining leaves a mixture of alleles that agree before the cut and carry different insertions or deletions after it, so the edited trace turns into overlapping peaks downstream of the cut." },
    { id: "ce-amplicon", title: "Sequencing best practice", svg: ampSvg,
      text: "Place the sequencing primer 150\u2013250 bp upstream of the cut so that the first 40\u201350 noisy bases are well clear of it and the edited read still has clean signal before the cut. Use the same primer for control and edited reads, and check the control first: if it is messy at the target, no decomposition can rescue it." },
    { id: "ce-viewer", title: "Reading the chromatogram viewer",
      text: "Top: control. Bottom: edited sample. The cut is the dashed line at 0, the blue band is the guide, the red band the PAM. Before the cut the two reads should be identical; after it the edited read shows extra peaks. The panel lists fit R\u00b2 and the pre-cut baseline noise." },
    { id: "ce-indel", title: "Indel distribution and frame", text: "Bars give the share of each indel size from \u221220 to +20 bp. Orange bars are frameshifts (3n+1 or 3n+2), blue bars are in-frame (3n), grey is unedited. Only \u221210 to +10 bp are fitted; the other sizes are shown as not fitted, never as zero editing." },
    { id: "ce-scope", title: "Limits", text: "A simplified peak-height model: inserted sequence is invisible, large deletions and knock-in products are not modelled, estimates below about 5% cannot be told from noise, and there is no significance test. Confirm important edits by amplicon sequencing." },
  ];
  const CRISPR_MANUAL = [
    { id: "cr-workflow", title: "From a target sequence to cloning oligos",
      steps: [["Paste", "the exon or region of interest (FASTA is accepted)."], ["Choose", "the nuclease: SpCas9 (5\u2032-NGG) or Cas12a (5\u2032-TTTV)."], ["Compare", "the rule-of-thumb on-target score, GC% and the mismatch specificity within your sequence."], ["Pick", "a guide, choose BbsI or BsmBI, and copy the oligo pair."]] },
    { id: "cr-spacer", title: "Spacer, PAM and cloning overhangs", svg: spacerSvg,
      text: "SpCas9 reads the NGG PAM directly 3\u2032 of the 20-nt spacer; Cas12a reads a 5\u2032 TTTV PAM. The two oligos anneal to a duplex whose CACC and AAAC overhangs fit the digested vector." },
    { id: "cr-scores", title: "What the scores mean", text: "On-target is a rule-of-thumb (GC window, the base next to the PAM, poly-T), not a trained model. Specificity counts other NGG sites with 1\u20134 mismatches inside the sequence you pasted and weights each mismatch by position; it does not search a genome. Run a genome-wide check before you order guides." },
    { id: "cr-scope", title: "Limits", text: "Mismatch weights are SpCas9 only, so Cas12a guides show GC and the on-target rule but no specificity value. Bulges and non-NGG PAMs are not scored." },
  ];

  const CRISPR_EDIT_METHODS = [
    { id: "ce-m-align", title: "Guide location and cut site",
      html: '<div class="gt-svg">' + cutSvg + "</div><p>The 20-nt guide is matched against the control read on both strands, allowing up to two mismatches. The cut is placed between the 17th and 18th base of the protospacer, 3 bp from the PAM, and the same position is found in the edited read by matching the 15 bases before it (offsets of up to &plusmn;10 are searched). Upstream of the cut the two reads should agree; below 80% agreement of the peak composition the result is flagged unreliable.</p>" +
        ref("Brinkman EK, Chen T, Amendola M, van Steensel B. Easy quantitative assessment of genome editing by sequence trace decomposition. <i>Nucleic Acids Res</i> 2014;42(22):e168. " + doi("10.1093/nar/gku936")) },
    { id: "ce-m-nnls", title: "Peak-height deconvolution by non-negative least squares",
      html: "<p>At each base call after the cut the four channel heights (noise floor removed) are turned into fractions. The edited read <b>Y</b><sub>edit</sub> is modelled as a mixture of the control read shifted by &minus;10 to +10 bases, <b>X</b><sub>shifted</sub>, and the weights <b>w</b> are found with the Lawson&ndash;Hanson algorithm:</p>" +
        eq("min<sub><b>w</b> &ge; 0</sub> &Vert; <b>Y</b><sub>edit</sub> &minus; <b>X</b><sub>shifted</sub><b>w</b> &Vert;<sub>2</sub><sup>2</sup>") +
        "<p>The weights are then divided by their sum, so they are shares of the sequences. The first 10 bases after the cut are left out of the fit so that inserted bases, whose sequence is unknown, never enter it. Fit quality is the coefficient of determination R<sup>2</sup> of the fitted fractions.</p>" +
        ref("Brinkman et al. 2014 (above). Conant D, Hsiau T, Rossi N, et al. Inference of CRISPR edits from Sanger trace data. <i>CRISPR J</i> 2022;5(1):123&ndash;130. " + doi("10.1089/crispr.2021.0113") + "<br>Lawson CL, Hanson RJ. <i>Solving Least Squares Problems</i>. Prentice-Hall, 1974.") },
    { id: "ce-m-eff", title: "Total editing efficiency and frameshift fraction",
      html: "<p>With <i>w</i><sub>0</sub> the normalised weight of the unshifted (wild-type) copy and <i>w</i><sub><i>k</i></sub> the weight of the copy shifted by <i>k</i> bases:</p>" +
        eq("editing = 100% &minus; <i>w</i><sub>0</sub>") +
        eq("frameshift = &sum;<sub><i>k</i> &#8802; 0 (mod 3)</sub> <i>w</i><sub><i>k</i></sub> &nbsp;&nbsp; in frame = &sum;<sub><i>k</i> &ne; 0, <i>k</i> &equiv; 0 (mod 3)</sub> <i>w</i><sub><i>k</i></sub>") +
        "<p>An indel of length <i>k</i> shifts the reading frame unless it is a multiple of 3; sizes of the form 3<i>n</i>+1 and 3<i>n</i>+2 are frameshifts. Scope: this is a simplified, peak-height model of the idea in the references, not a validated reimplementation of either method; numbers are not interchangeable with those from a published pipeline, estimates below about 5% cannot be told from noise, and the distribution is only fitted from &minus;10 to +10 bp.</p>" +
        ref(doi("10.1093/nar/gku936") + " &middot; " + doi("10.1089/crispr.2021.0113")) },
  ];
  const CRISPR_METHODS = [
    { id: "cr-m-pam", title: "PAM scan and spacer extraction",
      html: '<div class="gt-svg">' + spacerSvg + "</div><p>Both strands are scanned. For SpCas9 a site is a 20-nt spacer followed by 5&prime;-NGG; for Cas12a it is 5&prime;-TTTV (V = A, C or G) followed by the 20-nt spacer. Spacers containing ambiguous bases are skipped.</p>" },
    { id: "cr-m-score", title: "On-target rule of thumb: GC window and position-specific bases",
      html: "<p>The score starts at 50 and adds a GC-window term, a term for the base at position 20 of the spacer (next to the NGG PAM; SpCas9 only) and a poly-T penalty, clipped to 0&ndash;100:</p>" +
        eq("<i>S</i> = 50 + <i>f</i><sub>GC</sub> + <i>f</i><sub>20</sub> + <i>f</i><sub>TTTT</sub>") +
        "<p><i>f</i><sub>GC</sub> = +25 for 40&ndash;70% GC, +10 for 30&ndash;40% or 70&ndash;80%, &minus;20 outside; <i>f</i><sub>20</sub> = +15 for G, +5 for C, &minus;10 for T, 0 for A; <i>f</i><sub>TTTT</sub> = &minus;35 when the spacer contains TTTT (a U6 termination signal). Scope: these weights are a hand-set heuristic informed by the kinds of sequence features reported to influence Cas9 activity, not the trained model of the reference, and scores are not comparable with published ones.</p>" +
        ref("Doench JG, Fusi N, Sullender M, et al. Optimized sgRNA design to maximize activity and minimize off-target effects of CRISPR-Cas9. <i>Nat Biotechnol</i> 2016;34(2):184&ndash;191. " + doi("10.1038/nbt.3437")) },
    { id: "cr-m-off", title: "Mismatch penalty within your sequence",
      html: "<p>Every other NGG site in the pasted sequence that differs from the guide at 1&ndash;4 positions is scored. Each mismatch at spacer position <i>p</i> is penalised by a position weight <i>W</i><sub><i>p</i></sub> that is larger near the PAM, so seed mismatches reduce activity most; with <i>n</i> mismatches and mean pairwise distance <i>d</i>:</p>" +
        eq("<i>s</i> = 100 &middot; &prod;<sub><i>p</i></sub> (1 &minus; <i>W</i><sub><i>p</i></sub>) &middot; 1 / ((19 &minus; <i>d</i>)/19 &middot; 4 + 1) &middot; 1 / <i>n</i><sup>2</sup>") +
        eq("specificity = 10000 / (100 + &sum; <i>s</i>)") +
        "<p>Scope: SpCas9 only; the search covers only the sequence you pasted, so it cannot see off-target sites elsewhere in a genome, and it ignores bulges and non-NGG PAMs. A value of 100 means no similar site was found in the pasted sequence, not that the guide is specific genome-wide.</p>" +
        ref("Hsu PD, Scott DA, Weinstein JA, et al. DNA targeting specificity of RNA-guided Cas9 nucleases. <i>Nat Biotechnol</i> 2013;31(9):827&ndash;832. " + doi("10.1038/nbt.2647")) },
    { id: "cr-m-oligo", title: "Annealed cloning oligos",
      html: "<p>For a U6-driven guide vector opened with BbsI or BsmBI the forward oligo is 5&prime;-CACC[G]+spacer-3&prime; and the reverse is 5&prime;-AAAC+reverse complement of the spacer[C]-3&prime;. The optional G/C pair is added only when the spacer does not begin with G. Both enzymes give the same overhangs on the common vectors, so the oligos are the same; check your vector&#39;s map for its own overhangs.</p>" },
  ];
  const methodsEl = (list) => {
    const h = XK.ui.h;
    return h("div", { class: "gt-methods" }, list.map((c) => h("section", { class: "gt-mcard gt-mcard-flat" }, h("h4", null, c.title), h("div", { class: "gt-html", html: c.html }))));
  };

  plain("crispr-edit", {
    prepare: () => { const ready = document.querySelector(".ce-viewer svg"); if (!ready) clickText("Load demo traces")(); },
    manualTitle: "Quick Manual", manual: CRISPR_EDIT_MANUAL,
    steps: [
      { target: ".ce-drops", title: "Load simulated or your own traces", text: "Drop the control and edited .ab1 reads here. If nothing is loaded, simulated wild-type and edited reads are used so you can follow the tour." },
      { target: ".ce-viewer", title: "Compare control and edited chromatograms", text: "The two reads are aligned at the cut. Peaks match before the cut and overlap after it; the quality of the alignment and the pre-cut noise are listed below." },
      { target: ".ce-guide-field", title: "Check the guide, PAM and cut site", text: "The 20-nt guide is found on either strand; the blue band marks the guide, the red band the PAM and the dashed line the cut 3 bp upstream of the PAM." },
      { target: ".ce-indel", title: "Read the indel size distribution", text: "Orange bars are frameshifts, blue bars in-frame, grey is unedited. The frameshift percentage is in the results table." },
      { target: ".ce-indel + .fig-bar", title: "Export the figure and data", text: "Download the indel plot as SVG or a 600 dpi PNG, or take the Source Data and a methods paragraph." },
    ],
  });
  plain("crispr", {
    manualTitle: "Quick Manual", manual: CRISPR_MANUAL,
    steps: [
      { target: ".cr-seq", title: "Enter the target sequence", text: "Paste the exon or region to edit; FASTA is accepted. A GFP example is loaded." },
      { target: ".cr-nuclease", title: "Choose the nuclease", text: "SpCas9 looks for 5\u2032-NGG after the spacer, Cas12a for 5\u2032-TTTV before it. The table is rebuilt for the choice." },
      { target: ".cr-results", title: "Compare scores", text: "The on-target score is a rule of thumb; specificity counts similar NGG sites inside your sequence only. Check a genome-wide tool before ordering." },
      { target: ".cr-oligos", title: "Copy the cloning oligo pair", text: "Choose BbsI or BsmBI and copy the forward and reverse oligos, ready to anneal." },
    ],
  });


  // ---------- DE analysis, bar plot and plate reader ----------
  const volcanoSvg = svg(300, 170,
    '<path d="M30 140H280M30 140V10" stroke="currentColor" fill="none" opacity=".5"/>' +
    '<path d="M95 14V140M215 14V140" stroke="currentColor" stroke-dasharray="4 3" opacity=".6"/><path d="M30 96H280" stroke="' + AMBER + '" stroke-dasharray="4 3"/>' +
    '<text x="34" y="92" fill="' + AMBER + '">&minus;log10 FDR = 1.3 (FDR 0.05)</text><text x="60" y="154">&minus;log2FC cut</text><text x="196" y="154">+log2FC cut</text><text x="125" y="166">log2 fold change</text>' +
    dots(250, 40, 26, 22, 12, RED, 2.6) + dots(60, 40, 26, 22, 12, BLUE, 2.6) + dots(155, 125, 40, 12, 40, "#8a94a6", 2.2));
  const barSvg = svg(300, 120,
    '<path d="M30 100H280" stroke="currentColor" opacity=".5"/><rect x="50" y="60" width="40" height="40" fill="' + BLUE + '" opacity=".8"/><rect x="130" y="30" width="40" height="70" fill="' + RED + '" opacity=".8"/><rect x="210" y="50" width="40" height="50" fill="' + GREEN + '" opacity=".8"/>' +
    '<path d="M150 22V28M70 52V68M230 40V60" stroke="currentColor"/><path d="M70 16H150M70 16v6M150 16v6" stroke="currentColor" fill="none"/><text x="104" y="12">**</text>' +
    '<path d="M30 112H125" stroke="' + AMBER + '"/><text x="30" y="119" font-size="8">85 mm = single column</text>');
  const fourplSvg = svg(300, 150,
    '<path d="M30 130H280M30 130V12" stroke="currentColor" fill="none" opacity=".5"/>' +
    '<path d="M30 124C90 122 120 118 150 72S210 22 280 20" fill="none" stroke="' + BLUE + '" stroke-width="2"/>' +
    '<path d="M30 20H280" stroke="' + AMBER + '" stroke-dasharray="3 3" opacity=".7"/><path d="M30 124H280" stroke="' + AMBER + '" stroke-dasharray="3 3" opacity=".7"/>' +
    '<text x="34" y="16" fill="' + AMBER + '">d (top)</text><text x="34" y="140" fill="' + AMBER + '">a (bottom)</text><path d="M150 72V130" stroke="' + RED + '" stroke-dasharray="3 3"/><text x="154" y="100" fill="' + RED + '">c (midpoint)</text><text x="120" y="148">concentration (log scale)</text>');
  const plateSvg = svg(300, 110,
    Array.from({ length: 4 }, (_, r) => Array.from({ length: 8 }, (_, c) => '<circle cx="' + (24 + c * 22) + '" cy="' + (20 + r * 20) + '" r="7" fill="' + (c === 0 ? "#8a94a6" : c < 4 ? BLUE : c < 7 ? GREEN : RED) + '" opacity=".75"/>').join("")).join("") +
    '<text x="12" y="104" font-size="8">grey blank &middot; blue standards &middot; green samples &middot; red controls</text>');

  const DE_METHODS = [
    { id: "de-m-fc", title: "log2 fold change and Welch t test",
      html: '<div class="gt-svg">' + volcanoSvg + "</div>" + eq("log2FC = mean<sub>treated</sub>(<i>x</i>&prime;) &minus; mean<sub>control</sub>(<i>x</i>&prime;), <i>x</i>&prime; = log<sub>2</sub>(<i>x</i> + 1)") +
        eq("<i>t</i> = (<i>m</i><sub>2</sub> &minus; <i>m</i><sub>1</sub>) / &radic;(<i>s</i><sub>1</sub><sup>2</sup>/<i>n</i><sub>1</sub> + <i>s</i><sub>2</sub><sup>2</sup>/<i>n</i><sub>2</sub>)") +
        "<p>Each gene gets its own two-sided Welch test. Scope: this is a quick look. It does no library-size normalisation, models no count dispersion and borrows no information across genes, so with three replicates it is far less reliable than a count-based model.</p>" +
        ref("Love MI, Huber W, Anders S. Moderated estimation of fold change and dispersion for RNA-seq data with DESeq2. <i>Genome Biol</i> 2014;15:550. " + doi("10.1186/s13059-014-0550-8")) },
    { id: "de-m-fdr", title: "Benjamini&ndash;Hochberg FDR",
      html: "<p>With <i>m</i> genes sorted by P value <i>p</i><sub>(1)</sub> &le; &hellip; &le; <i>p</i><sub>(m)</sub>, the adjusted value is:</p>" +
        eq("<i>q</i><sub>(<i>i</i>)</sub> = min<sub><i>j</i> &ge; <i>i</i></sub> ( <i>m</i> &middot; <i>p</i><sub>(<i>j</i>)</sub> / <i>j</i> ), capped at 1") +
        "<p>Genes with FDR at or below the cutoff and |log2FC| at or above the cutoff are called up or down. The guarantee holds for independent or positively dependent tests; a threshold chosen after looking at the plot is no longer a pre-specified one.</p>" +
        ref("Benjamini Y, Hochberg Y. Controlling the false discovery rate: a practical and powerful approach to multiple testing. <i>J R Stat Soc B</i> 1995;57(1):289&ndash;300. " + doi("10.1111/j.2517-6161.1995.tb02031.x")) },
    { id: "de-m-heat", title: "MA plot and clustered heatmap",
      html: eq("M = log2FC, &nbsp; A = (mean<sub>1</sub>(<i>x</i>&prime;) + mean<sub>2</sub>(<i>x</i>&prime;)) / 2") + eq("<i>z</i><sub><i>gj</i></sub> = (<i>x</i>&prime;<sub><i>gj</i></sub> &minus; mean<sub><i>g</i></sub>) / SD<sub><i>g</i></sub>") +
        "<p>The MA plot shows whether fold changes depend on expression level. The heatmap shows the chosen top genes (significant ones first, by adjusted P) as per-gene Z scores; rows are ordered by average-linkage clustering on Euclidean distance, and samples stay in group order. Scope: the ordering is for reading, not a test.</p>" },
  ];
  const DE_MANUAL = [
    { id: "volcano", title: "Volcano plot thresholds", svg: volcanoSvg, text: "Vertical dashed lines are the |log2FC| cutoff, the horizontal line is the FDR cutoff. Genes beyond both are coloured and named. Move the two sliders to see the call change without re-running the test." },
    { id: "formula", title: "log2FC and Benjamini\u2013Hochberg FDR", text: "log2FC = mean(treated) \u2212 mean(control) on the log2(x + 1) scale. FDR: sort the P values, multiply each by m / rank, then take the running minimum from the largest rank down. Reference: Benjamini & Hochberg 1995, doi:10.1111/j.2517-6161.1995.tb02031.x." },
    { id: "ma", title: "MA plot", text: "Mean log2 expression (A) against log2 fold change (M). A funnel that opens toward low A is normal for noisy low counts; a curve that drifts from zero suggests the matrix needs normalising first." },
    { id: "heat", title: "Heatmap and highlighting", text: "Pick how many top genes to show. Click a point in either plot, or a heatmap row, to ring and name that gene everywhere; type gene names to highlight a list. Export each figure as SVG or a 600 dpi PNG." },
    { id: "scope", title: "Limits", text: "Not a count-based model: no dispersion shrinkage, batch or covariate terms. Use it to explore; use a count-based package for the published analysis. DOIs are as supplied and were not checked online." },
  ];
  plain("de-analysis", {
    prepare: () => { if (!document.querySelector(".de-cut") || document.querySelector(".de-cut").closest(".card").style.display === "none") clickText("Load Demo Data")(); },
    manual: DE_MANUAL,
    steps: [
      { target: ".tk-w > .card:first-child", title: "Check the sample groups", text: "The expression matrix and the Control and Treat column lists define the two groups. The demo matrix is loaded for this tour." },
      { target: ".de-cut", title: "Set |log2FC| and FDR", text: "Drag the sliders, or type values; the calls and all three figures update at once." },
      { target: ".tk-w .fig-stage", title: "Read the volcano plot", text: "Red genes are up, blue down. Click a point to ring and name that gene in every figure." },
      { target: ".de-heat", title: "Compare in the heatmap", text: "The top genes as per-gene Z scores, clustered. The MA plot above it shows fold change against expression level." },
      { target: ".tk-w .fig-bar", title: "Export figures and the gene table", text: "Download SVG or a 600 dpi PNG for each figure, copy the gene list to g:Profiler, or export the results CSV." },
    ],
  });

  const BARPLOT_MANUAL = [
    { id: "bp-format", title: "Data and error bars", text: "One column per group, group name in the top row. Error bars can be SD (spread of the data), SEM (precision of the mean) or 95% CI; say which one in the legend." },
    { id: "bp-width", title: "Journal figure widths", svg: barSvg, text: "Set Size to a journal preset so the figure is built at print size. In Xook: Cell single column 85 mm and double 174 mm; Nature single 89 mm, 1.5 column 120 mm and double 183 mm. Check the current author guidelines of your journal." },
    { id: "bp-colour", title: "Colour-blind-safe choices", text: "Red and green alone are hard to tell apart for many readers. Xook\u2019s palettes are not validated as colour-blind safe, so vary lightness (the Ocean or Grey palette), keep the individual data points visible, and label groups directly. The Okabe\u2013Ito set is a published safe palette (Wong, Nat Methods 2011, doi:10.1038/nmeth.1618, entered from memory and not checked online)." },
    { id: "bp-brackets", title: "Significance brackets", text: "Automatic picks Welch\u2019s t test for two groups and ANOVA with Holm-corrected pairwise tests for more. Brackets show only significant pairs unless you ask for all." },
  ];
  plain("barplot", {
    manual: BARPLOT_MANUAL,
    steps: [
      { target: ".fig-data", title: "Paste or load group values", text: "One column per group with the name on top; the demo values are already loaded." },
      { target: ".fig-data .fig-opts", title: "Switch SD or SEM and the data dots", text: "Choose the error bar type, the bar, dot or box style, and tick Show every data point in the appearance panel." },
      { target: ".fig-data .fig-opts", title: "Add pairwise significance brackets", text: "Pick the test and show significant pairs or all pairs; brackets and stars follow." },
      { target: ".fig-bar", title: "Export a journal-ready vector figure", text: "Choose a journal size preset, then download SVG or a 600 dpi PNG, with Source Data and a methods paragraph." },
    ],
  });

  const PLATE_MANUAL = [
    { id: "pr-4pl", title: "4-parameter logistic curve", svg: fourplSvg, text: "y = d + (a \u2212 d) / (1 + (x / c)^b), with a the response at zero concentration, d at infinite concentration, c the midpoint (the IC50 or EC50 when the curve runs from 100% to 0%) and b the slope. Needs 5 or more standards over 4 or more concentrations." },
    { id: "pr-layout", title: "Plate layout tips", svg: plateSvg, text: "Run standards and samples in duplicate or triplicate, put blanks in every block, avoid the outer wells if edge effects show, and keep samples inside the range of the standards: out-of-range wells are not extrapolated." },
    { id: "pr-map", title: "Well map", text: "B = blank, a number = standard concentration, Ctrl = control, anything else = sample name. Wells with the same name are replicates." },
    { id: "pr-send", title: "Hand-overs", text: "Send replicate wells to Stat Test or ROC / AUC, send concentrations to the protein assay tool, or send a cherry-pick worklist to the robot compiler." },
  ];
  plain("plate-reader-analyzer", {
    manual: PLATE_MANUAL,
    steps: [
      { target: "#pa-map", title: "Assign blank, standard and sample wells", text: "B marks blanks, numbers mark standards, other names are samples. A demo plate is loaded." },
      { target: "#pa-model", title: "Fit the standard curve", text: "Auto uses a 4-parameter logistic fit with five or more standards, otherwise a straight line. R\u00b2 and the other fit are shown." },
      { target: ".fig-stage", title: "Inspect the curve", text: "Blue circles are standards, diamonds are samples read back on the curve; red marks flagged wells." },
      { target: ".fig-main .card:nth-last-child(3)", title: "Read back-calculated concentrations", text: "Each replicate group has its mean, CV and concentration; out-of-range wells are flagged, not extrapolated. For a dose series the midpoint c of the fit is the IC50." },
      { target: ".fig-main .btn-arrow", title: "Push results on", text: "Send replicate wells to Stat Test, or onward to ROC / AUC; the plate reader values can also go to the bar plot through Stat Test." },
    ],
  });


  // ---------- Cloning simulator, primer designer and Gibson primers ----------
  const visible = (sel) => () => Array.from(document.querySelectorAll(sel)).find((n) => n.offsetParent !== null) || null;
  const openDetails = (sel) => () => { const d = document.querySelector(sel); if (d && d.tagName === "DETAILS") d.open = true; };

  const digestSvg = (() => {
    const x0 = 196;   // first base of the 6-nt site; every base is a 24 px cell
    const duplex = (y, topL, botL, hi) =>
      '<rect x="24" y="' + y + '" width="472" height="18" rx="3" fill="' + PUB.blueTint + '" stroke="' + PUB.blue + '" stroke-width="1"/>' +
      '<rect x="24" y="' + (y + 26) + '" width="472" height="18" rx="3" fill="' + PUB.blueTint + '" stroke="' + PUB.blue + '" stroke-width="1"/>' +
      (hi ? '<rect x="' + hi[0] + '" y="' + (y + 1) + '" width="' + hi[1] + '" height="16" rx="2" fill="' + PUB.amberTint + '"/><rect x="' + hi[0] + '" y="' + (y + 27) + '" width="' + hi[1] + '" height="16" rx="2" fill="' + PUB.amberTint + '"/>' : "") +
      letters(x0, y + 14, topL) + letters(x0, y + 40, botL) +
      pT(32, y + 14, "5&#8242;", { s: 10, c: PUB.muted }) + pT(32, y + 40, "3&#8242;", { s: 10, c: PUB.muted }) +
      pT(488, y + 14, "3&#8242;", { s: 10, c: PUB.muted, a: "end" }) + pT(488, y + 40, "5&#8242;", { s: 10, c: PUB.muted, a: "end" });
    const cut = (x, y1, y2) => '<path d="M' + x + " " + y1 + "V" + y2 + '" stroke="' + PUB.amber + '" stroke-width="1.6" stroke-dasharray="4 3" stroke-linecap="round"/>';
    return pubSvg(520, 348, "Sticky ends left by EcoRI, blunt ends left by EcoRV and a virtual agarose gel",
      pT(24, 18, "A  Sticky ends: EcoRI (G&#8203;^AATTC)", { b: 1, s: 12 }) +
      duplex(30, "GAATTC", "CTTAAG", [x0 + 24, 96]) + cut(x0 + 24, 24, 62) + cut(x0 + 120, 62, 98) +
      '<path d="M' + (x0 + 24) + " 108V114H" + (x0 + 120) + 'V108" fill="none" stroke="' + PUB.amber + '" stroke-width="1.4" stroke-linejoin="round"/>' +
      pT(x0 + 72, 128, "4-nt 5&#8242; overhang (AATT)", { a: "middle", c: PUB.amber, b: 1 }) +
      pT(24, 160, "B  Blunt ends: EcoRV (GAT^ATC)", { b: 1, s: 12 }) +
      duplex(170, "GATATC", "CTATAG") + cut(x0 + 72, 164, 222) +
      pT(x0 + 72, 238, "flat cut, no overhang", { a: "middle", c: PUB.teal, b: 1 }) +
      pT(24, 258, "C  Virtual gel (small fragments run farthest)", { b: 1, s: 12 }) +
      '<rect x="24" y="266" width="472" height="72" rx="8" fill="#F1F5F9" stroke="' + PUB.line + '"/>' +
      [["ladder", 70, PUB.muted, [278, 292, 306, 318]], ["empty vector", 200, PUB.teal, [286, 312]], ["clone", 330, PUB.blue, [281, 306]]].map((l) =>
        '<rect x="' + (l[1] - 20) + '" y="269" width="40" height="3" rx="1.5" fill="' + PUB.line + '"/>' +
        l[3].map((y, i) => '<rect x="' + (l[1] - 16) + '" y="' + y + '" width="32" height="4" rx="2" fill="' + (l[0] === "clone" && i === 0 ? PUB.amber : l[2]) + '"/>').join("") +
        pT(l[1], 333, l[0], { a: "middle", s: 9.5, c: PUB.muted })).join("") +
      pT(484, 288, "distance follows log(size)", { a: "end", s: 9.5, c: PUB.muted }));
  })();
  const primerSvg = pubSvg(520, 196, "Forward and reverse primers annealed to a template, with the amplicon spanning both 5 prime ends",
    '<rect x="30" y="64" width="460" height="12" rx="3" fill="' + PUB.line + '"/><rect x="30" y="82" width="460" height="12" rx="3" fill="' + PUB.line + '"/>' +
    pT(30, 56, "template, 5&#8242;&#8594;3&#8242;", { s: 10, c: PUB.muted }) +
    '<rect x="50" y="36" width="26" height="12" rx="3" fill="' + PUB.amber + '"/><path d="M80 36H190L202 42L190 48H80Z" fill="' + PUB.blue + '"/>' +
    pT(50, 28, "forward primer", { c: PUB.blue, b: 1 }) + pT(50, 188, "5&#8242; tail (amber) = homology to the neighbour", { c: PUB.amber, s: 10.5 }) +
    '<rect x="444" y="110" width="26" height="12" rx="3" fill="' + PUB.amber + '"/><path d="M440 110H330L318 116L330 122H440Z" fill="' + PUB.teal + '"/>' +
    pT(470, 138, "reverse primer", { c: PUB.teal, b: 1, a: "end" }) +
    '<path d="M50 160H470M50 154V166M470 154V166" stroke="' + PUB.slate + '" stroke-width="1.2" fill="none" stroke-linecap="round"/>' +
    pT(260, 152, "amplicon (product size)", { a: "middle", c: PUB.slate, b: 1 }));
  const overlapSvg = pubSvg(520, 176, "Vector ends and an insert joined through amber homology overlaps",
    '<rect x="24" y="44" width="170" height="16" rx="3" fill="' + PUB.blue + '"/><rect x="326" y="44" width="170" height="16" rx="3" fill="' + PUB.blue + '" fill-opacity=".6"/>' +
    '<rect x="150" y="84" width="220" height="16" rx="3" fill="' + PUB.teal + '"/>' +
    '<rect x="150" y="44" width="44" height="16" rx="3" fill="' + PUB.amber + '"/><rect x="326" y="44" width="44" height="16" rx="3" fill="' + PUB.amber + '"/>' +
    '<path d="M150 62V82M194 62V82M326 62V82M370 62V82" stroke="' + PUB.amber + '" stroke-width="1.2" stroke-dasharray="3 3"/>' +
    pT(24, 36, "vector end (upstream)", { c: PUB.blue, b: 1 }) + pT(496, 36, "vector end (downstream)", { c: PUB.blue, b: 1, a: "end" }) +
    pT(260, 120, "insert (PCR product)", { c: PUB.teal, b: 1, a: "middle" }) +
    pT(24, 150, "Amber = the 15&ndash;40 bp homology that the primer 5&#8242; tails add.", { c: PUB.amber, s: 10.5 }) +
    pT(24, 166, "The enzyme mix chews back, anneals the overlaps, fills gaps and seals nicks.", { c: PUB.muted, s: 10.5 }));
  const plasmidSvg = (() => {
    const cx = 120, cy = 116, R = 62, pt = (deg, r) => { const a = (deg - 90) * Math.PI / 180; return f1(cx + (r || R) * Math.cos(a)) + " " + f1(cy + (r || R) * Math.sin(a)); };
    const arc = (a, b) => "M" + pt(a) + "A" + R + " " + R + " 0 " + (b - a > 180 ? 1 : 0) + " 1 " + pt(b);
    const tick = (deg) => '<path d="M' + pt(deg, R - 12) + "L" + pt(deg, R + 12) + '" stroke="' + PUB.slate + '" stroke-width="1.6" stroke-linecap="round"/>';
    return pubSvg(520, 232, "Circular plasmid map with an ORF arc, an enzyme cut tick and insert junction ticks",
      '<circle cx="' + cx + '" cy="' + cy + '" r="' + R + '" fill="none" stroke="' + PUB.line + '" stroke-width="9"/>' +
      '<path d="' + arc(20, 130) + '" fill="none" stroke="' + PUB.teal + '" stroke-width="9" stroke-linecap="round"/>' +
      '<path d="M' + pt(0, R - 12) + "L" + pt(0, R + 16) + '" stroke="' + PUB.amber + '" stroke-width="2" stroke-dasharray="3 2" stroke-linecap="round"/>' + tick(20) + tick(130) +
      pT(cx + 10, cy - R - 22, "EcoRI 1", { c: PUB.amber, b: 1 }) + pT(cx, cy + 4, "construct", { a: "middle", b: 1 }) +
      pT(250, 52, "Reading the map", { b: 1, s: 12 }) +
      '<rect x="250" y="68" width="12" height="4" rx="2" fill="' + PUB.slate + '"/>' + pT(272, 74, "Ticks inside the ring: base coordinates") +
      '<rect x="250" y="92" width="12" height="4" rx="2" fill="' + PUB.amber + '"/>' + pT(272, 98, "Amber ticks: enzyme cut positions") +
      '<rect x="250" y="116" width="12" height="4" rx="2" fill="' + PUB.slate + '"/>' + pT(272, 122, "Dark ticks: insert junctions (J1, J2)") +
      '<rect x="250" y="140" width="12" height="4" rx="2" fill="' + PUB.teal + '"/>' + pT(272, 146, "Teal outer arc: reading frame (ORF)") +
      '<rect x="250" y="164" width="12" height="4" rx="2" fill="' + PUB.line + '"/>' + pT(272, 170, "Linear view: same coordinates, flat"));
  })();

  const CLONING_MANUAL = [
    { id: "cl-workflow", title: "Cloning rehearsal in five steps",
      steps: [["Load", "the vector (and fragments, or insert plus two enzymes). The demo construct fills everything."], ["Choose", "the enzymes: the two cloning enzymes, then the diagnostic digest."], ["Read", "the virtual gel against a 1 kb or 100 bp ladder."], ["Check", "the assembled map and insert junctions; switch between circular and linear views."], ["Verify", "the junction sequence by sequencing after the real cloning."]] },
    { id: "cl-ends", title: "Sticky and blunt ends, and the virtual gel", svg: digestSvg,
      text: "Enzymes with offset cuts leave overhangs that only anneal to a matching overhang; blunt cutters leave flat ends that join to any other blunt end. Bands on the virtual gel are placed by size only, so a plasmid is shown as its cut fragments, not as supercoiled or nicked forms." },
    { id: "cl-map", title: "Plasmid map", svg: plasmidSvg,
      text: "Choose a circular or linear map. Both show base coordinates, the cut positions of the diagnostic enzymes, each junction (J1, J2) with its overlap, and the reading frame the frame check found. Export either as SVG or a 600 dpi PNG." },
    { id: "cl-ladder", title: "Choosing a ladder", text: "A 1 kb ladder (500 bp\u201310 kb) suits whole plasmid digests, a 100 bp ladder (100 bp\u20131.5 kb) suits colony PCR and small inserts. Pick the agarose percentage to match: about 0.8\u20131% for 1\u201310 kb, 1.5\u20132% below 1 kb." },
    { id: "cl-scope", title: "Limits", text: "An idealised rehearsal on exact matches and theoretical cut sites. It ignores methylation, star activity, secondary structure and kit efficiency, and the gel is a teaching model of order and spacing, not millimetres. Confirm every construct by junction sequencing." },
  ];
  const CLONING_METHODS = [
    { id: "cl-m-cut", title: "Cut positions and ligation compatibility",
      html: '<div class="gt-svg">' + digestSvg + "</div><p>A built-in table lists each enzyme&#39;s recognition sequence and where it cuts on the top strand (REBASE conventions). The construct is searched for every site, and the cut is placed at the offset of that site; on a circular molecule a site that spans the origin is found too. Two ends are compatible when their overhangs are identical (or both blunt). The table is a hand-kept subset of common enzymes, not the full REBASE database, and it is not checked against supplier buffer or star-activity data.</p>" +
        ref("Roberts RJ, Vincze T, Posfai J, Macelis D. REBASE: a database for DNA restriction and modification: enzymes, genes and genomes. <i>Nucleic Acids Res</i> 2015;43(D1):D298&ndash;D299. " + doi("10.1093/nar/gku1046")) },
    { id: "cl-m-gel", title: "Virtual gel migration",
      html: "<p>Relative mobility falls smoothly with fragment size, with the gel percentage setting the window in which fragments are resolved:</p>" + eq("R<sub>f</sub>(<i>L</i>) = 1 / (1 + (<i>L</i> / <i>L</i><sub>half</sub>)<sup><i>k</i></sup>)") +
        "<p>The parameters are fitted so that R<sub>f</sub> = 0.9 and 0.1 at the ends of the published resolving range of the chosen agarose percentage. Scope: a teaching model that is right about order and spacing, not about millimetres; it does not model supercoiled or nicked plasmid forms, stain intensity beyond relative mass, or voltage and buffer effects beyond the dye front.</p>" },
    { id: "cl-m-asm", title: "Assembly and junction check",
      html: "<p>Seamless mode joins the end of one fragment to the start of the next where the terminal bases match exactly over 12&ndash;80 bp (the longest match wins), each fragment tried as written and reverse-complemented; the last fragment must overlap the vector start to close the circle. Restriction mode needs both enzymes to cut the vector once and joins the matching sticky ends. The reading frame is translated from the start codon to the first stop.</p>" +
        ref("Gibson DG, Young L, Chuang RY, Venter JC, Hutchison CA, Smith HO. Enzymatic assembly of DNA molecules up to several hundred kilobases. <i>Nat Methods</i> 2009;6(5):343&ndash;345. " + doi("10.1038/nmeth.1318")) },
  ];
  const TM_EQ = eq("T<sub>m</sub> = &Delta;H&deg; &middot; 1000 / ( &Delta;S&deg;<sub>Na</sub> + <i>R</i> ln(<i>C</i><sub>T</sub> / 4) ) &minus; 273.15") +
    eq("&Delta;S&deg;<sub>Na</sub> = &Delta;S&deg;<sub>1 M</sub> + 0.368 &middot; (<i>N</i> &minus; 1) &middot; ln[Na<sup>+</sup>]");
  const PRIMER_METHODS = [
    { id: "pm-m-tm", title: "Nearest-neighbour melting temperature",
      html: '<div class="gt-svg">' + primerSvg + "</div>" + TM_EQ +
        "<p>&Delta;H&deg; and &Delta;S&deg; are the sums of the ten unified nearest-neighbour stacks plus the terminal initiation terms, <i>R</i> = 1.987 cal/(K&middot;mol), and <i>C</i><sub>T</sub> is the total strand concentration (250 nM and 50 mM Na<sup>+</sup> unless you change them elsewhere). Scope: the salt term is the entropy form of the unified model, not the older empirical 16.6&middot;log<sub>10</sub>[Na<sup>+</sup>] correction, so values differ by a degree or two from calculators that use it; Mg<sup>2+</sup>, dNTPs, DMSO and mismatches are not modelled, and a Tm is a starting point for the annealing temperature, not a measurement.</p>" +
        ref("SantaLucia J Jr. A unified view of polymer, dumbbell, and oligonucleotide DNA nearest-neighbor thermodynamics. <i>Proc Natl Acad Sci USA</i> 1998;95(4):1460&ndash;1465. " + doi("10.1073/pnas.95.4.1460")) },
    { id: "pm-m-struct", title: "Hairpin and dimer free energies",
      html: eq("&Delta;G&deg;<sub>37</sub> = &sum; &Delta;G&deg;(stack) + &Delta;G&deg;(initiation) + &Delta;G&deg;(loop)") +
        "<p>For a hairpin the stem is the longest perfectly paired stem of at least 3 bp with a loop of 3 or more bases; for self- and cross-dimers one oligo is slid along the other and the most stable set of paired runs is kept. Energies are in kcal/mol; more negative means more stable and so more trouble. A dimer whose pairing reaches a 3&prime; end is flagged because polymerase can extend it. Scope: perfectly matched stems only, no mismatches or bulges, no salt or Mg<sup>2+</sup> correction, and only the best structure is reported; use it to rank oligos, and treat a value below about &minus;6 kcal/mol as worth a second look.</p>" +
        ref("SantaLucia J Jr, Hicks D. The thermodynamics of DNA structural motifs. <i>Annu Rev Biophys Biomol Struct</i> 2004;33:415&ndash;440. " + doi("10.1146/annurev.biophys.32.110601.141800") + " (loop terms; the DOI was typed from memory and not checked online).<br>" + doi("10.1073/pnas.95.4.1460")) },
    { id: "pm-m-order", title: "Order table",
      html: "<p>The CSV lists name, sequence 5&prime;&rarr;3&prime;, length, GC%, Tm, hairpin and self-dimer &Delta;G and short notes (hairpin, self-dimer, 3&prime; self-extension, cross-dimer). It is a plain sheet to paste into a supplier&#39;s bulk order form; it contains no modifications or purification options, so add those in the form.</p>" },
  ];
  const GIBSON_METHODS = [
    { id: "gb-m-over", title: "Overlap design",
      html: '<div class="gt-svg">' + overlapSvg + "</div><p>The forward primer is the last <i>N</i> bases of the upstream vector followed by the first bases of the insert; the reverse primer is the reverse complement of the first <i>N</i> bases of the downstream vector followed by the reverse complement of the last bases of the insert. Overlaps of 15&ndash;40 bp are typical; the enzyme mix removes 5&prime; ends, anneals the overlaps, fills the gaps and seals the nicks in one isothermal reaction.</p>" +
        ref("Gibson DG, Young L, Chuang RY, Venter JC, Hutchison CA, Smith HO. Enzymatic assembly of DNA molecules up to several hundred kilobases. <i>Nat Methods</i> 2009;6(5):343&ndash;345. " + doi("10.1038/nmeth.1318")) },
  ].concat(PRIMER_METHODS.slice(0, 2));
  const PRIMER_MANUAL = [
    { id: "pd-workflow", title: "From a template to synthesis-ready primers",
      steps: [["Paste", "the template DNA (FASTA is accepted)."], ["Set", "the region to amplify and the Tm, length and GC conditions."], ["Check", "Tm, GC%, hairpin, self-dimer and cross-dimer energies."], ["Copy", "the sequences or download the order CSV."]] },
    { id: "pd-bind", title: "Forward and reverse primer binding", svg: primerSvg, text: "The forward primer matches the top strand and the reverse primer the bottom strand; arrow heads mark the 3\u2032 ends, where the polymerase extends. The product runs from the 5\u2032 end of one primer to the 5\u2032 end of the other." },
    { id: "pd-energy", title: "Reading \u0394G values", text: "More negative \u0394G means a more stable structure. Hairpins above about \u22123 kcal/mol and dimers above about \u22126 kcal/mol are rarely a problem; stronger ones, especially at a 3\u2032 end, deserve a different primer." },
    { id: "pd-scope", title: "Limits", text: "Primers are judged on themselves and on their partner, not against a genome. Check specificity with a genome-wide search before ordering for anything larger than a plasmid." },
  ];
  const GIBSON_MANUAL = [
    { id: "gb-workflow", title: "From vector ends and an insert to two primers",
      steps: [["Paste", "the vector sequence upstream and downstream of the insertion site and the insert."], ["Set", "the overlap length and the annealing length."], ["Check", "annealing Tm, GC%, hairpin and dimer energies of the full-length primers."], ["Copy", "the primers or download the order CSV."]] },
    { id: "gb-overlap", title: "Overlap homology", svg: overlapSvg, text: "Each primer carries a 5\u2032 tail identical to the neighbouring vector end. Give the two primers annealing regions with similar Tm; the tails only need to be long enough to anneal in the assembly reaction (15\u201340 bp)." },
    { id: "gb-energy", title: "Why the tails matter for dimers", text: "Long 5\u2032 tails can fold or pair with the other primer. The energies shown are for the full-length primers, which is what you order, not only the annealing region." },
    { id: "gb-scope", title: "Limits", text: "Tm is for the annealing part only, at 250 nM primer and 50 mM Na\u207a. Fragments with repeats, strong secondary structure or very different sizes can still assemble poorly; confirm clones by sequencing." },
  ];

  plain("cloning-sim", {
    prepare: () => { if (!document.querySelector(".cl-map")) clickText("Load demo construct")(); },
    manualTitle: "Quick Manual", manual: CLONING_MANUAL,
    steps: [
      { target: visible(".cl-seamless, .cl-restr"), title: "Load the plasmid backbone", text: "Paste the linearised vector and fragments (seamless) or the circular vector and insert (restriction). Press Load demo construct to fill an example." },
      { target: visible(".cl-digest"), title: "Select restriction enzymes", text: "Choose the cloning enzymes in restriction mode and the diagnostic enzymes for the check digest. Auto picks a pair that makes clear bands." },
      { target: ".cl-gelstage", title: "Read the virtual gel against the ladder", text: "Lane 1 is the ladder (change it in the form), then the empty vector and the positive clone. The gel percentage sets which sizes separate." },
      { target: ".cl-mapstage", title: "Simulate the insert ligation", text: "The map shows the assembled construct with coordinates, cut positions, the reading frame and each junction (J1, J2). Switch between circular and linear." },
      { target: ".cl-junctions", title: "Verify the junction", text: "Overlap length, Tm and frame are listed. Order a sequencing primer across each junction and confirm the real clone." },
    ],
  });
  plain("primer-designer", {
    manualTitle: "Quick Manual", manual: PRIMER_MANUAL,
    steps: [
      { target: ".pd-template", title: "Paste the template DNA", text: "Paste the sequence to amplify. A short example is loaded." },
      { target: ".pd-conditions", before: openDetails(".pd-conditions"), title: "Set the amplicon and primer conditions", text: "Choose the region, primer length, target Tm and GC range. qPCR mode uses shorter products." },
      { target: ".pd-table", title: "Check Tm and GC%", text: "Each pair lists position, length, GC, Tm, product size and a dimer risk." },
      { target: ".pd-diag", title: "Check hairpins and dimers", text: "Hairpin, self-dimer and forward-reverse cross-dimer energies (kcal/mol) rank the oligos; stronger than about \u22126 is worth a second look." },
      { target: ".pd-diag .fig-actions", title: "Copy primers or download the order CSV", text: "Copy a sequence from the table, or download all primers as a bulk order sheet." },
    ],
  });
  plain("gibson", {
    manualTitle: "Quick Manual", manual: GIBSON_MANUAL,
    steps: [
      { target: ".gb-up", title: "Paste the vector ends", text: "Enter the vector sequence upstream and downstream of the insertion site (at least the overlap length each)." },
      { target: ".gb-ins", title: "Paste the insert", text: "The insert's first and last bases become the annealing part of the primers." },
      { target: ".gb-settings", title: "Set overlap and annealing lengths", text: "Overlaps of 15\u201340 bp and annealing regions of 18\u201325 bp are typical." },
      { target: ".gb-diag", title: "Check Tm, hairpins and dimers", text: "The energies are for the full-length primers, tails included." },
      { target: ".gb-diag .fig-actions", title: "Copy primers or download the order CSV", text: "Download the two primers as a bulk order sheet, or send the construct to the cloning simulator." },
    ],
  });

  // ---------- Sequence converter ----------
  const scAntiSvg = svg(300, 128,
    '<text x="4" y="22" fill="' + BLUE + '">5\u2032</text><path d="M20 18H262" stroke="' + BLUE + '" stroke-width="1.6"/><path d="M262 18l-6-3.5v7z" fill="' + BLUE + '" stroke="none"/><text x="270" y="22" fill="' + BLUE + '">3\u2032</text>' +
    '<text x="30" y="40">A &nbsp;T &nbsp;G &nbsp;C &nbsp;C &nbsp;G</text><text x="30" y="52" fill="' + AMBER + '">| &nbsp;&nbsp;| &nbsp;&nbsp;| &nbsp;&nbsp;| &nbsp;&nbsp;| &nbsp;&nbsp;|</text><text x="30" y="64">T &nbsp;A &nbsp;C &nbsp;G &nbsp;G &nbsp;C</text>' +
    '<text x="4" y="86" fill="' + RED + '">3\u2032</text><path d="M262 82H26" stroke="' + RED + '" stroke-width="1.6"/><path d="M20 82l6-3.5v7z" fill="' + RED + '" stroke="none"/><text x="270" y="86" fill="' + RED + '">5\u2032</text>' +
    '<text x="4" y="110">The strands run in opposite directions: read the bottom one right to left for 5\u2032\u21923\u2032.</text>');
  const scFlowSvg = svg(300, 76,
    '<rect x="4" y="10" width="78" height="28" rx="5" fill="none" stroke="' + BLUE + '"/><text x="16" y="28" fill="' + BLUE + '">DNA coding</text>' +
    '<path d="M84 24H126" stroke="currentColor"/><path d="M126 24l-6-3.5v7z" fill="currentColor" stroke="none"/><text x="86" y="18">T\u2192U</text>' +
    '<rect x="128" y="10" width="62" height="28" rx="5" fill="none" stroke="' + GREEN + '"/><text x="150" y="28" fill="' + GREEN + '">mRNA</text>' +
    '<path d="M192 24H234" stroke="currentColor"/><path d="M234 24l-6-3.5v7z" fill="currentColor" stroke="none"/><text x="194" y="18">RT: rc</text>' +
    '<rect x="236" y="10" width="60" height="28" rx="5" fill="none" stroke="' + AMBER + '"/><text x="246" y="28" fill="' + AMBER + '">cDNA (&minus;)</text>' +
    '<text x="4" y="62">Transcription copies T\u2192U; reverse transcription makes the complementary DNA strand.</text>');
  const SC_MANUAL = [
    { id: "sc-workflow", title: "From a pasted sequence to four outputs",
      steps: [["Paste", "DNA or RNA, with or without a FASTA header, numbers or spaces."], ["Check", "the status line: it says what was stripped and whether the sequence reads as DNA or RNA."], ["Choose", "the input strand card: coding (sense) DNA, template (antisense) DNA or single-stranded RNA."], ["Copy", "the conversion you need, for example the reverse complement for a reverse primer."]] },
    { id: "sc-anti", title: "5\u2032 \u2192 3\u2032 versus 3\u2032 \u2192 5\u2032", svg: scAntiSvg,
      text: "The two strands of a duplex are antiparallel. The complement is written 3\u2032\u21925\u2032 under the original; the reverse complement is that same strand flipped so that it reads 5\u2032\u21923\u2032, which is the way a primer or an antisense strand is written." },
    { id: "sc-flow", title: "Transcription and reverse transcription", svg: scFlowSvg,
      text: "If your sequence is the coding (sense) strand, mRNA has the same sequence with U for T. If it is the template strand read 5\u2032\u21923\u2032, the mRNA is its reverse complement. If you choose RNA, the input already is the mRNA. First-strand cDNA made from the mRNA is the reverse complement of the mRNA; the sense-spelled copy is shown too for comparison with a reference." },
    { id: "sc-iupac", title: "Degenerate bases", text: "R Y S W K M B D H V N are kept in every output and complemented by the IUPAC rule (R\u2194Y, K\u2194M, B\u2194V, D\u2194H; S, W and N map to themselves). In the pairing view a degenerate position is marked with a dot rather than a bar. In translation, a codon with ambiguous bases gives an amino acid only if every expansion agrees, otherwise X." },
    { id: "sc-scope", title: "Limits", text: "Pure string rules on the standard genetic code. It does not know where a gene starts or ends, splices, edits or modifies anything, and the pairing view is the complement rule drawn out, not a measured or folded structure. Mixed T and U in one paste is read as DNA." },
  ];
  const SC_METHODS = [
    { id: "sc-m-pair", title: "Complement, reverse and reverse complement",
      html: '<div class="gt-svg">' + scAntiSvg + "</div><p>Pairs are A&ndash;T (A&ndash;U in RNA) and G&ndash;C. With the sequence <i>s</i> = <i>s</i><sub>1</sub>&hellip;<i>s</i><sub><i>n</i></sub> written 5&prime;&rarr;3&prime;:</p>" +
        eq("complement<sub><i>i</i></sub> = comp(<i>s</i><sub><i>i</i></sub>) &nbsp;&nbsp; reverse<sub><i>i</i></sub> = <i>s</i><sub><i>n</i>+1&minus;<i>i</i></sub> &nbsp;&nbsp; revcomp<sub><i>i</i></sub> = comp(<i>s</i><sub><i>n</i>+1&minus;<i>i</i></sub>)") +
        "<p>The complement is displayed 3&prime;&rarr;5&prime; (position by position under the original); the reverse complement is displayed 5&prime;&rarr;3&prime;. Degenerate codes follow the IUPAC nomenclature.</p>" +
        ref("Watson JD, Crick FHC. Molecular structure of nucleic acids. <i>Nature</i> 1953;171:737&ndash;738. " + doi("10.1038/171737a0") + "<br>Cornish-Bowden A. Nomenclature for incompletely specified bases in nucleic acid sequences. <i>Nucleic Acids Res</i> 1985;13(9):3021&ndash;3030. " + doi("10.1093/nar/13.9.3021")) },
    { id: "sc-m-tx", title: "Transcription and reverse transcription",
      html: '<div class="gt-svg">' + scFlowSvg + "</div><p>Coding-strand mode: mRNA = <i>s</i> with T replaced by U. Template-strand mode: mRNA = revcomp(<i>s</i>) with T replaced by U. Reverse transcription of an mRNA <i>m</i> gives first-strand cDNA = revcomp(<i>m</i>) (5&prime;&rarr;3&prime;), and the sense-spelled cDNA is <i>m</i> with U replaced by T.</p>" +
        "<p>Scope: sequence rules only. It does not model promoters, termination, splicing, RNA editing, primer choice or the efficiency of an enzyme.</p>" +
        ref("Baltimore D. RNA-dependent DNA polymerase in virions of RNA tumour viruses. <i>Nature</i> 1970;226:1209&ndash;1211. " + doi("10.1038/2261209a0")) },
    { id: "sc-m-gc", title: "Counts, GC% and translation",
      html: eq("GC% = 100 &times; (<i>n</i><sub>G</sub> + <i>n</i><sub>C</sub>) / <i>n</i>") +
        "<p>The denominator is the full length, so degenerate bases (counted as &ldquo;other&rdquo;) lower it. Translation reads the mRNA in frame +1, +2 or +3 with the standard genetic code; * is a stop.</p>" },
  ];
  plain("sequence-converter", {
    manualTitle: "Quick Manual", manual: SC_MANUAL,
    steps: [
      { target: ".sc-input", title: "Paste DNA or RNA", text: "FASTA headers, numbers and spaces are stripped, and the status line says what was removed. IUPAC degenerate bases are kept." },
      { target: ".sc-diagram", title: "Follow the schematic", text: "One line shows the input strand and the four products it leads to. Click a chip to jump to its output card." },
      { target: ".sc-results", title: "Copy what you need", text: "The four cards (reverse complement, complement, mRNA, reverse or cDNA) each have the length and GC%, a Copy button and a FASTA button. The Composition and Properties card on the left gives GC%, base counts, single-strand molecular weight and an estimated Tm. Use the Translation pills for a frame or all six; the translation card appears under the grid; the full base-pairing text view is folded under the cards." },
    ],
  });

  XK.tourContent = { fcs, fcsMethodsEl, FCS_METHODS, FCS_MANUAL, methodsEl, CRISPR_EDIT_MANUAL, CRISPR_MANUAL, CRISPR_EDIT_METHODS, CRISPR_METHODS, DE_METHODS, GEL_METHODS, CLONING_MANUAL, CLONING_METHODS, PRIMER_MANUAL, PRIMER_METHODS, GIBSON_MANUAL, GIBSON_METHODS, SC_MANUAL, SC_METHODS };
})(typeof window !== "undefined" ? window : globalThis);
