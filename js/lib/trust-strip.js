/*
 * Xook - trust strip: three short, verifiable claims shown in the sidebar footer and on the home page.
 *
 *   XK.trust.strip({ compact: true })   // sidebar: three one-line rows
 *   XK.trust.strip()                    // home page: three columns
 *
 * Every claim points at something a visitor can open: the repository, the privacy page, the benchmark test file.
 * The wording stays within what the repository shows: the licence is the one in LICENSE (MIT), and "benchmarked"
 * means the tests named in tests/scientific-benchmarks.test.mjs, not a certification.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const REPO = "https://github.com/HIUWAHWONG/Xook";
  const ICONS = {
    code: '<path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5"/>',
    lock: '<rect x="3.5" y="7" width="9" height="6.5" rx="1.5"/><path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7"/>',
    check: '<path d="M2.5 8.5 6 12l7.5-8"/>',
  };
  const icon = (name) => {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 16 16"); s.setAttribute("width", "14"); s.setAttribute("height", "14"); s.setAttribute("fill", "none");
    s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "1.6"); s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round");
    s.setAttribute("aria-hidden", "true"); s.innerHTML = ICONS[name];
    return s;
  };
  const link = (href, text, ext) => {
    const a = document.createElement("a");
    a.href = href; a.textContent = text;
    if (ext) { a.target = "_blank"; a.rel = "noopener noreferrer"; }
    return a;
  };
  const text = (s) => document.createTextNode(s);

  function items() {
    const base = XK.root || "";
    return [
      { icon: "code", title: "Open-source & auditable",
        short: [link(REPO, "github.com/HIUWAHWONG/Xook", true), text(" \u00b7 MIT License")],
        long: [text("Every formula is readable code under the MIT License. "), link(REPO, "Inspect it or report an issue on GitHub", true), text(".")] },
      { icon: "lock", title: "100% browser-local (zero-PII)",
        short: [link(base + "privacy.html", "Your data stays on your device")],
        long: [text("Sequences, .fcs and .ab1 files and protocols never leave your device. "), link(base + "privacy.html", "Privacy details"), text(".")] },
      { icon: "check", title: "Benchmarked against references",
        short: [link(REPO + "/blob/main/tests/scientific-benchmarks.test.mjs", "Reference-value tests", true), text(" \u00b7 RUO")],
        long: [text("Key formulas are tested against published equations and hand-derived values. "), link(REPO + "/blob/main/tests/scientific-benchmarks.test.mjs", "See the tests", true), text(". For Research Use Only (RUO).")] },
    ];
  }

  function strip(opts) {
    const compact = !!(opts && opts.compact);
    const root_ = document.createElement("div");
    root_.className = "trust-strip" + (compact ? " is-compact" : "");
    root_.setAttribute("role", "group"); root_.setAttribute("aria-label", "Trust and provenance");
    items().forEach((it) => {
      const row = document.createElement("div"); row.className = "trust-item";
      const ic = document.createElement("span"); ic.className = "trust-icon"; ic.appendChild(icon(it.icon));
      const body = document.createElement("span"); body.className = "trust-body";
      const t = document.createElement("b"); t.textContent = it.title;
      const d = document.createElement("span"); d.className = "trust-line";
      (compact ? it.short : it.long).forEach((n) => d.appendChild(n));
      body.append(t, d); row.append(ic, body); root_.appendChild(row);
    });
    return root_;
  }

  XK.trust = { REPO, items, strip };
})(typeof globalThis !== "undefined" ? globalThis : this);
