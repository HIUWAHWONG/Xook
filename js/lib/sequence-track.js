/*
 * Xook - Sequence Track: a synchronized, annotated viewer that sits under a plain sequence <textarea>.
 *
 * The textarea stays the only place the sequence is edited (native typing, paste, selection and undo are
 * untouched). XK.seqTrack.mount(textarea, opts) adds a read-only track below it: coordinate ruler, 5'/3'
 * (or N/C) anchors, muted base colours, Raw / 3-mer / 10-mer grouping, drag-to-annotate, and optional
 * domain-aware "auto-tags" chosen by opts.preset ("primer", "digest", "crispr", "coding").
 *
 * Everything is derived from the text of the textarea (cleaned the way XK.seqClean does) and is computed in
 * the browser. Custom annotations, the grouping and the auto-tags switch live in one hidden field next to
 * the track, so the Share link, saved presets and the Transfer Key carry them like any other input.
 *
 * A tool may instead supply its own tags (opts.tags(): [{s, e, label, cls, key, active, cuts, title}]) and turn
 * the manual annotate / auto-tag controls off (opts.annotate === false). A tag with a key is clickable: it
 * selects its span and calls opts.onPick(key). ctrl.select(s, e) does the same from outside (table -> track).
 *
 * Scope: auto-tags are plain string matching on the top strand (and the reverse complement for
 * non-palindromic sites and PAMs). They flag candidates to inspect; they do not check star activity,
 * methylation sensitivity, off-targets or reading-frame context beyond the first start codon.
 * The pure helpers (autoTags, layout, state) have no DOM access so tests can load them in a bare sandbox.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const MAX_SHOWN = 6000;      // residues drawn; a longer text is shown from its start with a note
  const MAX_CUSTOM = 40;       // custom annotations kept
  const MAX_LABEL = 40;
  const GUTTER = 36;           // room for the 5'-/-3' pills on each side of a row
  const PRESETS = ["primer", "digest", "crispr", "coding"];
  const COLORS = ["#0F766E", "#6366A8", "#B4536B", "#6B7F3A", "#475569", "#A16207"];

  // [name, site, top-strand cut offset from the site start, bottom-strand cut offset, type IIS flag]
  const ENZYMES = [
    ["EcoRI", "GAATTC", 1, 5], ["BamHI", "GGATCC", 1, 5], ["HindIII", "AAGCTT", 1, 5], ["XhoI", "CTCGAG", 1, 5],
    ["NheI", "GCTAGC", 1, 5], ["NotI", "GCGGCCGC", 2, 6], ["SalI", "GTCGAC", 1, 5], ["NcoI", "CCATGG", 1, 5],
    ["NdeI", "CATATG", 2, 4], ["XbaI", "TCTAGA", 1, 5], ["SpeI", "ACTAGT", 1, 5], ["PstI", "CTGCAG", 5, 1],
    ["KpnI", "GGTACC", 5, 1], ["EcoRV", "GATATC", 3, 3], ["SmaI", "CCCGGG", 3, 3],
    ["BsaI", "GGTCTC", 7, 11, true], ["BsmBI", "CGTCTC", 7, 11, true],
  ].map((r) => ({ name: r[0], site: r[1], top: r[2], bottom: r[3], iis: !!r[4] }));

  const COMP = { A: "T", T: "A", G: "C", C: "G", U: "A", R: "Y", Y: "R", S: "S", W: "W", K: "M", M: "K", B: "V", V: "B", D: "H", H: "D", N: "N" };
  const revcomp = (s) => { let o = ""; for (let i = s.length - 1; i >= 0; i--) o += COMP[s[i]] || "N"; return o; };
  const gcCount = (s) => (s.match(/[GC]/g) || []).length;

  /** Overhang description for a cut pair: "blunt", "5\u2032 overhang (4 nt)" or "3\u2032 overhang (4 nt)". */
  function overhang(top, bottom) {
    const d = bottom - top;
    return d === 0 ? "blunt" : (d > 0 ? "5\u2032" : "3\u2032") + " overhang (" + Math.abs(d) + " nt)";
  }

  /** Every occurrence of an enzyme site on either strand as {start, cuts:[{b, strand}], rev}. */
  function enzymeSites(seq, enz) {
    const out = [];
    const L = enz.site.length, n = seq.length;
    const scan = (pat, rev) => {
      let i = seq.indexOf(pat);
      while (i !== -1) {
        const t = rev ? i + L - enz.bottom : i + enz.top;
        const b = rev ? i + L - enz.top : i + enz.bottom;
        out.push({ start: i, rev, cuts: [{ b: t, strand: "top" }, { b, strand: "bottom" }].filter((c) => c.b >= 0 && c.b <= n), top: t, bottom: b });
        i = seq.indexOf(pat, i + 1);
      }
    };
    scan(enz.site, false);
    const rc = revcomp(enz.site);
    if (rc !== enz.site) scan(rc, true);
    return out;
  }

  function mkTag(s, e, label, cls, extra) {
    return Object.assign({ s, e, label, cls, auto: true }, extra || {});
  }

  /**
   * Automatic annotations for a preset. `seq` is the cleaned sequence (U already read as T for matching).
   * opts: {protein, enzymes: [names] | null, nuclease: "spcas9" | "cas12a", maxGuides}. Returns {tags, note}.
   */
  function autoTags(seq, preset, opts) {
    opts = opts || {};
    const tags = [];
    let note = "";
    const n = seq.length;
    if (!n || opts.protein && preset !== "coding") return { tags, note };
    const want = opts.enzymes && opts.enzymes.length ? new Set(opts.enzymes) : null;
    const enzymes = ENZYMES.filter((e) => !want || want.has(e.name));
    if (preset === "primer") {
      const zone = seq.slice(0, 30);
      for (const e of enzymes) {
        for (const h of enzymeSites(zone, e)) {
          const hi = h.start + e.site.length;
          if (hi <= zone.length) tags.push(mkTag(h.start, hi, e.name, "site", { title: e.name + " site " + e.site + " within the first 30 nt (" + overhang(e.top, e.bottom) + ")" }));
        }
      }
      if (n >= 8) {
        const end = seq.slice(-5), g = gcCount(end);
        tags.push(mkTag(n - 5, n, "3\u2032 End (" + g + "/5 GC)", "end", { dashed: true, title: "Last 5 nt at the 3\u2032 end: " + g + " of 5 are G or C (a 3\u2032 GC clamp is usually 1\u20133)" }));
      }
    } else if (preset === "digest") {
      for (const e of enzymes) {
        for (const h of enzymeSites(seq, e)) {
          const oh = overhang(Math.min(h.top, h.bottom), Math.max(h.top, h.bottom));
          tags.push(mkTag(h.start, h.start + e.site.length, e.name, "site", { cuts: h.cuts, title: e.name + " " + e.site + (h.rev ? " (reverse strand)" : "") + " \u00b7 " + oh }));
          if (tags.length >= 300) { note = "Auto-tags limited to the first 300 sites."; return { tags, note }; }
        }
      }
    } else if (preset === "crispr") {
      const cas12 = opts.nuclease === "cas12a";
      const spLen = cas12 ? 23 : 20, pamLen = cas12 ? 4 : 3;
      let hits = [];
      if (Array.isArray(opts.sites)) {
        // Sites handed in by the tool (its ranked table), so the track and the table list the same guides.
        const L = spLen + pamLen;
        opts.sites.forEach((x) => {
          const i = x.pos - 1, rev = x.strand === "-";
          if (i < 0 || i + L > n) return;
          if (!cas12) hits.push(rev ? { i, rev, pam: [i, i + 3], sp: [i + 3, i + 23], cut: i + 6 } : { i, rev, pam: [i + 20, i + 23], sp: [i, i + 20], cut: i + 17 });
          else hits.push(rev ? { i, rev, pam: [i + 23, i + 27], sp: [i, i + 23], cut: -1 } : { i, rev, pam: [i, i + 4], sp: [i + 4, i + 27], cut: -1 });
        });
      } else {
        for (let i = 0; i + pamLen <= n; i++) {
          const w = seq.slice(i, i + pamLen);
          if (!cas12) {
            if (w[1] === "G" && w[2] === "G" && i >= spLen) hits.push({ i, rev: false, pam: [i, i + 3], sp: [i - 20, i], cut: i - 3 });
            if (w[0] === "C" && w[1] === "C" && i + 3 + spLen <= n) hits.push({ i, rev: true, pam: [i, i + 3], sp: [i + 3, i + 23], cut: i + 6 });
          } else {
            if (w.slice(0, 3) === "TTT" && w[3] !== "T" && i + 4 + spLen <= n) hits.push({ i, rev: false, pam: [i, i + 4], sp: [i + 4, i + 27], cut: -1 });
            if (w[0] !== "A" && w.slice(1) === "AAA" && i >= spLen) hits.push({ i, rev: true, pam: [i, i + 4], sp: [i - 23, i], cut: -1 });
          }
        }
        hits.sort((a, b) => a.pam[0] - b.pam[0]);
      }
      const max = opts.maxGuides || 12;
      hits.slice(0, max).forEach((h) => {
        const sign = h.rev ? " (\u2212)" : "";
        // key = 1-based start of the site window on the top strand + strand, the same pair the guide table uses.
        const site = { sp: h.sp, pam: h.pam, rev: h.rev, pamFirst: cas12, key: (Math.min(h.sp[0], h.pam[0]) + 1) + ":" + (h.rev ? "-" : "+") };
        tags.push(mkTag(h.sp[0], h.sp[1], "Spacer " + spLen + " nt" + sign, "spacer", { key: site.key, site, title: "Protospacer, " + spLen + " nt next to the PAM" + (h.rev ? " on the reverse strand" : "") }));
        tags.push(mkTag(h.pam[0], h.pam[1], "PAM " + (cas12 ? "TTTV" : "NGG") + sign, "pam", Object.assign({ key: site.key, site }, h.cut >= 0 ? { cuts: [{ b: h.cut, strand: "top" }], title: "PAM; the double-strand break falls 3 nt from the PAM, inside the spacer" } : { title: "PAM" })));
      });
      if (hits.length > max) note = "Showing " + max + " of " + hits.length + " PAM sites; select a region to inspect others.";
    } else if (preset === "coding") {
      if (opts.protein) {
        if (seq[0] === "M") tags.push(mkTag(0, 1, "Start", "start"));
        const st = seq.indexOf("*");
        if (st >= 0) tags.push(mkTag(st, st + 1, "Stop", "stop"));
      } else {
        const a = seq.indexOf("ATG");
        if (a >= 0) {
          tags.push(mkTag(a, a + 3, "Start", "start", { title: "First ATG; the reading frame below is counted from here" }));
          for (let i = a + 3; i + 3 <= n; i += 3) {
            const c = seq.slice(i, i + 3);
            if (c === "TAA" || c === "TAG" || c === "TGA") { tags.push(mkTag(i, i + 3, "Stop", "stop", { title: "First in-frame stop codon (" + c + ")" })); break; }
          }
        }
      }
    }
    return { tags, note };
  }

  // ---- layout helpers (pure) ----
  /** Residues per row for a body `width` px wide, glyph width `cw`, and group size k (0 = raw). */
  function rowLength(width, cw, k) {
    if (!(cw > 0) || !(width > 0)) return k || 10;
    if (!k) { const n = Math.floor(width / cw); return n >= 10 ? Math.floor(n / 10) * 10 : Math.max(1, n); }
    const groups = Math.floor((width + cw) / ((k + 1) * cw));
    return Math.max(1, groups) * k;
  }
  /** Left edge in px of column `col` within a row (a one-glyph gap between groups). */
  function colX(col, cw, k) { return col * cw + (k ? Math.floor(col / k) * cw : 0); }

  // ---- state (hidden field) ----
  function defaultGroup(preset) { return preset === "coding" ? 3 : 10; }
  function blankState(preset) { return { g: defaultGroup(preset), auto: true, a: [] }; }
  /** Parse the hidden field defensively; anything unexpected falls back to defaults. */
  function parseState(text, preset) {
    const st = blankState(preset);
    let o = null;
    try { o = text ? JSON.parse(text) : null; } catch (e) { o = null; }
    if (!o || typeof o !== "object" || Array.isArray(o)) return st;
    if (o.g === 0 || o.g === 3 || o.g === 10) st.g = o.g;
    if (o.auto === 0 || o.auto === false) st.auto = false;
    if (Array.isArray(o.a)) {
      st.a = o.a.slice(0, MAX_CUSTOM).map((x) => ({
        s: Math.floor(Number(x && x.s)), e: Math.floor(Number(x && x.e)),
        l: String((x && x.l) == null ? "" : x.l).slice(0, MAX_LABEL), c: Math.abs(Math.floor(Number(x && x.c)) || 0) % COLORS.length,
      })).filter((x) => x.s >= 0 && x.e > x.s && isFinite(x.e));
    }
    return st;
  }
  /** Compact JSON; "" when nothing differs from the defaults, so untouched tools add nothing to a Share link. */
  function serializeState(st, preset) {
    const o = {};
    if (st.g !== defaultGroup(preset)) o.g = st.g;
    if (!st.auto) o.auto = 0;
    if (st.a.length) o.a = st.a.map((x) => ({ s: x.s, e: x.e, l: x.l, c: x.c }));
    return Object.keys(o).length ? JSON.stringify(o) : "";
  }

  /** "20 nt \u00b7 Tm 58.3 \u00b0C" for a segment; Tm only for 8\u201360 nt of plain ACGT DNA. */
  function segmentInfo(seq, opts) {
    const len = seq.length;
    let t = len + (opts && opts.protein ? " aa" : " nt");
    if (!(opts && opts.protein) && len >= 8 && len <= 60 && /^[ACGT]+$/.test(seq.replace(/U/g, "T")) && XK.nucleic && XK.nucleic.tmNearestNeighbor) {
      try { const tm = XK.nucleic.tmNearestNeighbor(seq.replace(/U/g, "T")).tm; if (isFinite(tm)) t += " \u00b7 Tm " + tm.toFixed(1) + " \u00b0C"; } catch (e) { /* no Tm */ }
    }
    return t;
  }

  /**
   * Give each segment a lane so neighbouring bars and pills never overlap. `items` carry x0 and x1 (px
   * extent of bar plus label); returns the lane count. Greedy, in order of x0.
   */
  function assignLanes(items) {
    const ends = [];
    items.sort((a, b) => a.x0 - b.x0 || b.x1 - a.x1);
    items.forEach((it) => {
      let l = 0;
      while (l < ends.length && ends[l] > it.x0 - 4) l++;
      ends[l] = it.x1; it.lane = l;
    });
    return ends.length;
  }

  // ---- DOM ----
  const labelOf = (ta) => {
    const aria = ta.getAttribute("aria-label");
    if (aria) return aria;
    const id = ta.id && ta.ownerDocument.querySelector('label[for="' + ta.id + '"]');
    if (id) return id.textContent.trim();
    const wrap = ta.closest && ta.closest("label");
    if (wrap) return wrap.textContent.trim().slice(0, 40);
    return "Sequence";
  };

  function mount(ta, opts) {
    if (!ta || ta._sqTrack) return ta && ta._sqTrack;
    opts = opts || {};
    const h = XK.ui.h;
    const preset = PRESETS.indexOf(opts.preset) >= 0 ? opts.preset : null;
    const ownTags = typeof opts.tags === "function";
    const manual = opts.annotate !== false;
    const protein = !!opts.protein;
    const cleanOpts = protein ? { alphabet: "ACDEFGHIKLMNPQRSTVWY*", reportAmbiguous: false } : { alphabet: opts.alphabet || "ACGTURYSWKMBDHVN" };
    let state = blankState(preset);
    let seq = "";
    let sel = null;           // {s, e} half-open, in cleaned-sequence coordinates
    let editing = -1;         // index into state.a being renamed
    let cw = 0, scheduled = false, writing = false, autoNote = "";
    let curTags = [], activeKey = null, dragging = false;

    let fieldName = labelOf(ta).replace(/\s*\(.*$/, "").trim() + " track";
    // Two boxes on one page (Gibson, cloning) must not share a Share-link key.
    const same = Array.from(document.querySelectorAll(".sq input[type=hidden]")).filter((x) => /^.* track( \d+)?$/.test(x.getAttribute("aria-label") || "") && x.getAttribute("aria-label").indexOf(fieldName) === 0).length;
    if (same) fieldName += " " + (same + 1);
    const store = h("input", { type: "hidden", "aria-label": fieldName, value: "" });
    const scroll = h("div", { class: "sq-scroll", role: "group", "aria-label": "Annotated sequence track" });
    const probe = h("span", { class: "sq-probe", "aria-hidden": "true" }, "AAAAAAAAAAAAAAAAAAAA");
    const info = h("span", { class: "sq-info", "aria-live": "polite" });
    // Hover / click readout bar above the track: coordinates, strand and the oriented guide + PAM.
    const HINT = "Hover or click a base" + (preset === "crispr" ? ", spacer or PAM" : "") + " to read its position.";
    const read = h("div", { class: "sq-read", role: "status" }, HINT);
    const annotateBtn = h("button", { type: "button", class: "sq-btn", disabled: "", title: "Drag across bases in the track, then add a labelled bar" }, "+ Annotate selection");
    const autoBtn = h("button", { type: "button", class: "sq-btn sq-toggle", "aria-pressed": "true", title: "Show or hide automatic tags" }, "Auto-tags");
    const seg = h("div", { class: "sq-seg", role: "group", "aria-label": "Grouping" });
    const segBtns = [[0, "Raw"], [3, "3-mer"], [10, "10-mer"]].map(([k, t]) => {
      const b = h("button", { type: "button", class: "sq-seg-btn", "aria-pressed": "false", "data-g": String(k) }, t);
      b.addEventListener("click", () => { state.g = k; commit(); render(); });
      seg.appendChild(b);
      return b;
    });
    if (!preset) autoBtn.hidden = true;
    // Both rows are equal-width grids so their edges line up with the textarea above and the import button below.
    const foot = h("div", { class: "sq-foot" }, h("div", { class: "sq-foot-l" }, annotateBtn, autoBtn), seg, info);
    const box = h("div", { class: "sq no-print", hidden: "" }, read, scroll, foot, store, probe);
    ta.parentNode.insertBefore(box, (opts.after && opts.after.parentNode === ta.parentNode ? opts.after.nextSibling : ta.nextSibling));

    function commit() {
      writing = true;
      store.value = serializeState(state, preset);
      store.dispatchEvent(new Event("change", { bubbles: true }));
      writing = false;
    }
    function loadFromStore() {
      if (writing) return;
      state = parseState(store.value, preset);
      render();
    }
    store.addEventListener("change", loadFromStore);
    store.addEventListener("input", loadFromStore);

    function readSeq() {
      const d = XK.seq && XK.seq.describe ? XK.seq.describe(ta.value, cleanOpts) : { seq: XK.seqClean(ta.value, cleanOpts).seq };
      return d.seq || "";
    }
    // One-way flow: the box feeds the track; the track never selects, scrolls or edits the box.
    function currentSelection() { return sel; }
    const RC = { A: "T", C: "G", G: "C", T: "A", N: "N" };
    const revComp = (x) => x.split("").reverse().map((c) => RC[c] || "N").join("");
    // Readout content for a spacer / PAM site: 1-based span, strand, and the guide + PAM written 5' to 3' on its own strand.
    function siteNodes(site) {
      const a = Math.min(site.sp[0], site.pam[0]), b = Math.max(site.sp[1], site.pam[1]);
      const o = (r) => { const x = seq.slice(r[0], r[1]); return site.rev ? revComp(x) : x; };
      const sp = h("span", { class: "sq-read-sp" }, o(site.sp)), pam = h("b", { class: "sq-read-pam" }, "[" + o(site.pam) + "]");
      return [h("b", null, (a + 1) + "\u2013" + b + " bp"), " \u00b7 strand " + (site.rev ? "\u2212" : "+") + " \u00b7 ", h("code", null, "5\u2032-", site.pamFirst ? [pam, " ", sp] : [sp, " ", pam], "-3\u2032")];
    }
    let pinned = null, hoverSet = [], baseEls = [];
    function setRead(nodes) {
      read.textContent = "";
      (nodes || pinned || [HINT]).forEach((n) => read.appendChild(typeof n === "string" ? document.createTextNode(n) : n));
    }
    function tagNodes(t) {
      return t.site ? siteNodes(t.site) : [h("b", null, (t.s + 1) + "\u2013" + t.e + (protein ? " aa" : " bp")), " \u00b7 " + (t.name || t.label)];
    }
    function setHoverRange(s0, e0) {
      hoverSet.forEach((el) => el.classList.remove("is-hov"));
      hoverSet = [];
      for (let i = s0; i < e0; i++) if (baseEls[i]) { baseEls[i].classList.add("is-hov"); hoverSet.push(baseEls[i]); }
    }
    // Delegated, rAF-throttled hover: one listener on the track, one text node update per frame.
    let hoverEv = null, hoverRaf = 0;
    function applyHover() {
      hoverRaf = 0;
      const e = hoverEv; hoverEv = null;
      if (!e) { setHoverRange(0, 0); setRead(null); return; }
      const link = e.closest(".is-link[data-t]");
      if (link) {
        const t = curTags[+link.dataset.t];
        if (t) { setHoverRange(t.s, t.e); setRead(tagNodes(t)); return; }
      }
      const b = e.closest(".sq-b");
      if (b) {
        const i = +b.dataset.i;
        setHoverRange(i, i + 1);
        const t = curTags.find((x) => x.site && i >= x.site.sp[0] && i < x.site.sp[1]) || curTags.find((x) => x.site && i >= x.site.pam[0] && i < x.site.pam[1]);
        setRead([h("b", null, (protein ? "Residue " : "Base ") + (i + 1)), " \u00b7 " + seq[i]].concat(t ? [" \u00b7 in "].concat(tagNodes(t)) : []));
        return;
      }
      setHoverRange(0, 0); setRead(null);
    }
    function queueHover(e) {
      hoverEv = e; if (!hoverRaf) hoverRaf = requestAnimationFrame(applyHover);
    }
    scroll.addEventListener("mouseover", (e) => { if (!dragging) queueHover(e.target); });
    scroll.addEventListener("mouseleave", () => queueHover(null));
    // The active (clicked or table-picked) site: both its Spacer and PAM bars and labels stay highlighted.
    function activeKeyNow() { return typeof opts.activeKey === "function" ? opts.activeKey() : activeKey; }
    function applyActive() {
      const k = activeKeyNow();
      scroll.querySelectorAll(".is-link[data-key]").forEach((el) => el.classList.toggle("is-active", k != null && el.dataset.key === String(k)));
    }
    function syncSelectionUi() {
      const c = currentSelection();
      annotateBtn.disabled = !c;
      info.textContent = c ? "Selected: " + (c.s + 1) + "\u2013" + c.e + (protein ? " aa" : " bp") + " \u00b7 " + segmentInfo(seq.slice(c.s, c.e), { protein }) : "";
      scroll.querySelectorAll(".sq-b").forEach((el) => {
        const i = +el.dataset.i;
        el.classList.toggle("is-sel", !!(c && i >= c.s && i < c.e));
      });
    }

    function allTags() {
      const tags = [];
      if (ownTags) { autoNote = ""; return opts.tags(seq).slice(); }
      if (preset && state.auto) {
        const r = autoTags(protein ? seq : seq.replace(/U/g, "T"), preset, Object.assign({ protein }, typeof opts.autoOptions === "function" ? opts.autoOptions() : opts.autoOptions));
        autoNote = r.note;
        r.tags.forEach((t) => tags.push(t));
      } else autoNote = "";
      state.a.forEach((x, idx) => {
        if (x.s >= seq.length) return;
        const e = Math.min(x.e, seq.length);
        const core = seq.slice(x.s, e);
        const base = x.l || "Segment";
        tags.push({ s: x.s, e, label: base + " \u00b7 " + segmentInfo(core, { protein }), cls: "custom", color: COLORS[x.c], custom: idx, name: base, title: base + ": " + (x.s + 1) + "\u2013" + e });
      });
      return tags;
    }

    function render() {
      scheduled = false;
      const raw = ta.value;
      seq = readSeq();
      box.hidden = !raw.length;
      scroll.hidden = !seq.length;
      seg.hidden = !seq.length;
      annotateBtn.hidden = !seq.length || !manual;
      autoBtn.hidden = !seq.length || !preset || !manual;
      autoBtn.setAttribute("aria-pressed", String(state.auto));
      segBtns.forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.g === state.g)));
      if (sel && sel.e > seq.length) sel = null;
      if (!seq.length) { scroll.textContent = ""; info.textContent = ""; return; }
      if (!cw) { cw = probe.getBoundingClientRect().width / 20; }
      const width = scroll.clientWidth || (box.parentNode ? box.parentNode.clientWidth : 0);
      if (!cw || !width) { requestAnimationFrame(() => schedule()); return; }
      box.style.setProperty("--sq-cw", cw + "px");
      const k = state.g;
      const bodyW = Math.max(cw * 10, width - GUTTER * 2);
      const per = rowLength(bodyW, cw, k);
      const shown = Math.min(seq.length, MAX_SHOWN);
      const tags = allTags();
      tags.forEach((t, i) => { t.ix = i; });
      curTags = tags; baseEls = []; pinned = pinned && sel ? pinned : null; hoverSet = [];
      const rows = [];
      for (let r = 0; r * per < shown; r++) rows.push({ start: r * per, end: Math.min(shown, (r + 1) * per) });
      scroll.textContent = "";
      const frag = document.createDocumentFragment();
      const startPill = protein ? "N-" : "5\u2032-";
      rows.forEach((row, ri) => {
        const n = row.end - row.start;
        const ruler = h("div", { class: "sq-ruler" });
        for (let p = row.start + 1; p <= row.end; p++) {
          if (p === 1 || p % 10 === 0) {
            const col = p - 1 - row.start;
            ruler.appendChild(h("span", { class: "sq-tick", style: "left:" + (colX(col, cw, k) + cw) + "px" }, String(p)));
          }
        }
        const bases = h("div", { class: "sq-bases", style: "width:" + (colX(Math.max(0, n - 1), cw, k) + cw) + "px" });
        for (let i = row.start; i < row.end; i++) {
          const ch = seq[i], col = i - row.start;
          const cls = "sq-b" + (protein ? "" : /[GC]/.test(ch) ? " is-gc" : /[ATU]/.test(ch) ? " is-at" : "") + (k && col && col % k === 0 ? " sq-g" : "");
          const be = h("span", { class: cls, "data-i": String(i) }, ch);
          baseEls[i] = be;
          bases.appendChild(be);
        }
        // Cut carets sit on the boundary before base b (top strand above the bases, bottom strand below).
        const carets = [];
        tags.forEach((t) => (t.cuts || []).forEach((c) => {
          const inRow = c.b >= row.start && (c.b < row.end || (ri === rows.length - 1 && c.b === row.end));
          if (!inRow) return;
          const x = colX(c.b - row.start, cw, k) - (k && (c.b - row.start) % k === 0 && c.b > row.start ? cw / 2 : 0);
          carets.push(h("i", { class: "sq-cut sq-cut-" + c.strand, style: "left:" + x + "px", title: (c.strand === "top" ? "Top-strand" : "Bottom-strand") + " cut after position " + c.b }));
        }));
        // Annotation lanes for this row.
        const segs = [];
        tags.forEach((t) => {
          if (t.e <= row.start || t.s >= row.end) return;
          const s = Math.max(t.s, row.start), e = Math.min(t.e, row.end);
          const x0 = colX(s - row.start, cw, k), x1 = colX(e - 1 - row.start, cw, k) + cw;
          const first = t.s >= row.start;
          const lw = first ? t.label.length * 6.4 + (t.custom !== undefined ? 34 : 14) : 0;
          segs.push({ t, x0, x1: Math.max(x1, x0 + lw), bar0: x0, bar1: x1, first });
        });
        const lanes = assignLanes(segs);
        const laneBox = h("div", { class: "sq-lanes", style: "height:" + (lanes ? lanes * 24 + 2 : 0) + "px" });
        segs.forEach((sg) => {
          const t = sg.t, top = sg.lane * 24;
          const color = t.color || null;
          const bar = h("i", { class: "sq-bar sq-c-" + t.cls + (t.dashed ? " is-dashed" : "") + (t.active ? " is-active" : ""), "data-t": String(t.ix), style: "left:" + sg.bar0 + "px;width:" + (sg.bar1 - sg.bar0) + "px;top:" + top + "px" + (color ? ";--sq-col:" + color : "") });
          if (t.custom === undefined) { bar.classList.add("is-link"); bar.dataset.s = String(t.s); bar.dataset.e = String(t.e); if (t.key !== undefined) bar.dataset.key = String(t.key); bar.title = t.title || t.label; }
          laneBox.appendChild(bar);
          if (!sg.first) return;
          const left = Math.max(0, Math.min(sg.x0, bodyW - (t.label.length * 6.4 + 34)));
          let pill;
          if (t.custom !== undefined) {
            const idx = t.custom;
            if (editing === idx) {
              const inp = h("input", { class: "sq-edit", type: "text", maxlength: String(MAX_LABEL), value: state.a[idx].l, "aria-label": "Annotation label", "data-no-remember": "" });
              let done = false;
              const finish = (save) => { if (done) return; done = true; if (save) state.a[idx].l = inp.value.trim().slice(0, MAX_LABEL); editing = -1; commit(); render(); };
              inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); finish(true); } else if (e.key === "Escape") { e.preventDefault(); finish(false); } });
              inp.addEventListener("blur", () => finish(true));
              pill = h("span", { class: "sq-pill is-custom is-editing", style: "left:" + left + "px;top:" + (top + 6) + "px;--sq-col:" + color }, inp);
              setTimeout(() => { inp.focus(); inp.select(); }, 0);
            } else {
              const lab = h("button", { type: "button", class: "sq-pill-l", title: t.title + " \u00b7 click to rename" }, t.label);
              lab.addEventListener("click", () => { editing = idx; render(); });
              const x = h("button", { type: "button", class: "sq-pill-x", "aria-label": "Remove annotation " + t.name, title: "Remove" }, "\u00d7");
              x.addEventListener("click", () => { state.a.splice(idx, 1); editing = -1; commit(); render(); });
              pill = h("span", { class: "sq-pill is-custom", style: "left:" + left + "px;top:" + (top + 6) + "px;--sq-col:" + color }, lab, x);
            }
          } else {
            pill = h("span", { class: "sq-pill is-link sq-c-" + t.cls + (t.active ? " is-active" : ""), "data-s": String(t.s), "data-e": String(t.e), "data-t": String(t.ix), "data-key": t.key === undefined ? null : String(t.key), style: "left:" + left + "px;top:" + (top + 6) + "px", title: t.title || t.label }, t.label);
          }
          laneBox.appendChild(pill);
        });
        const body = h("div", { class: "sq-body", style: "width:" + bodyW + "px" }, ruler, h("div", { class: "sq-baseline" }, bases, ...carets), laneBox);
        const gutL = h("div", { class: "sq-gut" }, ri === 0 ? h("span", { class: "sq-anchor" }, startPill) : null);
        const rowEl = h("div", { class: "sq-row" }, gutL, body);
        if (ri === rows.length - 1 && shown === seq.length) {
          const x = colX(n - 1, cw, k) + cw + 6;
          body.querySelector(".sq-baseline").appendChild(h("span", { class: "sq-anchor sq-anchor-end", style: "left:" + x + "px" }, protein ? "-C" : "-3\u2032"));
        }
        frag.appendChild(rowEl);
      });
      scroll.appendChild(frag);
      if (seq.length > shown) scroll.appendChild(h("div", { class: "sq-note" }, "Showing the first " + shown.toLocaleString("en-US") + " of " + seq.length.toLocaleString("en-US") + (protein ? " residues." : " bases.")));
      if (autoNote) scroll.appendChild(h("div", { class: "sq-note" }, autoNote));
      syncSelectionUi(); applyActive();
      if (activeKeyNow() != null && !pinned) { const t = curTags.find((x) => String(x.key) === String(activeKeyNow()) && x.cls === "spacer"); if (t) pinned = tagNodes(t); }
      setRead(null);
    }
    function schedule() {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(render);
    }

    // Drag-select on the bases; a tap then a second tap also selects a range, for touch screens.
    let anchor = -1, tapped = -1;
    const indexAt = (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const b = el && el.closest ? el.closest(".sq-b") : null;
      return b ? +b.dataset.i : -1;
    };
    scroll.addEventListener("pointerdown", (e) => {
      const i = indexAt(e);
      if (i < 0 || e.button > 0) return;
      anchor = i; dragging = true;
      try { scroll.setPointerCapture(e.pointerId); } catch (err) { /* older engines */ }
    });
    scroll.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const i = indexAt(e);
      if (i < 0) return;
      sel = { s: Math.min(anchor, i), e: Math.max(anchor, i) + 1 };
      syncSelectionUi();
    });
    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      const i = indexAt(e);
      if (!sel || (sel.e - sel.s === 1 && i === anchor && tapped >= 0 && tapped !== anchor)) {
        if (tapped >= 0 && tapped !== anchor) sel = { s: Math.min(tapped, anchor), e: Math.max(tapped, anchor) + 1 }; else sel = { s: anchor, e: anchor + 1 };
        tapped = -1;
      } else if (sel.e - sel.s === 1) tapped = anchor; else tapped = -1;
      syncSelectionUi();
      pinned = [h("b", null, (sel.s + 1) + (sel.e - sel.s > 1 ? "\u2013" + sel.e : "") + (protein ? " aa" : " bp")), " \u00b7 selected"];
      setRead(null);
    };
    // A Spacer / PAM / site bar or label selects its exact span.
    scroll.addEventListener("click", (e) => {
      const t = e.target.closest && e.target.closest(".is-link[data-s]");
      if (!t) return;
      sel = { s: +t.dataset.s, e: +t.dataset.e }; tapped = -1;
      const tg = curTags[+t.dataset.t];
      pinned = tg ? tagNodes(tg) : null;
      if (t.dataset.key !== undefined) activeKey = t.dataset.key;
      syncSelectionUi(); applyActive(); setRead(null);
      if (t.dataset.key !== undefined && typeof opts.onPick === "function") opts.onPick(t.dataset.key);
    });
    scroll.addEventListener("pointerup", endDrag);
    scroll.addEventListener("pointercancel", () => { dragging = false; });
    box.addEventListener("keydown", (e) => { if (e.key === "Escape" && sel) { sel = null; pinned = null; tapped = -1; syncSelectionUi(); setRead(null); } });

    annotateBtn.addEventListener("click", () => {
      const c = currentSelection();
      if (!c || state.a.length >= MAX_CUSTOM) return;
      state.a.push({ s: c.s, e: c.e, l: "", c: state.a.length % COLORS.length });
      editing = state.a.length - 1;
      sel = null; tapped = -1;
      commit(); render();
    });
    autoBtn.addEventListener("click", () => { state.auto = !state.auto; commit(); render(); });
    // Paste: one FASTA header is dropped on the way in (native undo is kept by using the editing command).
    ta.addEventListener("paste", (e) => {
      const text = e.clipboardData && e.clipboardData.getData("text");
      if (!text || !/^\s*>/.test(text) || (text.match(/^>/gm) || []).length !== 1) return;
      const d = XK.seq.describe(text, cleanOpts);
      if (!d.seq || (d.invalid && d.invalid.length)) return;
      e.preventDefault();
      let ok = false;
      try { ok = document.execCommand("insertText", false, d.seq); } catch (err) { ok = false; }
      if (!ok) { ta.setRangeText(d.seq, ta.selectionStart, ta.selectionEnd, "end"); ta.dispatchEvent(new Event("input", { bubbles: true })); }
    });

    // Auto-resize: grow with the text up to a cap, never below the height the tool asked for.
    const minH = ta.offsetHeight || 0;
    function resize() {
      if (!ta.isConnected || !ta.offsetParent) return;
      if (ta.classList.contains("seq-compact")) { ta.style.height = ""; return; }
      ta.style.height = "auto";
      const want = Math.min(Math.max(ta.scrollHeight + 2, ta.offsetHeight), 280);
      ta.style.height = Math.max(want, minH) + "px";
    }
    const onInput = () => { resize(); schedule(); };
    ta.addEventListener("input", onInput);
    // Tools set .value from code (Demo, Load sample, a restored link); redraw then too.
    try {
      const desc = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
      Object.defineProperty(ta, "value", { configurable: true, get() { return desc.get.call(this); }, set(v) { desc.set.call(this, v); resize(); schedule(); } });
    } catch (e) { /* the input event and XK.seq.update still refresh */ }

    if (typeof ResizeObserver !== "undefined") {
      let lastW = 0;
      new ResizeObserver(() => { const w = scroll.clientWidth; if (w && Math.abs(w - lastW) > 1) { lastW = w; schedule(); } }).observe(box);
    }
    ta.dataset.seqTrack = preset || "plain";
    const ctrl = { refresh: schedule, select(a, b) { sel = { s: a, e: b }; tapped = -1; syncSelectionUi(); },
      // The tool changed its own active site (a table row was picked): mirror it in the track and the readout.
      markActive() {
        const k = activeKeyNow();
        const t = k == null ? null : curTags.find((x) => String(x.key) === String(k) && x.cls === "spacer") || curTags.find((x) => String(x.key) === String(k));
        sel = t ? { s: t.s, e: t.e } : null; pinned = t ? tagNodes(t) : null; tapped = -1;
        syncSelectionUi(); applyActive(); setRead(null);
      }, field: store, getState: () => state, autoTags: () => allTags(), setGroup: (k) => { state.g = k; commit(); render(); } };
    ta._sqTrack = ctrl;
    // Fonts load after the first paint on some devices; measure again once they have.
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { cw = 0; schedule(); });
    schedule();
    return ctrl;
  }

  /** mount() for a textarea that is not in the page yet: waits (briefly) until it is connected. */
  function mountWhenReady(ta, opts) {
    let tries = 0;
    const go = () => {
      if (ta._sqTrack) return;
      if (ta.isConnected && ta.parentNode) mount(ta, opts);
      else if (++tries < 20) setTimeout(go, 150);
    };
    setTimeout(go, 0);
  }

  XK.seqTrack = { mount, mountWhenReady, autoTags, enzymeSites, overhang, rowLength, colX, parseState, serializeState, segmentInfo, assignLanes, ENZYMES, PRESETS, defaultGroup, MAX_SHOWN };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.seqTrack;
})(typeof globalThis !== "undefined" ? globalThis : this);
