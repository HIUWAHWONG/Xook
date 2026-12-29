/*
 * Xook - cell grid components for cell culture tools.
 *
 *  1. XK.cellGrid.hemocytometer(opts): a tap-to-count board of 4 (2 x 2 corner squares) or 9 (3 x 3) large
 *     squares. Each square takes a typed count or taps of + / -. The board reports the mean per square, the
 *     cells per mL (mean x dilution x 10^4) and the square-to-square CV, and shows a restrained amber note
 *     when the CV is above 15%.
 *  2. XK.cellGrid.plateLayout(opts): a preview of a 6-, 12-, 24-, 48- or 96-well plate with the wells that
 *     will be seeded shaded, unused wells (edge wells first) left empty, and the cells and volume per well.
 *
 * Pure helpers (summarize, plateGeometry, fillOrder, compact) are exposed for tests. No third-party code.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const CV_WARN = 15;
  const PLATES = { 6: { rows: 2, cols: 3 }, 12: { rows: 3, cols: 4 }, 24: { rows: 4, cols: 6 }, 48: { rows: 6, cols: 8 }, 96: { rows: 8, cols: 12 } };
  const ROW_LETTERS = "ABCDEFGH";

  const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const fmt = (v, d) => (typeof v === "number" && isFinite(v) ? String(+v.toPrecision(d || 4)) : "\u2013");

  /** Mean, sample SD, CV% and cells/mL from the squares that hold a count (empty squares are ignored). */
  function summarize(counts, dilution) {
    const xs = (counts || []).filter((v) => typeof v === "number" && isFinite(v) && v >= 0);
    const n = xs.length;
    if (!n) return { n: 0, sum: 0, mean: null, sd: null, cv: null, perMl: null, warn: false };
    const sum = xs.reduce((a, b) => a + b, 0), mean = sum / n;
    const sd = n > 1 ? Math.sqrt(xs.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (n - 1)) : null;
    const cv = sd !== null && mean > 0 ? 100 * sd / mean : null;
    const d = typeof dilution === "number" && dilution > 0 ? dilution : 1;
    return { n, sum, mean, sd, cv, perMl: mean * d * 1e4, warn: cv !== null && cv > CV_WARN };
  }
  /** Rows and columns of a plate format, or null for an unknown format. */
  const plateGeometry = (wells) => PLATES[wells] || null;
  const isEdge = (r, c, g) => r === 0 || c === 0 || r === g.rows - 1 || c === g.cols - 1;
  /** Well indices (row-major) in seeding order: interior wells first when avoidEdges is on, then the edge wells. */
  function fillOrder(wells, avoidEdges) {
    const g = PLATES[wells]; if (!g) return [];
    const all = [];
    for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) all.push({ r, c, i: r * g.cols + c });
    if (!avoidEdges) return all.map((w) => w.i);
    return all.filter((w) => !isEdge(w.r, w.c, g)).concat(all.filter((w) => isEdge(w.r, w.c, g))).map((w) => w.i);
  }
  /** 50000 -> "50k", 1200000 -> "1.2M". */
  function compact(v) {
    if (!(typeof v === "number" && isFinite(v))) return "";
    const a = Math.abs(v);
    if (a >= 1e6) return +(v / 1e6).toPrecision(3) + "M";
    if (a >= 1e3) return +(v / 1e3).toPrecision(3) + "k";
    return String(+v.toPrecision(3));
  }

  // ------------------------------------------------------------------ hemocytometer board
  function hemocytometer(opts) {
    opts = opts || {};
    let size = opts.size === 9 ? 9 : 4, dilution = 1;
    let counts = [];
    const el = mk("div", "xk-cg");
    const head = mk("div", "xk-cg-head");
    const seg = mk("div", "xk-cg-seg"); seg.setAttribute("role", "group"); seg.setAttribute("aria-label", "Squares to count");
    const mkSeg = (n, label) => { const b = mk("button", "xk-cg-segbtn", label); b.type = "button"; b.addEventListener("click", () => { size = n; render(); emit(); }); return b; };
    const b4 = mkSeg(4, "2 \u00d7 2"), b9 = mkSeg(9, "3 \u00d7 3");
    seg.append(b4, b9);
    const reset = mk("button", "xk-cg-link", "Clear"); reset.type = "button";
    reset.addEventListener("click", () => { counts = []; render(); emit(); });
    head.append(seg, reset);
    const board = mk("div", "xk-cg-board");
    const out = mk("div", "xk-cg-out");
    const warn = mk("p", "xk-cg-warn"); warn.hidden = true;
    el.append(head, board, out, warn);

    function emit() { const s = summarize(counts.slice(0, size), dilution); paintSummary(s); if (opts.onChange) opts.onChange(Object.assign({ counts: counts.slice(0, size), size }, s)); }
    function setCount(i, v) { counts[i] = v; }
    function render() {
      b4.setAttribute("aria-pressed", String(size === 4)); b9.setAttribute("aria-pressed", String(size === 9));
      board.textContent = ""; board.className = "xk-cg-board xk-cg-" + (size === 9 ? "3" : "2");
      for (let i = 0; i < size; i++) {
        const sq = mk("div", "xk-cg-sq");
        const inp = mk("input", "xk-cg-in"); inp.type = "text"; inp.inputMode = "numeric"; inp.autocomplete = "off"; inp.setAttribute("data-no-remember", "1");
        inp.setAttribute("aria-label", "Cells in square " + (i + 1)); inp.placeholder = "0";
        inp.value = typeof counts[i] === "number" ? String(counts[i]) : "";
        const sync = () => { const n = parseInt(inp.value.replace(/[^\d]/g, ""), 10); setCount(i, isFinite(n) ? n : undefined); };
        inp.addEventListener("input", () => { sync(); emit(); });
        inp.addEventListener("focus", () => inp.select());
        const step = (d) => { const cur = typeof counts[i] === "number" ? counts[i] : 0; const n = Math.max(0, cur + d); setCount(i, n); inp.value = String(n); emit(); };
        const minus = mk("button", "xk-cg-step", "\u2212"); minus.type = "button"; minus.setAttribute("aria-label", "Remove one cell from square " + (i + 1));
        const plus = mk("button", "xk-cg-step xk-cg-plus", "+"); plus.type = "button"; plus.setAttribute("aria-label", "Add one cell to square " + (i + 1));
        minus.addEventListener("click", () => step(-1)); plus.addEventListener("click", () => step(1));
        sq.append(mk("span", "xk-cg-tag", String(i + 1)), inp, mk("div", "xk-cg-btns", ""));
        sq.lastChild.append(minus, plus);
        board.appendChild(sq);
      }
    }
    function paintSummary(s) {
      out.textContent = "";
      const row = (k, v) => { out.append(mk("span", "xk-cg-k", k), mk("span", "xk-cg-v", v)); };
      row("Squares counted", String(s.n));
      row("Mean per square", s.mean === null ? "\u2013" : fmt(s.mean, 4));
      row("Cells/mL", s.perMl === null ? "\u2013" : fmt(s.perMl, 4));
      row("Square-to-square CV", s.cv === null ? "\u2013" : s.cv.toFixed(1) + " %");
      warn.hidden = !s.warn;
      warn.textContent = s.warn ? "CV is above " + CV_WARN + "%: the squares disagree, so mix the suspension, reload the chamber or count more squares." : "";
    }
    render(); emit();
    return {
      el,
      /** Set the dilution factor used for cells/mL. */
      setDilution(d) { dilution = d; emit(); },
      get summary() { return summarize(counts.slice(0, size), dilution); },
      set(arr) { counts = (arr || []).slice(); size = arr && arr.length > 4 ? 9 : size; render(); emit(); },
    };
  }

  // ------------------------------------------------------------------ plate layout preview
  function plateLayout(opts) {
    opts = opts || {};
    const el = mk("div", "xk-cg xk-cg-plate");
    const grid = mk("div", "xk-pl-grid");
    const cap = mk("p", "xk-pl-cap");
    el.append(grid, cap);
    function set(s) {
      s = s || {};
      const g = PLATES[s.format]; grid.textContent = "";
      if (!g) { el.hidden = true; return; }
      el.hidden = false;
      const active = Math.max(0, Math.min(g.rows * g.cols, Math.floor(+s.wells || 0)));
      const order = fillOrder(s.format, s.avoidEdges !== false), on = new Set(order.slice(0, active));
      grid.style.setProperty("--xk-pl-cols", String(g.cols)); grid.style.setProperty("--xk-pl-rows", String(g.rows));
      grid.className = "xk-pl-grid xk-pl-" + s.format;
      const cells = compact(s.cellsPerWell), vol = typeof s.volumeUl === "number" && isFinite(s.volumeUl)
        ? (s.volumeUl >= 1000 ? +(s.volumeUl / 1000).toPrecision(3) + " mL" : +s.volumeUl.toPrecision(3) + " \u00b5L") : "";
      for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) {
        const i = r * g.cols + c, w = mk("span", "xk-pl-well" + (on.has(i) ? " is-on" : "") + (isEdge(r, c, g) ? " is-edge" : ""));
        const id = ROW_LETTERS[r] + (c + 1);
        w.title = id + (on.has(i) ? ": " + cells + " cells in " + vol : ": not seeded");
        if (on.has(i) && s.format <= 24 && cells) w.textContent = cells;
        grid.appendChild(w);
      }
      const over = (+s.wells || 0) > g.rows * g.cols;
      cap.textContent = over ? "The plan needs " + Math.floor(+s.wells) + " wells but a " + s.format + "-well plate has " + g.rows * g.cols + "; use more plates."
        : active + " of " + g.rows * g.cols + " wells seeded" + (cells ? " with " + cells + " cells" : "") + (vol ? " in " + vol : "") + " each"
          + (s.avoidEdges !== false && active < g.rows * g.cols && g.rows > 2 ? "; edge wells are filled last to limit evaporation effects." : ".");
    }
    return { el, set };
  }

  XK.cellGrid = { hemocytometer, plateLayout, summarize, plateGeometry, fillOrder, compact, CV_WARN, PLATES };
})(typeof window !== "undefined" ? window : globalThis);
