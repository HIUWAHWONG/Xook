/* Freezer and liquid nitrogen box maps: what is in every position, and where a sample is. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;
  const L = XK.labdata, D = XK.data;

  XK.registerTool({
    id: "boxes", title: "Freezer box map", symbol: "Bx", category: "Solutions & Cell Culture",
    remember: false,
    summary: "Map what is in every position of your freezer and nitrogen boxes, and find a vial fast.",
    keywords: "freezer box map cryobox liquid nitrogen vial position storage -80 rack tank inventory find sample",
    render(root) {
      const store = XK.store("boxes", { boxes: [newBox("Box 1")] });
      const st = store.data;
      if (!st.boxes || !st.boxes.length) st.boxes = [newBox("Box 1")];
      let active = 0, selected = null;

      function newBox(name) { return { name, location: "", format: "9x9", numbering: "letter", vials: {} }; }
      const box = () => st.boxes[Math.min(active, st.boxes.length - 1)];

      // ---- search across every box ----
      const search = h("input", { type: "search", placeholder: "Find a vial in any box (name, owner, date)", "aria-label": "Find a vial" });
      const searchClear = h("button", { type: "button", class: "search-clear", "aria-label": "Clear", title: "Clear" }, "×");
      const results = h("div", { class: "box-results" });
      search.addEventListener("input", runSearch);
      searchClear.addEventListener("click", () => { search.value = ""; runSearch(); });
      function runSearch() {
        const q = search.value.trim();
        searchClear.classList.toggle("is-visible", q.length > 0);
        results.innerHTML = "";
        if (!q) return;
        const hits = L.findVials(st.boxes, q);
        if (!hits.length) { results.appendChild(h("p", { class: "muted" }, "Nothing matches “" + q + "”.")); return; }
        results.appendChild(h("p", { class: "muted" }, hits.length + " found"));
        for (const hit of hits.slice(0, 40)) {
          const b = h("button", { type: "button", class: "box-hit" },
            h("strong", null, hit.vial.name || "(no name)"),
            h("span", null, hit.box.name + (hit.box.location ? " · " + hit.box.location : "") + " · " + hit.pos),
            hit.vial.owner ? h("span", { class: "mini" }, hit.vial.owner) : null);
          b.addEventListener("click", () => {
            active = st.boxes.indexOf(hit.box); selected = hit.pos;
            search.value = ""; runSearch(); render();
            grid.scrollIntoView({ block: "nearest", behavior: "smooth" });
          });
          results.appendChild(b);
        }
      }

      // ---- box tabs and grid ----
      const tabs = h("div", { class: "box-tabs", role: "tablist" });
      const grid = h("div", { class: "box-grid-wrap" });
      const detail = h("div", { class: "box-detail" });
      const meta = h("div", { class: "box-meta" });
      const alertHost = h("div", { class: "box-alerts" });

      function render() {
        // tabs
        tabs.innerHTML = "";
        st.boxes.forEach((b, i) => {
          const t = h("button", { type: "button", class: "box-tab" + (i === active ? " is-active" : ""), role: "tab", "aria-selected": i === active ? "true" : "false" },
            b.name || "Box " + (i + 1), h("span", { class: "mini" }, L.boxGrid(b).used + ""));
          t.addEventListener("click", () => { active = i; selected = null; render(); });
          tabs.appendChild(t);
        });
        const add = h("button", { type: "button", class: "box-tab add", title: "Add a box" }, "+");
        add.addEventListener("click", () => { st.boxes.push(newBox("Box " + (st.boxes.length + 1))); active = st.boxes.length - 1; selected = null; store.touch(); render(); });
        tabs.appendChild(add);

        // meta
        const b = box();
        meta.innerHTML = "";
        const nameIn = h("input", { type: "text", value: b.name, placeholder: "Box name", "aria-label": "Box name" });
        const locIn = h("input", { type: "text", value: b.location, placeholder: "Where it lives (e.g. −80 #2, rack 3)", "aria-label": "Location" });
        const fmtSel = h("select", { "aria-label": "Box format" }, Object.keys(L.BOX_FORMATS).map((k) => h("option", { value: k, selected: k === b.format ? "" : null }, k)));
        const numSel = h("select", { "aria-label": "Numbering" },
          h("option", { value: "letter", selected: b.numbering === "letter" ? "" : null }, "A1 … I9"),
          h("option", { value: "number", selected: b.numbering === "number" ? "" : null }, "1 … 81"));
        nameIn.addEventListener("input", () => { b.name = nameIn.value; store.touch(); tabs.children[active].firstChild.textContent = b.name; });
        locIn.addEventListener("input", () => { b.location = locIn.value; store.touch(); });
        fmtSel.addEventListener("change", () => { b.format = fmtSel.value; selected = null; store.touch(); render(); });
        numSel.addEventListener("change", () => {
          const old = L.boxGrid(b);
          const moved = {};
          old.grid.flat().forEach((cell) => { if (cell.vial) moved[L.posName(cell.r, cell.c, old.cols, numSel.value)] = cell.vial; });
          b.numbering = numSel.value; b.vials = moved; selected = null; store.touch(); render();
        });
        const del = h("button", { type: "button", class: "btn btn-danger", onclick: () => {
          if (st.boxes.length === 1) { XK.toast("Keep at least one box"); return; }
          if (!confirm(`Delete ${b.name} and its ${L.boxGrid(b).used} vials?`)) return;
          st.boxes.splice(active, 1); active = 0; selected = null; store.touch(); render();
        } }, "Delete box");
        meta.append(nameIn, locIn, fmtSel, numSel, del);

        // grid
        const g = L.boxGrid(b);
        const total = g.rows * g.cols, warn = [];
        if (g.used >= total) warn.push({ level: "warn", text: "This box is full (" + g.used + " of " + total + "). Start a new box rather than stacking vials in the lids." });
        else if (g.used >= total * 0.9) warn.push("This box is " + g.used + " of " + total + " full: plan the next one before the freezer is open.");
        if (!String(b.location || "").trim()) warn.push("No location is recorded for this box, so a vial in it cannot be found by search results alone.");
        // Alerts sit above the two-pane layout, never inside it, so the plate keeps the main column.
        const layout = grid.parentNode;
        if (!alertHost.parentNode && layout && layout.parentNode) layout.parentNode.insertBefore(alertHost, layout);
        // Keep one position focused so the detail pane always shows something editable.
        const cells = g.grid.flat();
        if (!selected || !cells.some((c) => c.name === selected)) {
          const first = cells.find((c) => c.vial) || cells[0];
          selected = first ? first.name : null;
        }
        alertHost.innerHTML = "";
        const aEl = XK.benchAlerts(warn); if (aEl) alertHost.appendChild(aEl);
        grid.innerHTML = "";
        const table = h("div", { class: "box-plate", style: `--cols:${g.cols}` });
        for (const row of g.grid) for (const cell of row) {
          const btn = h("button", { type: "button", class: "bx" + (cell.vial ? " is-full" : "") + (selected === cell.name ? " is-sel" : ""),
            title: cell.name + (cell.vial ? " · " + cell.vial.name : " · empty"), "aria-label": cell.name + (cell.vial ? ", " + cell.vial.name : ", empty") },
            h("span", { class: "bx-pos" }, cell.name), h("span", { class: "bx-name" }, cell.vial ? cell.vial.name : ""));
          btn.addEventListener("click", () => { selected = cell.name; render(); });
          table.appendChild(btn);
        }
        grid.appendChild(table);
        grid.appendChild(h("p", { class: "muted mini" }, `${g.used} of ${g.total} positions used · next free: ${L.nextFree(b) || "box is full"}`));

        // detail panel for the selected position
        detail.innerHTML = "";
        if (!selected) { detail.appendChild(h("p", { class: "muted" }, "Select a position to record what is in it.")); return; }
        const v = b.vials[selected] || { name: "", detail: "", owner: "", date: new Date().toISOString().slice(0, 10) };
        const f = (label, key, type, placeholder) => {
          const inp = h("input", { type: type || "text", value: v[key] || "", placeholder: placeholder || "", "aria-label": label });
          inp.addEventListener("input", () => { v[key] = inp.value; });
          return h("div", { class: "field" }, h("label", null, label), inp);
        };
        const fields = [f("Sample", "name", "text", "e.g. HEK293T-GFP p12"), f("Details", "detail", "text", "passage, clone, concentration"),
          f("Owner", "owner", "text", "initials"), f("Frozen on", "date", "date")];
        detail.append(
          h("div", { class: "detail-head" }, h("strong", null, "Position " + selected), h("span", { class: "mini" }, b.name)),
          ...fields,
          h("div", { class: "row-inline" },
            h("button", { type: "button", class: "btn btn-primary", onclick: () => { b.vials[selected] = v; store.touch(); XK.toast("Saved to " + selected); render(); } }, "Save vial"),
            b.vials[selected] ? h("button", { type: "button", class: "btn btn-danger", onclick: () => { delete b.vials[selected]; store.touch(); render(); } }, "Empty it") : null));
      }

      function exportCSV() {
        const rows = [];
        for (const b of st.boxes) {
          const g = L.boxGrid(b);
          for (const cell of g.grid.flat()) if (cell.vial)
            rows.push([b.name, b.location, cell.name, cell.vial.name, cell.vial.detail, cell.vial.owner, cell.vial.date]);
        }
        if (!rows.length) { XK.toast("No vials recorded yet"); return; }
        D.download("freezer_boxes.csv", D.toCSV(["Box", "Location", "Position", "Sample", "Details", "Owner", "Frozen on"], rows));
      }
      function printSheet() {
        const esc = (s) => String(s || "").replace(/[&<>]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[m]));
        // A Letter page with 12 mm margins leaves 191.9 x 255.4 mm; the title takes about 16 mm and the
        // row-letter column 6 mm. Cells fill the width, and the height too where that keeps them close to
        // square — so the map reads like the box on the bench and still uses the whole sheet.
        const PORTRAIT = [191.9 - 6, 255.4 - 16], LANDSCAPE = [255.4 - 6, 191.9 - 16];
        const printed = new Date().toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
        const body = st.boxes.map((b) => {
          const g = L.boxGrid(b);
          const rows = g.grid.length, cols = g.grid[0].length;
          const wide = cols / rows > 1.15;                         // a 12 x 8 box belongs on its side
          const [availW, availH] = wide ? LANDSCAPE : PORTRAIT;
          const cw = availW / cols;
          const ch = Math.min(availH / rows, cw * 1.3);
          const scale = Math.min(cw, ch) / 21;                      // type scales with the cell
          const head = "<tr><th></th>" + g.grid[0].map((c, i) => `<th>${i + 1}</th>`).join("") + "</tr>";
          const grid = g.grid.map((row) => "<tr><th>" + esc(row[0].name.replace(/\d+$/, "")) + "</th>"
            + row.map((c) => `<td>${c.vial
              ? `<span class="n">${esc(c.vial.name)}</span>${c.vial.owner ? `<span class="o">${esc(c.vial.owner)}</span>` : ""}`
              : ""}<span class="p">${esc(c.name)}</span></td>`).join("") + "</tr>").join("");
          return `<section class="sheet${wide ? " land" : ""}" style="--cw:${cw.toFixed(2)}mm;--ch:${ch.toFixed(2)}mm;--s:${scale.toFixed(3)}">
            <h2><span>${esc(b.name)}</span><small>${esc(b.location)}${b.location ? " · " : ""}${g.used}/${g.total} filled · ${printed}</small></h2>
            <table>${head}${grid}</table></section>`;
        }).join("");
        const css = `@page { size: letter portrait; margin: 12mm; }
          @page land { size: letter landscape; margin: 12mm; }
          .sheet.land { page: land; }
          * { box-sizing: border-box; }
          body { font: 11pt -apple-system, "Segoe UI", Roboto, sans-serif; margin: 0; color: #111; }
          .sheet { break-after: page; page-break-after: always; }
          .sheet:last-child { break-after: auto; page-break-after: auto; }
          h2 { font-size: 13pt; margin: 0 0 3mm; display: flex; justify-content: space-between; align-items: baseline; gap: 8mm; }
          h2 small { font-weight: 400; color: #555; font-size: 9pt; }
          table { border-collapse: collapse; table-layout: fixed; margin: 0 auto; }
          th { font-size: calc(8pt * var(--s)); font-weight: 600; color: #555; padding: 0 0 1mm; }
          tr > th:first-child { width: 6mm; padding: 0 1.5mm 0 0; text-align: right; vertical-align: middle; }
          td { width: var(--cw); height: var(--ch); border: 0.3mm solid #9a9a9a; padding: 1mm;
               vertical-align: top; overflow: hidden; position: relative; line-height: 1.15; }
          .n { display: block; font-size: calc(8.5pt * var(--s)); font-weight: 600; word-break: break-word;
               max-height: calc(var(--ch) * 0.6); overflow: hidden; }
          .o { display: block; font-size: calc(7pt * var(--s)); color: #666; }
          .p { position: absolute; left: 1mm; bottom: 0.6mm; font-size: calc(6.5pt * var(--s)); color: #aaa; }`;
        if (!D.printWindow("Box sheets", css, body)) XK.toast("Allow pop-ups to print the box sheet");
      }

      root.appendChild(D.dataBar(store, {}));
      root.appendChild(h("div", { class: "card" },
        h("div", { class: "search-box wide" }, search, searchClear), results));
      root.appendChild(h("div", { class: "card box-card" }, tabs, meta,
        h("div", { class: "box-layout" }, grid, h("aside", { class: "box-side" }, detail)),
        h("div", { class: "row-inline end" },
          h("button", { type: "button", class: "btn", onclick: exportCSV }, "Export CSV"),
          h("button", { type: "button", class: "btn", onclick: printSheet }, "Print box sheets"))));
      root.appendChild(h("details", { class: "card method" }, h("summary", null, "How to use it"),
        h("div", { class: "method-body", html:
          "<p>Add a box for every physical box in your freezer or nitrogen tank, give it the place it lives, and click a position to record what is in it. " +
          "The search box looks through every box at once, so you can find a sample without opening the freezer.</p>" +
          "<p><b>Print box sheets</b> gives one page per box to tape to the lid or keep in a folder. <b>Export CSV</b> gives the whole collection as a spreadsheet.</p>" +
          "<p>Everything stays on your computer. Use <b>Save</b> to keep the records in a file: put that file on a shared drive and the whole lab can open the same map.</p>" })));
      render();
    },
  });
})(window.XK);
