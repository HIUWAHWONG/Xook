/* Xook - lab data that lives on your own computer.
 *
 * Management tools (plates, freezer boxes, inventory...) keep their records here. Two layers:
 *   1. This browser: every change is saved to localStorage, so a closed tab loses nothing.
 *   2. Your own file: open a .xook.json file, work on it, and save it back. Put that file on a
 *      shared drive and the whole lab can use the same records, one person at a time.
 * Nothing is ever sent to a server.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});
  const { h } = XK.ui;
  const hasFS = typeof window !== "undefined" && "showSaveFilePicker" in window;
  // Files written before the rename end in .labkeeper.json; they still open, and are saved back
  // under whatever name they already have.
  const PICKER = { types: [{ description: "Xook data", accept: { "application/json": [".json", ".xook.json", ".labkeeper.json"] } }] };

  /**
   * Local testing should not show up in the public visit figure.
   *
   * Open any page with ?dev=1 once and this browser stops counting; ?dev=0 undoes it. The flag is
   * read from the query on every boot, so it survives being set on one page and then navigating,
   * and it is deliberately a plain localStorage key rather than part of a store: nothing else
   * should be able to clear it by accident.
   */
  const DEV_KEY = "xook_dev_ignore";
  function devIgnored() {
    try {
      const q = new URLSearchParams(location.search);
      const flag = q.get("dev");
      if (flag === "1" || flag === "true") localStorage.setItem(DEV_KEY, "1");
      else if (flag === "0" || flag === "false") localStorage.removeItem(DEV_KEY);
      return localStorage.getItem(DEV_KEY) === "1";
    } catch (e) { return false; }   // private mode: count it
  }
  XK.devIgnored = devIgnored;

  /**
   * Carrying one tool's answer into the next one's input.
   *
   * A number read off a NanoDrop goes straight into a ligation; a molarity goes into a dilution.
   * Retyping it is where a digit gets dropped, so the result links hand it over instead.
   *
   * sessionStorage, not the URL: the value is working state, not something to bookmark or share,
   * and it must not end up in a copied link or in anyone's analytics. It is consumed once - taken
   * and cleared - so returning to the tool later does not silently refill a field with a stale
   * number the user has forgotten about.
   */
  const HANDOFF = "xook_handoff";
  const handoff = {
    send(to, values) {
      try { sessionStorage.setItem(HANDOFF, JSON.stringify({ to, values })); } catch (e) { /* ignore */ }
      location.hash = "#/" + to;
    },
    take(to) {
      let d = null;
      try { d = JSON.parse(sessionStorage.getItem(HANDOFF) || "null"); } catch (e) { /* ignore */ }
      if (!d || d.to !== to) return null;
      try { sessionStorage.removeItem(HANDOFF); } catch (e) { /* ignore */ }
      return d.values || null;
    },
    /** Put one handed-over value into a numberField, keeping its unit when that unit exists there. */
    apply(field, v) {
      if (!field || !v || v.value === undefined || v.value === null) return;
      field.set(String(v.value));
      if (v.unit && field.select && [...field.select.options].some((o) => o.value === v.unit)) field.select.value = v.unit;
    },
  };
  XK.handoff = handoff;

  /**
   * A pasted spreadsheet column, into a field that wants "24.1, 24.2, 24.3".
   *
   * Copying three replicates out of Excel gives tab- or newline-separated text, and pasting that
   * into a comma-separated field leaves it unparsable. Only the separators are changed: anything
   * that is not a number is left alone, so a paste that was never a column still behaves normally.
   */
  function pasteNumbers(input) {
    if (!input) return input;
    input.addEventListener("paste", (e) => {
      const text = (e.clipboardData || window.clipboardData || {}).getData
        ? (e.clipboardData || window.clipboardData).getData("text") : "";
      if (!text || !/[\t\r\n;]/.test(text)) return;              // a plain paste: leave it be
      const nums = text.split(/[\t\r\n;,]+/).map((x) => x.trim()).filter(Boolean);
      if (!nums.length || nums.some((x) => !isFinite(Number(x)))) return;   // not a column of numbers
      e.preventDefault();
      input.value = nums.join(", ");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    return input;
  }
  XK.pasteNumbers = pasteNumbers;

  function now() { return new Date().toISOString(); }
  function fmtTime(iso) {
    if (!iso) return "never";
    const d = new Date(iso), diff = (Date.now() - d) / 1000;
    if (diff < 60) return "just now";
    if (diff < 3600) return Math.round(diff / 60) + " min ago";
    if (d.toDateString() === new Date().toDateString()) return "today " + d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    return d.toLocaleDateString() + " " + d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  /** A named store, e.g. XK.store("plates", {plates: []}). */
  const handles = {};   // file handles survive while the tab is open
  function store(name, initial) {
    const key = "data." + name;
    const api = {
      name,
      data: XK.prefs.get(key, null) || JSON.parse(JSON.stringify(initial)),
      savedAt: XK.prefs.get(key + ".at", null),
      fileName: XK.prefs.get(key + ".file", null),
      listeners: [],
      onChange(fn) { api.listeners.push(fn); return api; },
      /** Call after changing api.data. */
      touch() {
        api.data.updated = now();
        XK.prefs.set(key, api.data);
        api.savedAt = now();
        XK.prefs.set(key + ".at", api.savedAt);
        api.listeners.forEach((fn) => { try { fn(api.data); } catch (e) { console.error(e); } });
        return api;
      },
      replace(data) { api.data = data; return api.touch(); },
      reset() { api.data = JSON.parse(JSON.stringify(initial)); handles[name] = null; api.fileName = null; XK.prefs.del(key + ".file"); return api.touch(); },

      async openFile() {
        let text, fname;
        if (hasFS) {
          const [handle] = await window.showOpenFilePicker(PICKER);
          handles[name] = handle;
          const file = await handle.getFile();
          text = await file.text(); fname = file.name;
        } else {
          const file = await pickFileFallback();
          if (!file) return false;
          text = await file.text(); fname = file.name;
        }
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== "object") throw new Error("That file is not Xook data.");
        if (parsed.kind && parsed.kind !== name) throw new Error(`That file holds ${parsed.kind} data, not ${name}.`);
        api.fileName = fname; XK.prefs.set(key + ".file", fname);
        api.replace(parsed);
        return true;
      },
      async saveFile(saveAs) {
        const payload = Object.assign({ kind: name, app: "Xook", version: XK.version, updated: now() }, api.data);
        const text = JSON.stringify(payload, null, 2);
        const suggested = (api.fileName || name + ".xook.json");
        if (hasFS) {
          let handle = handles[name];
          if (!handle || saveAs) handle = await window.showSaveFilePicker(Object.assign({ suggestedName: suggested }, PICKER));
          handles[name] = handle;
          const w = await handle.createWritable();
          await w.write(text); await w.close();
          api.fileName = handle.name; XK.prefs.set(key + ".file", handle.name);
        } else {
          download(suggested, text, "application/json");
          api.fileName = suggested; XK.prefs.set(key + ".file", suggested);
        }
        api.touch();
        return api.fileName;
      },
    };
    return api;
  }

  function pickFileFallback() {
    return new Promise((resolve) => {
      const input = h("input", { type: "file", accept: ".json,application/json", style: "display:none", "data-no-remember": true });
      input.addEventListener("change", () => { resolve(input.files[0] || null); input.remove(); });
      document.body.appendChild(input);
      input.click();
    });
  }

  function download(filename, content, type) {
    if (XK.noteBadge) XK.noteBadge({ exported: true });
    const blob = content instanceof Blob ? content : new Blob([content], { type: type || "text/plain;charset=utf-8" });
    const a = h("a", { href: URL.createObjectURL(blob), download: filename });
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  /** Bar with Open / Save / Save as and the file name, shown above a management tool. */
  function dataBar(st, opts) {
    opts = opts || {};
    const status = h("span", { class: "data-status" });
    const fileLabel = h("span", { class: "data-file" });
    function refresh() {
      fileLabel.textContent = st.fileName ? st.fileName : "Not saved to a file yet";
      fileLabel.classList.toggle("is-none", !st.fileName);
      status.textContent = "Saved in this browser " + fmtTime(st.savedAt);
    }
    st.onChange(refresh);
    const run = (fn, ok) => async () => {
      try { const r = await fn(); if (r !== false) XK.toast(ok); }
      catch (e) { if (e && e.name !== "AbortError") XK.toast(e.message || "That did not work"); }
      refresh();
    };
    const bar = h("div", { class: "data-bar" },
      h("div", { class: "data-info" },
        h("span", { class: "data-icon", "aria-hidden": "true", html: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5h3l2 2.5h6A2.5 2.5 0 0 1 20 10v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>' }),
        h("span", null, fileLabel, status)),
      h("div", { class: "data-actions" },
        opts.extra || null,
        h("button", { type: "button", class: "btn", onclick: run(() => st.openFile(), "Opened") }, "Open file"),
        h("button", { type: "button", class: "btn btn-primary", onclick: run(() => st.saveFile(false), "Saved") }, hasFS ? "Save" : "Download"),
        hasFS ? h("button", { type: "button", class: "btn", onclick: run(() => st.saveFile(true), "Saved") }, "Save as") : null));
    refresh();
    return bar;
  }

  // ---------- CSV ----------
  function csvCell(s) { s = s === null || s === undefined ? "" : String(s); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function toCSV(headers, rows) {
    return [headers.map(csvCell).join(",")].concat(rows.map((r) => r.map(csvCell).join(","))).join("\r\n") + "\r\n";
  }
  /** Parse CSV or TSV, respecting quotes. Returns an array of arrays. */
  function parseCSV(text) {
    const s = String(text).replace(/^﻿/, "");
    const delim = (s.split("\n")[0].match(/\t/g) || []).length > (s.split("\n")[0].match(/,/g) || []).length ? "\t" : ",";
    const rows = []; let row = [], cell = "", q = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) {
        if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === delim) { row.push(cell); cell = ""; }
      else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
      else if (c !== "\r") cell += c;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((x) => String(x).trim() !== ""));
  }

  /** Save an element as a PNG (canvas or SVG). */
  async function savePNG(el, filename, scale) {
    scale = scale || 2;
    if (el.tagName === "CANVAS") {
      // Composite onto opaque white so a canvas that was drawn on a clear background never exports transparent.
      const flat = h("canvas", { width: el.width, height: el.height }), fx = flat.getContext("2d");
      fx.fillStyle = "#ffffff"; fx.fillRect(0, 0, flat.width, flat.height); fx.drawImage(el, 0, 0);
      flat.toBlob((b) => download(filename, b));
      return;
    }
    const svg = el.cloneNode(true);
    const box = el.getBoundingClientRect();
    const w = parseFloat(svg.getAttribute("width")) || box.width, hgt = parseFloat(svg.getAttribute("height")) || box.height;
    svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    // Inline the computed colours so the image does not depend on the page's CSS variables.
    const style = h("style", null, "text{font-family:-apple-system,Segoe UI,Roboto,sans-serif}");
    svg.insertBefore(style, svg.firstChild);
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml;charset=utf-8" }));
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
    const cv = h("canvas", { width: Math.round(w * scale), height: Math.round(hgt * scale) });
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    URL.revokeObjectURL(url);
    cv.toBlob((b) => download(filename, b));
  }

  XK.store = store;
  /* Opens a print view in a new window. On a phone that window has no tab bar or back button (and in an
   * installed app it can replace the app itself), so the view carries its own screen-only toolbar:
   * "Back" closes the window, or navigates to the calculator when it cannot be closed. */
  function printWindow(title, css, bodyHtml) {
    const w = window.open("", "_blank");
    if (!w) return false;
    const home = JSON.stringify(window.location.href).replace(/</g, "\\u003c");
    w.document.write("<!doctype html><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>" + title + "</title><style>" + css +
      "\n.pv-bar{position:sticky;top:0;z-index:9;display:flex;gap:8px;padding:8px;background:#fff;border-bottom:1px solid #ccc}" +
      ".pv-bar button{font:600 15px -apple-system,Segoe UI,Roboto,sans-serif;padding:10px 16px;border-radius:8px;border:1px solid #888;background:#f4f4f4;color:#111}" +
      "@media print{.pv-bar{display:none}}</style>" +
      "<div class=\"pv-bar\"><button type=\"button\" id=\"pv-back\">&larr; Back</button><button type=\"button\" id=\"pv-print\">Print</button></div>" +
      bodyHtml + "<script>document.getElementById('pv-print').onclick=function(){print()};" +
      "document.getElementById('pv-back').onclick=function(){var h=" + home + ";window.close();" +
      "setTimeout(function(){if(window.history.length>1)window.history.back();setTimeout(function(){location.href=h},200)},150)};" +
      "onload=function(){print()}<\/script>");
    w.document.close();
    return true;
  }

  XK.data = { download, printWindow, dataBar, toCSV, parseCSV, savePNG, fmtTime, hasFileSystem: hasFS };
})(typeof globalThis !== "undefined" ? globalThis : this);
