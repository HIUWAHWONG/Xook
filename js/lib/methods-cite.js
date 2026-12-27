/*
 * Xook - "Copy Methods": a Materials and Methods paragraph that matches the settings on screen.
 *
 * A tool describes only what its own code does, using the settings the person has chosen, and hands
 * a builder to XK.methodsCite.button(). The helper adds what is the same everywhere: the in-text
 * citations, a numbered reference list in order of first citation, and the software line for Xook.
 *
 *   const text = XK.methodsCite.build((cite) => [
 *     "Groups were compared with Welch's t test " + cite("welch") + ".",
 *   ]);
 *   resultActions.appendChild(XK.methodsCite.button(() => text));
 *
 * Rules for tools: name a test, fit or normalisation only when the code on the page applies it, and
 * cite only works listed in REFS. A reference is added here once it has been checked against the
 * publication itself; never write one from memory in a tool.
 * Every entry was checked on 2026-12-15 against PubMed, PMC, the publisher or JSTOR (see CHANGELOG 3.11.0);
 * `doi` is kept only where the DOI itself was seen on such a page.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const SITE = "xook.uk";
  const URL = "https://xook.uk";
  const DOI = "10.5281/zenodo.25019876";   // the archived source, as in CITATION.cff and site.json

  const REFS = {
    livak: { short: "Livak & Schmittgen, 2001",
      full: "Livak, K. J. & Schmittgen, T. D. Analysis of relative gene expression data using real-time quantitative PCR and the 2−ΔΔCT method. Methods 25, 402–408 (2001). doi:10.1006/meth.2001.1262", doi: "10.1006/meth.2001.1262" },
    pfaffl: { short: "Pfaffl, 2001",
      full: "Pfaffl, M. W. A new mathematical model for relative quantification in real-time RT–PCR. Nucleic Acids Res. 29, e45 (2001). doi:10.1093/nar/29.9.e45", doi: "10.1093/nar/29.9.e45" },
    vandesompele: { short: "Vandesompele et al., 2002",
      full: "Vandesompele, J. et al. Accurate normalization of real-time quantitative RT-PCR data by geometric averaging of multiple internal control genes. Genome Biol. 3, research0034 (2002). doi:10.1186/gb-2002-3-7-research0034", doi: "10.1186/gb-2002-3-7-research0034" },
    bustin2009: { short: "Bustin et al., 2009",
      full: "Bustin, S. A. et al. The MIQE guidelines: minimum information for publication of quantitative real-time PCR experiments. Clin. Chem. 55, 611–622 (2009). doi:10.1373/clinchem.2008.112797", doi: "10.1373/clinchem.2008.112797" },
    rieu2009: { short: "Rieu & Powers, 2009",
      full: "Rieu, I. & Powers, S. J. Real-time quantitative RT-PCR: design, calculations, and statistics. Plant Cell 21, 1031–1033 (2009). doi:10.1105/tpc.109.066001", doi: "10.1105/tpc.109.066001" },
    hellemans2007: { short: "Hellemans et al., 2007",
      full: "Hellemans, J., Mortier, G., De Paepe, A., Speleman, F. & Vandesompele, J. Genome Biol. 8, R19 (2007). doi:10.1186/gb-2007-8-2-r19", doi: "10.1186/gb-2007-8-2-r19" },
    santalucia: { short: "SantaLucia, 1998",
      full: "SantaLucia, J. Jr. A unified view of polymer, dumbbell, and oligonucleotide DNA nearest-neighbor thermodynamics. Proc. Natl Acad. Sci. USA 95, 1460–1465 (1998). doi:10.1073/pnas.95.4.1460", doi: "10.1073/pnas.95.4.1460" },
    bh: { short: "Benjamini & Hochberg, 1995",
      full: "Benjamini, Y. & Hochberg, Y. Controlling the false discovery rate: a practical and powerful approach to multiple testing. J. R. Stat. Soc. B 57, 289–300 (1995). doi:10.1111/j.2517-6161.1995.tb02031.x", doi: "10.1111/j.2517-6161.1995.tb02031.x" },
    welch: { short: "Welch, 1947",
      full: "Welch, B. L. The generalization of ‘Student’s’ problem when several different population variances are involved. Biometrika 34, 28–35 (1947). doi:10.1093/biomet/34.1-2.28", doi: "10.1093/biomet/34.1-2.28" },
    mannwhitney: { short: "Mann & Whitney, 1947",
      full: "Mann, H. B. & Whitney, D. R. On a test of whether one of two random variables is stochastically larger than the other. Ann. Math. Stat. 18, 50–60 (1947). doi:10.1214/aoms/1177730491", doi: "10.1214/aoms/1177730491" },
    holm: { short: "Holm, 1979",
      full: "Holm, S. A simple sequentially rejective multiple test procedure. Scand. J. Stat. 6, 65–70 (1979). https://www.jstor.org/stable/4615733" },
    royston: { short: "Royston, 1995",
      full: "Royston, P. Remark AS R94: a remark on algorithm AS 181: the W-test for normality. J. R. Stat. Soc. C (Appl. Stat.) 44, 547–551 (1995)." },
    dunn: { short: "Dunn, 1964",
      full: "Dunn, O. J. Multiple comparisons using rank sums. Technometrics 6, 241–252 (1964)." },
    gameshowell: { short: "Games & Howell, 1976",
      full: "Games, P. A. & Howell, J. F. Pairwise multiple comparison procedures with unequal n’s and/or variances: a Monte Carlo study. J. Educ. Stat. 1, 113–125 (1976)." },
    kaplanmeier: { short: "Kaplan & Meier, 1958",
      full: "Kaplan, E. L. & Meier, P. Nonparametric estimation from incomplete observations. J. Am. Stat. Assoc. 53, 457–481 (1958)." },
    mantel: { short: "Mantel, 1966",
      full: "Mantel, N. Evaluation of survival data and two new rank order statistics arising in its consideration. Cancer Chemother. Rep. 50, 163–170 (1966)." },
    delong: { short: "DeLong et al., 1988",
      full: "DeLong, E. R., DeLong, D. M. & Clarke-Pearson, D. L. Comparing the areas under two or more correlated receiver operating characteristic curves: a nonparametric approach. Biometrics 44, 837–845 (1988)." },
    hanley: { short: "Hanley & McNeil, 1982",
      full: "Hanley, J. A. & McNeil, B. J. The meaning and use of the area under a receiver operating characteristic (ROC) curve. Radiology 143, 29–36 (1982)." },
    youden: { short: "Youden, 1950",
      full: "Youden, W. J. Index for rating diagnostic tests. Cancer 3, 32–35 (1950)." },
    nelder: { short: "Nelder & Mead, 1965",
      full: "Nelder, J. A. & Mead, R. A simplex method for function minimization. Comput. J. 7, 308–313 (1965)." },
    bliss1939: { short: "Bliss, 1939",
      full: "Bliss, C. I. The toxicity of poisons applied jointly. Ann. Appl. Biol. 26, 585–615 (1939)." },
    loewe1926: { short: "Loewe & Muischnek, 1926",
      full: "Loewe, S. & Muischnek, H. Über Kombinationswirkungen. Arch. Exp. Pathol. Pharmakol. 114, 313–326 (1926)." },
    meyer2019: { short: "Meyer et al., 2019",
      full: "Meyer, C. T. et al. Quantifying drug combination synergy along potency and efficacy axes. Cell Syst. 8, 97–108.e16 (2019). doi:10.1016/j.cels.2019.01.003", doi: "10.1016/j.cels.2019.01.003" },
    sebaugh2011: { short: "Sebaugh, 2011",
      full: "Sebaugh, J. L. Guidelines for accurate EC50/IC50 estimation. Pharm. Stat. 10, 128–134 (2011). doi:10.1002/pst.426", doi: "10.1002/pst.426" },
    brinkman2014: { short: "Brinkman et al., 2014",
      full: "Brinkman, E. K., Chen, T., Amendola, M. & van Steensel, B. Easy quantitative assessment of genome editing by sequence trace decomposition. Nucleic Acids Res. 42, e168 (2014). doi:10.1093/nar/gku936", doi: "10.1093/nar/gku936" },
    roberts2015: { short: "Roberts et al., 2015",
      full: "Roberts, R. J., Vincze, T., Posfai, J. & Macelis, D. REBASE: a database for DNA restriction and modification: enzymes, genes and genomes. Nucleic Acids Res. 43, D298–D299 (2015). doi:10.1093/nar/gku1046", doi: "10.1093/nar/gku1046" },
    gibson: { short: "Gibson et al., 2009",
      full: "Gibson, D. G. et al. Enzymatic assembly of DNA molecules up to several hundred kilobases. Nat. Methods 6, 343–345 (2009). doi:10.1038/nmeth.1318", doi: "10.1038/nmeth.1318" },
    conant2022: { short: "Conant et al., 2022",
      full: "Conant, D. et al. Inference of CRISPR edits from Sanger trace data. CRISPR J. 5, 123–130 (2022). doi:10.1089/crispr.2021.0113", doi: "10.1089/crispr.2021.0113" },
    doench2016: { short: "Doench et al., 2016",
      full: "Doench, J. G. et al. Optimized sgRNA design to maximize activity and minimize off-target effects of CRISPR-Cas9. Nat. Biotechnol. 34, 184–191 (2016). doi:10.1038/nbt.3437", doi: "10.1038/nbt.3437" },
    lee2008: { short: "Lee et al., 2008",
      full: "Lee, J. A. et al. MIFlowCyt: the minimum information about a flow cytometry experiment. Cytometry A 73, 926–930 (2008). doi:10.1002/cyto.a.20623", doi: "10.1002/cyto.a.20623" },
    nguyen2013: { short: "Nguyen et al., 2013",
      full: "Nguyen, R., Perfetto, S., Mahnke, Y. D., Chattopadhyay, P. & Roederer, M. Quantifying spillover spreading for comparing instrument performance and aiding in multicolor panel design. Cytometry A 83, 306–315 (2013). doi:10.1002/cyto.a.22251", doi: "10.1002/cyto.a.22251" },
    roederer2001: { short: "Roederer, 2001",
      full: "Roederer, M. Spectral compensation for flow cytometry: visualization artifacts, limitations, and caveats. Cytometry 45, 194–205 (2001)." },
    hsu2013: { short: "Hsu et al., 2013",
      full: "Hsu, P. D. et al. DNA targeting specificity of RNA-guided Cas9 nucleases. Nat. Biotechnol. 31, 827–832 (2013). doi:10.1038/nbt.2647", doi: "10.1038/nbt.2647" },
  };

  /** The software reference, always last. Version is the one this page is running. */
  function softwareRef(version) {
    return "Huang, X. Xook: free, open-source calculators for the lab bench" + (version ? " (version " + version + ")" : "")
      + ". " + URL + " (doi:" + DOI + ").";
  }

  /**
   * Assemble the text. make(cite) returns an array of paragraphs (falsy entries are dropped);
   * cite("welch", "holm") returns "(Welch, 1947; Holm, 1979)" and remembers the reference.
   * opts: {version, software: false to leave the Xook line out}.
   */
  function build(make, opts) {
    opts = opts || {};
    const used = [];
    const cite = (...keys) => {
      const parts = keys.map((k) => {
        if (!REFS[k]) throw new Error("methodsCite: unknown reference \"" + k + "\"");
        if (!used.includes(k)) used.push(k);
        return REFS[k].short;
      });
      return "(" + parts.join("; ") + ")";
    };
    const paras = make(cite).filter(Boolean);
    const version = opts.version !== undefined ? opts.version : XK.version;
    if (opts.software !== false) {
      paras.push("Calculations and figures were produced with Xook (" + SITE + "), a free, open-source tool that runs in the web browser, "
        + "so no data left the computer.");
    }
    const refs = used.map((k) => REFS[k].full);
    if (opts.software !== false) refs.push(softwareRef(version));
    return paras.join("\n\n") + (refs.length ? "\n\nReferences\n" + refs.map((r, i) => (i + 1) + ". " + r).join("\n") : "");
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch (e) {
      try {
        const t = document.createElement("textarea");
        t.value = text; document.body.appendChild(t); t.select();
        const ok = document.execCommand("copy"); t.remove(); return !!ok;
      } catch (e2) { return false; }
    }
  }

  /**
   * A restrained button. getText runs at click time so the paragraph reflects the settings as they
   * are then; it may return "" or null when there is nothing to describe yet.
   */
  function button(getText, opts) {
    opts = opts || {};
    const h = XK.ui.h;
    const label = opts.label || "Copy Methods";
    const b = h("button", { type: "button", class: "btn-copy methods-btn",
      title: "Copy a Materials and Methods paragraph that matches the current settings" }, label);
    let timer = null;
    b.addEventListener("click", async () => {
      let text = "";
      try { text = getText(); } catch (e) { text = ""; }
      const ok = text ? await copyText(text) : false;
      b.textContent = !text ? "Nothing to cite yet" : ok ? "Copied" : "Copy failed";
      b.classList.toggle("ok", ok);
      clearTimeout(timer);
      timer = setTimeout(() => { b.textContent = label; b.classList.remove("ok"); }, 1600);
    });
    return b;
  }

  /**
   * A small row to drop into a result area: {el, set(getText)} so the text can follow each redraw.
   * With a strip id (see js/lib/method-strip.js) the element also carries the method attribution strip above the button.
   */
  function row(stripId) {
    let getText = () => "";
    const wrap = XK.ui.h("div", { class: "result-actions methods-row" }, button(() => getText()));
    const strip = stripId && XK.methodStrip ? XK.methodStrip.build(stripId, () => getText()) : null;
    const el = strip ? XK.ui.h("div", { class: "methods-with-strip" }, strip, wrap) : wrap;
    return { el, set(fn) { getText = fn; } };
  }

  XK.methodsCite = { SITE, URL, DOI, REFS, build, button, row };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.methodsCite;
})(typeof globalThis !== "undefined" ? globalThis : this);
