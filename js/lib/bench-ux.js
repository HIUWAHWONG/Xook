/*
 * Xook - bench-side micro-interactions shared by every wet-lab calculator.
 *
 *   - Copy for Lab Notebook: a concise plain-text summary of the result on screen (exact amounts, the
 *     tool's storage and safety notes, a one-line attribution) that pastes cleanly into an electronic
 *     lab notebook, a note app or a chat message.
 *   - Volume preset chips: one-tap common volumes under a volume input, for gloved hands on a tablet.
 *   - Keyboard behaviour: select the number on focus so typing replaces it, and Enter moves to the next input.
 *   - Print head: a title and date line that exists only on paper, so Ctrl/Cmd+P gives a labelled recipe card.
 *
 * The text builders and the label rules are pure (no DOM) so they can be tested; the DOM parts take
 * their elements as arguments.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const SITE = "https://xook.uk";

  // ---------- Copy for Lab Notebook ----------
  const text = (v) => String(v instanceof Object && "textContent" in v ? v.textContent : v == null ? "" : v).replace(/\s+/g, " ").trim();
  const PAGE = { "dilution": "solution-dilution", "serial-dilution": "solution-dilution", "molarity": "solution-dilution" };
  const pageUrl = (toolId) => SITE + "/" + (PAGE[toolId] || toolId) + "-calculator";

  /**
   * A plain-text protocol summary for a result `r` (the object a tool's compute() returns).
   * o = { title, toolId, now: Date, inputs: [[label, value], ...] }.
   * No Markdown markup: it has to read the same in an ELN, a note app and a chat window.
   */
  function elnText(r, o) {
    o = o || {};
    r = r || {};
    const out = [];
    const d = o.now instanceof Date ? o.now : new Date();
    const date = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    out.push((o.title || "Calculation") + " (" + date + ")");
    const inputs = (o.inputs || []).filter((p) => p && text(p[1]) !== "");
    if (inputs.length) out.push("Inputs: " + inputs.map((p) => text(p[0]) + " " + text(p[1])).join("; "));
    if (r.primary) out.push(text(r.primary.label) + ": " + text(r.primary.value));
    for (const row of r.rows || []) out.push(text(row[0]) + ": " + text(row[1]));
    if (r.table && r.table.head && r.table.rows) {
      out.push("");
      out.push(r.table.head.map(text).join(" | "));
      for (const row of r.table.rows) out.push(row.map(text).join(" | "));
    }
    if (r.steps && r.steps.length) {
      out.push("");
      r.steps.forEach((s, i) => out.push((i + 1) + ". " + text(s)));
    }
    if (r.note) out.push("", text(r.note));
    const notes = (r.benchNotes || []).map(text).filter(Boolean);
    if (notes.length) { out.push("", "Notes:"); notes.forEach((n) => out.push("- " + n)); }
    const warn = (r.alerts || []).map((a) => text(a && a.text !== undefined ? a.text : a)).filter(Boolean);
    if (warn.length) { out.push("", "Check:"); warn.forEach((n) => out.push("- " + n)); }
    out.push("", "Calculated via " + pageUrl(o.toolId || ""));
    return out.join("\n").replace(/\n{3,}/g, "\n\n");
  }

  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return; } catch (e) { /* fall back below */ }
    const ta = document.createElement("textarea");
    ta.value = t; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } catch (_) { /* nothing more to try */ }
    ta.remove();
  }

  const LABEL = "Copy for Lab Notebook";
  /** The button for XK.resultHooks. getInputs() returns [[label, value], ...] for the form on screen. */
  function elnButton(r, o) {
    const b = XK.ui.h("button", { type: "button", class: "pill-btn eln-btn", title: "Copy a plain-text summary to paste into an electronic lab notebook, OneNote or Teams" }, LABEL);
    b.addEventListener("click", async () => {
      const t = elnText(r, { title: o.title, toolId: o.toolId, now: new Date(), inputs: o.getInputs ? o.getInputs() : [] });
      await copyText(t);
      b.textContent = "Copied!"; b.classList.add("ok");
      setTimeout(() => { b.textContent = LABEL; b.classList.remove("ok"); }, 1500);
    });
    return b;
  }

  // ---------- volume presets ----------
  // A field gets chips when its label names a total volume to make; stock, per-sample and per-well volumes do not.
  const VOLUME_LABEL = /\bvolume\b|\bV2\b/i;
  const NOT_PRESET = /\b(stock|per|each|sample|well|reaction|aliquot|diluent|add|remove|dispense|pipet|V1)\b|\u00b5l/i;
  function wantsPresets(label) {
    const l = String(label || "");
    return VOLUME_LABEL.test(l) && !NOT_PRESET.test(l);
  }
  /** Common volumes in mL; each carries the label shown on the chip. */
  const PRESETS = [
    { ml: 10, label: "10 mL" }, { ml: 50, label: "50 mL" }, { ml: 100, label: "100 mL" },
    { ml: 500, label: "500 mL" }, { ml: 1000, label: "1 L" },
  ];
  /** How a chip is applied to a field whose units are `units` (array of unit names): a value and unit, or null if it cannot be expressed. */
  function applyPreset(p, units) {
    const has = (u) => units.indexOf(u) >= 0;
    if (has("mL")) return { value: String(p.ml), unit: "mL" };
    if (has("L")) return { value: String(p.ml / 1000), unit: "L" };
    if (has("\u00b5L")) return { value: String(p.ml * 1000), unit: "\u00b5L" };
    return null;
  }

  /** Label for a microlitre value on a chip: 1000 and up read as mL. */
  function ulLabel(ul) { return ul >= 1000 && ul % 1000 === 0 ? ul / 1000 + " mL" : ul + " \u00b5L"; }
  /**
   * A field can carry its own short list through data-preset-ul="250,500,1000" (microlitres). That list wins over the
   * generic total-volume chips, which are mL-scale and unrealistic for bench-top amounts.
   */
  function customPresets(field, units) {
    const raw = field.dataset.presetUl;
    if (!raw || units.indexOf("\u00b5L") < 0) return null;
    return raw.split(",").map(Number).filter((n) => n > 0).map((ul) => ({ ml: ul / 1000, label: ulLabel(ul), ul }));
  }
  function addPresets(field) {
    const input = field.querySelector("input");
    const lab = field.querySelector("label");
    if (!input || !lab || field.dataset.presets || !(field.dataset.presetUl || wantsPresets(lab.textContent))) return false;
    const sel = field.querySelector("select");
    const tag = field.querySelector(".unit-tag");
    const units = sel ? Array.from(sel.options).map((o) => o.value) : tag ? [tag.textContent.trim()] : [];
    if (!units.length) return false;
    field.dataset.presets = "1";
    const custom = customPresets(field, units);
    const list = custom || PRESETS;
    const row = XK.ui.h("div", { class: "preset-chips no-print" + (custom ? " preset-chips--short" : ""), role: "group", "aria-label": "Common volumes" });
    for (const p of list) {
      const a = custom ? { value: String(p.ul), unit: "\u00b5L" } : applyPreset(p, units);
      if (!a) continue;
      const b = XK.ui.h("button", { type: "button", class: "preset-chip", title: "Set " + p.label }, p.label);
      b.addEventListener("click", () => {
        if (sel && sel.value !== a.unit) { sel.value = a.unit; sel.dispatchEvent(new Event("change", { bubbles: true })); }
        input.value = a.value;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.focus(); if (input.select) input.select();
      });
      row.appendChild(b);
    }
    if (!row.childNodes.length) return false;
    // Directly under the input box (before any hint) so chips of side-by-side fields share one baseline.
    const group = field.querySelector(".input-group");
    if (group && group.nextSibling) field.insertBefore(row, group.nextSibling); else field.appendChild(row);
    return true;
  }
  /** Add chips to every matching volume field under `body` that has none yet. */
  function scanPresets(body) { body.querySelectorAll(".field").forEach(addPresets); }

  // ---------- keyboard ----------
  const NUMERIC = (el) => el && el.tagName === "INPUT" && (el.getAttribute("inputmode") === "decimal" || el.type === "number");
  /** The next input or select after `el` inside `scope`, skipping hidden and disabled ones. */
  function nextControl(el, scope) {
    const all = Array.from(scope.querySelectorAll("input:not([type=hidden]):not([type=file]):not([type=checkbox]):not([type=radio]), select"))
      .filter((c) => !c.disabled && !c.readOnly && c.offsetParent !== null);
    const i = all.indexOf(el);
    return i >= 0 ? all[i + 1] || null : null;
  }
  /** Wire select-on-focus and Enter-to-next once for the document. */
  function wireKeyboard(doc) {
    doc.addEventListener("focusin", (e) => {
      const el = e.target;
      if (!NUMERIC(el) || !el.closest(".tool-body, .tool-grid, .field")) return;
      // Deferred a tick: some browsers place the caret after the focus event, which would undo the selection.
      setTimeout(() => { if (doc.activeElement === el && el.select) { try { el.select(); } catch (_) { /* ignore */ } } }, 0);
    });
    doc.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target;
      if (!NUMERIC(el)) return;
      const scope = el.closest(".tool-grid, .tool-body") || el.closest(".field");
      if (!scope) return;
      e.preventDefault();
      const next = nextControl(el, scope);
      if (next) { next.focus(); if (next.select && next.tagName === "INPUT") next.select(); }
      else el.blur();   // last input: close the on-screen keyboard; the result is already live
    });
  }

  // ---------- print head ----------
  /** Shown on paper only: the tool name and a date and operator line to fill in by hand. */
  function printHead(title) {
    return XK.ui.h("div", { class: "print-head", "aria-hidden": "true" },
      XK.ui.h("div", { class: "print-head-title" }, title || ""),
      XK.ui.h("div", { class: "print-head-meta" },
        XK.ui.h("span", null, "Date: ____________"), XK.ui.h("span", null, "Prepared by: ____________"), XK.ui.h("span", null, "Lot / ID: ____________")));
  }

  XK.benchUx = { elnText, elnButton, wantsPresets, applyPreset, PRESETS, addPresets, scanPresets, wireKeyboard, nextControl, printHead, pageUrl };
  if (typeof module === "object" && module.exports) module.exports = XK.benchUx;
})(typeof globalThis !== "undefined" ? globalThis : this);
