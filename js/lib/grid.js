/* An editable table that behaves like a spreadsheet: a header row, numbered rows, Tab and Enter
   between cells, and a paste from Excel that fills across cells instead of dropping one blob of
   text into one box. Loaded with the tools that take a table, not on every page.

   The object it returns has a `value` property that reads and writes CSV, so a tool that used a
   textarea can keep the code it already had. */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const { h } = XK.ui;

  // Past this many cells the browser struggles with an editable node per cell, so the table turns
  // into a preview and the data is kept as text. A differential expression matrix is often 20 000
  // rows: it is pasted or uploaded, never typed.
  const MAX_EDITABLE = 4000;
  const PREVIEW_ROWS = 60;

  // Every grid made since the page last reset this list, in creation order; share links read it.
  const live = [];

  /** Split pasted or uploaded text into a matrix. Tabs win over commas when both appear. */
  function parse(text) {
    const lines = String(text == null ? "" : text).replace(/\r\n?/g, "\n").split("\n");
    while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
    if (!lines.length) return [];
    const sep = lines.some((l) => l.includes("\t")) ? "\t" : ",";
    return lines.map((line) => splitLine(line, sep));
  }
  /** One line, honouring "quoted, fields". */
  function splitLine(line, sep) {
    const out = [];
    let cur = "", quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else quoted = false; }
        else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === sep) { out.push(cur.trim()); cur = ""; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  }
  /**
   * Write a pasted block into a matrix with its top-left corner at (r0, c0), growing the matrix
   * downwards (and sideways unless fixedCols) as a spreadsheet does. The first matrix row is the
   * header. A block pasted into the very first cell of a table with more than one row replaces the
   * whole table, which is what people mean by pasting a table over an empty one. Mutates and
   * returns `data`.
   */
  function applyBlock(data, r0, c0, block, o) {
    o = o || {};
    if (r0 === 0 && c0 === 0 && block.length > 1 && !o.noReplace) return block.map((r) => r.slice());
    block.forEach((row, i) => {
      const r = r0 + i;
      while (data.length <= r) data.push(new Array(data[0].length).fill(""));
      row.forEach((v, j) => {
        const c = c0 + j;
        if (o.fixedCols && c >= data[0].length) return;      // a fixed schema never grows sideways
        while (data[0].length <= c) for (const rr of data) rr.push("");
        data[r][c] = v;
      });
    });
    return data;
  }
  const quote = (s) => (/[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s);
  const toCSV = (rows) => rows.map((r) => r.map((c) => quote(String(c == null ? "" : c))).join(",")).join("\n");
  const isNum = (s) => s !== "" && isFinite(parseFloat(s)) && /^[-+]?[\d.eE+\-%]+$/.test(String(s).trim());

  /**
   * opts: { text, columns, rows, minRows, minCols, onChange, numeric, firstColumnText,
   *         fixedCols, lock(c, name), validate(r, c, value, row, header), register }
   *   fixedCols  no column can be added or removed and no header can be renamed (a fixed schema);
   *   lock       a function that freezes the header of single columns (a schema's leading columns);
   *   validate   returns a message for a cell that does not fit its column, "" otherwise, and the
   *              cell is outlined; XK.dataTable supplies it;
   *   inputMode  (r, c) => a virtual-keyboard hint such as "decimal" for one cell (XK.dataTable supplies it);
   *   duplicate  true adds a Duplicate row button to every row;
   *   register   false keeps the grid out of XK.grid.live (a wrapper registers itself instead).
   * Returns { el, value (CSV, get/set), matrix(), setMatrix(), isPreview(), addRow(), addCol(name) }.
   */
  function create(opts) {
    opts = opts || {};
    const minRows = opts.minRows || 4, minCols = opts.minCols || 2;
    let data = [];
    let preview = false;
    let forced = "";      // a note that pins the grid to a read-only preview (set by a wrapper)

    const table = h("table", { class: "sheet" });
    const head = h("thead"), body = h("tbody");
    table.appendChild(head); table.appendChild(body);
    const scroll = h("div", { class: "sheet-scroll" }, table);
    const note = h("p", { class: "sheet-note", hidden: "" });
    const wrap = h("div", { class: "sheet-wrap" }, scroll, note);

    const fire = () => { if (opts.onChange) opts.onChange(); };
    const isLocked = (c, name) => !!opts.fixedCols || !!(opts.lock && opts.lock(c, name));
    const problem = (r, c) => (opts.validate && r > 0 ? opts.validate(r, c, data[r][c], data[r], data[0]) || "" : "");
    function mark(td, r, c) {
      const msg = problem(r, c);
      td.classList.toggle("invalid", !!msg);
      if (msg) td.setAttribute("title", msg); else td.removeAttribute("title");
    }
    /** Re-check every cell on screen (a header rename can change which column a cell belongs to). */
    function revalidate() { body.querySelectorAll("td[data-r]").forEach((td) => mark(td, +td.dataset.r, +td.dataset.c)); }

    function pad() {
      if (!data.length) data = [Array.from({ length: minCols }, (_, i) => opts.columns && opts.columns[i] || "")];
      const cols = Math.max(minCols, ...data.map((r) => r.length));
      for (const r of data) while (r.length < cols) r.push("");
      while (data.length < minRows + 1) data.push(new Array(cols).fill(""));
    }

    function cell(r, c, value) {
      const td = h("td", { class: isNum(value) ? "num" : "", contenteditable: preview ? "false" : "true",
        "data-r": r, "data-c": c, spellcheck: "false" });
      td.textContent = value == null ? "" : value;
      const im = opts.inputMode && r > 0 ? opts.inputMode(r, c) : "";
      if (im) td.setAttribute("inputmode", im);
      mark(td, r, c);
      return td;
    }

    function render() {
      pad();
      const cols = data[0].length;
      preview = !!forced || data.length * cols > MAX_EDITABLE;
      head.innerHTML = ""; body.innerHTML = "";

      const hr = h("tr", null, h("th", { class: "corner" }));
      data[0].forEach((name, c) => {
        // The header name lives in an input, not in the cell itself: a delete button inside an
        // editable cell would end up inside the text.
        const field = h("input", { class: "sheet-h", type: "text", size: "1", value: name, spellcheck: "false",
          "data-r": "0", "data-c": String(c), "aria-label": "Column " + (c + 1) + " name",
          disabled: preview || isLocked(c, name) ? "" : null });
        field.value = name;
        const th = h("th", { class: "col" }, field);
        hr.appendChild(th);
        if (!preview && !isLocked(c, name)) {
          const del = h("button", { type: "button", class: "sheet-x", title: "Remove this column", tabindex: "-1" }, "×");
          del.addEventListener("mousedown", (e) => { e.preventDefault(); removeCol(c); });
          th.appendChild(del);
        }
      });
      if (!preview && !opts.fixedCols) {
        const add = h("th", { class: "add" }, plusButton("Add a column", () => addCol()));
        hr.appendChild(add);
      }
      head.appendChild(hr);

      const shown = preview ? Math.min(data.length, PREVIEW_ROWS + 1) : data.length;
      for (let r = 1; r < shown; r++) {
        const tr = h("tr", null, h("th", { class: "rownum" }, String(r)));
        if (!preview) {
          const del = h("button", { type: "button", class: "sheet-x", title: "Remove this row", tabindex: "-1" }, "×");
          del.addEventListener("mousedown", (e) => { e.preventDefault(); removeRow(r); });
          tr.firstChild.appendChild(del);
          if (opts.duplicate) {
            const dup = h("button", { type: "button", class: "sheet-dup", title: "Duplicate row", "aria-label": "Duplicate row " + r, tabindex: "-1" }, "\u29C9");
            dup.addEventListener("mousedown", (e) => { e.preventDefault(); duplicateRow(r); });
            tr.firstChild.appendChild(dup);
          }
        }
        for (let c = 0; c < cols; c++) tr.appendChild(cell(r, c, data[r][c]));
        if (!preview) tr.appendChild(h("td", { class: "add" }));
        body.appendChild(tr);
      }
      if (!preview) {
        const tr = h("tr", { class: "adder" }, h("th", null, plusButton("Add a row", addRow)));
        tr.appendChild(h("td", { colspan: String(cols + 1) }));
        body.appendChild(tr);
      }

      if (forced) {
        note.hidden = false;
        note.textContent = forced;
      } else if (preview) {
        note.hidden = false;
        note.textContent = `${(data.length - 1).toLocaleString()} rows × ${cols} columns — too large to edit here, so this is a preview of the first ${PREVIEW_ROWS}. Upload a file or paste to replace it.`;
      } else note.hidden = true;
    }

    function plusButton(label, fn) {
      const b = h("button", { type: "button", class: "sheet-plus", title: label, "aria-label": label }, "+");
      b.addEventListener("click", fn);
      return b;
    }
    function addRow() { data.push(new Array(data[0].length).fill("")); render(); fire(); }
    function addCol(name) {
      data.forEach((r, i) => r.push(i === 0 && typeof name === "string" ? name : ""));
      render(); fire();
    }
    /** Insert a copy of row r right below it: a quick way to enter replicates or a dilution series. */
    function duplicateRow(r) { if (r > 0 && r < data.length) { data.splice(r + 1, 0, data[r].slice()); render(); fire(); } }
    function removeRow(r) { if (data.length > 2) { data.splice(r, 1); render(); fire(); } }
    function removeCol(c) { if (data[0].length > 1 && !opts.fixedCols) { for (const r of data) r.splice(c, 1); render(); fire(); } }

    // ---- editing ----
    table.addEventListener("input", (e) => {
      const td = e.target.closest("[data-r]");
      if (!td) return;
      const r = +td.dataset.r, c = +td.dataset.c;
      data[r][c] = (td.tagName === "INPUT" ? td.value : td.textContent).trim();
      if (td.tagName === "TD") td.classList.toggle("num", isNum(data[r][c]));
      if (r === 0) revalidate();
      else body.querySelectorAll(`td[data-r="${r}"]`).forEach((cellEl) => mark(cellEl, r, +cellEl.dataset.c));
      fire();
    });

    const at = (r, c) => table.querySelector(`[data-r="${r}"][data-c="${c}"]`);
    function move(r, c) {
      const el = at(r, c);
      if (!el) return false;
      el.focus();
      if (el.tagName === "INPUT") { el.select(); return true; }
      const sel = window.getSelection();
      if (sel) { const range = document.createRange(); range.selectNodeContents(el); range.collapse(false); sel.removeAllRanges(); sel.addRange(range); }
      return true;
    }
    table.addEventListener("keydown", (e) => {
      const td = e.target.closest("[data-r]");
      if (!td) return;
      const r = +td.dataset.r, c = +td.dataset.c, cols = data[0].length;
      if (e.key === "Enter") {
        e.preventDefault();
        if (e.shiftKey) move(r - 1, c);
        else if (!move(r + 1, c)) { addRow(); move(r + 1, c); }
      } else if (e.key === "Tab") {
        e.preventDefault();
        const next = e.shiftKey ? c - 1 : c + 1;
        if (next >= 0 && next < cols) move(r, next);
        else if (!e.shiftKey && !move(r + 1, 0)) { addRow(); move(r + 1, 0); }
        else if (e.shiftKey) move(r - 1, cols - 1);
      } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !e.shiftKey) {
        if (move(r + (e.key === "ArrowDown" ? 1 : -1), c)) e.preventDefault();
      }
    });

    // ---- paste: a block from Excel fills the cells it needs, as it would in a spreadsheet ----
    table.addEventListener("paste", (e) => {
      const td = e.target.closest("[data-r]");
      if (!td) return;
      const text = (e.clipboardData || window.clipboardData).getData("text/plain");
      if (!text) return;
      const block = parse(text);
      if (block.length === 1 && block[0].length === 1) return;        // a single value: let it through
      e.preventDefault();
      const r0 = +td.dataset.r, c0 = +td.dataset.c;
      data = applyBlock(data, r0, c0, block, { fixedCols: opts.fixedCols });
      render(); fire();
      move(r0, c0);
    });

    // The cell the keyboard was last in, so a "Paste cells" button knows where to start.
    let lastCell = null;
    table.addEventListener("focusin", (e) => {
      const td = e.target.closest && e.target.closest("[data-r]");
      if (td) lastCell = { r: +td.dataset.r, c: +td.dataset.c };
    });
    /** Paste a block of text from (r, c), or from the last cell used, or the first data cell. */
    function pasteAt(text, r, c) {
      const block = parse(text);
      if (!block.length || preview) return 0;
      const from = r != null ? { r, c: c || 0 } : lastCell || { r: 1, c: 0 };
      data = applyBlock(data, from.r, from.c, block, { fixedCols: opts.fixedCols });
      render(); fire();
      return block.length;
    }

    const api = {
      el: wrap, pasteAt, lastCell: () => lastCell, duplicateRow,
      matrix: () => data.map((r) => r.slice()),
      setMatrix(m) { data = m.map((r) => r.slice()); render(); },
      setText(t) { data = parse(t); render(); },
      /** Replace the table and tell the tool, as if the person had typed it (used by share links). */
      load(t) { data = parse(t); render(); fire(); },
      isPreview: () => preview,
      /** Move the keyboard to a cell, counting the header as row 0. */
      focusCell: move,
      addRow, addCol, revalidate,
      /** Pin the grid to a read-only preview with a note, or release it with "". */
      setLocked(msg) { forced = msg || ""; render(); },
    };
    Object.defineProperty(api, "value", {
      get: () => toCSV(data),
      set(v) { data = parse(v); render(); },
    });

    if (opts.register !== false) live.push(api);
    if (opts.text) data = parse(opts.text);
    else if (opts.columns) data = [opts.columns.slice()];
    render();
    return api;
  }

  XK.grid = { create, parse, toCSV, live, applyBlock };
})(typeof globalThis !== "undefined" ? globalThis : this);
