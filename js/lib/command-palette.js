/*
 * Xook - command palette: the pure part (matching and the recent-tools list) and the small overlay.
 *
 * Entries come from three places: the tools (XK.toolManifest), the recipes and the reference tables
 * (XK.pageIndex, written by the build). Everything stays on this device: the only thing remembered
 * is the last few tool ids, kept in localStorage by the caller. No network request is made.
 */
(function (root) {
  "use strict";
  const XK = root.XK = root.XK || {};

  const MAX_RECENT = 4;

  const norm = (s) => String(s == null ? "" : s).toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9.+]+/g, " ").trim();

  /** True when the letters of `q` appear in `s` in order (a loose subsequence match). */
  function subsequence(q, s) {
    let i = 0;
    for (let j = 0; j < s.length && i < q.length; j++) if (s[j] === q[i]) i++;
    return i === q.length;
  }

  /**
   * Score one entry against a query, or return -1 when it does not match.
   * Every word of the query has to match somewhere; a title match counts most, then the category,
   * then keywords. Within a word an exact word beats a prefix, a prefix beats a substring, and a
   * subsequence (typo-tolerant, for words of three letters or more) is the last resort.
   */
  function score(entry, query) {
    const words = norm(query).split(" ").filter(Boolean);
    if (!words.length) return 0;
    const title = norm(entry.title), cat = norm(entry.category), kw = norm(entry.keywords), al = norm(entry.aliases);
    const titleWords = title.split(" "), aliasWords = al.split(" ");
    let total = 0;
    for (const w of words) {
      let best = -1;
      if (titleWords.includes(w)) best = 100;
      else if (titleWords.some((t) => t.startsWith(w))) best = 80;
      else if (title.includes(w)) best = 60;
      else if (al && aliasWords.includes(w)) best = 90;
      else if (al && aliasWords.some((t) => t.startsWith(w))) best = 70;
      else if (cat.includes(w)) best = 35;
      else if (kw.split(" ").some((t) => t === w)) best = 30;
      else if (kw.includes(w)) best = 25;
      else if (w.length >= 3 && subsequence(w, title)) best = 12;
      if (best < 0) return -1;
      total += best;
    }
    if (title.startsWith(words.join(" "))) total += 40;
    return total;
  }

  /** Entries that match, best first (ties keep the catalogue order). `limit` caps the list. */
  function search(entries, query, limit) {
    const scored = [];
    entries.forEach((e, i) => { const s = score(e, query); if (s >= 0) scored.push({ e, s, i }); });
    scored.sort((a, b) => b.s - a.s || a.i - b.i);
    const out = scored.map((x) => x.e);
    return limit ? out.slice(0, limit) : out;
  }

  /** The recent list after visiting `id`: newest first, no duplicates, at most MAX_RECENT. */
  function pushRecent(list, id, max) {
    const cap = max || MAX_RECENT;
    const base = Array.isArray(list) ? list : [];
    return [id].concat(base.filter((x) => x !== id)).slice(0, cap);
  }

  /**
   * Names people type that are not in a tool's own title: the workbench suite titles and common bench
   * shorthand. They are matched like title words, so "stain index" or "golden gate" lands on the right tool.
   */
  const ALIASES = {
    "fcs-viewer": "Flow Cytometry Suite Stain Index FMO",
    "plasmid-editor": "Plasmid & Cloning Suite Golden Gate",
    "wb-gel-workbench": "Western Blot & Gel Suite",
    "assay-plate-workbench": "96-Well Assay & IC50 Suite",
    "solution-dilution": "C1V1 C1 V1 dilution",
    "sequence-converter": "DNA / RNA Converter Reverse Complement",
    "protein-wb": "BCA",
    "doseresponse": "IC50",
    "gibson": "Gibson assembly",
  };

  /** Every entry the palette can open. `tools` are manifest rows; `pages` are {kind, slug, title, group, keywords}. */
  function buildEntries(tools, pages) {
    const out = (tools || []).map((t) => ({ kind: "tool", id: t.id, title: t.title, category: t.category,
      keywords: (t.keywords || "") + " " + (t.summary || ""), aliases: ALIASES[t.id] || "", href: "#/" + t.id }));
    for (const p of pages || []) {
      out.push({ kind: p.kind, id: p.slug, title: p.title, category: p.group || "",
        keywords: p.keywords || "", href: "/" + p.slug + (p.kind === "recipe" ? "-recipe" : "-reference") });
    }
    return out;
  }

  /**
   * What an empty box shows: the recent tools, newest first, then nothing else (zero noise).
   * Ids that are no longer tools are dropped.
   */
  function initialList(entries, recentIds) {
    const byId = new Map(entries.filter((e) => e.kind === "tool").map((e) => [e.id, e]));
    return (recentIds || []).map((id) => byId.get(id)).filter(Boolean);
  }

  const KIND_LABEL = { tool: "Tool", recipe: "Recipe", reference: "Reference" };

  /** Mount the overlay. Called by app.js with the entries and storage hooks; returns {open, close}. */
  function mount(opts) {
    const h = XK.ui.h;
    const doc = root.document;
    let active = 0, shown = [], overlay = null;

    const input = h("input", { type: "text", class: "palette-input", placeholder: "Jump to a tool, recipe or reference…",
      autocomplete: "off", spellcheck: "false", "aria-label": "Jump to a tool, recipe or reference", role: "combobox",
      "aria-expanded": "true", "aria-controls": "palette-list" });
    const list = h("ul", { class: "palette-list", id: "palette-list", role: "listbox" });
    const foot = h("div", { class: "palette-foot" }, "↑↓ to move · Enter to open · Esc to close");

    function paint() {
      list.textContent = "";
      const q = input.value.trim();
      shown = q ? search(opts.entries, q, 12) : initialList(opts.entries, opts.getRecent());
      if (!shown.length) {
        list.appendChild(h("li", { class: "palette-empty" }, q ? "No tool, recipe or reference matches." : "Type to search. Tools you open appear here."));
        return;
      }
      if (!q) list.appendChild(h("li", { class: "palette-head", "aria-hidden": "true" }, "Recent tools"));
      shown.forEach((e, i) => {
        const li = h("li", { class: "palette-item" + (i === active ? " is-active" : ""), role: "option", "aria-selected": i === active ? "true" : "false" },
          h("span", { class: "palette-title" }, e.title),
          h("span", { class: "palette-meta" }, (KIND_LABEL[e.kind] || "") + (e.category ? " · " + e.category : "")));
        li.addEventListener("mousemove", () => { if (active !== i) { active = i; paint(); } });
        li.addEventListener("mousedown", (ev) => { ev.preventDefault(); go(e); });
        list.appendChild(li);
      });
    }
    function go(e) {
      close();
      if (e.href.charAt(0) === "#") root.location.hash = e.href; else root.location.href = e.href;
    }
    function onKey(e) {
      if (e.key === "Escape") { e.preventDefault(); close(); }
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (!shown.length) return;
        active = (active + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length;
        paint();
        const el = list.querySelector(".is-active");
        if (el && el.scrollIntoView) el.scrollIntoView({ block: "nearest" });
      } else if (e.key === "Enter") { e.preventDefault(); if (shown[active]) go(shown[active]); }
    }
    input.addEventListener("input", () => { active = 0; paint(); });
    input.addEventListener("keydown", onKey);

    function open() {
      if (overlay) { input.focus(); input.select(); return; }
      active = 0; input.value = "";
      overlay = h("div", { class: "palette-overlay", role: "dialog", "aria-modal": "true", "aria-label": "Command palette" },
        h("div", { class: "palette-box" }, input, list, foot));
      overlay.addEventListener("mousedown", (e) => { if (e.target === overlay) close(); });
      doc.body.appendChild(overlay);
      paint();
      input.focus();
      input.select();
    }
    function close() {
      if (!overlay) return;
      overlay.remove(); overlay = null;
    }
    return { open, close, isOpen: () => !!overlay };
  }

  XK.commandPalette = { MAX_RECENT, norm, score, search, pushRecent, buildEntries, initialList, mount, ALIASES };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.commandPalette;
})(typeof globalThis !== "undefined" ? globalThis : this);
