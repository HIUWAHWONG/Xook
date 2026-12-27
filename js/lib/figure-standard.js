/*
 * Xook - Lab Figure Standard: one house style for every figure a lab exports.
 *
 * It applies only while a trusted Lab Pass is active (js/lib/lab-auth.js) and the person has left the
 * "Lab Standard Active" switch on. With no pass nothing here runs and every figure tool behaves as before.
 *
 * What it sets on an exported copy of the figure (never on stored data):
 *   font family, tick-label size, axis-title size, axis and tick stroke width, a colour-blind-safe palette
 *   (Okabe-Ito by default, or the lab's own list) and the default PNG resolution (300 dpi).
 * The palette also shows on screen through the Style drawer; font, sizes and strokes are applied to
 * downloads. Ticks keep the direction the plot draws them (outward).
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const FONTS = {
    sans: 'Arial, "Helvetica Neue", Helvetica, sans-serif',
    arial: "Arial, Helvetica, sans-serif",
    helvetica: '"Helvetica Neue", Helvetica, Arial, sans-serif',
    system: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  };
  const FONT_LABELS = { sans: "Journal sans-serif (Arial)", arial: "Arial", helvetica: "Helvetica", system: "System UI" };
  const OKABE = ["#0072B2", "#E69F00", "#009E73", "#D55E00", "#56B4E9", "#CC79A7", "#F0E442", "#000000"];
  const DEFAULT_STANDARD = { f: "sans", tk: 11, lb: 12, ax: 1.25, p: "okabe", d: 300 };
  const PREF_KEY = "xk.labStandard";

  /** Compact pass fields -> readable tokens. `paletteKey` is a Style-drawer palette id; `colours` the swatches. */
  function resolve(std) {
    const s = XK.labAuth ? XK.labAuth.cleanStandard(std) : Object.assign({}, DEFAULT_STANDARD, std || {});
    const custom = Array.isArray(s.p);
    return { font: FONTS[s.f] || FONTS.sans, fontKey: s.f, tickPx: s.tk, labelPx: s.lb, axisPx: s.ax, dpi: s.d,
      custom, paletteKey: custom ? "lab" : "okabe", colours: custom ? s.p.slice() : OKABE.slice() };
  }

  function enabled() { try { return !root.localStorage || root.localStorage.getItem(PREF_KEY) !== "off"; } catch (e) { return true; } }
  function setEnabled(on) { try { if (root.localStorage) root.localStorage.setItem(PREF_KEY, on ? "on" : "off"); } catch (e) { /* storage blocked: the switch lasts for this page only */ } memoryOff = !on; }
  let memoryOff = false;

  /** The tokens to apply right now, or null (no pass, switch off). Includes `org` for the badge. */
  /** The local demo (js/lib/demo-profile.js) stands in for a pass only when no real pass is active. It is not signed. */
  function demoPass() {
    return XK.demoProfile && XK.demoProfile.standardOn() ? { org: "Demo Lab (local demo)", standard: DEFAULT_STANDARD, demo: true } : null;
  }
  function current() {
    const a = (XK.labAuth && XK.labAuth.active()) || demoPass();
    if (!a || memoryOff || !enabled()) return null;
    return Object.assign(resolve(a.standard), { org: a.org });
  }

  /**
   * Restyle an SVG (a copy) with the tokens. Needs only querySelectorAll, get/setAttribute and style text.
   * Axis titles and the plot title (data-role) take the label size; the smallest text takes the tick size.
   */
  function applyToSVG(svg, tok) {
    if (!svg || !tok) return svg;
    const all = Array.from(svg.querySelectorAll("*"));
    const texts = all.filter((e) => e.tagName === "text" || e.localName === "text");
    const sizes = texts.map((t) => parseFloat(t.getAttribute("font-size"))).filter((n) => isFinite(n) && n > 0);
    const smallest = sizes.length ? Math.min.apply(null, sizes) : 0;
    svg.setAttribute("font-family", tok.font);
    for (const t of texts) {
      const style = (t.getAttribute("style") || "").replace(/font-family\s*:[^;]*;?/gi, "").trim();
      t.setAttribute("style", ("font-family:" + tok.font.replace(/"/g, "'") + ";" + style).replace(/;;+/g, ";"));
      t.setAttribute("font-family", tok.font);
      const role = t.getAttribute("data-role"), fs = parseFloat(t.getAttribute("font-size"));
      if (role === "xlabel" || role === "ylabel" || role === "title") t.setAttribute("font-size", String(tok.labelPx));
      else if (smallest && isFinite(fs) && fs <= smallest * 1.05) t.setAttribute("font-size", String(tok.tickPx));
    }
    const inAxes = (el) => { for (let n = el; n && n.getAttribute; n = n.parentNode) if (n.getAttribute("data-layer") === "axes") return true; return false; };
    for (const e of all) if ((e.tagName === "line" || e.tagName === "path") && inAxes(e)) e.setAttribute("stroke-width", String(tok.axisPx));
    svg.setAttribute("data-lab-standard", tok.org || "lab");
    return svg;
  }

  /** The "Lab Standard Active: {org}" switch for the Style drawer. `h` is XK.ui.h; onToggle runs after a change. */
  function badge(h, onToggle) {
    const tok = current(), a = (XK.labAuth && XK.labAuth.active()) || demoPass();
    if (!a) return null;
    const box = h("input", { type: "checkbox", "data-no-remember": "", "aria-label": "Apply the lab figure standard" });
    box.checked = !!tok;
    box.addEventListener("change", () => { setEnabled(box.checked); if (onToggle) onToggle(); });
    const label = h("label", { class: "fig-check lab-std-badge", title: (a.demo ? "Local demo standard (not a Lab Pass). Reset it in Lab Key & Backup. " : "Lab Pass from " + a.org + ". ") + "Switch off to export with Xook's default style." },
      box, "Lab Standard Active: ", h("b", null, a.org));
    return label;
  }

  XK.figureStandard = { FONTS, FONT_LABELS, OKABE, DEFAULT_STANDARD, resolve, current, enabled, setEnabled, applyToSVG, badge };
})(typeof globalThis !== "undefined" ? globalThis : this);
