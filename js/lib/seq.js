/*
 * Xook - sequence input helpers shared by the sequence tools.
 *
 * XK.seq.describe(raw, opts) reads a pasted sequence the way XK.seqClean does and also says what had
 * to be stripped (FASTA header, numbering, whitespace), so a tool can show one compact status line
 * under its input. XK.seq.blastUrl builds the NCBI BLAST query link; XK.seq.gprofilerUrl is the g:GOSt
 * page. statusEl(opts) adds the one header row (label, live count, Clear / Paste / Import file); only {track: true} also mounts the annotated Sequence Track (js/lib/sequence-track.js). Nothing here is loaded before ui.js has run: XK.seqClean and XK.ui are reached at call time only.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const BLAST = "https://blast.ncbi.nlm.nih.gov/Blast.cgi";
  const GPROFILER = "https://biit.cs.ut.ee/gprofiler/gost";
  // A GET URL much longer than this is refused by servers and proxies; a longer query is cut.
  const MAX_BLAST_QUERY = 4000;

  /** "a", "a & b", "a, b & c" */
  function joinList(items) {
    if (items.length < 2) return items.join("");
    return items.slice(0, -1).join(", ") + " & " + items[items.length - 1];
  }

  /**
   * opts.alphabet: allowed letters (default DNA with IUPAC codes); opts.protein: true for amino acids.
   * Returns {seq, length, gc, stripped: [..], kind, line}. `line` is "" for an empty input.
   */
  function describe(raw, opts) {
    opts = opts || {};
    const text = String(raw == null ? "" : raw);
    const protein = !!opts.protein;
    const clean = XK.seqClean(text, protein
      ? { alphabet: opts.alphabet || "ACDEFGHIKLMNPQRSTVWY*", reportAmbiguous: false }
      : { alphabet: opts.alphabet || "ACGTURYSWKMBDHVN" });
    const seq = clean.seq;
    const noHeader = text.replace(/^[>;].*$/gm, "");
    const stripped = [];
    if (clean.headers) stripped.push(clean.headers === 1 ? "FASTA header" : clean.headers + " FASTA headers");
    if (/\d/.test(noHeader)) stripped.push("numbering");
    if (/\s/.test(noHeader.replace(/\d+/g, "").trim())) stripped.push("whitespace");
    const dropped = clean.invalid.reduce((n, c) => n + (noHeader.toUpperCase().split(c).length - 1), 0);
    if (dropped) stripped.push(dropped + " other character" + (dropped === 1 ? "" : "s"));
    if (!seq.length && !stripped.length) return { seq: "", length: 0, gc: null, stripped, kind: protein ? "protein" : "DNA", line: "" };
    const kind = protein ? "protein" : /U/.test(seq) && !/T/.test(seq) ? "RNA" : "DNA";
    let line;
    let gc = null;
    if (!seq.length) line = "No usable " + (protein ? "residues" : "bases") + " found";
    else if (protein) line = "Clean protein: " + seq.length + " aa" + (stripped.length ? " (" + joinList(stripped) + " stripped)" : "");
    else {
      gc = (seq.match(/[GC]/g) || []).length / seq.length * 100;
      const size = seq.length + (kind === "RNA" ? " nt" : " bp");
      // When the input had to be cleaned, lead with what was removed: "FASTA header stripped · 420 bp".
      line = stripped.length ? joinList(stripped) + " stripped · " + size + " · GC " + gc.toFixed(1) + "%"
        : "Clean " + kind + ": " + size + " · GC " + gc.toFixed(1) + "%";
    }
    if (stripped.length && !seq.length) line += " (" + joinList(stripped) + " stripped)";
    // Characters that are neither bases nor routine clutter: reported by example so a typo is easy to find.
    let notice = "";
    if (dropped && seq.length) {
      const eg = clean.invalid.slice(0, 3).join(", ");
      notice = "Ignored " + dropped + " invalid character" + (dropped === 1 ? "" : "s") + " (e.g., " + eg + ") \u00b7 "
        + (protein ? "Clean protein: " + seq.length + " aa" : "Clean " + kind + ": " + seq.length + (kind === "RNA" ? " nt" : " bp"));
    }
    return { seq, length: seq.length, gc, stripped, kind, line, notice, invalid: clean.invalid };
  }

  /**
   * Cleaned-to-raw index map. Applies exactly the rules of XK.seqClean (FASTA header lines, digits, whitespace
   * and hyphens dropped, letters upper-cased, characters outside the alphabet dropped) and returns
   * {seq, rawIndexMap, toClean, toRaw}. rawIndexMap[i] is the UTF-16 offset in `raw` of cleaned base i (0-based).
   * toClean(a, b) maps a raw [a, b) selection to the cleaned half-open span {s, e} (null when it holds no base);
   * toRaw(s, e) maps a cleaned span back to the raw {start, end} offsets (end is exclusive).
   */
  function rawIndexMap(raw, opts) {
    opts = opts || {};
    const text = String(raw == null ? "" : raw);
    const alphabet = (opts.alphabet || "ACGTURYSWKMBDHVN").toUpperCase();
    const map = [], out = [];
    let lineStart = true, header = false;
    for (let i = 0; i < text.length;) {
      const ch = String.fromCodePoint(text.codePointAt(i));
      const at = i;
      i += ch.length;
      if (ch === "\n" || ch === "\r" || ch === "\u2028" || ch === "\u2029") { header = false; lineStart = true; continue; }
      if (lineStart) { lineStart = false; if (ch === ">" || ch === ";") header = true; }
      if (header || /[0-9\s-]/.test(ch)) continue;
      for (const u of ch.toUpperCase()) if (alphabet.includes(u)) { out.push(u); map.push(at); }
    }
    // First cleaned index whose raw offset is >= pos.
    const lower = (pos) => { let lo = 0, hi = map.length; while (lo < hi) { const m = (lo + hi) >> 1; if (map[m] < pos) lo = m + 1; else hi = m; } return lo; };
    const toClean = (a, b) => { const s = lower(a), e = lower(b); return e > s ? { s, e } : null; };
    const toRaw = (s, e) => (s >= 0 && e > s && e <= map.length ? { start: map[s], end: map[e - 1] + 1 } : null);
    return { seq: out.join(""), rawIndexMap: map, toClean, toRaw };
  }

  /** The one-line grey status element a tool places under its sequence input. */
  function statusEl(opts) {
    const el = XK.ui.h("div", { class: "seq-status", role: "status", "aria-live": "polite" });
    el._trackOpts = opts || {};
    el.hidden = true;
    // The file button needs the status line to be in the page first.
    let tries = 0;
    const later = () => { attach(el); if (!el._seqTools && ++tries < 10) setTimeout(later, 150); };
    setTimeout(later, 0);
    return el;
  }
  // The textarea a status line belongs to: the nearest one before it among its siblings.
  function inputOf(el) {
    for (let p = el.previousElementSibling; p; p = p.previousElementSibling) {
      const ta = p.matches("textarea") ? p : p.querySelector("textarea");
      if (ta) return ta;
    }
    return el.parentNode && el.parentNode.querySelector ? el.parentNode.querySelector("textarea") : null;
  }
  const IMPORT_ACCEPT = ".fasta,.fa,.fna,.txt,.seq,.gb,text/plain";
  function setText(ta, text) {
    ta.value = text;
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    ta.dispatchEvent(new Event("change", { bubbles: true }));
  }
  /** Add the file button and drag-and-drop to the textarea behind a status line, once. */
  function attach(el) {
    if (el._seqTools || !el.isConnected) return;
    const ta = inputOf(el);
    if (!ta || ta.dataset.seqTools) return;
    ta.dataset.seqTools = "1"; el._seqTools = true; el._seqInput = ta;
    const h = XK.ui.h;
    const file = h("input", { type: "file", accept: IMPORT_ACCEPT, hidden: "", "data-no-remember": "", "aria-label": "Import sequence file" });
    const btn = h("button", { type: "button", class: "btn seq-import", title: "Read a sequence from a file (.fasta, .fa, .txt, .seq); FASTA header lines are dropped" }, "Import file");
    const read = (f) => { if (f) f.text().then((t) => setText(ta, t)); };
    btn.addEventListener("click", () => file.click());
    file.addEventListener("change", () => { read(file.files[0]); file.value = ""; });
    ["dragenter", "dragover"].forEach((ev) => ta.addEventListener(ev, (e) => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files")) { e.preventDefault(); ta.classList.add("is-drop"); } }));
    ["dragleave", "drop"].forEach((ev) => ta.addEventListener(ev, () => ta.classList.remove("is-drop")));
    ta.addEventListener("drop", (e) => { const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) { e.preventDefault(); read(f); } });
    // Header row: the field label on the left, the import button flush right over the textarea's right edge.
    const par = ta.parentNode;
    let label = ta.id ? par.querySelector('label[for="' + ta.id + '"]') : null;
    if (!label || label.parentNode !== par) label = Array.from(par.children).find((c) => c.tagName === "LABEL" && c.compareDocumentPosition(ta) & 4) || null;
    const head = h("div", { class: "seq-head no-print" });
    par.insertBefore(head, label || ta);
    const count = h("span", { class: "seq-count", "aria-live": "polite" });
    el._seqCount = count;
    const left = h("div", { class: "seq-head-l" }, label ? [label, count] : [count]);
    const clearB = h("button", { type: "button", class: "btn seq-act", title: "Empty the box" }, "Clear");
    clearB.addEventListener("click", () => { setText(ta, ""); ta.focus(); });
    const pasteB = h("button", { type: "button", class: "btn seq-act", title: "Replace the box with the clipboard text" }, "Paste");
    pasteB.addEventListener("click", () => {
      const rd = navigator.clipboard && navigator.clipboard.readText ? navigator.clipboard.readText() : Promise.reject();
      rd.then((t) => { setText(ta, t); }).catch(() => { ta.focus(); });
    });
    // Track tools: once a sequence is parsed the box folds to about three lines; the toggle is quiet and optional.
    const foldB = h("button", { type: "button", class: "btn seq-act seq-fold", "aria-expanded": "false", hidden: "", title: "Show the whole input box or fold it to three lines" }, "Expand");
    foldB.addEventListener("click", () => { el._expanded = !el._expanded; fold(el); });
    el._seqFold = foldB;
    const right = h("div", { class: "seq-head-r" }, foldB, clearB, pasteB, btn, file);
    head.appendChild(left); head.appendChild(right);
    // The annotated track is a flagship-only widget: only a tool that passes {track: true} (the sgRNA finder) gets it.
    const t = el._trackOpts;
    if (t.track === true && XK.seqTrack) XK.seqTrack.mount(ta, Object.assign({ after: el, protein: !!t.protein }, t));
    fold(el);
  }
  // Compact mode only applies when a valid sequence is parsed and the track below shows it.
  function fold(el) {
    const ta = el._seqInput, b = el._seqFold;
    if (!ta || !b) return;
    const on = !!(el._hasSeq && ta._sqTrack);
    const compact = on && !el._expanded;
    ta.classList.toggle("seq-compact", compact);
    if (compact) ta.style.height = "";
    else if (ta._sqTrack) ta.value = ta.value;
    b.hidden = !on;
    b.textContent = compact ? "Expand" : "Collapse";
    b.setAttribute("aria-expanded", String(!compact));
  }
  /** Fill a statusEl() from the raw input text. */
  function update(el, raw, opts) {
    const d = describe(raw, opts);
    attach(el);
    if (el._seqCount) el._seqCount.textContent = d.length ? d.length + (d.kind === "protein" ? " aa" : d.kind === "RNA" ? " nt" : " bp") + (d.gc != null ? " \u00b7 GC " + d.gc.toFixed(1) + "%" : "") : "";
    // The count lives in the header row; the status line only speaks when the text had to be cleaned.
    el.textContent = d.notice || (d.stripped.length ? d.line : "");
    el.classList.toggle("is-warn", !!d.notice);
    const ta = el._seqInput;
    el._hasSeq = !!d.seq;
    fold(el);
    if (ta && ta._sqTrack) ta._sqTrack.refresh();
    if (ta && d.stripped.length && d.seq) {
      const clean = XK.ui.h("button", { type: "button", class: "seq-clean", title: "Replace the text with the cleaned sequence" }, "Clean text");
      clean.addEventListener("click", () => setText(ta, d.seq));
      el.appendChild(document.createTextNode(" "));
      el.appendChild(clean);
    }
    el.hidden = !(d.notice || d.stripped.length);
    return d;
  }

  // FASTA headers, numbering and spaces are dropped; U is sent as T, since BLAST searches DNA databases.
  const letters = (s) => XK.seqClean(s).seq.replace(/U/g, "T");
  /**
   * NCBI BLAST URL for a nucleotide query; "" when there is nothing to search. `query` is one sequence
   * (a string; headers, numbers and spaces are dropped) or several as [{name, seq}], sent as multi-FASTA.
   */
  function blastUrl(query, opts) {
    opts = opts || {};
    let q;
    if (Array.isArray(query)) {
      const recs = query.map((r, i) => ({ name: String((r && r.name) || "query" + (i + 1)).replace(/[\s>]+/g, "_"), seq: letters(r && r.seq) })).filter((r) => r.seq);
      q = recs.map((r) => ">" + r.name + "\n" + r.seq).join("\n");
    } else q = letters(query);
    if (!q) return "";
    q = q.slice(0, MAX_BLAST_QUERY);
    return BLAST + "?PAGE_TYPE=BlastSearch&PROGRAM=" + (opts.program || "blastn") + "&QUERY=" + encodeURIComponent(q) + "&LINK_LOC=blasthome";
  }

  const BLAST_TIP = "Opens NCBI BLAST with the sequence filled in; nothing is searched until you press BLAST there. "
    + "For a short primer choose “somewhat similar sequences (blastn)”.";
  /** Link descriptor for XK.ui.showResult's r.links, or null. */
  function blastLink(query, label) {
    const href = blastUrl(query);
    return href ? { label: label || "Check on NCBI BLAST ↗", href, title: BLAST_TIP } : null;
  }
  /** The same link as an element, for tools that build their own result area; null when there is nothing to search. */
  function blastButton(query, label) {
    const l = blastLink(query, label);
    if (!l) return null;
    const a = XK.ui.h("a", { class: "btn btn-ext", href: l.href, target: "_blank", rel: "noopener noreferrer", title: l.title }, l.label);
    return XK.ui.h("div", { class: "result-links" }, a);
  }

  /**
   * Oligo diagnostics panel: a table of hairpin and self-dimer energies per oligo, the cross-dimer energies,
   * a one-line scope note and a bulk order CSV download. `list` is [{name, seq}]; `file` is the CSV file name.
   */
  function diagPanel(list, file, crossFilter) {
    const h = XK.ui.h, N = XK.nucleic;
    const diag = N.oligoDiagnostics(list);
    const kc = (v) => (Math.abs(v) < 0.05 ? 0 : v).toFixed(1);
    const risk = (r) => h("span", { class: "pd-risk pd-" + r }, r);
    const rows = diag.oligos.map((o) => h("tr", null, h("td", null, o.name), h("td", null, h("code", { class: "pd-seq" }, o.seq)), h("td", null, String(o.length)),
      h("td", null, o.gc.toFixed(0) + "%"), h("td", null, o.tm === null ? "" : o.tm.toFixed(1) + " \u00b0C"),
      h("td", null, kc(o.hairpinDG)), h("td", null, kc(o.selfDimerDG) + (o.selfDimer3p && o.selfDimerDG < -4 ? " (3\u2032 end)" : "")), h("td", null, risk(o.risk))));
    const crossRows = diag.cross.filter((c) => !crossFilter || crossFilter(c.a, c.b)).map((c) => h("tr", null, h("td", null, c.a + " \u00d7 " + c.b), h("td", null, kc(c.dg) + (c.threePrime && c.dg < -4 ? " (3\u2032 end)" : "")), h("td", null, risk(c.risk))));
    const btn = h("button", { type: "button", class: "btn" }, "Download oligo order CSV");
    btn.addEventListener("click", () => {
      const url = URL.createObjectURL(new Blob([N.orderCsv(diag)], { type: "text/csv" }));
      const a = h("a", { href: url, download: file || "oligo-order.csv" });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    return h("div", { class: "oligo-diag" },
      h("h4", null, "Secondary structure and dimers (\u0394G at 37 \u00b0C, kcal/mol)"),
      h("div", { class: "table-wrap" }, h("table", null,
        h("thead", null, h("tr", null, ["Oligo", "Sequence 5\u2032\u21923\u2032", "nt", "GC", "Tm", "Hairpin \u0394G", "Self-dimer \u0394G", "Risk"].map((c) => h("th", null, c)))),
        h("tbody", null, rows))),
      crossRows.length ? h("div", { class: "table-wrap" }, h("table", null,
        h("thead", null, h("tr", null, ["Pair", "Cross-dimer \u0394G", "Risk"].map((c) => h("th", null, c)))), h("tbody", null, crossRows))) : null,
      h("p", { class: "fig-hint" }, "Scope: SantaLucia (1998) nearest-neighbour stacks on perfectly matched stems only, with no mismatches, no Mg\u00b2\u207a correction and a simple loop term. "
        + "Use the energies to rank oligos against each other; more negative than about \u22126 kcal/mol deserves a second look, and a dimer that ends at a 3\u2032 end can be extended."),
      h("div", { class: "fig-actions" }, btn));
  }

  XK.seq = { describe, rawIndexMap, statusEl, update, blastUrl, blastLink, blastButton, diagPanel, gprofilerUrl: GPROFILER, MAX_BLAST_QUERY };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.seq;
})(typeof globalThis !== "undefined" ? globalThis : this);
