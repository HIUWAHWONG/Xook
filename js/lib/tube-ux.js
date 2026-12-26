/*
 * Xook - Active Tubes discoverability helpers.
 *
 * Pure parts (testable without a browser): the electronic lab notebook note, the "next step" chips
 * chosen from what a result measured, the autofill matching rules and the one-time onboarding flag.
 * The few DOM parts (the fly-to-tube cue) take their elements as arguments.
 *
 * Storage of the tubes themselves stays in js/lib/tubes.js; nothing here keeps a second copy. This
 * file sorts before tubes.js in the page, so XK.tubes is only reached when a function is called.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const ONBOARD_KEY = "xook_tube_onboarding_seen";
  const ONBOARD_TEXT = "Running a multi-step experiment? Save this result to a Tube to auto-fill it in your next calculator.";

  // ---------- onboarding flag ----------
  const mem = {};
  function seen(store) {
    try { if (store) return store.getItem(ONBOARD_KEY) === "true"; } catch (e) { /* blocked: use memory */ }
    return !!mem[ONBOARD_KEY];
  }
  function markSeen(store) {
    mem[ONBOARD_KEY] = true;
    try { if (store) store.setItem(ONBOARD_KEY, "true"); } catch (e) { /* the tip may return next visit */ }
  }
  /** The tip is offered only before it was dismissed or a tube was saved, while the rack is empty. */
  const onboardingDue = (store, tubeCount) => !seen(store) && tubeCount === 0;

  // ---------- what a saved number is ----------
  const norm = (u) => (XK.tubes ? XK.tubes.normUnit(u) : String(u || "").toLowerCase());
  /**
   * "cells": a count per volume, "molar": a molar concentration, "massconc": a mass (or mass per volume)
   * as DNA, RNA or protein quantities are reported, otherwise "other".
   */
  function classify(unit) {
    const n = norm(unit);
    if (!n) return "other";
    if (/cell|cfu|viab|^%$/.test(n)) return "cells";
    if (/^[pnumf]?m$/.test(n) || /mol\/l$/.test(n)) return "molar";
    if (/^(pg|ng|ug|mg|g|kg)(\/(ul|ml|l))?$/.test(n)) return "massconc";
    return "other";
  }

  /**
   * Where each kind of number usually goes next. Hashes are real routes: the dilution, molarity and serial
   * dilution calculators are tabs of the Solution & Dilution Suite.
   */
  const NEXT = {
    massconc: [
      { id: "dilution", label: "Dilution Calculator", hash: "#/solution-dilution?tab=dilution" },
      { id: "pcr-mix", label: "PCR Master Mix", hash: "#/pcr-mix" },
      { id: "molarity", label: "Molarity Converter", hash: "#/solution-dilution?tab=molarity" },
    ],
    cells: [
      { id: "cells", label: "Cell Seeding / Plating", hash: "#/cells" },
      { id: "dilution", label: "Dilution Calculator", hash: "#/solution-dilution?tab=dilution" },
    ],
    molar: [
      { id: "serial-dilution", label: "Serial Dilution", hash: "#/solution-dilution?tab=serial-dilution" },
      { id: "buffers", label: "Buffer / Solution Prep", hash: "#/buffers" },
    ],
  };
  /**
   * The chips for a result unit; the calculator the person is already in is left out. A chip id is the
   * id of the calculator it opens: the three solution calculators are panels of one suite and report
   * their own ids (dilution, molarity, serial-dilution) while they are on screen.
   */
  function chipsFor(unit, currentToolId) {
    return (NEXT[classify(unit)] || []).filter((c) => c.id !== currentToolId);
  }

  // ---------- ELN note ----------
  const pad = (n) => (n < 10 ? "0" : "") + n;
  const stamp = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
  /**
   * A plain-text/Markdown summary for pasting into an electronic lab notebook.
   * tubes: the rack entries; o.now (Date), o.toolTitle(id) -> string.
   */
  function elnNote(tubes, o) {
    o = o || {};
    const list = tubes || [];
    const when = stamp(o.now instanceof Date ? o.now : new Date());
    const title = (id) => (o.toolTitle && o.toolTitle(id)) || "";
    if (!list.length) return "Xook Tubes (" + when + ")\nNo tubes saved.";
    const lines = list.map((t) => {
      const src = title(t.toolId);
      return "- " + t.name + ": " + t.value + (t.unit ? " " + t.unit : "") + (src ? " (from " + src + ")" : "");
    });
    return ["**Xook Tubes** - " + when, ""].concat(lines, ["", "Calculated with Xook (xook.uk)"]).join("\n");
  }

  // ---------- autofill ----------
  /**
   * Which tubes can fill which fields. fields: [{label, units:[...], empty:Boolean}] in page order, empty
   * meaning blank or still at the value the tool shipped with. Newest tubes are offered first; each
   * field is offered at most once and at most `max` offers are made. No unit conversion is attempted.
   */
  function autofillOffers(tubes, fields, max) {
    const out = [], used = new Set();
    const limit = max == null ? 2 : max;
    const rack = (tubes || []).slice().reverse();
    for (const t of rack) {
      const want = norm(t.unit);
      if (!want || !isFinite(parseFloat(t.value))) continue;
      const idx = fields.findIndex((f, i) => !used.has(i) && f.empty && (f.units || []).some((u) => norm(u) === want));
      if (idx < 0) continue;
      used.add(idx);
      out.push({ tube: t, field: idx, label: fields[idx].label });
      if (out.length >= limit) break;
    }
    return out;
  }

  // ---------- fly-to-tube cue ----------
  /**
   * A small dot travels from `src` to `dst` (CSS transition), then `done` runs. Skipped, with `done`
   * called at once, for reduced motion, a hidden target or a page with no layout.
   */
  function flyTo(src, dst, done) {
    const doc = root.document;
    const finish = () => { if (done) done(); };
    try {
      if (!doc || !src || !dst || !src.getBoundingClientRect) return finish();
      if (root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches) return finish();
      const a = src.getBoundingClientRect(), b = dst.getBoundingClientRect();
      if (!b.width || !a.width) return finish();
      const dot = doc.createElement("span");
      dot.className = "tube-fly";
      dot.setAttribute("aria-hidden", "true");
      dot.style.left = (a.left + a.width / 2 - 6) + "px";
      dot.style.top = (a.top + a.height / 2 - 6) + "px";
      doc.body.appendChild(dot);
      void dot.offsetWidth;
      dot.style.transform = "translate(" + (b.left + b.width / 2 - a.left - a.width / 2) + "px," + (b.top + b.height / 2 - a.top - a.height / 2) + "px) scale(.6)";
      dot.style.opacity = "0.25";
      let ended = false;
      const end = () => { if (ended) return; ended = true; dot.remove(); finish(); };
      dot.addEventListener("transitionend", end);
      setTimeout(end, 520);
    } catch (e) { finish(); }
  }

  XK.tubeUx = { ONBOARD_KEY, ONBOARD_TEXT, onboardingDue, markSeen, seen, classify, NEXT, chipsFor, elnNote, autofillOffers, flyTo };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.tubeUx;
})(typeof globalThis !== "undefined" ? globalThis : this);
