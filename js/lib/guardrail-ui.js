/*
 * Xook - Bench Guardrail Banner: the one renderer for every warning a tool raises.
 *
 * Three tiers, each a quiet tinted strip with a 14px icon:
 *   error - the numbers cannot be right (C2 > C1, negative water, NaN); downstream exports are locked
 *   warn  - the math is right but the bench will punish it (under 1 uL, a well that overflows, Ct > 35)
 *   info  - something the tool cleaned up for you (a stripped FASTA header, an auto-filled value)
 * A warning may carry a one-click fix ({fixLabel, onFix}); the pill sits at the right of the strip.
 * Items are sorted by severity, de-duplicated and capped, so the slot stays calm and scannable.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const MAX_VISIBLE = 3;
  const ORDER = { error: 0, warn: 1, info: 2 };
  const NS = "http://www.w3.org/2000/svg";
  // 14px monochrome icons (stroke = currentColor); one path set per tier.
  const ICONS = {
    error: "M8 1.8 14.6 13.4H1.4zM8 6.2v3.4M8 11.4v.1",
    warn: "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM8 5.2v3.4M8 10.6v.1",
    info: "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM8 7.2v3.6M8 5.1v.1",
  };

  /** "err" and "error" both mean the blocker tier; anything unknown is a warning. */
  function levelOf(v) {
    const s = String(v || "").toLowerCase();
    if (s === "err" || s === "error") return "error";
    if (s === "info" || s === "note") return "info";
    return "warn";
  }
  /** A string, or {level, title, text|message, fixLabel, onFix}, as one normalised item. */
  function normalize(item) {
    if (item == null || item === false || item === "") return null;
    if (typeof item !== "object") return { level: "warn", text: String(item) };
    const text = item.text != null ? item.text : item.message;
    if (text == null && item.title == null) return null;
    return { level: levelOf(item.level), title: item.title || "", text: text == null ? "" : String(text),
      fixLabel: item.fixLabel || "", onFix: typeof item.onFix === "function" ? item.onFix : null };
  }
  /** Normalise, drop repeats, sort error -> warn -> info (stable within a tier). */
  function prepare(items) {
    const seen = new Set(), out = [];
    (items || []).forEach((raw, i) => {
      const it = normalize(raw);
      if (!it) return;
      const key = it.level + "|" + it.title + "|" + it.text;
      if (seen.has(key)) return;
      seen.add(key); it.i = i; out.push(it);
    });
    out.sort((a, b) => ORDER[a.level] - ORDER[b.level] || a.i - b.i);
    return out;
  }
  const hasBlocker = (items) => prepare(items).some((it) => it.level === "error");

  function icon(level) {
    const svg = root.document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 16 16"); svg.setAttribute("width", "14"); svg.setAttribute("height", "14");
    svg.setAttribute("fill", "none"); svg.setAttribute("stroke", "currentColor"); svg.setAttribute("stroke-width", "1.5");
    svg.setAttribute("stroke-linecap", "round"); svg.setAttribute("stroke-linejoin", "round"); svg.setAttribute("aria-hidden", "true");
    svg.classList.add("gr-icon");
    const p = root.document.createElementNS(NS, "path"); p.setAttribute("d", ICONS[level]); svg.appendChild(p);
    return svg;
  }
  function el(tag, cls, text) {
    const e = root.document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  /** One banner. Also exported as XK.renderBenchGuardrail({level, title, message, fixLabel, onFix}). */
  function banner(item) {
    const it = normalize(item);
    if (!it) return null;
    const cls = { error: "is-err", warn: "is-warn", info: "is-info" }[it.level];
    const box = el("div", "bench-alert gr-" + it.level + " " + cls);
    box.setAttribute("role", it.level === "error" ? "alert" : "status");
    box.setAttribute("data-level", it.level);
    box.appendChild(icon(it.level));
    const body = el("span", "gr-body");
    if (it.title) body.appendChild(el("strong", "gr-title", it.title + (it.text ? " " : "")));
    if (it.text) body.appendChild(root.document.createTextNode(it.text));
    box.appendChild(body);
    if (it.fixLabel && it.onFix) {
      const fix = el("button", "gr-fix", it.fixLabel);
      fix.type = "button";
      fix.addEventListener("click", () => {
        fix.disabled = true; fix.textContent = "Applied";
        try { it.onFix(); } catch (e) { fix.disabled = false; fix.textContent = it.fixLabel; }
      });
      box.appendChild(fix);
    }
    if (it.level === "info") {
      const x = el("button", "gr-close", "\u00d7");
      x.type = "button"; x.setAttribute("aria-label", "Dismiss"); x.title = "Dismiss";
      x.addEventListener("click", () => { const host = box.parentNode; box.remove(); if (host && !host.querySelector(".bench-alert") && host.classList.contains("bench-alerts")) host.remove(); });
      box.appendChild(x);
    }
    return box;
  }

  /** The stack: severity order, de-duplicated, the top 3 shown and the rest behind one "+N more" button. */
  function render(items, opts) {
    const list = prepare(items);
    if (!list.length) return null;
    const max = opts && opts.max > 0 ? opts.max : MAX_VISIBLE;
    const stack = el("div", "bench-alerts guardrail-stack");
    stack.setAttribute("data-blocked", list.some((it) => it.level === "error") ? "1" : "0");
    list.slice(0, max).forEach((it) => stack.appendChild(banner(it)));
    const rest = list.slice(max);
    if (rest.length) {
      const more = el("button", "gr-more", "+" + rest.length + " more");
      more.type = "button";
      more.addEventListener("click", () => { rest.forEach((it) => stack.insertBefore(banner(it), more)); more.remove(); });
      stack.appendChild(more);
    }
    return stack;
  }

  /** Disable (or re-enable) the export and hand-off buttons inside a result while a blocker stands. */
  function lock(scope, blocked) {
    if (!scope || !scope.querySelectorAll) return;
    scope.querySelectorAll(".result-actions button, .result-actions a, .tube-save-row button, .formula-log, .pipe-send button").forEach((b) => {
      if (blocked) {
        if (b.getAttribute("data-gr-lock") == null) { b.setAttribute("data-gr-lock", b.disabled ? "0" : "1"); }
        if (b.tagName === "BUTTON") b.disabled = true; else b.setAttribute("aria-disabled", "true");
        b.classList.add("gr-locked");
        b.title = "Resolve the error above first";
      } else if (b.getAttribute("data-gr-lock") === "1") {
        if (b.tagName === "BUTTON") b.disabled = false; else b.removeAttribute("aria-disabled");
        b.classList.remove("gr-locked"); b.removeAttribute("data-gr-lock"); b.removeAttribute("title");
      }
    });
  }

  XK.guardrailUI = { render, banner, prepare, normalize, hasBlocker, lock, MAX_VISIBLE };
  XK.renderBenchGuardrail = banner;
})(typeof globalThis !== "undefined" ? globalThis : this);
