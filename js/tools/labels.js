/* Label sheets for cryovials and tubes, with optional QR codes, printed from the browser. */
(function (XK) {
  "use strict";
  const { h, selectField } = XK.ui;
  const L = XK.labdata, QR = XK.qr;

  XK.registerTool({
    id: "labels", title: "Tube labels & QR", symbol: "La", category: "Solutions & Cell Culture",
    summary: "Print numbered cryovial and tube labels, with QR codes, on standard label sheets.",
    keywords: "label printing cryovial tube barcode qr code sample id sheet avery cryo freezer print",
    render(root) {
      const sheet = selectField({ label: "Label sheet", value: "cryo-33x13",
        options: Object.entries(L.LABEL_SHEETS).map(([k, v]) => ({ value: k, label: `${v.name} — ${v.cols}×${v.rows} per ${v.page}` })), onChange: update });
      const mode = selectField({ label: "Labels from", value: "series", onChange: update, options: [
        { value: "series", label: "A numbered series (S1, S2, S3…)" },
        { value: "padded", label: "A padded series (S01, S02, S03…)" },
        { value: "list", label: "One label per line of text" }] });
      const base = field("Prefix", "text", "S", "letters before the number");
      const start = field("Start at", "text", "1");
      const count = field("How many", "text", "24");
      const reps = field("Copies of each", "text", "1");
      const listText = h("textarea", { rows: 6, placeholder: "One label per line:\nHEK293T p12\nK562 p8\nJurkat p5", "aria-label": "Label text" });
      listText.addEventListener("input", update);
      const listField = h("div", { class: "field" }, h("label", null, "Labels"), listText);
      const second = field("Second line", "text", "", "optional: date, owner, project");
      const withQR = checkbox("Add a QR code", true);
      const qrPrefix = field("QR text before the label", "text", "", "optional, e.g. a URL or box code");
      const skip = field("Skip used labels", "text", "0", "0");

      function field(label, type, value, hint) {
        const inp = h("input", { type: type || "text", value: value || "", placeholder: hint || "", "aria-label": label });
        inp.addEventListener("input", update);
        return { el: h("div", { class: "field" }, h("label", null, label), inp), input: inp, value: () => inp.value };
      }
      function checkbox(label, on) {
        const inp = h("input", { type: "checkbox", checked: on ? "" : null });
        inp.addEventListener("change", update);
        return { el: h("div", { class: "field" }, h("label", { class: "check" }, inp, h("span", null, label))), input: inp, value: () => inp.checked };
      }

      const preview = h("div", { class: "label-preview" });
      const info = h("span", { class: "muted" });
      const alertHost = h("div", { class: "label-alerts" });

      function labelList() {
        return L.expandLabels({ mode: mode.value(), text: listText.value, base: base.value(),
          start: parseInt(start.value(), 10), count: parseInt(count.value(), 10), replicates: parseInt(reps.value(), 10) });
      }

      function labelSVG(text, s, px) {
        const mm = (v) => (v * px).toFixed(1);
        const useQR = withQR.value();
        let qrPart = "";
        const qrSize = Math.min(s.h - 2, s.h * 0.86);
        if (useQR) {
          try {
            const q = QR.encode((qrPrefix.value() || "") + text);
            const side = mm(qrSize), scale = (qrSize * px) / q.size;
            qrPart = `<g transform="translate(${mm(1)},${mm((s.h - qrSize) / 2)}) scale(${scale})"><path d="${QR.pathData(q)}" fill="#000"/></g>`;
          } catch (e) { qrPart = ""; }
        }
        const textX = useQR ? mm(qrSize + 2.5) : mm(2);
        const avail = s.w - (useQR ? qrSize + 3.5 : 3);
        const size = Math.max(5.2, Math.min(3.6, (avail * 2.0) / Math.max(4, text.length)) + 1.4);
        const two = second.value().trim();
        return `<svg xmlns="http://www.w3.org/2000/svg" width="${mm(s.w)}" height="${mm(s.h)}" viewBox="0 0 ${mm(s.w)} ${mm(s.h)}" class="lbl">
          <rect width="100%" height="100%" fill="#fff"/>${qrPart}
          <text x="${textX}" y="${mm(two ? s.h / 2 - 0.6 : s.h / 2 + 1.2)}" font-size="${mm(size)}" font-weight="600" fill="#000">${esc(text)}</text>
          ${two ? `<text x="${textX}" y="${mm(s.h / 2 + size * 0.95)}" font-size="${mm(size * 0.72)}" fill="#333">${esc(two)}</text>` : ""}
        </svg>`;
      }
      const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

      function update() {
        const isList = mode.value() === "list";
        listField.classList.toggle("is-hidden", !isList);
        for (const f of [base, start, count]) f.el.classList.toggle("is-hidden", isList);
        qrPrefix.el.classList.toggle("is-hidden", !withQR.value());
        const s = L.LABEL_SHEETS[sheet.value()];
        const labels = labelList();
        const perSheet = s.cols * s.rows;
        const skipped = Math.max(0, parseInt(skip.value(), 10) || 0);
        const sheets = Math.ceil((labels.length + skipped) / perSheet) || 0;
        info.textContent = labels.length
          ? `${labels.length} labels · ${s.w} × ${s.h} mm · ${perSheet} per sheet · ${sheets} sheet${sheets === 1 ? "" : "s"}`
          : "Enter what to print.";
        preview.innerHTML = "";
        // Problems that only show once the sheet is on the printer.
        const warn = [];
        const longest = labels.reduce((m, t) => Math.max(m, t.length), 0);
        const textRoom = s.w - (withQR.value() ? Math.min(s.h - 2, s.h * 0.86) + 3.5 : 3);
        if (labels.length && longest * 1.9 > textRoom * 2.0 + 8) warn.push("The longest label (" + longest + " characters) will not fit on a " + s.w + " mm wide label at a readable size. Shorten it or choose a bigger label size.");
        if (labels.length && withQR.value() && (qrPrefix.value() || "").length + longest > 60) warn.push("The QR code would hold " + ((qrPrefix.value() || "").length + longest) + " characters, which makes a dense code that small labels print poorly. Keep it short.");
        if (labels.length > 500) warn.push(labels.length + " labels is " + sheets + " sheets: check the count and the replicates field before printing.");
        if (new Set(labels).size < labels.length && mode.value() === "list") warn.push("Some labels are duplicated, which is only useful if you meant to print replicates.");
        if (skipped >= perSheet) warn.push("Skip is " + skipped + ", at least a whole sheet (" + perSheet + " labels): the first sheet would print blank.");
        if (!alertHost.parentNode && preview.parentNode) preview.parentNode.insertBefore(alertHost, preview);
        alertHost.innerHTML = "";
        const aEl = XK.benchAlerts(warn); if (aEl) alertHost.appendChild(aEl);
        if (!labels.length) { preview.appendChild(h("p", { class: "muted" }, "Your labels will appear here.")); return; }
        const px = 3.2;
        for (const t of labels.slice(0, 12)) {
          const wrap = h("div", { class: "label-chip" });
          wrap.innerHTML = labelSVG(t, s, px);
          preview.appendChild(wrap);
        }
        if (labels.length > 12) preview.appendChild(h("p", { class: "muted mini" }, `…and ${labels.length - 12} more`));
      }

      function print() {
        const s = L.LABEL_SHEETS[sheet.value()];
        const labels = labelList();
        if (!labels.length) { XK.toast("Nothing to print yet"); return; }
        const skipped = Math.max(0, parseInt(skip.value(), 10) || 0);
        const cells = [];
        for (let i = 0; i < skipped; i++) cells.push('<div class="cell blank"></div>');
        for (const t of labels) cells.push('<div class="cell">' + labelSVG(t, s, 3.7795) + "</div>");
        const pageSize = s.page === "Letter" ? "Letter" : "A4";
        const css = `@page { size: ${pageSize}; margin: ${s.page === "Letter" ? "12.7mm 4.7mm" : "10mm 8mm"}; }
          body { margin:0; font:12px -apple-system,Segoe UI,Roboto,sans-serif; }
          .grid { display:grid; grid-template-columns: repeat(${s.cols}, ${s.w}mm); column-gap:${s.gapX}mm; row-gap:${s.gapY}mm; }
          .cell { width:${s.w}mm; height:${s.h}mm; overflow:hidden; }
          .cell svg { display:block; width:${s.w}mm; height:${s.h}mm; }
          .blank { visibility:hidden; }
          @media screen { body{background:#eee;padding:10mm} .grid{background:#fff;padding:4mm} }`;
        if (!XK.data.printWindow("Labels", css, `<div class="grid">${cells.join("")}</div>`)) XK.toast("Allow pop-ups to print labels");
      }

      root.appendChild(h("div", { class: "tool-grid" },
        h("section", { class: "card inputs" }, h("h2", { class: "card-title" }, "Labels"),
          sheet.el, mode.el, listField,
          h("div", { class: "row-3" }, base.el, start.el, count.el),
          h("div", { class: "row-2" }, reps.el, skip.el),
          second.el, withQR.el, qrPrefix.el,
          h("button", { type: "button", class: "btn btn-primary wide", onclick: print }, "Print labels")),
        h("section", { class: "card result-card" }, h("h2", { class: "card-title" }, "Preview"), info, preview)));
      root.appendChild(h("details", { class: "card method" }, h("summary", null, "Printing tips"),
        h("div", { class: "method-body", html:
          "<p>Print at <b>100% scale</b> (not “fit to page”) so the labels line up with the sheet. Print one page on plain paper first and hold it against a label sheet to check the alignment.</p>" +
          "<p><b>Skip used labels</b> lets you start part-way down a partly used sheet.</p>" +
          "<p>QR codes hold the label text, so a phone scanner reads back the sample ID. Put a URL or a box code in the field above the label text if your system expects one. " +
          "For cryovials, use labels rated for liquid nitrogen and press them down firmly on a dry, room-temperature tube.</p>" +
          "<p>Nothing is uploaded: the codes are generated in your browser.</p>" })));
      update();
    },
  });
})(window.XK);
