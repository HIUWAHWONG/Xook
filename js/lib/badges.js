/* A few things worth noticing, for a day at the bench that mostly is not.
   Everything lives in this browser: no account, no server, nothing sent anywhere. Loaded when the
   page is idle, so it never delays a tool. */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const { h } = XK.ui;
  const I = XK.icons || {};

  /** id, name, the line shown once it is earned, the hint shown before, and a test over the record. */
  const BADGES = [
    { id: "first", name: "First light", colour: "blue", icon: "molarity",
      line: "You opened your first tool.", hint: "Open any tool.",
      won: (s) => s.opens >= 1 },
    { id: "ten", name: "Ten of them", colour: "indigo", icon: "plate",
      line: "Ten different tools used.", hint: "Use ten different tools.",
      won: (s) => Object.keys(s.tools).length >= 10 },
    { id: "bench", name: "The whole bench", colour: "purple", icon: "centrifuge",
      line: "You have used something from every category.", hint: "Use a tool from every category.",
      won: (s) => s.categories.length >= 8 },
    { id: "regular", name: "Regular", colour: "green", icon: "timers",
      line: "Five separate days.", hint: "Come back on five different days.",
      won: (s) => s.days >= 5 },
    { id: "fortnight", name: "Part of the routine", colour: "teal", icon: "maintenance",
      line: "Fifteen separate days.", hint: "Come back on fifteen different days.",
      won: (s) => s.days >= 15 },
    { id: "night", name: "Night shift", colour: "indigo", icon: "boxes",
      line: "A calculation between midnight and five. The incubator does not care what time it is.",
      hint: "Use a tool in the small hours.", won: (s) => s.night },
    { id: "early", name: "Before the coffee", colour: "orange", icon: "cells",
      line: "In before seven.", hint: "Use a tool early in the morning.", won: (s) => s.early },
    { id: "devoted", name: "Creature of habit", colour: "pink", icon: "qpcr",
      line: "One tool, twenty-five times. It knows you by now.", hint: "Use a single tool twenty-five times.",
      won: (s) => Math.max(0, ...Object.values(s.tools)) >= 25 },
    { id: "export", name: "Taken away", colour: "blue", icon: "labels",
      line: "You saved your first file.", hint: "Download something from a tool.", won: (s) => s.exports >= 1 },
    { id: "figure", name: "Ready for the paper", colour: "red", icon: "barplot",
      line: "Your first figure exported.", hint: "Export a figure as SVG or PNG.", won: (s) => s.figures >= 1 },
    { id: "offline", name: "No signal, no problem", colour: "teal", icon: "stdcurve",
      line: "You used Xook with the network down.", hint: "Use a tool while offline.", won: (s) => s.offline },
    { id: "founder", name: "Early days", colour: "orange", icon: "plasmid-map",
      line: "You were here in the first year.", hint: "", secret: true,
      won: (s) => s.firstSeen && s.firstSeen < "2027-12-09" },
  ];

  const KEY = "xk-badges";
  const today = () => new Date().toISOString().slice(0, 10);
  function load() {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { /* private mode */ }
    return Object.assign({ opens: 0, tools: {}, categories: [], dayList: [], days: 0, night: false, early: false,
      exports: 0, figures: 0, offline: false, earned: {}, firstSeen: today(), off: false }, s || {});
  }
  function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* ignore */ } }

  /** Note something that happened. Returns the badges earned by it, newest first. */
  function record(event) {
    const s = load();
    const d = today();
    if (event.tool) {
      s.opens++;
      s.tools[event.tool] = (s.tools[event.tool] || 0) + 1;
      if (event.category && s.categories.indexOf(event.category) < 0) s.categories.push(event.category);
      const hour = new Date().getHours();
      if (hour >= 0 && hour < 5) s.night = true;
      if (hour >= 5 && hour < 7) s.early = true;
      if (root.navigator && root.navigator.onLine === false) s.offline = true;
    }
    if (event.exported) s.exports++;
    if (event.figure) s.figures++;
    if (s.dayList.indexOf(d) < 0) { s.dayList.push(d); if (s.dayList.length > 400) s.dayList.shift(); }
    s.days = s.dayList.length;

    // A browser may quietly throw local storage away when the device is short of space. Once there
    // is something worth keeping, ask it not to. It is a request, not a guarantee.
    if (root.navigator && navigator.storage && navigator.storage.persist && !s.askedPersist) {
      s.askedPersist = true;
      try { navigator.storage.persist(); } catch (e) { /* not available */ }
    }

    const fresh = [];
    for (const b of BADGES) {
      if (s.earned[b.id]) continue;
      let won = false;
      try { won = !!b.won(s); } catch (e) { won = false; }
      if (won) { s.earned[b.id] = d; fresh.push(b); }
    }
    save(s);
    return { state: s, fresh };
  }

  const EMBLEM_ATTRS = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ' +
    'stroke-linecap="round" stroke-linejoin="round"';
  function emblem(b, locked) {
    const art = I[b.icon] || I.molarity || "";
    const el = h("span", { class: "badge-emblem" + (locked ? " is-locked" : "") + (locked ? "" : " t-" + b.colour),
      "aria-hidden": "true" });
    el.innerHTML = locked ? '<svg ' + EMBLEM_ATTRS + '><circle cx="12" cy="12" r="7.5" stroke-dasharray="2.5 3"/></svg>'
      : "<svg " + EMBLEM_ATTRS + ">" + art + "</svg>";
    return el;
  }

  /** The quiet note that appears when one is earned. */
  function announce(badge) {
    const card = h("div", { class: "badge-toast", role: "status" },
      emblem(badge, false),
      h("div", null, h("b", null, badge.name), h("span", null, badge.line)));
    const close = h("button", { type: "button", class: "badge-toast-x", "aria-label": "Dismiss" }, "×");
    close.addEventListener("click", () => card.remove());
    card.appendChild(close);
    document.body.appendChild(card);
    requestAnimationFrame(() => card.classList.add("is-in"));
    setTimeout(() => { card.classList.remove("is-in"); setTimeout(() => card.remove(), 400); }, 7000);
  }

  /** The page at #/badges. */
  function page() {
    const s = load();
    const earned = BADGES.filter((b) => s.earned[b.id]);
    const locked = BADGES.filter((b) => !s.earned[b.id] && !b.secret);
    const wrap = h("div", { class: "page" });
    wrap.appendChild(h("header", { class: "hero" },
      h("h1", null, "Achievements"),
      h("p", { class: "lead" }, earned.length + " of " + BADGES.length + " achievements unlocked. There is no account here, so they "
        + "belong to this browser on this machine: nothing is sent anywhere, and clearing your site data clears them. "
        + "You can carry them to another computer with the buttons at the foot of this page.")));

    const tile = (b, isLocked) => h("div", { class: "badge" + (isLocked ? " is-locked" : "") },
      emblem(b, isLocked),
      h("div", { class: "badge-text" },
        h("b", null, isLocked ? "—" : b.name),
        h("span", null, isLocked ? b.hint : b.line),
        isLocked ? null : h("time", null, s.earned[b.id])));

    if (earned.length) wrap.appendChild(h("section", null,
      h("h2", { class: "group-title" }, "Unlocked"),
      h("div", { class: "badge-grid" }, earned.map((b) => tile(b, false)))));
    if (locked.length) wrap.appendChild(h("section", null,
      h("h2", { class: "group-title" }, "Still locked"),
      h("div", { class: "badge-grid" }, locked.map((b) => tile(b, true)))));

    // There is no account, so a badge belongs to this browser on this machine. Moving to another
    // one means carrying the record across — the same way the lab tools carry their data.
    const saveBtn = h("button", { type: "button", class: "btn" }, "Save achievements to a file");
    saveBtn.addEventListener("click", () => XK.data.download("xook-badges.json", JSON.stringify(load(), null, 2), "application/json"));
    const file = h("input", { type: "file", accept: ".json,application/json", hidden: "" });
    const loadBtn = h("button", { type: "button", class: "btn" }, "Restore from a file");
    loadBtn.addEventListener("click", () => file.click());
    file.addEventListener("change", () => {
      const f = file.files && file.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const incoming = JSON.parse(String(reader.result));
          if (!incoming || typeof incoming !== "object" || !incoming.earned) throw new Error("not an achievements file");
          save(merge(load(), incoming));
          XK.toast("Achievements restored");
          location.reload();
        } catch (e) { XK.toast("That file does not hold an achievements record"); }
      };
      reader.readAsText(f);
    });
    wrap.appendChild(h("p", { class: "badge-foot" }, saveBtn, loadBtn, file,
      h("span", { class: "mini" }, "Another computer, or a browser you are about to clear: save the record and restore it there. The two are merged, so nothing is lost either way.")));

    const toggle = h("input", { type: "checkbox" });
    toggle.checked = !s.off;
    toggle.addEventListener("change", () => { const cur = load(); cur.off = !toggle.checked; save(cur); });
    wrap.appendChild(h("p", { class: "badge-foot" },
      h("label", { class: "fig-check" }, toggle, h("span", null, "Tell me when I find one")),
      h("span", { class: "mini" }, "Achievements are a bit of fun. Nothing here changes what the tools do.")));
    return wrap;
  }

  /** Fold a saved record into this one: every badge found on either side, and the higher counts. */
  function merge(into, from) {
    const out = Object.assign({}, into);
    out.earned = Object.assign({}, from.earned || {}, into.earned || {});
    for (const [id, when] of Object.entries(from.earned || {})) {
      if (!out.earned[id] || when < out.earned[id]) out.earned[id] = when;   // keep the earlier date
    }
    out.opens = Math.max(into.opens || 0, from.opens || 0);
    out.exports = Math.max(into.exports || 0, from.exports || 0);
    out.figures = Math.max(into.figures || 0, from.figures || 0);
    out.night = !!(into.night || from.night);
    out.early = !!(into.early || from.early);
    out.offline = !!(into.offline || from.offline);
    out.tools = Object.assign({}, from.tools || {});
    for (const [id, n] of Object.entries(into.tools || {})) out.tools[id] = Math.max(n, out.tools[id] || 0);
    out.categories = Array.from(new Set((into.categories || []).concat(from.categories || [])));
    out.dayList = Array.from(new Set((into.dayList || []).concat(from.dayList || []))).sort().slice(-400);
    out.days = out.dayList.length;
    if (from.firstSeen && (!out.firstSeen || from.firstSeen < out.firstSeen)) out.firstSeen = from.firstSeen;
    return out;
  }

  XK.badges = { BADGES, record, announce, page, load, save, merge, emblem };
})(typeof globalThis !== "undefined" ? globalThis : this);
