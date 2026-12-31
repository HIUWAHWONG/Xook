/*
 * Xook - XK.sampleLoader: the one "Try Sample Data" / "Clear" bar for analysis tools.
 *
 * A tool passes `sample: { id, load, clear, tip }` to XK.figui.frame. `load` fills the tool with an
 * illustrative dataset and runs its normal calculation path; `clear` restores empty inputs. The bar sits
 * at the top of the result panel together with a one-line tip on reading the output and exporting it.
 * The tip can be dismissed; the choice is kept per tool in localStorage behind safe parsing.
 *
 * All sample numbers are illustrative, never measurements.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const KEY = "xk.sampleTip";

  function readHidden() {
    try {
      const v = JSON.parse(root.localStorage.getItem(KEY) || "{}");
      return v && typeof v === "object" && !Array.isArray(v) ? v : {};
    } catch (e) { return {}; }
  }
  function writeHidden(id) {
    try { const v = readHidden(); v[id] = 1; root.localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* storage unavailable */ }
  }

  /** Build the bar. Returns a detached element, or null when the options are unusable. */
  function bar(opts) {
    const h = XK.ui && XK.ui.h;
    if (!opts || typeof opts.load !== "function" || !h) return null;
    const id = String(opts.id || "tool");
    const tryBtn = h("button", { type: "button", class: "btn sample-try", "data-sample": "load" }, "Try Sample Data");
    const clearBtn = h("button", { type: "button", class: "btn sample-clear", "data-sample": "clear" }, "Clear");
    const say = (m) => { if (XK.toast) XK.toast(m); };
    tryBtn.addEventListener("click", () => { opts.load(); wrap.classList.add("is-loaded"); say("Sample data loaded"); });
    clearBtn.addEventListener("click", () => { if (typeof opts.clear === "function") opts.clear(); wrap.classList.remove("is-loaded"); say("Inputs cleared"); });
    const wrap = h("div", { class: "sample-bar", "data-sample-bar": id }, h("div", { class: "sample-actions" }, tryBtn, typeof opts.clear === "function" ? clearBtn : null));
    if (opts.tip && !readHidden()[id]) {
      const close = h("button", { type: "button", class: "sample-tip-close", "aria-label": "Hide tip", title: "Hide tip" }, XK.ui.glyph("close", 12));
      const tip = h("p", { class: "sample-tip" }, XK.ui.glyph("info", 14), h("span", { class: "sample-tip-text" }, opts.tip), close);
      close.addEventListener("click", () => { writeHidden(id); tip.remove(); });
      wrap.appendChild(tip);
    }
    return wrap;
  }

  XK.sampleLoader = { bar, KEY };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.sampleLoader;
})(typeof globalThis !== "undefined" ? globalThis : this);
