/*
 * Xook - Lab Pass interface: the "Lab Pass" tab of Lab Key & Backup (member view and a collapsed Owner
 * console), the invite review step and the printable QR poster. Logic lives in XK.labAuth; nothing here
 * sends data anywhere. Icons are 14px monochrome line art. Every tool stays usable without a pass.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const A = () => XK.labAuth;
  const h = (...a) => XK.ui.h(...a);

  const svg = (d) => '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + d + "</svg>";
  const ICON = {
    badge: svg('<path d="M8 1.8 13 3.6v4c0 3-2 5.2-5 6.6-3-1.4-5-3.6-5-6.6v-4z"/><path d="M6 7.6h4M6 9.8h2.6"/>'),
    print: svg('<path d="M4.5 6V2.5h7V6M4.5 11.5h-2V6h11v5.5h-2"/><rect x="4.5" y="9" width="7" height="4.5"/>'),
  };
  const icon = (n) => h("span", { class: "lm-ico", "aria-hidden": "true", html: ICON[n] });

  const ROLE_LABEL = { MEMBER: "Member", LAB_ADMIN: "Lab admin" };
  const fmtDate = (ms) => new Date(ms).toISOString().slice(0, 10);
  const say = (m) => { if (XK.toast) XK.toast(m); };
  const VERDICT_TEXT = {
    revoked: "This pass or its key has been revoked by the lab.",
    expired: "This pass has expired. Ask your lab for a new one.",
    invalid: "This pass could not be verified.",
  };

  // State that lives while the page is open. The private key is held here only, never stored.
  let session = null;      // { privateJwk, publicJwk, org }
  let pending = null;      // { v, verdict } waiting for the person to review it
  let lastIssued = null;   // the most recent pass signed in this console

  /** Verifies and queues a pass for review (used by the paste box and by #pass= links). */
  async function submit(text) {
    const v = await A().verifyPass(text);
    if (!v.ok) { pending = { error: v.error }; return pending; }
    pending = { v, verdict: A().assess(v, await A().fetchRevoked()) };
    return pending;
  }
  /** Opens the Lab Pass tab with a pass ready to review (a #pass= invite link). */
  async function review(text) {
    await submit(text);
    if (XK.labMemoryUI) XK.labMemoryUI.openKeyDrawer("pass");
  }

  // ---------- the sidebar chip: who the active pass belongs to ----------
  function chip() {
    const el = h("button", { type: "button", class: "lp-chip", hidden: true, title: "Lab Pass" });
    const sync = (a) => {
      el.hidden = !a;
      if (a) { el.textContent = ""; el.append(icon("badge"), h("span", null, a.org)); el.title = "Lab Pass: " + a.org + " (" + (ROLE_LABEL[a.role] || a.role) + ", valid until " + fmtDate(a.expiresAt) + ")"; }
    };
    el.addEventListener("click", () => XK.labMemoryUI && XK.labMemoryUI.openKeyDrawer("pass"));
    sync(A().active()); A().onChange(sync);
    return el;
  }

  // ---------- the tab ----------
  function pane(ctx) {
    const wrap = h("div", { class: "lm-pane" });
    const render = () => { wrap.textContent = ""; wrap.append(memberSection(ctx, render), ownerSection(ctx, render)); };
    render();
    return wrap;
  }

  function memberSection(ctx, rerender) {
    const sec = h("section", { class: "lm-sec" }, h("h3", null, "Lab Pass"));
    const msg = h("p", { class: "lm-msg is-err", role: "alert", hidden: true });
    const act = A().active();
    if (act) {
      sec.append(h("div", { class: "lp-card" },
        h("div", { class: "lp-org", title: act.org }, icon("badge"), h("b", null, act.org)),
        h("div", { class: "lp-meta" }, (ROLE_LABEL[act.role] || act.role) + " \u00b7 valid until " + fmtDate(act.expiresAt)),
        h("div", { class: "lp-fp", title: "Key fingerprint" }, "Key " + A().fingerprintLabel(act.fingerprint, 4)),
        h("div", { class: "lp-meta" }, "Figure standard: " + standardSummary(act.standard))));
      const off = h("button", { type: "button", class: "lm-btn" }, "Remove pass");
      off.addEventListener("click", () => { A().deactivate(); rerender(); });
      sec.append(h("div", { class: "lm-row" }, off),
        h("p", { class: "lm-help" }, "Applied to figure exports and palettes. Switch it off per figure under Style, Lab Standard Active."));
    } else {
      sec.append(h("p", { class: "lm-help" }, "Optional. Every Xook tool works without a pass. A pass from your lab applies its figure standard (font, sizes, palette, resolution) to your exports."));
    }
    if (pending) sec.append(reviewCard(rerender));
    const input = h("input", { type: "text", class: "lm-input", placeholder: "XOOK-PASS-\u2026 or an invite link", autocomplete: "off", spellcheck: "false", "aria-label": "Lab Pass or invite link" });
    const go = h("button", { type: "button", class: "lm-btn is-primary" }, "Review Pass");
    const run = async () => {
      msg.hidden = true;
      if (!input.value.trim()) { msg.textContent = "Paste a pass or an invite link first."; msg.hidden = false; return; }
      await submit(input.value); rerender();
    };
    go.addEventListener("click", run);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") run(); });
    sec.append(h("div", { class: "lm-row lm-mail" }, input, go), msg);
    const pinned = A().pins();
    if (pinned.length) {
      const list = h("div", { class: "lp-pins" }, h("div", { class: "lp-meta" }, "Trusted lab keys"));
      pinned.forEach((p) => {
        const x = h("button", { type: "button", class: "lm-btn", "aria-label": "Forget " + p.org }, "Forget");
        x.addEventListener("click", () => { A().forget(p.fp); rerender(); });
        list.append(h("div", { class: "lp-pin" }, h("span", { class: "lp-pin-t", title: p.org }, p.org), h("code", null, A().fingerprintLabel(p.fp, 4)), x));
      });
      sec.append(list);
    }
    return sec;
  }

  function standardSummary(s) {
    const pal = Array.isArray(s.p) ? "custom palette" : "Okabe-Ito palette";
    return (XK.figureStandard ? XK.figureStandard.FONT_LABELS[s.f] : s.f) + ", " + s.tk + "/" + s.lb + " px, " + s.ax + " px axes, " + pal + ", " + s.d + " dpi";
  }

  function reviewCard(rerender) {
    const p = pending;
    const card = h("div", { class: "lp-card lp-review" });
    if (p.error) {
      card.append(h("p", { class: "lm-msg is-err", role: "alert" }, p.error));
      card.append(dismiss(rerender)); return card;
    }
    const v = p.v;
    card.append(h("div", { class: "lp-org", title: v.org }, icon("badge"), h("b", null, v.org)),
      h("div", { class: "lp-meta" }, (ROLE_LABEL[v.role] || v.role) + " \u00b7 valid until " + fmtDate(v.expiresAt)),
      h("div", { class: "lp-fp" }, "Key " + A().fingerprintLabel(v.fingerprint, 8)),
      h("div", { class: "lp-meta" }, "Figure standard: " + standardSummary(v.standard)));
    if (VERDICT_TEXT[p.verdict]) { card.append(h("p", { class: "lm-msg is-err", role: "alert" }, VERDICT_TEXT[p.verdict]), dismiss(rerender)); return card; }
    const row = h("div", { class: "lm-row" });
    if (p.verdict === "trusted") {
      const use = h("button", { type: "button", class: "lm-btn is-primary" }, "Apply Pass");
      use.addEventListener("click", async () => { if (await A().activate(v)) { pending = null; say("Lab Pass applied: " + v.org); } rerender(); });
      row.append(use);
    } else {
      const changed = p.verdict === "key-changed";
      card.append(h("p", { class: changed ? "lm-msg is-err" : "lm-help", role: changed ? "alert" : null },
        changed ? "A different key already signs passes for \u201c" + v.org + "\u201d. Only continue if your lab told you its key changed."
          : "First time you see this key. Compare the fingerprint with your PI before you trust it; the pass proves the key signed it, not who owns the key."));
      const go = h("button", { type: "button", class: "lm-btn is-primary" }, changed ? "Replace Key and Apply" : "Trust Key and Apply");
      go.addEventListener("click", async () => {
        A().trust(v, changed);
        if (await A().activate(v)) { pending = null; say("Lab Pass applied: " + v.org); }
        rerender();
      });
      row.append(go);
    }
    row.append(dismiss(rerender));
    card.append(row);
    return card;
  }
  function dismiss(rerender) {
    const b = h("button", { type: "button", class: "lm-btn" }, "Dismiss");
    b.addEventListener("click", () => { pending = null; rerender(); });
    return b;
  }

  // ---------- owner console ----------
  function ownerSection(ctx, rerender) {
    const det = h("details", { class: "lp-owner" }, h("summary", null, "Owner console (PI or lab admin)"));
    const body = h("div", { class: "lp-owner-body" });
    det.append(body);
    const err = h("p", { class: "lm-msg is-err", role: "alert", hidden: true });
    const ok = h("p", { class: "lm-msg", role: "status", hidden: true });
    const fail = (e) => { ok.hidden = true; err.textContent = e && e.message ? e.message : String(e); err.hidden = false; };
    const good = (t) => { err.hidden = true; ok.textContent = t; ok.hidden = false; };

    // 1. Key
    const keyState = h("p", { class: "lm-help" });
    const showKey = () => { keyState.textContent = session ? "Signing key ready. Fingerprint " + A().fingerprintLabel(session.fp || "", 8) : "No signing key loaded. Generate one, or load your .xookkey file."; };
    const pass1 = h("input", { type: "password", class: "lm-input", autocomplete: "new-password", placeholder: "Key passphrase (10+ characters)", "aria-label": "Key passphrase" });
    const gen = h("button", { type: "button", class: "lm-btn" }, "Generate Key Pair");
    const save = h("button", { type: "button", class: "lm-btn" }, "Download .xookkey");
    const file = h("input", { type: "file", accept: ".xookkey,application/json", hidden: true, "data-no-remember": "", "aria-label": "Load a .xookkey file" });
    const load = h("button", { type: "button", class: "lm-btn" }, "Load .xookkey");
    const setSession = async (k) => { session = Object.assign({}, k); session.fp = await A().fingerprint(A().publicRaw(k.publicJwk)); showKey(); };
    gen.addEventListener("click", async () => {
      try { await setSession(await A().generateKeyPair()); good("New key pair created in this browser. Download the .xookkey file now; it cannot be recovered."); } catch (e) { fail(e); }
    });
    save.addEventListener("click", async () => {
      try {
        if (!session) throw new Error("Generate or load a key first.");
        const text = await A().exportKeyFile(session.privateJwk, session.publicJwk, pass1.value, orgIn.value);
        download("xook-lab-" + (A().cleanOrg(orgIn.value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "key") + ".xookkey", text);
        good("Key file downloaded. Keep it and its passphrase private; Xook cannot recover either.");
      } catch (e) { fail(e); }
    });
    load.addEventListener("click", () => file.click());
    file.addEventListener("change", () => {
      const f = file.files[0]; file.value = "";
      if (!f) return;
      if (f.size > 16384) return fail(new Error("That file is too large to be a Xook key file."));
      const r = new FileReader();
      r.onload = async () => { try { const k = await A().importKeyFile(String(r.result), pass1.value); await setSession(k); if (k.org) orgIn.value = k.org; good("Key loaded."); } catch (e) { fail(e); } };
      r.readAsText(f);
    });

    // 2. Pass details
    const orgIn = h("input", { type: "text", class: "lm-input", maxlength: "60", placeholder: "Organisation name, e.g. Smith Lab", "aria-label": "Organisation name" });
    const role = h("select", { class: "lm-input", "aria-label": "Role" }, A().ROLES.map((r) => h("option", { value: r }, ROLE_LABEL[r])));
    const days = h("select", { class: "lm-input", "aria-label": "Valid for" },
      [["90", "90 days"], ["180", "180 days"], ["365", "1 year"], ["730", "2 years"]].map(([v, l]) => h("option", { value: v }, l)));
    days.value = "365";
    const font = h("select", { class: "lm-input", "aria-label": "Figure font" },
      A().FONT_KEYS.map((k) => h("option", { value: k }, XK.figureStandard ? XK.figureStandard.FONT_LABELS[k] : k)));
    const num = (label, val, min, max, step) => h("input", { type: "number", class: "lm-input", value: String(val), min: String(min), max: String(max), step: String(step), "aria-label": label });
    const tick = num("Tick label size (px)", 11, 6, 24, 0.5), lab = num("Axis title size (px)", 12, 6, 28, 0.5), axis = num("Axis stroke (px)", 1.25, 0.5, 3, 0.25);
    const pal = h("select", { class: "lm-input", "aria-label": "Palette" }, h("option", { value: "okabe" }, "Okabe-Ito (colour-blind safe)"), h("option", { value: "custom" }, "Custom colours"));
    const custom = h("input", { type: "text", class: "lm-input", placeholder: "#0072B2, #E69F00, #009E73, \u2026", hidden: true, "aria-label": "Custom palette hex colours", spellcheck: "false" });
    pal.addEventListener("change", () => { custom.hidden = pal.value !== "custom"; });
    const dpi = h("select", { class: "lm-input", "aria-label": "PNG resolution" }, A().DPI_CHOICES.map((d) => h("option", { value: String(d) }, d + " dpi")));
    const field = (t, el) => h("label", { class: "lp-field" }, h("span", null, t), el);

    // 3. Sign and share
    const mailRow = h("div", { class: "lm-row lm-mail", hidden: true });
    const out = h("textarea", { class: "lm-input lp-out", readonly: "", rows: "3", "aria-label": "Signed Member Pass", "data-no-remember": "", hidden: true });
    const shareRow = h("div", { class: "lm-row", hidden: true });
    const sign = h("button", { type: "button", class: "lm-btn is-primary" }, "Sign Member Pass");
    sign.addEventListener("click", async () => {
      try {
        if (!session) throw new Error("Generate or load a signing key first.");
        let p = "okabe";
        if (pal.value === "custom") {
          p = custom.value.split(/[\s,;]+/).filter(Boolean);
          if (p.length < 2 || p.some((c) => !/^#[0-9a-fA-F]{6}$/.test(c))) throw new Error("Custom palette: enter at least two colours as #RRGGBB, separated by commas.");
        }
        const text = await A().signPass({ privateJwk: session.privateJwk, publicJwk: session.publicJwk, orgName: orgIn.value, role: role.value,
          expiresAt: Date.now() + Number(days.value) * 86400000,
          standard: { f: font.value, tk: +tick.value, lb: +lab.value, ax: +axis.value, p, d: +dpi.value } });
        const v = await A().verifyPass(text);
        lastIssued = v; out.value = text; out.hidden = false; shareRow.hidden = false; mailRow.hidden = false;
        good("Pass signed (id " + v.id + "). Share it with your lab; it carries no secret.");
      } catch (e) { fail(e); }
    });
    const copy = (label, get) => {
      const b = h("button", { type: "button", class: "lm-btn" }, label);
      b.addEventListener("click", async () => { if (!lastIssued) return; const ok1 = await ctx.copyText(get()); ctx.flash(b, ok1 ? "Copied!" : "Copy failed"); });
      return b;
    };
    const mailIn = h("input", { type: "email", class: "lm-input", placeholder: "member@lab.org", autocomplete: "email", "aria-label": "Member e-mail address" });
    const mailBtn = h("button", { type: "button", class: "lm-btn" }, "Email Invite");
    mailBtn.addEventListener("click", () => {
      if (!lastIssued) return;
      if (!A().isEmail(mailIn.value)) return fail(new Error("Enter a valid e-mail address."));
      err.hidden = true;
      root.location.href = A().mailtoInvite(mailIn.value, lastIssued, A().inviteLink(lastIssued.pass, root.location));
    });
    const poster = h("button", { type: "button", class: "lm-btn" }, icon("print"), "Print Lab QR Poster");
    poster.addEventListener("click", () => { if (lastIssued) printPoster(lastIssued, root.location); });
    mailRow.append(mailIn, mailBtn);
    shareRow.append(copy("Copy Pass", () => lastIssued.pass), copy("Copy Invite Link", () => A().inviteLink(lastIssued.pass, root.location)), poster);

    body.append(
      h("p", { class: "lm-help" }, "Sign passes for your lab offline. The private key stays in this browser tab and is saved only as a passphrase-protected .xookkey file you keep."),
      keyState, h("div", { class: "lm-row lm-mail" }, pass1), h("div", { class: "lm-row" }, gen, save, load), file,
      h("h3", { class: "lp-h" }, "Member Pass"),
      field("Organisation", orgIn), h("div", { class: "lp-grid" }, field("Role", role), field("Valid for", days)),
      h("h3", { class: "lp-h" }, "Lab Figure Standard"),
      h("div", { class: "lp-grid" }, field("Font", font), field("PNG resolution", dpi), field("Tick labels (px)", tick), field("Axis titles (px)", lab),
        field("Axis and tick stroke (px)", axis), field("Palette", pal)),
      custom,
      h("div", { class: "lm-row" }, sign), err, ok, out, shareRow, mailRow,
      h("p", { class: "lm-help" }, "To revoke a pass or key, add its id or fingerprint to labs/revoked.json in the Xook site files. Revocation needs a connection; offline copies keep working until the pass expires."));
    showKey();
    return det;
  }
  function download(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = h("a", { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  // ---------- the printable QR poster ----------
  /** Builds the poster markup (also used by the tests). Returns an SVG string for the QR, or "" when the link is too long. */
  function qrSvg(link) {
    try {
      const q = XK.qr.encode(link);
      return '<svg viewBox="-2 -2 ' + (q.size + 4) + " " + (q.size + 4) + '" shape-rendering="crispEdges" role="img" aria-label="QR code for the lab invite link"><rect x="-2" y="-2" width="' + (q.size + 4) + '" height="' + (q.size + 4) + '" fill="#fff"/><path d="' + XK.qr.pathData(q) + '" fill="#000"/></svg>';
    } catch (e) { return ""; }
  }
  function printPoster(v, loc) {
    const link = A().inviteLink(v.pass, loc);
    const qr = qrSvg(link);
    const poster = h("div", { class: "xk-poster" },
      h("h1", null, v.org), h("p", { class: "xk-poster-sub" }, "Lab figure standard on Xook"),
      qr ? h("div", { class: "xk-poster-qr", html: qr }) : h("p", { class: "xk-poster-long" }, "This pass is too long for a QR code. Open Xook, choose Lab Key, then Lab Pass, and paste the pass below."),
      h("p", null, qr ? "Scan with a phone camera, or open the link below, to review and apply the pass." : ""),
      h("p", { class: "xk-poster-link" }, qr ? link : v.pass),
      h("p", { class: "xk-poster-meta" }, (ROLE_LABEL[v.role] || v.role) + " pass \u00b7 valid until " + fmtDate(v.expiresAt)),
      h("p", { class: "xk-poster-meta" }, "Key fingerprint " + A().fingerprintLabel(v.fingerprint, 8)),
      h("p", { class: "xk-poster-note" }, "Every Xook tool is free with or without this pass. The pass only applies the lab figure standard to exports. Research Use Only."));
    document.body.appendChild(poster);
    document.body.classList.add("xk-poster-mode");
    const done = () => { document.body.classList.remove("xk-poster-mode"); poster.remove(); root.removeEventListener("afterprint", done); };
    root.addEventListener("afterprint", done);
    setTimeout(() => { try { root.print(); } catch (e) { done(); } }, 60);
  }

  XK.labAuthUI = { pane, chip, review, submit, qrSvg, printPoster };
})(typeof globalThis !== "undefined" ? globalThis : this);
