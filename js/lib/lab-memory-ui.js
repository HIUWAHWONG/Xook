/*
 * Xook - Lab Memory interface: the home metadata strip, the two sidebar ghost buttons and the two drawers
 * (Lab Key & Backup, Calculation History). All state lives in XK.labMemory (js/lib/lab-memory.js).
 * Icons are 14px monochrome line art (stroke = currentColor); nothing here sends data anywhere.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const LM = () => XK.labMemory;
  const h = (...a) => XK.ui.h(...a);

  const svg = (d) => '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + d + "</svg>";
  const ICON = {
    shield: svg('<path d="M8 1.8 13 3.6v4c0 3-2 5.2-5 6.6-3-1.4-5-3.6-5-6.6v-4z"/><path d="m5.8 8 1.6 1.6L10.4 6.6"/>'),
    key: svg('<circle cx="5" cy="10.8" r="2.7"/><path d="m7 8.9 6-6M10.6 5.4l1.8 1.8M12.2 3.8l1.4 1.4"/>'),
    clock: svg('<circle cx="8" cy="8" r="6"/><path d="M8 4.6V8l2.3 1.5"/>'),
    close: svg('<path d="m4 4 8 8M12 4l-8 8"/>'),
    repeat: svg('<path d="M3 7V6a2 2 0 0 1 2-2h7M10 1.8 12.2 4 10 6.2M13 9v1a2 2 0 0 1-2 2H4M6 14.2 3.8 12 6 9.8"/>'),
  };
  const icon = (name) => h("span", { class: "lm-ico", "aria-hidden": "true", html: ICON[name] });

  // ---------- entry points ----------
  // ---------- transfer cues (home strip, quick-start pill, first-action nudge) ----------
  const HINT_KEY = "xk.hint.transfer";   // "1" once a transfer key was made or the nudge was closed
  const syncers = [];
  const hintDone = () => { try { return localStorage.getItem(HINT_KEY) === "1"; } catch (e) { return false; } };
  function markHint() {
    try { localStorage.setItem(HINT_KEY, "1"); } catch (e) { /* storage blocked: the nudge just stays closed this tab */ }
    refresh();
  }
  /** Re-evaluate every home cue; called after favorites or presets change. */
  function refresh() { syncers.slice().forEach((f) => { try { f(); } catch (e) { /* a detached node never breaks the page */ } }); }
  const savedCount = () => LM().presetCount() + LM().getFavorites().length;
  /** Short label for the action pill: the active pass org, else the saved count, else a plain call. */
  function transferLabel() {
    const a = XK.labAuth && XK.labAuth.active && XK.labAuth.active();
    if (a && a.org) return "Active: " + a.org + " \u00b7 Transfer \u2192";
    const np = LM().presetCount(), nf = LM().getFavorites().length, n = np + nf;
    if (n) return n + (np && !nf ? (n === 1 ? " Preset" : " Presets") : !np ? (n === 1 ? " Favorite" : " Favorites") : " Saved") + (np && nf ? "" : " Saved") + " \u00b7 Transfer \u2192";
    return "Open Transfer / Restore \u2192";
  }
  const TRANSFER_TIP = "Move your saved units, favorites, and lab recipes between office and wet-bench PCs using a short text key, email link, or .json file\u2014zero login required.";
  /** One quiet line under the hero subtitle. */
  function metaBar() {
    const btn = h("button", { type: "button", class: "lm-meta-btn lm-meta-action", title: TRANSFER_TIP });
    btn.addEventListener("click", () => openKeyDrawer());
    const sync = () => { const t = transferLabel(); btn.textContent = t; btn.title = TRANSFER_TIP; if (t.indexOf("Active:") === 0) btn.title = t.replace(/ \u00b7 Transfer \u2192$/, "") + ". " + TRANSFER_TIP; };
    sync(); syncers.push(sync); LM().onChange(sync);
    if (XK.labAuth && XK.labAuth.onChange) XK.labAuth.onChange(sync);
    const sep = () => h("span", { class: "lm-sep", "aria-hidden": "true" }, "\u00b7");
    return h("div", { class: "lm-meta", role: "group", "aria-label": "Browser-local storage and cross-device transfer" },
      h("span", { class: "lm-meta-item" }, icon("shield"), h("span", null, "100% Browser-Local \u00b7 No Account Needed")),
      sep(),
      h("span", { class: "lm-meta-item lm-meta-key" }, icon("key"), h("span", null, "Cross-Device Transfer Code (XOOK-...) & .json Backup")),
      btn);
  }
  /** Quick-start pill for the home chip row: opens the Lab Key drawer on the transfer tab. */
  function transferPill() {
    const b = h("button", { type: "button", class: "chip chip-transfer", title: "Generate or paste a XOOK-... Transfer Key or a XOOK-PASS-... team invite" },
      icon("repeat"), "Transfer Key / Team Pass");
    b.addEventListener("click", () => openKeyDrawer());
    return b;
  }
  /** Dismissible one-line tip shown once something is worth carrying and no key was made yet. */
  function nudge() {
    const copy = h("button", { type: "button", class: "lm-nudge-link" }, "Copy a Transfer Key");
    const x = h("button", { type: "button", class: "lm-nudge-x", "aria-label": "Dismiss tip", title: "Dismiss" }, h("span", { "aria-hidden": "true", html: ICON.close }));
    const el = h("div", { class: "lm-nudge", role: "note", hidden: true },
      icon("key"), h("span", { class: "lm-nudge-t" }, "Tip: Switching between office and bench computers? ", copy, " to bring your favorites along without an account."), x);
    copy.addEventListener("click", () => openKeyDrawer());
    x.addEventListener("click", markHint);
    const sync = () => { el.hidden = hintDone() || !savedCount(); };
    sync(); syncers.push(sync); LM().onChange(sync);
    return el;
  }
  /** Two borderless buttons for the bottom of the sidebar. */
  function sidebarButtons() {
    const key = h("button", { type: "button", class: "lm-ghost lm-key-btn" }, icon("key"), "Lab Key");
    const dot = h("span", { class: "lm-dot", "aria-hidden": "true", hidden: true });
    const hist = h("button", { type: "button", class: "lm-ghost lm-hist-btn" }, icon("clock"), "History", dot);
    key.addEventListener("click", () => openKeyDrawer());
    hist.addEventListener("click", () => openHistoryDrawer());
    const sync = () => { dot.hidden = !LM().getHistory().length; };
    sync(); LM().onChange(sync);
    const row = h("div", { class: "lm-ghost-row" }, key, hist);
    return XK.labAuthUI ? h("div", { class: "lm-ghost-wrap" }, row, XK.labAuthUI.chip()) : row;
  }

  // ---------- drawer shell ----------
  let open = null;
  function closeDrawer() {
    if (!open) return;
    const o = open; open = null;
    o.scrim.remove(); o.panel.remove(); document.removeEventListener("keydown", o.onKey, true);
    if (o.prev && o.prev.focus) o.prev.focus();
  }
  function drawer(title, build) {
    closeDrawer();
    const prev = document.activeElement;
    const x = h("button", { type: "button", class: "lm-x", "aria-label": "Close", title: "Close (Esc)" }, icon("close"));
    const body = h("div", { class: "lm-body" });
    const panel = h("aside", { class: "lm-drawer", role: "dialog", "aria-modal": "true", "aria-label": title },
      h("div", { class: "lm-head" }, h("b", null, title), x), body);
    const scrim = h("div", { class: "lm-scrim" });
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); closeDrawer(); } };
    document.addEventListener("keydown", onKey, true);
    scrim.addEventListener("click", closeDrawer); x.addEventListener("click", closeDrawer);
    document.body.append(scrim, panel);
    open = { scrim, panel, onKey, prev };
    build(body);
    x.focus();
  }
  const say = (m) => { if (XK.toast) XK.toast(m); };
  function flash(btn, text) {
    const was = btn.textContent;
    btn.textContent = text; btn.classList.add("is-ok");
    setTimeout(() => { btn.textContent = was; btn.classList.remove("is-ok"); }, 1600);
  }
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; } catch (e) {
      const ta = h("textarea", { style: "position:fixed;opacity:0" }, t);
      document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand("copy"); } catch (err) { ok = false; }
      ta.remove(); return ok;
    }
  }

  // ---------- Lab Key & Backup ----------
  function openKeyDrawer(startTab) {
    drawer("Lab Key & Backup", (body) => {
      const tabBar = h("div", { class: "lm-tabs", role: "tablist" });
      const panes = {};
      const tabs = {};
      const select = (id) => {
        Object.keys(panes).forEach((k) => { panes[k].hidden = k !== id; tabs[k].setAttribute("aria-selected", k === id ? "true" : "false"); tabs[k].classList.toggle("is-on", k === id); });
      };
      const tabList = [["backup", "Backup & Sync"], ["restore", "Restore & Import"]];
      if (XK.labAuthUI) tabList.push(["pass", "Lab Pass"]);
      tabList.forEach(([id, label]) => {
        tabs[id] = h("button", { type: "button", role: "tab", class: "lm-tab" }, label);
        tabs[id].addEventListener("click", () => select(id));
        tabBar.appendChild(tabs[id]);
      });
      panes.backup = backupPane(); panes.restore = restorePane();
      if (XK.labAuthUI) panes.pass = XK.labAuthUI.pane({ copyText, flash });
      body.append(tabBar, panes.backup, panes.restore, panes.pass || null,
        h("p", { class: "lm-trust" }, icon("shield"), "100% browser-local. Your profile and keys are encoded locally and never sent to a server."));
      select(startTab === "restore" ? "restore" : startTab === "pass" && panes.pass ? "pass" : "backup");
    });
  }

  function backupPane() {
    const err = h("p", { class: "lm-msg is-err", role: "alert", hidden: true });
    const key = async () => LM().encodeLabKey();
    const copyKey = h("button", { type: "button", class: "lm-btn is-primary" }, "Copy Sync Key");
    const copyLink = h("button", { type: "button", class: "lm-btn" }, "Copy Magic Link");
    copyKey.addEventListener("click", async () => { if (XK.trackMetric) XK.trackMetric("sync_key_created"); markHint(); return flash(copyKey, (await copyText(await key())) ? "Copied!" : "Copy failed"); });
    copyLink.addEventListener("click", async () => { if (XK.trackMetric) XK.trackMetric("sync_key_created"); markHint(); return flash(copyLink, (await copyText(LM().magicLink(await key()))) ? "Copied!" : "Copy failed"); });

    const email = h("input", { type: "email", class: "lm-input", placeholder: "you@lab.org", autocomplete: "email", "aria-label": "Backup e-mail address", value: LM().getPrefs().backupEmail || "" });
    const send = h("button", { type: "button", class: "lm-btn" }, "Email Key");
    send.addEventListener("click", async () => {
      err.hidden = true;
      const v = email.value.trim();
      if (!LM().isEmail(v)) { err.textContent = "Enter a valid e-mail address."; err.hidden = false; return; }
      LM().setPref("backupEmail", v);
      const k = await key();
      if (XK.trackMetric) XK.trackMetric("sync_key_created");
      markHint();
      location.href = LM().mailtoDraft(v, k, LM().magicLink(k));
    });
    const dl = h("button", { type: "button", class: "lm-btn" }, "Download .json Backup");
    dl.addEventListener("click", () => {
      const url = URL.createObjectURL(new Blob([LM().backupText()], { type: "application/json" }));
      const a = h("a", { href: url, download: LM().backupName() });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      markHint(); flash(dl, "Downloaded");
    });
    return h("div", { class: "lm-pane" },
      h("section", { class: "lm-sec" }, h("h3", null, "Quick transfer"),
        h("p", { class: "lm-help" }, "Carries your lab defaults, favorites and saved presets to another browser."),
        h("div", { class: "lm-row" }, copyKey, copyLink),
        h("div", { class: "lm-row lm-mail" }, email, send), err),
      teamPresetSection(),
      h("section", { class: "lm-sec" }, h("h3", null, "Permanent file archive"),
        h("p", { class: "lm-help" }, "Also includes your calculation history."), h("div", { class: "lm-row" }, dl)));
  }

  /**
   * Copy Team Preset Link: one tool's saved preset (or its current inputs) as a link a PI can hand to the
   * whole lab. The link carries that tool's values only; opening it never changes the visitor's lab
   * defaults, favorites or saved presets.
   */
  function teamPresetSection() {
    const slug = XK.currentTool ? XK.currentTool() : "";
    if (!slug || !XK.captureInputs || !XK.embed) return null;
    const presets = LM().getPresets(slug);
    const pick = h("select", { class: "lm-input", "aria-label": "Preset to share" },
      h("option", { value: "" }, "Current inputs"),
      presets.map((p) => h("option", { value: p.name }, p.name)));
    if (presets.length) pick.value = presets[0].name;
    const msg = h("p", { class: "lm-msg is-err", role: "alert", hidden: true });
    const btn = h("button", { type: "button", class: "lm-btn" }, "Copy Team Preset Link");
    btn.addEventListener("click", async () => {
      msg.hidden = true;
      const chosen = presets.find((p) => p.name === pick.value);
      const link = XK.embed.presetLink(slug, chosen ? chosen.name : "", chosen ? chosen.inputs : XK.captureInputs(), root.location);
      if (!link) { msg.textContent = "Nothing to share yet, or the values are too large for a link."; msg.hidden = false; return; }
      if (XK.trackMetric) XK.trackMetric("team_preset_shared", slug);
      flash(btn, (await copyText(link)) ? "Copied!" : "Copy failed");
    });
    return h("section", { class: "lm-sec" }, h("h3", null, "Team preset for this tool"),
      h("p", { class: "lm-help" }, "A read-only link that fills this tool with a standard recipe. It does not change the recipient's own defaults or favorites."),
      h("div", { class: "lm-row lm-mail" }, pick, btn), msg);
  }

  function restorePane() {
    const msg = h("p", { class: "lm-msg", role: "status", hidden: true });
    const show = (text, bad) => { msg.textContent = text; msg.hidden = false; msg.classList.toggle("is-err", !!bad); msg.setAttribute("role", bad ? "alert" : "status"); };
    const done = (res) => {
      if (!res.ok) return show(res.error, true);
      if (XK.reloadFavorites) XK.reloadFavorites();
      show("Lab profile restored.", false); say("Lab profile restored");
    };
    const input = h("input", { type: "text", class: "lm-input", placeholder: "XOOK-\u2026 or a Magic Link", autocomplete: "off", spellcheck: "false", "aria-label": "Sync Key or Magic Link" });
    const apply = h("button", { type: "button", class: "lm-btn is-primary" }, "Apply Key");
    const go = async () => { if (!input.value.trim()) return show("Paste a Sync Key or Magic Link first.", true); done(await LM().applyKey(input.value)); };
    apply.addEventListener("click", go);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    const file = h("input", { type: "file", accept: ".json,application/json", hidden: true, "aria-label": "Upload a Xook .json backup" });
    const read = (f) => {
      if (!f) return;
      if (f.size > 262144) return show("That file is too large to be a Xook profile.", true);
      const r = new FileReader();
      r.onload = () => done(LM().importJsonText(String(r.result)));
      r.onerror = () => show("The file could not be read.", true);
      r.readAsText(f);
    };
    file.addEventListener("change", () => { read(file.files[0]); file.value = ""; });
    const drop = h("button", { type: "button", class: "lm-drop" }, "Choose a .json backup, or drop it here");
    drop.addEventListener("click", () => file.click());
    ["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("is-over"); }));
    ["dragleave", "drop"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove("is-over"); }));
    drop.addEventListener("drop", (e) => read(e.dataTransfer && e.dataTransfer.files[0]));
    return h("div", { class: "lm-pane" },
      h("section", { class: "lm-sec" }, h("h3", null, "Paste Sync Key or Magic URL"), h("div", { class: "lm-row lm-mail" }, input, apply)),
      h("section", { class: "lm-sec" }, h("h3", null, "Upload .json file"), drop, file),
      demoSection(show), msg);
  }

  /** Load Demo Lab Profile / reset: sample lab defaults, favorites, presets and a local demo figure standard. */
  function demoSection(show) {
    const D = XK.demoProfile;
    if (!D) return null;
    const demo = D.create(LM(), root.localStorage);
    const load = h("button", { type: "button", class: "lm-btn is-primary" }, "Load Demo Lab Profile");
    const reset = h("button", { type: "button", class: "lm-btn" }, "Reset demo");
    const sync = () => { load.hidden = demo.isOn(); reset.hidden = !demo.isOn(); };
    load.addEventListener("click", () => {
      const r = demo.load();
      if (!r.ok) return show(r.error, true);
      if (XK.reloadFavorites) XK.reloadFavorites();
      refresh(); sync(); show("Demo lab profile loaded: 3 favorites, 2 saved presets and the demo figure standard. Open any plot and look at its Style drawer.", false);
    });
    reset.addEventListener("click", () => {
      demo.reset();
      if (XK.reloadFavorites) XK.reloadFavorites();
      refresh(); sync(); show("Demo removed. Your own favorites, presets and defaults were not touched.", false);
    });
    sync();
    return h("section", { class: "lm-sec", "data-demo-profile": "" }, h("h3", null, "Try a demo lab profile"),
      h("p", { class: "lm-help" }, "Adds sample lab defaults, three favorites, two saved presets and a local demo figure standard (Arial, Okabe-Ito colours, 300 dpi). It is not a Lab Pass and nothing in it is signed. Reset removes only what it added."),
      h("div", { class: "lm-row" }, load, reset));
  }

  // ---------- Calculation History ----------
  const ago = (ts) => {
    const s = Math.max(0, (Date.now() - ts) / 1000);
    if (s < 60) return "just now"; if (s < 3600) return Math.floor(s / 60) + " min ago";
    if (s < 86400) return Math.floor(s / 3600) + " h ago"; return Math.floor(s / 86400) + " d ago";
  };
  function openHistoryDrawer() {
    drawer("Calculation History", (body) => {
      const render = () => {
        body.textContent = "";
        const slug = XK.currentTool ? XK.currentTool() : "";
        if (slug && XK.captureInputs) body.appendChild(presetSection(slug, render));
        const hist = LM().getHistory();
        const sec = h("section", { class: "lm-sec" }, h("h3", null, "Last " + LM().MAX_HISTORY + " calculations"));
        if (!hist.length) sec.appendChild(XK.ui.emptyState("clock", "No calculations yet. Finished results appear here, in this browser only."));
        hist.forEach((e) => {
          const b = h("button", { type: "button", class: "lm-item", title: "Restore these inputs" },
            h("span", { class: "lm-item-t" }, e.title || e.slug), h("span", { class: "lm-item-s" }, e.summary || ""), h("span", { class: "lm-item-a" }, ago(e.timestamp)));
          b.addEventListener("click", () => { closeDrawer(); XK.restoreInputs && XK.restoreInputs(e.slug, e.inputs); });
          sec.appendChild(b);
        });
        if (hist.length) {
          const clr = h("button", { type: "button", class: "lm-btn" }, "Clear history");
          clr.addEventListener("click", () => { LM().clearHistory(); render(); });
          sec.appendChild(h("div", { class: "lm-row" }, clr));
        }
        body.append(sec, h("p", { class: "lm-trust" }, icon("shield"), "Stored only in this browser. History is not part of a Sync Key; the .json backup includes it."));
      };
      render();
    });
  }
  function presetSection(slug, rerender) {
    const name = h("input", { type: "text", class: "lm-input", maxlength: "60", placeholder: "Preset name, e.g. 20 \u00b5L Taq PCR", "aria-label": "Preset name" });
    const save = h("button", { type: "button", class: "lm-btn is-primary" }, "Save preset");
    const msg = h("p", { class: "lm-msg is-err", role: "alert", hidden: true });
    save.addEventListener("click", () => {
      const r = LM().savePreset(slug, name.value, XK.captureInputs());
      if (!r.ok) { msg.textContent = r.error; msg.hidden = false; return; }
      say("Preset saved"); rerender();
    });
    const sec = h("section", { class: "lm-sec" }, h("h3", null, "Presets for this tool"),
      h("div", { class: "lm-row lm-mail" }, name, save), msg);
    LM().getPresets(slug).forEach((p) => {
      const use = h("button", { type: "button", class: "lm-item", title: "Apply this preset" }, h("span", { class: "lm-item-t" }, p.name));
      use.addEventListener("click", () => { closeDrawer(); XK.restoreInputs && XK.restoreInputs(slug, p.inputs); });
      const del = h("button", { type: "button", class: "lm-x", "aria-label": "Delete preset " + p.name, title: "Delete" }, icon("close"));
      del.addEventListener("click", () => { LM().deletePreset(slug, p.name); rerender(); });
      sec.appendChild(h("div", { class: "lm-preset" }, use, del));
    });
    return sec;
  }

  XK.labMemoryUI = { metaBar, transferPill, nudge, refresh, sidebarButtons, openKeyDrawer, openHistoryDrawer, closeDrawer };
})(typeof globalThis !== "undefined" ? globalThis : this);
