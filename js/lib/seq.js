/*
 * Xook - sequence input helpers shared by the sequence tools.
 *
 * XK.seq.describe(raw, opts) reads a pasted sequence the way XK.seqClean does and also says what had
 * to be stripped (FASTA header, numbering, whitespace), so a tool can show one compact status line
 * under its input. XK.seq.blastUrl builds the NCBI BLAST query link; XK.seq.gprofilerUrl is the g:GOSt
 * page. Nothing here is loaded before ui.js has run: XK.seqClean and XK.ui are reached at call time only.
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
    else if (protein) line = "Clean protein: " + seq.length + " aa";
    else {
      gc = (seq.match(/[GC]/g) || []).length / seq.length * 100;
      line = "Clean " + kind + ": " + seq.length + (kind === "RNA" ? " nt" : " bp") + " · GC " + gc.toFixed(1) + "%";
    }
    if (stripped.length) line += " (" + joinList(stripped) + " stripped)";
    return { seq, length: seq.length, gc, stripped, kind, line };
  }

  /** The one-line grey status element a tool places under its sequence input. */
  function statusEl() {
    const el = XK.ui.h("div", { class: "seq-status", role: "status", "aria-live": "polite" });
    el.hidden = true;
    return el;
  }
  /** Fill a statusEl() from the raw input text. */
  function update(el, raw, opts) {
    const d = describe(raw, opts);
    el.textContent = d.line;
    el.hidden = !d.line;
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

  XK.seq = { describe, statusEl, update, blastUrl, blastLink, blastButton, gprofilerUrl: GPROFILER, MAX_BLAST_QUERY };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.seq;
})(typeof globalThis !== "undefined" ? globalThis : this);
