/* Client-side Gene List Overlap & 2- or 3-Set Venn Diagram Generator. */
(function (LK) {
  "use strict";
  const { h } = LK.ui;

  function parseList(text) {
    return Array.from(
      new Set(
        text
          .split(/[\s,;]+/)
          .map(s => s.trim())
          .filter(Boolean)
      )
    );
  }

  LK.registerTool({
    id: "venn",
    needs: ["plot"],
    title: "Gene Venn diagram",
    symbol: "Vn",
    category: "Data & plots",
    summary: "Compare 2 or 3 gene lists to find intersections, unique genes, and export publication-ready Venn diagrams.",
    keywords: "venn diagram gene list overlap intersection unique rna-seq deg compare",
    render(root) {
      const T = LK.ui.theme();
      const nA = h("input", { value: "RNA-seq Up" });
      const nB = h("input", { value: "ChIP-seq Targets" });
      const nC = h("input", { value: "Pathway Genes (Optional)" });

      const tA = h("textarea", { class: "tk-ta", placeholder: "Paste gene list A..." });
      const tB = h("textarea", { class: "tk-ta", placeholder: "Paste gene list B..." });
      const tC = h("textarea", { class: "tk-ta", placeholder: "Paste gene list C (leave empty for 2-set Venn)..." });

      const caseChk = h("input", { type: "checkbox", checked: true });
      const stage = h("div", { class: "fig-stage" });
      const resGrid = h("div", { class: "tk-res" });

      const outCard = h("div", { class: "card", style: "display:none" }, [
        h("div", { class: "tk-r", style: "justify-content:space-between;margin-bottom:.75rem" }, [
          h("strong", {}, "Overlap & Venn Diagram"),
          h("button", { class: "btn", type: "button", onclick: () => LK.plot.saveSVG(stage.firstChild, "venn.svg") }, "Download SVG"),
          h("button", { class: "btn", type: "button", onclick: () => LK.plot.savePNG(stage.firstChild, "venn.png", 3) }, "Download PNG")
        ]),
        h("div", { style: "text-align:center" }, [stage]),
        resGrid
      ]);

      function loadDemo() {
        nA.value = "Treatment_Up";
        nB.value = "Hypoxia_Signature";
        nC.value = "Drug_Screen_Hits";
        tA.value = "VEGFA\nMMP9\nIL6\nMYC\nHIF1A\nSTAT3\nBCL2\nCCND1\nSPP1\nSOX2";
        tB.value = "VEGFA\nHIF1A\nEPO\nLDHA\nPGK1\nSLC2A1\nMYC\nBNIP3\nCA9";
        tC.value = "VEGFA\nMYC\nSTAT3\nBCL2\nEGFR\nKRAS\nMTOR";
        run();
      }

      function run() {
        const norm = s => (caseChk.checked ? s.toUpperCase() : s);
        const mapSet = list => {
          const m = new Map();
          list.forEach(item => { if (!m.has(norm(item))) m.set(norm(item), item); });
          return m;
        };

        const mA = mapSet(parseList(tA.value));
        const mB = mapSet(parseList(tB.value));
        const mC = mapSet(parseList(tC.value));
        if (mA.size === 0 || mB.size === 0) return;

        const hasC = mC.size > 0;
        outCard.style.display = "";
        const surface = LK.plot.svgContext(560, 380);
        const ctx = surface.ctx, W = 560, H = 380;
        stage.innerHTML = ""; stage.appendChild(surface.svg);
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H);

        const sections = [];
        if (!hasC) {
          const ab = [...mA.keys()].filter(k => mB.has(k)).map(k => mA.get(k));
          const onlyA = [...mA.keys()].filter(k => !mB.has(k)).map(k => mA.get(k));
          const onlyB = [...mB.keys()].filter(k => !mA.has(k)).map(k => mB.get(k));

          ctx.globalAlpha = 0.42;
          ctx.fillStyle = T.accent; ctx.beginPath(); ctx.arc(220, 200, 115, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = T.bad; ctx.beginPath(); ctx.arc(340, 200, 115, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 1;

          ctx.fillStyle = "#111"; ctx.font = "bold 14px sans-serif"; ctx.textAlign = "center";
          ctx.fillText(`${nA.value} (${mA.size})`, 180, 68);
          ctx.fillText(`${nB.value} (${mB.size})`, 380, 68);
          ctx.font = "bold 18px sans-serif";
          ctx.fillText(String(onlyA.length), 165, 205);
          ctx.fillText(String(ab.length), 280, 205);
          ctx.fillText(String(onlyB.length), 395, 205);

          sections.push([`Shared (${nA.value} & ${nB.value})`, ab], [`Unique to ${nA.value}`, onlyA], [`Unique to ${nB.value}`, onlyB]);
        } else {
          const abc = [...mA.keys()].filter(k => mB.has(k) && mC.has(k)).map(k => mA.get(k));
          const ab = [...mA.keys()].filter(k => mB.has(k) && !mC.has(k)).map(k => mA.get(k));
          const ac = [...mA.keys()].filter(k => !mB.has(k) && mC.has(k)).map(k => mA.get(k));
          const bc = [...mB.keys()].filter(k => !mA.has(k) && mC.has(k)).map(k => mB.get(k));
          const onlyA = [...mA.keys()].filter(k => !mB.has(k) && !mC.has(k)).map(k => mA.get(k));
          const onlyB = [...mB.keys()].filter(k => !mA.has(k) && !mC.has(k)).map(k => mB.get(k));
          const onlyC = [...mC.keys()].filter(k => !mA.has(k) && !mB.has(k)).map(k => mC.get(k));

          ctx.globalAlpha = 0.38;
          ctx.fillStyle = T.accent; ctx.beginPath(); ctx.arc(230, 165, 95, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = T.bad; ctx.beginPath(); ctx.arc(330, 165, 95, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = T.good; ctx.beginPath(); ctx.arc(280, 245, 95, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 1;

          ctx.fillStyle = "#111"; ctx.font = "bold 13px sans-serif"; ctx.textAlign = "center";
          ctx.fillText(`${nA.value} (${mA.size})`, 165, 55);
          ctx.fillText(`${nB.value} (${mB.size})`, 395, 55);
          ctx.fillText(`${nC.value} (${mC.size})`, 280, 365);

          ctx.font = "bold 15px sans-serif";
          ctx.fillText(String(onlyA.length), 195, 145);
          ctx.fillText(String(onlyB.length), 365, 145);
          ctx.fillText(String(onlyC.length), 280, 290);
          ctx.fillText(String(ab.length), 280, 140);
          ctx.fillText(String(ac.length), 225, 225);
          ctx.fillText(String(bc.length), 335, 225);
          ctx.fillText(String(abc.length), 280, 198);

          sections.push(
            ["Shared by All 3 Lists", abc],
            [`${nA.value} & ${nB.value} only`, ab],
            [`${nA.value} & ${nC.value} only`, ac],
            [`${nB.value} & ${nC.value} only`, bc],
            [`Unique to ${nA.value}`, onlyA],
            [`Unique to ${nB.value}`, onlyB],
            [`Unique to ${nC.value}`, onlyC]
          );
        }

        resGrid.innerHTML = "";
        // Duplicates inside one list collapse silently into one gene, which changes the totals the
        // reader expects; say how many went, and flag the identifier mix-ups that make overlaps vanish.
        const rawA = parseList(tA.value).length, rawB = parseList(tB.value).length, rawC = hasC ? parseList(tC.value).length : 0;
        const dup = (rawA - mA.size) + (rawB - mB.size) + (hasC ? rawC - mC.size : 0);
        const warn = [];
        if (dup > 0) warn.push(dup + " duplicate entr" + (dup === 1 ? "y was" : "ies were") + " merged within the lists, so the counts are of unique genes.");
        if (sections.length && sections[0][1].length === 0) warn.push("Nothing is shared by all the lists. If you expected overlap, check that every list uses the same identifiers (gene symbols or Ensembl IDs, not a mix) and the same species.");
        const aEl = LK.benchAlerts(warn); if (aEl) resGrid.appendChild(aEl);
        const fBar = LK.formulaBar(nA.value + " n = " + mA.size + "; " + nB.value + " n = " + mB.size + (hasC ? "; " + nC.value + " n = " + mC.size : "")
          + "; " + sections.map(([t, l]) => t + " = " + l.length).join("; ")); if (fBar) resGrid.appendChild(fBar);
        sections.forEach(([title, list]) => {
          const copyBtn = h("button", {
            class: "btn",
            style: "padding:2px 6px;font-size:.72rem",
            type: "button",
            onclick: () => navigator.clipboard.writeText(list.join("\n"))
          }, "Copy");
          resGrid.appendChild(
            h("div", { class: "card" }, [
              h("div", { style: "display:flex;justify-content:space-between;align-items:center" }, [
                h("strong", {}, `${title} (${list.length})`),
                copyBtn
              ]),
              h("div", { class: "tk-list" }, list.length ? list.join(",") : "None")
            ])
          );
        });
      }

      root.append(h("div", { class: "tk-w" }, [
        h("div", { class: "card" }, [
          h("div", { class: "tk-grid" }, [
            h("div", { class: "tk-box" }, [nA, tA]),
            h("div", { class: "tk-box" }, [nB, tB]),
            h("div", { class: "tk-box" }, [nC, tC])
          ]),
          h("div", { class: "tk-r" }, [
            h("label", { style: "font-size:.84rem;display:flex;align-items:center;gap:.35rem" }, [caseChk, "Case-insensitive matching"]),
            h("button", { class: "btn", type: "button", onclick: () => loadDemo() }, "Load Demo Gene Lists"),
            h("button", { class: "btn btn-primary", type: "button", onclick: () => run() }, "Generate Venn Diagram")
          ])
        ]),
        outCard
      ]));
    }
  });
})(window.LK);
