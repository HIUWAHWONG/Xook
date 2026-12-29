/* Solve-for lock: a small target icon beside each variable of an equation card.
 * Clicking one makes that variable the unknown; the tool keeps its own arithmetic and only reacts to onSolve(key). */
(function (XK) {
  "use strict";
  const ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true" focusable="false">'
    + '<circle cx="8" cy="8" r="4.5"/><path d="M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3"/></svg>';

  /**
   * attach({ vars: [{ key, field, name }], solved, onSolve(key) }) -> { set(key), get() }
   * `field` is an XK.ui.numberField; `name` is the short variable name used in the tooltip ("V1", "C2", "Force").
   * The solved field is shown as an output: class `is-solved`, and (unless lockInput is false) input disabled with placeholder "calculated".
   */
  function attach(opts) {
    let solved = opts.solved || null;
    const buttons = {};
    for (const v of opts.vars) {
      const label = v.field.el.querySelector("label");
      if (!label) continue;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "eq-lock";
      b.title = "Solve for " + v.name;
      b.setAttribute("aria-label", "Solve for " + v.name);
      b.innerHTML = ICON;
      b.addEventListener("click", (e) => { e.preventDefault(); if (solved !== v.key) { set(v.key); if (opts.onSolve) opts.onSolve(v.key); } });
      label.classList.add("eq-label");
      label.appendChild(b);
      buttons[v.key] = b;
    }
    function paint() {
      for (const v of opts.vars) {
        const on = v.key === solved, b = buttons[v.key];
        v.field.el.classList.toggle("is-solved", on);
        if (opts.lockInput !== false) v.field.input.disabled = on;
        if (on && opts.lockInput !== false) { v.field.input.dataset.ph = v.field.input.placeholder; v.field.input.placeholder = "calculated"; }
        else if (opts.lockInput !== false && v.field.input.dataset.ph !== undefined) { v.field.input.placeholder = v.field.input.dataset.ph; delete v.field.input.dataset.ph; }
        if (b) { b.setAttribute("aria-pressed", on ? "true" : "false"); b.classList.toggle("on", on); }
      }
    }
    function set(key) { solved = key; paint(); }
    paint();
    return { set, get: () => solved };
  }

  XK.equationLock = { attach };
})(window.XK);
