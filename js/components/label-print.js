/* Thermal lab label: the key numbers of the current result on a compact black-and-white label (2.25 x 1.25 in or 2.625 x 1 in).
 * model() is pure; node() builds the label; print() sizes the page with a temporary @page rule and calls window.print(). */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const SIZES = {
    "2.25x1.25": { label: "2.25 \u00d7 1.25 in", w: 2.25, h: 1.25, lines: 4, nameMax: 30 },
    "2.625x1": { label: "2.625 \u00d7 1 in", w: 2.625, h: 1, lines: 3, nameMax: 34 },
  };
  const KEY = "xk.thermalLabelSize";
  const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + "\u2026" : s);

  function today(d) { d = d || new Date(); const p = (n) => String(n).padStart(2, "0"); return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()); }

  /** Optional storage temperature and creator initials, shown on one footer line: "Store 4 C | AB". */
  function footText(meta) {
    const m = meta || {}, bits = [];
    if (String(m.storage || "").trim()) bits.push("Store " + clip(String(m.storage).trim(), 12));
    if (String(m.initials || "").trim()) bits.push(clip(String(m.initials).trim().toUpperCase(), 6));
    return bits.join(" | ");
  }
  const META_KEY = "xk.labelMeta";
  function loadMeta() { try { const o = JSON.parse(root.localStorage.getItem(META_KEY) || "{}"); return { storage: typeof o.storage === "string" ? o.storage : "", initials: typeof o.initials === "string" ? o.initials : "" }; } catch (e) { return { storage: "", initials: "" }; } }
  function saveMeta(m) { try { root.localStorage.setItem(META_KEY, JSON.stringify({ storage: m.storage || "", initials: m.initials || "" })); } catch (e) { /* private mode */ } }

  /** parts: normalised results (see XK.benchBom.normalise). Returns { name, main, lines[], date } with the lines capped to the label size. */
  function model(title, parts, sizeKey, date, meta) {
    const size = SIZES[sizeKey] || SIZES["2.25x1.25"];
    const p = (parts || []).filter(Boolean);
    const first = p.find((x) => x.primary) || p[0] || {};
    const lines = [];
    for (const part of p) {
      for (const [k, v] of part.rows || []) lines.push([k, v]);
      for (const tb of part.tables || []) for (const row of tb.rows) if (row.length > 1 && !/^total/i.test(row[0])) lines.push([row[0], row[row.length - 1]]);
    }
    // A row that only repeats the headline value adds nothing to a small label.
    const main = first.primary ? { label: first.primary.label, value: first.primary.value } : null;
    const seen = main ? lines.filter(([, v]) => v !== main.value) : lines;
    return { name: clip(title || "", size.nameMax), main, lines: seen.slice(0, size.lines).map(([k, v]) => [clip(k, 18), clip(v, 20)]), date: date || today(), size: size.label, foot: footText(meta) };
  }

  function node(m) {
    const d = root.document, h = (t, c, x) => { const e = d.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
    const el = h("div", "thermal-label"); el.setAttribute("aria-hidden", "true");
    const head = h("div", "tl-head"); head.append(h("span", "tl-name", m.name), h("span", "tl-date", m.date));
    el.appendChild(head);
    if (m.main) { const mn = h("div", "tl-main"); mn.append(h("span", "tl-main-label", m.main.label), h("strong", "tl-main-value", m.main.value)); el.appendChild(mn); }
    const ul = h("div", "tl-lines");
    for (const [k, v] of m.lines) { const r = h("div", "tl-line"); r.append(h("span", "tl-k", k), h("span", "tl-v", v)); ul.appendChild(r); }
    el.appendChild(ul);
    if (m.foot) el.appendChild(h("div", "tl-foot", m.foot));
    return el;
  }

  function sizeKey() { try { const v = root.localStorage.getItem(KEY); return SIZES[v] ? v : "2.25x1.25"; } catch (e) { return "2.25x1.25"; } }
  function setSizeKey(k) { try { if (SIZES[k]) root.localStorage.setItem(KEY, k); } catch (e) { /* private mode */ } }

  function print(title, parts, key, meta) {
    const doc = root.document, size = SIZES[key] || SIZES[sizeKey()];
    const m = model(title, parts, key || sizeKey(), null, meta);
    const lab = node(m);
    lab.style.width = size.w + "in"; lab.style.height = size.h + "in";
    const css = doc.createElement("style");
    css.textContent = "@media print { @page { size: " + size.w + "in " + size.h + "in; margin: 0; } }";
    doc.head.appendChild(css); doc.body.appendChild(lab); doc.body.classList.add("label-printing");
    let done = false;
    const clean = () => { if (done) return; done = true; doc.body.classList.remove("label-printing"); lab.remove(); css.remove(); root.removeEventListener("afterprint", clean); };
    root.addEventListener("afterprint", clean);
    try { root.print(); } catch (e) { clean(); return false; }
    setTimeout(() => { if (doc.body.classList.contains("label-printing")) doc.addEventListener("pointerdown", clean, { once: true }); }, 1500);
    return true;
  }

  XK.labelPrint = { SIZES, model, node, footText, loadMeta, saveMeta, print, sizeKey, setSizeKey, today };
})(typeof window !== "undefined" ? window : globalThis);
