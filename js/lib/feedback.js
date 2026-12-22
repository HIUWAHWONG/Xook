/*
 * Xook - quick feedback modal and the home page testimonial banner.
 *
 * The form posts JSON straight to Web3Forms (no Xook server, no account). The access key is a public
 * form key by design: it can only deliver mail to its owner. The pure parts (payload, submit,
 * rotation) take their dependencies as arguments so they can be tested without a browser.
 */
(function (root) {
  "use strict";
  const XK = root.XK = root.XK || {};

  const ENDPOINT = "https://api.web3forms.com/submit";
  const ACCESS_KEY = "a23e0f2a-b75a-4c1d-97d8-fecf8859842a";
  const ANON = "Anonymous Researcher";
  const MAX_COMMENT = 2000;
  const ROTATE_MS = 7000;
  const TIMEOUT_MS = 10000;

  /** The three kinds of feedback, with monochrome line icons (stroke follows the text colour). */
  const KINDS = [
    { id: "helpful", label: "Helpful", icon: '<path d="M6 8.5V14H3.5V8.5H6zM6 9l2.6-5.2c1 0 1.7.8 1.5 1.8L9.7 7.5h3.1c.9 0 1.5.8 1.3 1.6l-.9 3.8c-.2.7-.8 1.1-1.5 1.1H6"/>' },
    { id: "love", label: "Love it", icon: '<path d="M8 13.6S2.4 10.3 2.4 6.2a2.9 2.9 0 0 1 5.6-1 2.9 2.9 0 0 1 5.6 1c0 4.1-5.6 7.4-5.6 7.4z"/>' },
    { id: "idea", label: "Idea / Issue", icon: '<path d="M6 12.5h4M6.6 14.2h2.8M8 1.8a4.2 4.2 0 0 0-2.2 7.8c.4.3.6.7.6 1.1v.3h3.2v-.3c0-.4.2-.8.6-1.1A4.2 4.2 0 0 0 8 1.8z"/>' },
  ];

  const clean = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim();

  /** Build the Web3Forms JSON body, or { error } when the comment is empty. */
  function buildPayload(input) {
    const comment = String((input && input.comment) || "").trim().slice(0, MAX_COMMENT);
    if (!comment) return { error: "Please add a short comment." };
    const kind = KINDS.find((k) => k.id === (input && input.kind)) || KINDS[0];
    const name = clean(input && input.name).slice(0, 80) || ANON;
    return { payload: {
      access_key: ACCESS_KEY, subject: "New Xook Researcher Feedback", from_name: "Xook Feedback Widget",
      botcheck: false, name, type: kind.label, message: comment,
      page: String((input && input.page) || "") } };
  }

  /**
   * Send the feedback. Resolves to { ok:true } or { ok:false, reason: "invalid" | "offline" | "rejected" | "spam" }.
   * A filled honeypot is reported as success-looking "spam" so a bot learns nothing, and nothing is sent.
   */
  async function submit(input, fetchFn) {
    if (input && input.botcheck) return { ok: false, reason: "spam" };
    const built = buildPayload(input);
    if (built.error) return { ok: false, reason: "invalid", message: built.error };
    const f = fetchFn || (root.fetch && root.fetch.bind(root));
    if (!f) return { ok: false, reason: "offline" };
    try {
      const ctl = typeof AbortController === "function" ? new AbortController() : null;
      const timer = ctl ? setTimeout(() => ctl.abort(), TIMEOUT_MS) : null;
      let res;
      try {
        res = await f(ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(built.payload), signal: ctl ? ctl.signal : undefined });
      } finally { if (timer) clearTimeout(timer); }
      let data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      return res.ok && (!data || data.success !== false) ? { ok: true } : { ok: false, reason: "rejected" };
    } catch (e) {
      return { ok: false, reason: "offline" };
    }
  }

  /** Index of the next testimonial, wrapping around. */
  const nextIndex = (i, n) => (n > 0 ? (i + 1) % n : 0);

  // ---------- DOM (browser only) ----------
  function icon(inner, size) {
    const s = size || 16;
    return '<svg viewBox="0 0 16 16" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + "</svg>";
  }
  const ICON_CHAT = icon('<path d="M2.5 3.5h11v7h-6L4.5 13v-2.5h-2z"/>');
  const ICON_CHECK = icon('<circle cx="8" cy="8" r="6"/><path d="M5.5 8.2l1.8 1.8 3.2-3.6"/>', 14);
  const ICON_QUOTE = icon('<path d="M3 11V8.2C3 6 4.2 4.6 6 4.2M9 11V8.2c0-2.2 1.2-3.6 3-4"/>', 22);

  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const k of Object.keys(attrs || {})) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k === "html") n.innerHTML = v; else n.setAttribute(k, v === true ? "" : v);
    }
    for (const c of kids.flat()) if (c != null) n.append(c.nodeType ? c : document.createTextNode(String(c)));
    return n;
  }

  let overlay = null, lastFocus = null;

  function close() {
    if (!overlay) return;
    overlay.remove(); overlay = null;
    document.removeEventListener("keydown", onKey, true);
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function onKey(e) {
    if (e.key === "Escape") { e.stopPropagation(); close(); return; }
    if (e.key !== "Tab" || !overlay) return;
    const f = Array.from(overlay.querySelectorAll("button, textarea, input:not([hidden])")).filter((x) => !x.disabled && x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  /** Open the feedback modal. Safe to call twice; the second call just refocuses. */
  function open() {
    if (overlay) { const t = overlay.querySelector("textarea"); if (t) t.focus(); return overlay; }
    lastFocus = document.activeElement;
    let kind = KINDS[0].id;
    const status = el("p", { class: "fb-status", role: "status", "aria-live": "polite" });
    const comment = el("textarea", { id: "fb-comment", name: "message", rows: "4", required: true, maxlength: String(MAX_COMMENT), placeholder: "What worked well at the bench, or what tool should we build next?", "data-no-remember": true });
    const name = el("input", { id: "fb-name", type: "text", name: "name", maxlength: "80", autocomplete: "name", placeholder: "Name & Role (optional, e.g. Alex R., PhD Student)", "data-no-remember": true });
    const bot = el("input", { type: "checkbox", name: "botcheck", tabindex: "-1", autocomplete: "off", "aria-hidden": "true" });
    const botWrap = el("div", { class: "fb-hp", "aria-hidden": "true" }, bot);
    const pills = KINDS.map((k, i) => {
      const b = el("button", { type: "button", class: "fb-pill" + (i === 0 ? " is-on" : ""), role: "radio", "aria-checked": i === 0 ? "true" : "false", "data-kind": k.id },
        el("span", { class: "fb-pill-ico", html: icon(k.icon) }), k.label);
      b.addEventListener("click", () => {
        kind = k.id;
        pills.forEach((p) => { const on = p === b; p.classList.toggle("is-on", on); p.setAttribute("aria-checked", on ? "true" : "false"); });
      });
      return b;
    });
    const send = el("button", { type: "submit", class: "btn btn-primary fb-send" }, "Send feedback");
    const cancel = el("button", { type: "button", class: "btn fb-cancel" }, "Cancel");
    const form = el("form", { class: "fb-form", novalidate: true },
      el("div", { class: "fb-pills", role: "radiogroup", "aria-label": "Type of feedback" }, pills),
      el("label", { class: "fb-label", for: "fb-comment" }, "Your comment"), comment,
      el("label", { class: "fb-label", for: "fb-name" }, "Name & lab role"), name,
      botWrap, status, el("div", { class: "fb-actions" }, cancel, send));
    const card = el("div", { class: "fb-card", role: "dialog", "aria-modal": "true", "aria-labelledby": "fb-title" },
      el("button", { type: "button", class: "fb-x", "aria-label": "Close" }, "\u00d7"),
      el("h2", { id: "fb-title", class: "fb-title" }, "Share feedback"),
      el("p", { class: "fb-sub" }, "A line from the bench helps more than you think. Nothing else is collected."), form);
    overlay = el("div", { class: "fb-overlay" }, card);

    overlay.addEventListener("mousedown", (e) => { if (e.target === overlay) close(); });
    card.querySelector(".fb-x").addEventListener("click", close);
    cancel.addEventListener("click", close);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      status.className = "fb-status"; status.textContent = "";
      send.disabled = true; send.textContent = "Sending\u2026"; card.setAttribute("aria-busy", "true");
      const r = await submit({ kind, comment: comment.value, name: name.value, botcheck: bot.checked, page: String(location.hash || "") });
      card.removeAttribute("aria-busy");
      if (!overlay) return;
      if (r.ok || r.reason === "spam") {
        card.replaceChildren(el("div", { class: "fb-thanks" },
          el("span", { class: "fb-thanks-ico", html: icon('<circle cx="8" cy="8" r="6.5"/><path d="M5.2 8.3l2 2 3.6-4"/>', 28) }),
          el("h2", { class: "fb-title", id: "fb-title" }, "Thank you"),
          el("p", { class: "fb-sub" }, "Your note reached the Xook team. We read every one."),
          el("button", { type: "button", class: "btn btn-primary fb-done" }, "Done")));
        card.querySelector(".fb-done").addEventListener("click", close);
        card.querySelector(".fb-done").focus();
        return;
      }
      send.disabled = false; send.textContent = "Send feedback";
      status.className = "fb-status is-err";
      status.textContent = r.reason === "invalid" ? r.message
        : r.reason === "offline" ? "You seem to be offline. Your comment is still here; please try again when you are back on the network."
        : "The feedback service did not accept that. Please try again in a moment, or open an issue on GitHub.";
      if (r.reason === "invalid") comment.focus();
    });
    document.body.appendChild(overlay);
    document.addEventListener("keydown", onKey, true);
    comment.focus();
    return overlay;
  }

  /** The sidebar entry: a quiet text button with a chat-bubble line icon. */
  function sidebarButton() {
    const b = el("button", { type: "button", class: "feedback-btn", title: "Share feedback or an idea" },
      el("span", { class: "feedback-ico", html: ICON_CHAT }), "Feedback");
    b.addEventListener("click", open);
    return b;
  }

  /** The home page banner: one card at a time, cross-fading every 7 s, paused on hover or focus. */
  function banner(list) {
    const items = (list || XK.testimonials || []).filter((t) => t && t.quote);
    if (!items.length) return null;
    const cards = items.map((t, i) => el("figure", { class: "tm-card" + (i === 0 ? " is-on" : ""), "aria-hidden": i === 0 ? "false" : "true" },
      el("blockquote", { class: "tm-quote" }, "\u201c" + t.quote + "\u201d"),
      el("figcaption", { class: "tm-by" }, el("span", { class: "tm-check", title: "Verified researcher", html: ICON_CHECK }),
        el("span", { class: "tm-author" }, t.author), t.role ? el("span", { class: "tm-role" }, t.role) : null)));
    const dots = items.map((t, i) => el("button", { type: "button", class: "tm-dot" + (i === 0 ? " is-on" : ""), "aria-label": "Show testimonial " + (i + 1) }));
    const stage = el("div", { class: "tm-stage" }, cards);
    const review = el("button", { type: "button", class: "tm-review" }, "+ Leave a review");
    review.addEventListener("click", open);
    const root_ = el("section", { class: "tm-banner", "aria-label": "What researchers say" },
      el("span", { class: "tm-mark", "aria-hidden": "true", html: ICON_QUOTE }), stage,
      el("div", { class: "tm-side" }, review, items.length > 1 ? el("div", { class: "tm-dots" }, dots) : null));
    let cur = 0, paused = false, timer = null;
    const show = (i) => {
      cur = i;
      cards.forEach((c, k) => { c.classList.toggle("is-on", k === i); c.setAttribute("aria-hidden", k === i ? "false" : "true"); });
      dots.forEach((d, k) => d.classList.toggle("is-on", k === i));
    };
    dots.forEach((d, i) => d.addEventListener("click", () => show(i)));
    if (items.length > 1) {
      const stop = () => { clearInterval(timer); timer = null; };
      const start = () => { stop(); timer = setInterval(() => {
        if (!root_.isConnected) { stop(); return; }
        if (!paused) show(nextIndex(cur, items.length));
      }, ROTATE_MS); };
      root_.addEventListener("mouseenter", () => { paused = true; });
      root_.addEventListener("mouseleave", () => { paused = false; });
      root_.addEventListener("focusin", () => { paused = true; });
      root_.addEventListener("focusout", () => { paused = false; });
      start();
    }
    return root_;
  }

  XK.feedback = { ENDPOINT, ACCESS_KEY, ROTATE_MS, KINDS, buildPayload, submit, nextIndex, open, close, isOpen: () => !!overlay, sidebarButton, banner };
})(typeof globalThis !== "undefined" ? globalThis : this);
