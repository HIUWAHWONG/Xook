/* XK.dataTable: a table input that is driven by a column schema (a "field contract").

   A tool declares its columns once:
     { key, label, type: "text" | "number" | "ratio", placeholder, required, aliases, allow, example }
   and gets, from that single declaration:
     - a Visual Grid (built on XK.grid) with the contract's header, typed cells that are outlined when
       they do not fit, and add/remove rows (and sample columns when allowDynamicColumns is set);
     - a Paste CSV/TSV view, a plain text box for a block copied from Excel or R;
     - a two-way sync between the two, so the text stays the one source of truth;
     - Template (.csv) with the header and two example rows, and .csv/.tsv/.txt import by picker or drop.

   The text is never rewritten behind the person's back: it only changes when a cell is edited in the
   grid. A table that is not a plain table of the contract (an instrument export with metadata lines,
   a vendor layout that the tool's own parser understands) is shown read-only in the grid and used
   exactly as pasted, so the existing parsers keep seeing the text they always saw.

   Share links: an instance registers itself in XK.grid.live, so the existing Share button packs its
   text and restores it through load(), exactly as it does for a plain XK.grid. The pure functions
   (normalize, parse, serialize, layout, validate, template) need no DOM and are tested in Node. */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  // A matrix this long is pasted rather than typed, and an editable node per cell would get slow.
  const AUTO_TEXT_ROWS = 40;
  const NUM = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i;
  const norm = (s) => String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9]/g, "");

  // ---------- pure helpers ----------

  /** Complete a caller's options into a schema: every column gets a key, a type and a label. */
  function normalize(opts) {
    opts = opts || {};
    const columns = (opts.columns || []).map((c, i) => {
      const label = c.label != null ? String(c.label) : String(c.key || "Column " + (i + 1));
      const type = c.type === "number" || c.type === "ratio" ? c.type : "text";
      return {
        key: c.key != null ? String(c.key) : norm(label), label, type,
        placeholder: c.placeholder || "", required: !!c.required,
        aliases: (c.aliases || []).map(norm), allow: c.allow instanceof RegExp ? c.allow : null,
        example: Array.isArray(c.example) ? c.example.map(String) : null,
      };
    });
    const dyn = !!opts.allowDynamicColumns;
    const positional = dyn || !!opts.positional;
    const label = opts.dynamicLabel || "Sample";
    return {
      columns, dynamic: dyn, positional, ensureHeader: !!opts.ensureHeader, dynamicLabel: label,
      dynamicName: typeof opts.dynamicName === "function" ? opts.dynamicName : (i) => label + "_" + i,
      dynamicType: opts.dynamicType === "text" ? "text" : "number",
      dynamicAllow: opts.dynamicAllow instanceof RegExp ? opts.dynamicAllow : null,
      minDynamic: opts.minDynamic != null ? opts.minDynamic : 2,
      dynamicExample: Array.isArray(opts.dynamicExample) ? opts.dynamicExample : null,
    };
  }

  /** The header a blank table starts with: the contract's labels plus the default sample columns. */
  function defaultHeader(schema) {
    const head = schema.columns.map((c) => c.label);
    if (schema.dynamic) for (let i = 1; i <= schema.minDynamic; i++) head.push(schema.dynamicName(i));
    return head;
  }

  /** Text or CSV/TSV to a matrix. Tabs win over commas; "quoted, fields" are honoured (XK.grid.parse). */
  function parse(text) { return XK.grid.parse(text); }

  const cleanCell = (v) => String(v == null ? "" : v).replace(/[\t\r\n]+/g, " ").trim();
  const isBlankRow = (r) => r.every((c) => cleanCell(c) === "");

  // ---------- dirty-data cleaning (pure) ----------

  const plural = (n, one, many) => n + " " + (n === 1 ? one : many);

  /** A finite number, or null for "NA", "NaN", "null", "-", blanks and any other text. */
  function numOrNull(v) {
    const s = String(v == null ? "" : v).trim();
    if (!NUM.test(s)) return null;
    const n = Number(s);
    return isFinite(n) ? n : null;
  }

  /**
   * Keep one entry per key. The entry with the higher score wins (the first one on a tie or when no
   * score is given); it holds the position of the first occurrence. Returns {items, removed}.
   */
  function dedupe(items, keyFn, scoreFn) {
    const at = new Map(), out = [];
    let removed = 0;
    for (const it of items) {
      const k = keyFn(it);
      if (!at.has(k)) { at.set(k, out.length); out.push(it); continue; }
      removed++;
      const i = at.get(k);
      if (scoreFn && scoreFn(it) > scoreFn(out[i])) out[i] = it;
    }
    return { items: out, removed };
  }

  /**
   * Make a pasted matrix (header row first, identifier in column 0) safe for log2 and PCA maths.
   * Skips unnamed rows, rows that are all zero or all NA, and, when missing is "row", rows with any
   * NA, NaN, null or blank value; with missing "cell" those cells are kept as they are for the tool
   * to ignore and only counted. Rows that share an identifier are reduced to the one with the highest
   * mean of its valid values. Nothing is changed in the text itself: the returned rows are a copy.
   * Returns {header, rows, report, summary}; summary is "" when nothing needed cleaning.
   */
  function cleanMatrix(matrix, opts) {
    const o = Object.assign({ missing: "row", noun: "gene", maxRows: Infinity }, opts || {});
    const header = (matrix[0] || []).map(cleanCell);
    const width = header.length;
    const report = { duplicates: 0, allZero: 0, missingRows: 0, missingCells: 0, unnamed: 0 };
    const kept = [];
    for (const raw of matrix.slice(1)) {
      if (isBlankRow(raw)) continue;
      const name = cleanCell(raw[0]);
      const vals = [];
      for (let i = 1; i < width; i++) vals.push(numOrNull(raw[i]));
      if (!name) { report.unnamed++; continue; }
      const valid = vals.filter((v) => v != null);
      if (!valid.length || valid.every((v) => v === 0)) { report.allZero++; continue; }
      const bad = vals.length - valid.length;
      if (bad && o.missing === "row") { report.missingRows++; continue; }
      kept.push({ name, cells: [name].concat(vals.map((v, i) => (v == null ? cleanCell(raw[i + 1]) : String(v)))), bad,
        mean: valid.reduce((a, b) => a + b, 0) / valid.length });
    }
    const d = dedupe(kept, (r) => r.name, (r) => r.mean);
    report.duplicates = d.removed;
    d.items.forEach((r) => { report.missingCells += r.bad; });
    const rows = d.items.slice(0, o.maxRows).map((r) => r.cells);
    const parts = [];
    if (report.duplicates) parts.push(plural(report.duplicates, "duplicate " + o.noun + " row", "duplicate " + o.noun + " rows") + " deduplicated");
    if (report.allZero) parts.push(plural(report.allZero, "all-zero/NA row", "all-zero/NA rows") + " skipped");
    if (report.missingRows) parts.push(plural(report.missingRows, "row", "rows") + " with NA values skipped");
    if (report.unnamed) parts.push(plural(report.unnamed, "row", "rows") + " without an ID skipped");
    if (report.missingCells) parts.push(plural(report.missingCells, "NA cell", "NA cells") + " ignored");
    return { header, rows, report, summary: parts.length ? "Auto-cleaned: " + parts.join(", ") : "" };
  }

  /** The quiet line above a figure: hidden until set() gets a summary, so clean data adds no noise. */
  function cleanNote() {
    const el = XK.ui.h("p", { class: "clean-note", role: "status" });
    el.hidden = true;
    return { el, set(summary) { el.textContent = summary || ""; el.hidden = !summary; } };
  }

  /**
   * A matrix back to text, as TSV: a tab never appears in a term name, a comma often does, and
   * every tool's parser reads tabs. Blank rows are dropped; a table with nothing in it but the
   * untouched default header becomes "" so a tool still sees an empty box.
   */
  function serialize(schema, matrix) {
    const rows = (matrix || []).map((r) => r.map(cleanCell));
    if (!rows.length) return "";
    const body = rows.slice(1).filter((r) => !isBlankRow(r));
    const head = rows[0], def = defaultHeader(schema);
    if (!body.length && head.length === def.length && head.every((c, i) => c === def[i])) return "";
    if (!body.length && isBlankRow(head)) return "";
    return [head].concat(body).map((r) => r.join("\t")).join("\n");
  }

  /**
   * Which contract column each header cell is: [{col, dynamic}]. A header is matched by key, label
   * or alias, ignoring case, spaces and punctuation. With dynamic columns the leading contract
   * columns also fall back to their position (a "Gene" column is often called gene_id or Symbol),
   * and everything unmatched is a sample column.
   */
  function bind(schema, header) {
    const out = (header || []).map(() => ({ col: null, dynamic: false }));
    const used = new Set();
    schema.columns.forEach((col) => {
      // Names are tried in order (key, label, then aliases), so a table that carries both an
      // adjusted and a raw P value binds the column that is listed first in the contract.
      let i = -1;
      for (const n of [norm(col.key), norm(col.label)].concat(col.aliases)) {
        i = (header || []).findIndex((h, k) => !used.has(k) && norm(h) === n);
        if (i >= 0) break;
      }
      if (i >= 0) { out[i].col = col; used.add(i); }
    });
    if (schema.positional) {
      schema.columns.forEach((col, pos) => {
        if (out.some((b) => b.col === col) || pos >= out.length || used.has(pos)) return;
        out[pos].col = col; used.add(pos);
      });
      if (schema.dynamic) out.forEach((b) => { if (!b.col) b.dynamic = true; });
    }
    return out;
  }

  /**
   * Whether the matrix is a table of this contract: "empty", "ok", or "foreign" with the reason.
   * Foreign tables are left exactly as they are and shown read-only in the grid.
   */
  function layout(schema, matrix) {
    const rows = (matrix || []).filter((r) => !isBlankRow(r));
    if (!rows.length) return { status: "empty", binding: [] };
    const header = rows[0];
    const width = header.length;
    if (rows.some((r) => r.length > width && r.slice(width).some((c) => cleanCell(c) !== ""))) {
      return { status: "foreign", reason: "rows are longer than the header row (extra lines above the table, or a ragged export)", binding: [] };
    }
    const binding = bind(schema, header);
    if (!schema.positional) {
      const missing = schema.columns.filter((c) => c.required && !binding.some((b) => b.col === c));
      if (missing.length) return { status: "foreign", reason: "no " + missing.map((c) => c.label).join(" / ") + " column in the header", binding };
    }
    return { status: "ok", binding };
  }

  /** The message for one value in one column, or "". Empty is valid here; "required" is a row rule. */
  function checkValue(type, value, allow) {
    const v = cleanCell(value);
    if (v === "") return "";
    if (allow && allow.test(v)) return "";
    if (type === "number") return NUM.test(v) ? "" : "Not a number";
    if (type === "ratio") {
      const f = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(v);
      if (f) return parseFloat(f[2]) > 0 ? "" : "Denominator is zero";
      const pc = /^(\d+(?:\.\d+)?)\s*%$/.exec(v);
      if (pc) return "";
      return NUM.test(v) ? "" : "Use a fraction (58/412), a decimal (0.14) or a percentage";
    }
    return "";
  }

  /** The rules of one cell given its row and the header: "" when it is fine. */
  function cellMessage(schema, binding, row, c) {
    const b = binding[c];
    if (!b) return "";
    const value = cleanCell(row[c]);
    if (b.col) {
      if (value === "" && b.col.required && !isBlankRow(row)) return b.col.label + " is required";
      return checkValue(b.col.type, value, b.col.allow);
    }
    if (b.dynamic && schema.dynamicType === "number") return checkValue("number", value, schema.dynamicAllow);
    return "";
  }

  /** Every cell that breaks its column's type or a required column: {issues: [{row, col, header, message}], rows}. */
  function validate(schema, matrix) {
    const lay = layout(schema, matrix);
    const issues = [];
    if (lay.status !== "ok") return { issues, rows: 0, status: lay.status, reason: lay.reason };
    const rows = matrix.filter((r) => !isBlankRow(r));
    for (let r = 1; r < rows.length; r++) {
      for (let c = 0; c < rows[0].length; c++) {
        const message = cellMessage(schema, lay.binding, rows[r], c);
        if (message) issues.push({ row: r, col: c, header: cleanCell(rows[0][c]), message });
      }
    }
    return { issues, rows: rows.length - 1, status: "ok" };
  }

  const csvQuote = (s) => (/[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s);
  const fallbackExample = (col, i) => (col.type === "number" ? String([12.5, 14.1][i]) : col.type === "ratio" ? ["12/150", "0.08"][i] : col.label + " " + (i + 1));

  /** Template (.csv): the contract's header and two example rows. */
  function template(schema) {
    const rows = [defaultHeader(schema)];
    for (let i = 0; i < 2; i++) {
      const row = schema.columns.map((c) => (c.example && c.example[i] != null ? c.example[i] : fallbackExample(c, i)));
      if (schema.dynamic) {
        for (let k = 0; k < schema.minDynamic; k++) {
          const ex = schema.dynamicExample && schema.dynamicExample[i] && schema.dynamicExample[i][k];
          row.push(ex != null ? String(ex) : String(Math.round((10 + 3 * k + 2.5 * i) * 10) / 10));
        }
      }
      rows.push(row);
    }
    return rows.map((r) => r.map((c) => csvQuote(String(c))).join(",")).join("\n") + "\n";
  }

  /**
   * A table pasted without a header row (a bare list of numbers, a sample from an older share link)
   * gets the contract's header put on top, so the grid has column names and the tool sees the same
   * data. Only for schemas that opt in with ensureHeader: the first row counts as data when a cell
   * in a numeric column position is a number.
   */
  function withHeader(schema, text) {
    if (!schema.ensureHeader) return text;
    const m = parse(text).filter((r) => !isBlankRow(r));
    if (!m.length) return text;
    const first = m[0];
    const numericAt = (i) => (i < schema.columns.length ? schema.columns[i].type === "number" : schema.dynamicType === "number");
    if (!first.some((c, i) => numericAt(i) && numOrNull(c) != null)) return text;
    const def = defaultHeader(schema), width = Math.max(...m.map((r) => r.length));
    const head = [];
    for (let i = 0; i < width; i++) head.push(def[i] != null ? def[i] : schema.dynamic ? schema.dynamicName(i - schema.columns.length + 1) : "Column " + (i + 1));
    return [head].concat(m).map((r) => r.map(cleanCell).join("\t")).join("\n");
  }

  /** The matrix to show when there is no text: the header plus blank rows. */
  function emptyMatrix(schema, minRows) {
    const head = defaultHeader(schema);
    const m = [head];
    for (let i = 0; i < (minRows || 4); i++) m.push(head.map(() => ""));
    return m;
  }

  /** The virtual-keyboard hint for one column: numeric columns open the decimal keypad on phones and tablets. */
  function inputModeFor(schema, binding, c) {
    const b = binding && binding[c];
    if (!b) return "";
    if (b.col) return b.col.type === "number" || b.col.type === "ratio" ? "decimal" : "";
    return b.dynamic && schema.dynamicType === "number" ? "decimal" : "";
  }

  const dataRows = (matrix) => Math.max(0, (matrix || []).filter((r) => !isBlankRow(r)).length - 1);

  // ---------- the component ----------

  /**
   * opts: { name, label, columns, allowDynamicColumns, dynamicLabel, dynamicName, dynamicAllow,
   *         dynamicExample, minDynamic, addLabel, text, minRows, textRows, textPlaceholder, onChange, onImport }
   * Returns { el, value (text, get/set), load(text), setText(text), setMatrix(m), matrix(),
   *           view(), setView(v), validate(), template(), downloadTemplate(), grid }.
   */
  function create(opts) {
    const h = XK.ui.h;
    opts = opts || {};
    const schema = normalize(opts);
    const minRows = opts.minRows || 6;
    let text = withHeader(schema, String(opts.text || ""));
    let view = "grid", chosen = false;      // chosen: the person picked a view, so stop choosing for them

    const fire = () => { if (opts.onChange) opts.onChange(); };

    // ---- the grid view ----
    let binding = [];
    const grid = XK.grid.create({
      register: false, minRows, minCols: Math.max(1, defaultHeader(schema).length),
      fixedCols: !schema.dynamic,
      lock: (c) => !!(binding[c] && binding[c].col),
      validate: (r, c, value, row) => cellMessage(schema, binding, row, c),
      inputMode: (r, c) => inputModeFor(schema, binding, c),
      duplicate: true,
      onChange: () => {
        const m = grid.matrix();
        binding = bind(schema, m[0] || []);
        text = serialize(schema, m);
        grid.revalidate();
        status(); fire();
      },
    });

    // ---- the text view ----
    const ta = h("textarea", { class: "dt-text", rows: String(opts.textRows || 9), spellcheck: "false", "data-no-remember": "1",
      "aria-label": opts.label || "Data (CSV or TSV)",
      placeholder: opts.textPlaceholder || "Paste a table copied from Excel, R or a CSV file. The first line is the header: " + defaultHeader(schema).join(", ") });
    ta.value = text;
    let timer = null;
    ta.addEventListener("input", () => {
      text = ta.value;
      clearTimeout(timer); timer = setTimeout(status, 150);
      fire();
    });

    // ---- chrome ----
    const bGrid = h("button", { type: "button", class: "dt-tab", "aria-pressed": "true" }, "Visual grid");
    const bText = h("button", { type: "button", class: "dt-tab", "aria-pressed": "false" }, "Paste CSV/TSV");
    bGrid.addEventListener("click", () => { chosen = true; setView("grid"); });
    bText.addEventListener("click", () => { chosen = true; setView("text"); });
    const views = h("div", { class: "dt-views", role: "group", "aria-label": "Table view" }, bGrid, bText);
    const addRowBtn = h("button", { type: "button", class: "btn dt-small" }, "+ Add row");
    addRowBtn.addEventListener("click", () => grid.addRow());
    const addColBtn = h("button", { type: "button", class: "btn dt-small" }, "+ " + (opts.addLabel || "Add " + schema.dynamicLabel.toLowerCase()));
    addColBtn.addEventListener("click", () => {
      const n = (grid.matrix()[0] || []).length - schema.columns.length + 1;
      grid.addCol(schema.dynamicName(Math.max(1, n)));
    });
    addColBtn.hidden = !schema.dynamic;
    const pasteBtn = h("button", { type: "button", class: "btn dt-small", title: "Paste copied cells (from Excel, Sheets or a CSV) into the grid, starting at the selected cell" }, "Paste cells");
    pasteBtn.addEventListener("click", async () => {
      let clip = "";
      try { clip = await navigator.clipboard.readText(); } catch (e) { clip = ""; }
      if (!clip) { info.textContent = "The browser did not allow reading the clipboard. Click a cell and press Ctrl+V (Cmd+V on a Mac), or use the Paste CSV/TSV view."; return; }
      const n = grid.pasteAt(clip);
      info.textContent = n ? "Pasted " + n + " row" + (n === 1 ? "" : "s") + " of cells." : "This table is read-only; edit it in the Paste CSV/TSV view.";
    });
    const tplBtn = h("button", { type: "button", class: "btn dt-small", title: "Download a CSV with the header and two example rows" }, "Template (.csv)");
    tplBtn.addEventListener("click", () => downloadTemplate());
    const fileIn = h("input", { type: "file", accept: ".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain", style: "display:none", "data-no-remember": "1" });
    fileIn.addEventListener("change", () => { const f = fileIn.files && fileIn.files[0]; if (f) importFile(f); fileIn.value = ""; });
    const openBtn = h("button", { type: "button", class: "btn dt-small", title: "Open a .csv, .tsv or .txt file, or drop one here" }, "Open file");
    openBtn.addEventListener("click", () => fileIn.click());
    const bar = h("div", { class: "dt-bar" }, views, h("div", { class: "dt-actions" }, pasteBtn, addRowBtn, addColBtn, tplBtn, openBtn, fileIn));
    const info = h("p", { class: "dt-status", role: "status" });
    const wrap = h("div", { class: "dt-wrap" }, bar, grid.el, ta, info);

    // ---- sync ----
    function showGrid() {
      const m = parse(text);
      const lay = layout(schema, m);
      binding = lay.binding;
      if (lay.status === "empty") {
        const blank = emptyMatrix(schema, minRows);
        binding = bind(schema, blank[0]);
        grid.setLocked(""); grid.setMatrix(blank);
      }
      else if (lay.status === "foreign") {
        grid.setMatrix(m);
        grid.setLocked("This text is not a plain table in the Xook columns (" + lay.reason + "), so it is used exactly as pasted. Edit it in the Paste CSV/TSV view, or start from Template (.csv).");
      } else { grid.setLocked(""); grid.setMatrix(m); }
      grid.revalidate();
    }
    function setView(v) {
      view = v === "text" ? "text" : "grid";
      if (view === "grid") showGrid(); else ta.value = text;
      grid.el.hidden = view !== "grid"; ta.hidden = view !== "text";
      addRowBtn.hidden = view !== "grid"; pasteBtn.hidden = view !== "grid"; addColBtn.hidden = view !== "grid" || !schema.dynamic;
      bGrid.setAttribute("aria-pressed", String(view === "grid")); bText.setAttribute("aria-pressed", String(view === "text"));
      status();
    }
    /** A change that came from outside the table (a button, a file, a share link): pick the view if the person has not. */
    function external(t) {
      text = withHeader(schema, String(t == null ? "" : t));
      if (!chosen) view = dataRows(parse(text)) > AUTO_TEXT_ROWS ? "text" : "grid";
      setView(view);
    }
    function status() {
      const m = parse(text);
      const lay = layout(schema, m);
      const n = dataRows(m);
      let msg = "";
      if (!n && lay.status !== "foreign") msg = "No data yet. Type in the grid, paste, or start from Template (.csv).";
      else if (lay.status === "foreign") msg = "Free-form text, used as pasted.";
      else {
        const v = validate(schema, m);
        msg = n + " row" + (n === 1 ? "" : "s");
        if (v.issues.length) msg += " · " + v.issues.length + " cell" + (v.issues.length === 1 ? "" : "s") + " outlined (" + v.issues[0].message.toLowerCase() + (v.issues.length > 1 ? ", …" : "") + ")";
      }
      info.textContent = msg;
      info.classList.toggle("dt-bad", /outlined/.test(msg));
    }

    // ---- import by file and drop ----
    function importFile(file) {
      if (!/\.(csv|tsv|txt)$/i.test(file.name || "") && !/^text\//.test(file.type || "")) { info.textContent = "Only .csv, .tsv and .txt files can be opened here."; return; }
      const rd = new FileReader();
      rd.onload = () => { external(String(rd.result || "").replace(/^﻿/, "")); fire(); };
      rd.onerror = () => { info.textContent = "That file could not be read."; };
      rd.readAsText(file);
    }
    ["dragenter", "dragover"].forEach((ev) => wrap.addEventListener(ev, (e) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files")) { e.preventDefault(); wrap.classList.add("dt-drop"); }
    }));
    wrap.addEventListener("dragleave", (e) => { if (!wrap.contains(e.relatedTarget)) wrap.classList.remove("dt-drop"); });
    wrap.addEventListener("drop", (e) => {
      wrap.classList.remove("dt-drop");
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) { e.preventDefault(); importFile(f); }
    });

    function downloadTemplate() {
      XK.data.download((opts.name || "xook") + "-template.csv", template(schema), "text/csv;charset=utf-8");
    }

    const api = {
      el: wrap, grid, schema,
      matrix: () => parse(text),
      setMatrix(m) { external(serialize(schema, m.map((r) => r.map(String)))); },
      setText(t) { external(t); },
      /** Replace the text and tell the tool, as if the person had typed it (share links use this). */
      load(t) { external(t); fire(); },
      view: () => view,
      setView(v) { chosen = true; setView(v); },
      validate: () => validate(schema, parse(text)),
      template: () => template(schema),
      downloadTemplate,
      importFile,
    };
    Object.defineProperty(api, "value", { get: () => text, set(v) { external(v); } });

    if (XK.grid.live) XK.grid.live.push(api);
    external(text);
    return api;
  }

  XK.dataTable = { create, normalize, parse, serialize, bind, layout, validate, checkValue, template, emptyMatrix, defaultHeader, inputModeFor, withHeader, AUTO_TEXT_ROWS,
    cleanMatrix, dedupe, numOrNull, cleanNote };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.dataTable;
})(typeof globalThis !== "undefined" ? globalThis : this);
