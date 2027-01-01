/* Xook - app shell: navigation, search, favorites, recent tools, remembered inputs, share links, routing.
 * Tools register themselves in js/tools/ (XK.registerTool). */
(function (XK) {
  "use strict";
  const { h } = XK.ui;
  /** A line arrow for text links and labels, in place of a typed arrow character (css .arr). */
  const arrowIcon = (dir) => h("span", { class: "arr" + (dir === "l" ? " arr-l" : ""), "aria-hidden": "true" });
  const REPO = "https://github.com/HIUWAHWONG/Xook";

  // ---------- categories ----------
  // Four non-overlapping disciplines: every tool belongs to exactly one (tests/nav-structure.test.js).
  const CATEGORIES = [
    { name: "Flow & Single-Cell", cls: "cat-cell", blurb: "Gating, panels, compensation and MFI" },
    { name: "Cloning & Sequences", cls: "cat-clone", blurb: "Plasmids, primers, assembly, CRISPR and sequence tools" },
    { name: "Solutions & Cell Culture", cls: "cat-sol", blurb: "Molarity, dilutions, buffers, cells and the bench itself" },
    { name: "Proteins, Assays & Plots", cls: "cat-data", blurb: "Westerns, plate assays, statistics, automation and figures" },
  ];
  const catInfo = (name) => CATEGORIES.find((c) => c.name === name) || { name, cls: "cat-other", blurb: "" };

  // ---------- preferences (safe localStorage) ----------
  const prefs = {
    get(k, d) { try { const v = localStorage.getItem("xk." + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("xk." + k, JSON.stringify(v)); } catch (e) { /* private mode or full */ } },
    del(k) { try { localStorage.removeItem("xk." + k); } catch (e) { /* ignore */ } },
  };
  XK.prefs = prefs;
  // The tool a cross-tool packet (XK.sendTo) is sent from; set once routing knows the current tool.
  // It also carries a one-line summary of the result on screen and the packed inputs, so the workflow
  // breadcrumb of the next tool can name this step and take the person back to it with its parameters.
  XK.currentTool = () => current || "";   // read by the Pin baseline button to key its snapshot
  XK.pipeSource = () => {
    const t = current && byId(current);
    if (!t) return {};
    const out = { id: t.id, title: t.title };
    try {
      if (activeBody && activeTool && (activeTool.id === t.id || activeTool.parent === t.id)) {
        const last = XK.lastResult;
        const head = last && activeBody.contains(last.el) && last.r && last.r.primary;
        out.summary = head ? String(head.label).trim() + ": " + String(head.value instanceof Node ? head.value.textContent : head.value).trim() : resultSummary(activeBody);
        out.state = XK.share.pack(shareValues(activeBody), ((XK.grid && XK.grid.live) || []).map((g) => g.value)).s;
      }
    } catch (e) { /* the breadcrumb then names the tool without a summary or a way to restore it */ }
    return out;
  };

  // The whole input state of the tool on screen, without the size limits of a Share link: a figure
  // exported as SVG carries it, so the file can be dropped back in and re-edited (XK.figui.reEdit).
  XK.captureState = () => {
    try {
      if (activeBody && activeTool && current && (activeTool.id === current || activeTool.parent === current)) {
        return { v: 1, f: shareValues(activeBody), g: ((XK.grid && XK.grid.live) || []).map((g) => g.value) };
      }
    } catch (e) { /* the file is then exported without its data */ }
    return null;
  };

  // The manifest lists every tool without its code, so the shell can show them all
  // while only the tool being opened is downloaded (see loadTool).
  const tools = (XK.toolManifest || []).map((m) => Object.assign({}, m));
  for (const real of XK.tools) {        // a tool page loads its own tool up front
    const i = tools.findIndex((t) => t.id === real.id);
    if (i >= 0) tools[i] = Object.assign(tools[i], real); else tools.push(real);
  }
  tools.sort((a, b) => a.title.localeCompare(b.title));
  // Suite steps (a tool with a `host`) can be rendered inside their suite but are listed nowhere else.
  const suiteSteps = [];
  for (let i = tools.length - 1; i >= 0; i--) if (tools[i].host) suiteSteps.push(...tools.splice(i, 1));
  const byId = (id) => tools.find((t) => t.id === id) || suiteSteps.find((t) => t.id === id);

  // An empty list means the page and its scripts came from different releases — a stale service
  // worker or proxy. Nothing can be shown in that state, so drop the caches and load once more.
  if (!tools.length && !sessionStorage.getItem("xk-reloaded")) {
    try { sessionStorage.setItem("xk-reloaded", "1"); } catch (e) { /* private mode */ }
    Promise.all([
      navigator.serviceWorker ? navigator.serviceWorker.getRegistrations().then((rs) => Promise.all(rs.map((r) => r.unregister()))) : null,
      window.caches ? caches.keys().then((ks) => Promise.all(ks.map((k) => caches.delete(k)))) : null,
    ].map((p) => Promise.resolve(p).catch(() => {}))).then(() => location.reload());
  }

  // Tools and the libraries they need are fetched when they are first opened. A tool's own page
  // loads them up front instead, so it is ready without a second round trip.
  // The build writes this map into the manifest, so there is one list of lazy libraries rather than
  // a second one here that drifts from it. It had: flow, biochem, abif, sets and chem were all
  // missing, so a tool needing one of them was asked to load a script called "flow", got a 404 and
  // reported that it could not be downloaded - but only when opened from another page, since a
  // tool's own page loads its libraries up front.
  // The build writes the real map into js/tools-manifest.js; this is only the floor under a page
  // served from an old cache. A library missing from it is a tool that cannot open (see sw.js).
  const LIBS = XK.libs || { plot: "js/lib/plot.js", stats: "js/lib/stats.js", figui: "js/lib/figui.js",
    grid: "js/lib/grid.js", datatable: "js/lib/datatable.js", badges: "js/lib/badges.js", sets: "js/lib/sets.js", chem: "js/lib/chem.js", reagents: "js/lib/reagents.js",
    abif: "js/lib/abif.js", gel: "js/lib/gel-physics.js", blotgeo: "js/lib/blot-geometry.js", qpcrcalc: "js/lib/qpcr-calc.js", qpcrfold: "js/lib/qpcr-fold.js", flowpanel: "js/lib/flowpanel.js", crisprcalc: "js/lib/crispr-edit.js", crisprguide: "js/lib/crispr-guide.js", enrichment: "js/lib/enrichment.js", cloning: "js/lib/cloning.js", platemap: "js/lib/plate-map.js", beadcleanup: "js/lib/bead-cleanup.js", robot: "js/lib/robot-compiler.js", liquidclass: "js/lib/liquid-class.js", platereader: "js/lib/plate-analysis.js", thermocycler: "js/lib/thermocycler.js", codehl: "js/lib/code-highlight.js", figassemble: "js/lib/figassemble.js", fcs: "js/lib/fcs-parser.js", fcsgate: "js/lib/fcs-gate.js", fcsfit: "js/lib/fcs-fit.js", fcscluster: "js/lib/fcs-cluster.js", fcsvirtual: "js/lib/fcs-virtual.js", taskqueue: "js/lib/task-queue.js", fcsexplorer: "js/lib/fcs-explorer.js", fcscompare: "js/lib/fcs-compare.js", fcsstats: "js/lib/fcs-stats-table.js", fcsstages: "js/lib/fcs-stages.js", fcsstyle: "js/lib/fcs-style.js", pptx: "js/lib/pptx-slide.js", fcsfigure: "js/lib/fcs-figure.js", fcscompose: "js/lib/fcs-compose.js", biostats: "js/lib/biostats.js", gelnorm: "js/lib/gel-norm.js", deviz: "js/lib/de-viz.js", survival: "js/lib/survival.js", roc: "js/lib/roc.js", seqconvert: "js/lib/seq-convert.js", benchdiagrams: "js/lib/bench-diagrams.js", cloningdiagrams: "js/lib/cloning-diagrams.js", plasmidedit: "js/lib/plasmid-edit.js", plasmidclone: "js/lib/plasmid-clone.js", plasmidview: "js/lib/plasmid-view.js", fcssuite: "js/lib/fcs-suite.js", pdfsvg: "js/lib/pdf-svg.js", panelmolarity: "js/lib/panel-molarity.js", paneldilution: "js/lib/panel-dilution.js", panelserial: "js/lib/panel-serial-dilution.js", workflowsuite: "js/lib/workflow-suite.js", assay: "js/lib/assay-suite.js", panelassay: "js/lib/panel-assay.js", synergy: "js/lib/synergy.js", panelsynergy: "js/lib/panel-synergy.js", labelpdf: "js/lib/label-pdf.js", solcalc: "js/lib/solution-calc.js", constructbar: "js/components/construct-bar.js", equationlock: "js/components/equation-lock.js", labelprint: "js/components/label-print.js", plateheatmap: "js/components/plate-heatmap.js", cellgrid: "js/components/cell-grid.js", codonopt: "js/lib/codon-opt.js" };
  const scripts = {};
  function loadScript(src) {
    if (scripts[src]) return scripts[src];
    return (scripts[src] = new Promise((resolve, reject) => {
      const el = document.createElement("script");
      el.src = src + (XK.buildId ? "?v=" + XK.buildId : "");
      el.async = false;                                   // keep execution in the order requested
      el.onload = () => resolve();
      el.onerror = () => { delete scripts[src]; reject(new Error(src + " could not be downloaded")); };
      document.head.appendChild(el);
    }));
  }
  XK.registerTool = (def) => {
    const known = byId(def.id);
    if (known) Object.assign(known, def);
    else if (def.host) suiteSteps.push(def);
    else { tools.push(def); tools.sort((a, b) => a.title.localeCompare(b.title)); }
  };
  function loadTool(t) {
    if (typeof t.render === "function") return Promise.resolve(t);
    const needs = (t.needs || []).map((n) => LIBS[n] || n);
    return Promise.all(needs.map(loadScript))
      .then(() => loadScript(t.src || "js/tools/" + t.id + ".js"))
      .then(() => byId(t.id) || t);
  }

  // Tools already fetched, so hovering the same link twice does not ask twice. This was missing,
  // which made every prefetch throw a ReferenceError under strict mode and silently disabled it.
  const prefetched = {};
  function prefetch(id) {
    const t = byId(id);
    if (!t || prefetched[id] || typeof t.render === "function") return;
    prefetched[id] = true;
    loadTool(t).catch(() => {});
  }
  const categories = () => {
    const extra = Array.from(new Set(tools.map((t) => t.category))).filter((c) => !CATEGORIES.some((x) => x.name === c));
    return CATEGORIES.map((c) => c.name).concat(extra).filter((c) => tools.some((t) => t.category === c));
  };
  let favorites = prefs.get("favorites", []).filter(byId);
  let recent = prefs.get("recent", []).filter(byId);
  let collapsed = prefs.get("collapsed", []);
  let filter = "all"; // home-page category chip

  function toggleFavorite(id) {
    favorites = favorites.includes(id) ? favorites.filter((x) => x !== id) : favorites.concat(id);
    prefs.set("favorites", favorites);
    if (XK.labMemoryUI && XK.labMemoryUI.refresh) XK.labMemoryUI.refresh();
    renderNav();
    document.querySelectorAll('[data-fav="' + id + '"]').forEach(syncFavButton);
    // Shared count: fire and forget, local favourites never wait for it or depend on it.
    if (stars) stars.report(id, favorites.includes(id));
  }
  // Global star counts (see js/lib/star-counts.js). Every failure there is silent.
  const stars = XK.starCounts ? XK.starCounts.create({
    storage: window.localStorage,
    onChange: (id) => document.querySelectorAll(id ? '[data-fav="' + id + '"]' : "[data-fav]").forEach(syncFavButton),
  }) : null;
  function syncFavButton(b) {
    const n = stars ? stars.count(b.dataset.fav) : 0;
    const badge = b.querySelector(".star-count");
    if (badge) { badge.textContent = XK.starCounts.label(n); badge.hidden = !(n > 0); }
    b.classList.toggle("has-count", n > 0);
    const on = favorites.includes(b.dataset.fav);
    b.classList.toggle("is-on", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
    b.title = on ? "Remove from favorites" : "Add to favorites";
    const label = b.querySelector(".label");
    if (label) label.textContent = on ? "Favorited" : "Favorite";
  }
  function favButton(id, withLabel) {
    const b = h("button", { type: "button", class: "fav-btn" + (withLabel ? " action" : ""), "data-fav": id, "data-tour-target": "bookmark" },
      h("span", { class: "icon", "aria-hidden": "true", html: ICON.pin }), withLabel ? h("span", { class: "label" }) : null,
      h("span", { class: "star-count", hidden: true, "aria-label": "Total stars" }));
    b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); toggleFavorite(id); });
    syncFavButton(b);
    return b;
  }

  /* Tools named in the newest changelog sections (XK.recentTools, generated into js/version.js) carry a
     small dot in the sidebar until they are opened. The opened set is stored against the release, so
     a new release with new links shows its dots again and old ones never pile up. */
  function recentIds() { return (XK.recentTools || []).filter((id) => byId(id)); }
  function unseenRecent() {
    const stored = prefs.get("seenTools", null);
    const seen = stored && stored.v === XK.version && Array.isArray(stored.ids) ? stored.ids : [];
    return recentIds().filter((id) => !seen.includes(id));
  }
  function markSeen(id) {
    if (!recentIds().includes(id)) return;
    const stored = prefs.get("seenTools", null);
    const ids = stored && stored.v === XK.version && Array.isArray(stored.ids) ? stored.ids : [];
    if (!ids.includes(id)) prefs.set("seenTools", { v: XK.version, ids: ids.concat(id) });
  }
  function matches(tool, q) {
    if (!q) return true;
    const hay = (tool.title + " " + tool.summary + " " + tool.category + " " + (tool.keywords || "")).toLowerCase();
    const recent = recentIds();
    return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) =>
      hay.indexOf(w) >= 0 || ((w === "new" || w === "updated") && recent.includes(tool.id)));
  }
  // Each tool has a line icon (js/icons.js); the two-letter symbol is the fallback.
  const ICON_ATTRS = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';
  // The home page's backdrop: the tools' own icons, stripped of their tiles, scattered and faded.
  // Positions come from a golden-ratio walk rather than random numbers, so the arrangement is the
  // same on every visit and spreads evenly however wide the page is.
  const ART = [["molarity", "sol"], ["oligo", "clone"], ["plate", "lab"], ["centrifuge", "eq"],
    ["doseresponse", "data"], ["dilution", "sol"], ["heatmap", "data"], ["clone"],
    ["protein-mw", "mol"], ["barplot", "data"], ["boxes", "lab"], ["qpcr", "mol"],
    ["restriction", "clone"], ["cells", "cell"], ["labels", "lab"], ["stdcurve", "data"],
    ["buffers", "sol"], ["cloning-sim", "clone"], ["timers", "lab"], ["pca", "data"]];
  /**
   * Two offset rows of icons, like a brick course: the second row sits half a step along from the
   * first. Fixed positions, so the arrangement is the same on every visit, and it spreads evenly
   * however wide the page is. `small` gives the quieter band used on a tool page.
   */
  function heroArt(opts) {
    opts = opts || {};
    const list = opts.icons || ART;
    const small = !!opts.small;
    const wrap = h("div", { class: "hero-art" + (small ? " is-small" : ""), "aria-hidden": "true" });
    const perRow = Math.ceil(list.length / 2);
    const step = 100 / perRow;
    const size = small ? 24 : 32;
    list.forEach(([id, colour], i) => {
      const art = (XK.icons || {})[id];
      if (!art) return;
      const row = i < perRow ? 0 : 1;
      const col = i - row * perRow;
      const x = col * step + (row ? step / 2 : 0) + step * 0.1;
      const y = row ? (small ? 38 : 76) : (small ? 2 : 8);
      wrap.appendChild(h("span", {
        class: "row-" + row,
        style: `left:${x.toFixed(2)}%;top:${y}px;color:var(--${colour})`,
        html: `<svg width="${size}" height="${size}" ${ICON_ATTRS}>${art}</svg>`,
      }));
    });
    return wrap;
  }

  /** The same band on a tool page, drawn from the tools that sit alongside this one. */
  function pageArt(t) {
    const family = tools.filter((o) => o.category === t.category && (XK.icons || {})[o.id]);
    const src = family.length ? family.map((o) => o.id) : ART.map(([id]) => id);
    const colour = catInfo(t.category).cls.replace(/^cat-/, "");
    const picked = [];
    for (let i = 0; i < 10; i++) picked.push([src[i % src.length], colour]);
    return heroArt({ icons: picked, small: true });
  }

  /**
   * The visit counter. The number comes from this site's own endpoint, which stores an integer and
   * nothing else; a visit is counted once a day per browser. If the endpoint is not there — running
   * from a file, or before the counter is set up — nothing is shown.
   */
  let visitPosted = false;      // one session adds at most one, whatever happens to localStorage
  /**
   * The badges already found, 16px and in a row. Locked ones are not drawn at all: a line of dashed
   * circles advertises what the visitor has not done, which is noise on a page about tools.
   *
   * The badge library is not loaded on the home page - it arrives when the page goes idle - so the
   * row starts empty and hidden, and fills itself when the library turns up. onReady lets the
   * caller reveal the divider at the same moment, so a visitor with no badges sees neither.
   */
  function badgeRow(onReady) {
    const row = h("a", { class: "badge-row", href: "#/badges", hidden: "", "aria-label": "Achievements" });
    withBadges((B) => {
      if (!B || !B.emblem) return;
      const state = B.load();
      const found = B.BADGES.filter((b) => state.earned[b.id]);
      if (!found.length) return;
      for (const b of found) {
        const el = B.emblem(b, false);
        el.setAttribute("title", b.name + " \u2014 " + b.line + " (" + state.earned[b.id] + ")");
        el.removeAttribute("aria-hidden");
        row.appendChild(el);
      }
      row.setAttribute("aria-label", found.length + " achievements unlocked");
      row.removeAttribute("hidden");
      if (onReady) onReady();
    });
    return row;
  }

  function visitCount(opts) {
    const bare = !!(opts && opts.bare);
    const el = h("div", { class: "hit-count", hidden: "", title: "Visits to Xook" });
    const EYE = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" '
      + 'stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
      + '<path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="2.6"/></svg>';
    const show = (n) => {
      if (typeof n !== "number" || !(n >= 0)) return;
      el.innerHTML = EYE + "<b>" + n.toLocaleString() + "</b>"
        + (bare ? "" : "<span>" + (n === 1 ? "visit" : "visits") + "</span>");
      el.removeAttribute("hidden");
      if (opts && opts.onShown) opts.onShown();
    };
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem("xk-visits") || "null"); } catch (e) { /* private mode */ }
    if (cached && cached.n) show(cached.n);                       // last known figure, straight away
    const today = new Date().toISOString().slice(0, 10);
    const counted = visitPosted || (cached && cached.day === today)
      || (XK.devIgnored && XK.devIgnored());   // ?dev=1 browsers read the figure, never add to it
    const method = counted ? "GET" : "POST";
    if (method === "POST") visitPosted = true;
    // The live endpoint gets 1500 ms. On a restricted lab network it is unreachable or slow, so the
    // static data/stats.json (refreshed by the sync-stats workflow) is read instead. If neither gives
    // a number the counter stays hidden and so does the divider beside it.
    const fallback = () => fetch((XK.root || "") + "data/stats.json", { cache: "no-cache" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d && typeof d.views === "number" && !el.dataset.live) show(d.views); })
      .catch(() => { /* no fallback either: stay hidden */ });
    const ask = (retry) => {
      const ctl = typeof AbortController === "function" ? new AbortController() : null;
      const timer = setTimeout(() => { if (ctl) ctl.abort(); fallback(); }, 1500);
      return fetch("/api/hits", { method, headers: { accept: "application/json" }, cache: "no-store", signal: ctl ? ctl.signal : undefined })
        .then((r) => (r.ok && r.status !== 204 ? r.json() : null))
        .then((d) => {
          clearTimeout(timer);
          if (!d || typeof d.visits !== "number") { fallback(); return; }
          el.dataset.live = "1";
          show(d.visits);
          try { localStorage.setItem("xk-visits", JSON.stringify({ n: d.visits, day: today })); } catch (e) { /* ignore */ }
        })
        .catch(() => { clearTimeout(timer); if (retry && !ctl) setTimeout(() => ask(false), 1500); else fallback(); });
    };
    ask(true);
    return el;
  }

  // Badges are a small aside: the library loads only when the page is idle, and a failure to load
  // it must never matter. XK.data.download and the figure exports are the two places worth noting
  // besides opening a tool, and both are single choke points.
  let badgeLib = null;
  function withBadges(fn) {
    if (badgeLib) return badgeLib.then(fn).catch(() => {});
    const start = () => { badgeLib = loadScript(LIBS.badges).then(() => XK.badges); badgeLib.then(fn).catch(() => {}); };
    if (window.requestIdleCallback) window.requestIdleCallback(start, { timeout: 4000 });
    else setTimeout(start, 1200);
  }
  function noteBadge(event) {
    withBadges((b) => {
      if (!b) return;
      const { state, fresh } = b.record(event);
      if (!state.off) fresh.forEach((badge, i) => setTimeout(() => b.announce(badge), 400 + i * 900));
    });
  }
  XK.noteBadge = noteBadge;

  // Shown for a tool that has no entry in js/icons.js yet (tests/home-minimal.test.js keeps that list empty).
  const FALLBACK_ART = '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M8.5 12h7M12 8.5v7"/>';
  // Four soft tints group the categories on the home page: flow and raw-file parsers, cloning and
  // sequences, solutions and cell culture, then data and lab management.
  const TINT_IDS = { "fcs-viewer": "flow", "flow-panel": "flow", "flow-cytometry-mfi": "flow", "ab1-viewer": "flow" };
  const TINT_CAT = { "Flow & Single-Cell": "flow", "Cloning & Sequences": "clone", "Solutions & Cell Culture": "sol" };
  const tintOf = (t) => TINT_IDS[t.id] || ((XK.parserGroup || []).indexOf(t.id) >= 0 ? "flow" : 0) || TINT_CAT[t.category] || "data";
  function tile(t, cls) {
    const art = (XK.icons || {})[t.id];
    const el = h("span", { class: "tile " + catInfo(t.category).cls + (cls ? " " + cls : ""), "data-tint": tintOf(t), "aria-hidden": "true" });
    if (art) el.innerHTML = "<svg " + ICON_ATTRS + ">" + art + "</svg>";
    else el.innerHTML = "<svg " + ICON_ATTRS + ">" + FALLBACK_ART + "</svg>";   // every tool gets a line icon, even a new one
    return el;
  }

  const ICON = {
    // The same tube with its liquid filled in, shown while the rack holds something.
    tubeFull: '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M9.6 12.2h4.8l-1.5 7.3a1 1 0 0 1-1.8 0z" fill="currentColor" fill-opacity=".38"/><path d="M8 3.2h8M9 3.2v4.3l2.1 12a1 1 0 0 0 1.8 0L15 7.5V3.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    star: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
    // Favorites: a quiet outline bookmark (14px); css/app.css tints it blue when on or hovered.
    pin: '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M6.5 3.5h11v17L12 16.5l-5.5 4Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
    link: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    // Load Sample: a four-point spark (monochrome line art).
    sparkle: '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M12 3.5l1.9 5.6 5.6 1.9-5.6 1.9L12 18.5l-1.9-5.6L4.5 11l5.6-1.9zM19 3.5v3M17.5 5h3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    flask: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M9 3h6M10 3v6.2L4.6 18.4A1.8 1.8 0 0 0 6.2 21h11.6a1.8 1.8 0 0 0 1.6-2.6L14 9.2V3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M7.2 15h9.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    // The mark is the split geometric X on a white tile (colours via .bm-* classes in css/app.css). Source: scripts/render-brand.mjs.
    mark: '<svg viewBox="0 0 32 32" width="40" height="40" aria-hidden="true" focusable="false"><defs><linearGradient id="bmg" gradientUnits="userSpaceOnUse" x1="6" y1="0" x2="26" y2="0"><stop class="bm-a" offset="0" stop-color="#0044AA"/><stop class="bm-b" offset="1" stop-color="#0080E6"/></linearGradient></defs><rect class="bm-bg" x=".5" y=".5" width="31" height="31" rx="7.5" fill="#FFFFFF" stroke="#E2E8F0"/><g transform="translate(-4 -2.4) scale(.078125)"><g fill="none" stroke="url(#bmg)" stroke-width="50" stroke-linecap="round" stroke-linejoin="round"><path d="M153.5 153.5L256 256L153.5 358.5"/><path d="M358.5 153.5L308.5 203.5"/><path d="M308.5 308.5L358.5 358.5"/></g></g></svg>',
    // A microcentrifuge tube: a capped cone, which is what the rack holds.
    tube: '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M8 3.2h8M9 3.2v4.3l2.1 12a1 1 0 0 0 1.8 0L15 7.5V3.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M8 10l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };

  // ---------- toast ----------
  const toastEl = h("div", { class: "toast", role: "status", "aria-live": "polite" });
  let toastTimer = null;
  function toast(msg, action) {
    toastEl.textContent = msg; toastEl.classList.add("is-visible");
    toastEl.classList.toggle("has-action", !!action);
    toastEl.classList.toggle("is-link", !!(action && action.whole));
    if (action && action.whole) {
      // The whole line is one real button, so a click, Enter or Space all open the drawer it names.
      const b = h("button", { type: "button", class: "toast-action toast-whole" }, msg);
      b.addEventListener("click", (e) => { e.stopPropagation(); toastEl.classList.remove("is-visible"); action.fn(); });
      toastEl.textContent = ""; toastEl.appendChild(b);
    } else if (action) {
      const b = h("button", { type: "button", class: "toast-action" }, action.label);
      b.addEventListener("click", (e) => { e.stopPropagation(); toastEl.classList.remove("is-visible"); action.fn(); });
      toastEl.appendChild(b);
    }
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove("is-visible"), action ? 6000 : 1800);
  }
  XK.toast = toast;

  // Seasonal logo: when a holiday is active, its decoration (hat, ears, antlers and the like) is layered on top of the
  // original Xook mark, which stays intact underneath (see XK.site.getActiveHoliday and getHolidayVariant in
  // js/lib/site-config.js). The variant is a 32x32 SVG fragment inserted before the mark's closing tag. Returns the node.
  function brandMark(uid) {
    // A second copy of the mark needs its own gradient id: url(#id) resolves to the first element with that id, which may be hidden.
    const svgMark = uid ? ICON.mark.replace(/bmg/g, "bmg" + uid) : ICON.mark;
    const mark = h("span", { class: "brand-mark", "aria-hidden": "true", html: svgMark });
    const hd = XK.site && XK.site.getActiveHoliday && XK.site.getActiveHoliday();
    const art = hd && XK.site.getHolidayVariant(hd);
    if (!art) return mark;
    mark.innerHTML = svgMark.replace(/<\/svg>$/, art + "</svg>");
    mark.classList.add("is-holiday");
    mark.style.color = hd.accentColor;
    mark.setAttribute("role", "img");
    mark.setAttribute("aria-label", hd.tooltip);
    mark.removeAttribute("aria-hidden");
    mark.title = hd.tooltip;
    return mark;
  }

  // ---------- sidebar ----------
  const search = h("input", { type: "search", id: "search", placeholder: "Search tools…", autocomplete: "off", "aria-label": "Search tools" });
  const clear = h("button", { type: "button", class: "search-clear", "aria-label": "Clear search", title: "Clear" }, "×");
  // One search control everywhere: typing filters the tool list, and this button inside the box opens the full palette
  // (recipes, references). It shows the Ctrl+K keycap on desktop and a small icon on phones.
  const moreBtn = h("button", { type: "button", class: "palette-trigger palette-trigger-inline", "aria-label": "Search tools, recipes and references", title: "Jump to a tool, recipe or reference (Ctrl+K or /)" },
    h("span", { class: "palette-icon", "aria-hidden": "true", html: '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M3 4h10M3 8h10M3 12h6"/></svg>' }),
    shortcutBadge());
  const nav = h("nav", { class: "nav", "aria-label": "Tools" });
  const installBtn = h("button", { type: "button", class: "install-btn is-hidden" }, "Install app");
  // Collapse toggle: folds the sidebar into a 44px icon rail on wide screens; the choice persists in localStorage ("xk.navRail").
  const EXPAND_ICON = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="2"/><path d="M6 2.5v11M9 6l2 2-2 2"/></svg>';
  const railBtn = h("button", { type: "button", class: "nav-rail-toggle", "aria-controls": "sidebar" });
  const railIcon = (collapsed) => '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (collapsed ? '<path d="M3.5 4 7.5 8l-4 4M8.5 4l4 4-4 4"/>' : '<path d="M12.5 4 8.5 8l4 4M7.5 4l-4 4 4 4"/>') + '</svg>';
  function setRail(on, save) {
    document.body.classList.toggle("nav-rail", on);
    railBtn.innerHTML = railIcon(on);
    railBtn.title = on ? "Expand the navigation" : "Collapse the navigation to an icon rail";
    railBtn.setAttribute("aria-label", railBtn.title);
    railBtn.setAttribute("aria-expanded", on ? "false" : "true");
    if (save) prefs.set("navRail", on);
  }
  railBtn.addEventListener("click", () => setRail(!document.body.classList.contains("nav-rail"), true));
  setRail(prefs.get("navRail", false) === true, false);
  // While the rail is on, the header bar's top-left carries [expand] [brand] so the mark is never shown twice.
  const railCluster = h("div", { class: "rail-cluster" },
    h("button", { type: "button", class: "rail-expand", title: "Expand sidebar", "aria-label": "Expand sidebar" }, h("span", { html: EXPAND_ICON })),
    h("a", { class: "brand rail-brand", href: "#/", title: "Xook home" }, brandMark("r"), h("span", { class: "brand-name" }, "Xook")));
  railCluster.querySelector(".rail-expand").addEventListener("click", () => setRail(false, true));
  document.body.appendChild(railCluster);
  const sidebar = h("aside", { class: "sidebar", id: "sidebar" },
    h("div", { class: "brand-row" }, railBtn,
      h("a", { class: "brand", href: "#/" },
        brandMark(),
        h("span", null, h("span", { class: "brand-name" }, "Xook"),
          h("span", { class: "brand-sub" }, "\u201cshohk\u201d \u00b7 Calculate · Plot · Simulate")))),
    h("div", { class: "search-box", "data-tour-target": "search-box" }, search, clear, moreBtn),
    installBtn,
    nav,
    XK.labMemoryUI ? XK.labMemoryUI.sidebarButtons() : null,
    h("div", { class: "sidebar-foot" },
      XK.trust ? XK.trust.strip({ compact: true }) : null,
      h("div", { class: "sidebar-foot-links" },
        h("a", { href: (XK.root || "") + "guides.html" }, "Guides"),
        h("a", { href: REPO, target: "_blank", rel: "noopener" }, "GitHub"),
        h("a", { href: REPO + "/issues/new?template=tool_request.md", target: "_blank", rel: "noopener" }, "Suggest a tool")),
      h("div", { class: "sidebar-foot-meta" },
        XK.feedback ? XK.feedback.sidebarButton() : h("span"),
        h("span", { class: "version" }, "v" + XK.version))));

  function navItem(t) {
    const dot = unseenRecent().includes(t.id) && current !== t.id
      ? h("span", { class: "nav-dot", title: "New / recently updated", "aria-label": "New or recently updated" }) : null;
    return h("a", { href: "#/" + t.id, class: "nav-item" + (current === t.id ? " is-active" : ""), "aria-current": current === t.id ? "page" : null },
      tile(t), h("span", { class: "nav-text" }, t.title), inSuite(t.id) ? h("span", { class: "suite-badge", title: "Also available inside the " + inSuite(t.id).title }, "In Suite") : null, dot);
  }
  function inSuite(id) { return XK.workbenches ? XK.workbenches.suiteOf(id) : null; }
  /** The integrated suites: a real link for a built one, a muted unlinked line for one that is coming. */
  /** True for a tool that is a top-level suite: it lives only in the Workbenches section, never in a discipline group. */
  function isSuiteRoot(id) {
    const W = XK.workbenches;
    return !!(W && W.list.some((w) => w.id === id));
  }
  function workbenchEntries(q) {
    const W = XK.workbenches;
    if (!W) return [];
    const core = (XK.coreWorkbenches || []).map((c) => c.id);
    return W.list.filter((w) => !core.includes(w.id)).filter((w) => !q || (w.title + " workbench suite").toLowerCase().indexOf(q.toLowerCase()) >= 0 || (byId(w.id) && matches(byId(w.id), q))).map((w) => {
      const t = w.ready && byId(w.id);
      if (!t) return h("div", { class: "nav-item nav-soon", "aria-disabled": "true", title: w.title + " (coming soon)" }, h("span", { class: "nav-text" }, w.title), h("span", { class: "soon-pill" }, "Coming soon"));
      return h("a", { href: "#/" + w.id, class: "nav-item nav-suite" + (current === w.id ? " is-active" : ""), "aria-current": current === w.id ? "page" : null },
        tile(t), h("span", { class: "nav-text" }, w.title));
    });
  }
  function renderNav() {
    const q = search.value.trim();
    clear.classList.toggle("is-visible", q.length > 0);
    nav.innerHTML = "";
    let any = false;
    const favs = favorites.map(byId).filter((t) => t && matches(t, q));
    if (favs.length) {
      any = true;
      nav.appendChild(h("div", { class: "nav-group" }, h("div", { class: "nav-title" }, "Favorites"), favs.map(navItem)));
    }
    const coreItems = (XK.coreWorkbenches || []).map((c) => byId(c.id)).filter((t) => t && matches(t, q));
    if (coreItems.length) {
      any = true;
      nav.appendChild(h("div", { class: "nav-group nav-core" }, h("div", { class: "nav-title" }, "CORE WORKBENCHES"), coreItems.map(navItem)));
    }
    const wbs = workbenchEntries(q);
    if (wbs.length) { any = true; nav.appendChild(h("div", { class: "nav-group nav-workbenches", "data-tour-target": "menu-list" }, h("div", { class: "nav-title" }, "Workbenches"), wbs)); }
    for (const c of categories()) {
      const items = tools.filter((t) => t.category === c && !isSuiteRoot(t.id) && matches(t, q));
      if (!items.length) continue;
      any = true;
      const closed = !q && collapsed.includes(c) && !items.some((t) => t.id === current);
      const head = h("button", { type: "button", class: "nav-title nav-toggle" + (closed ? " is-closed" : ""), "aria-expanded": closed ? "false" : "true" },
        h("span", null, c), h("span", { class: "nav-count" }, String(items.length)), h("span", { class: "chev", html: ICON.chevron }));
      head.addEventListener("click", () => {
        collapsed = collapsed.includes(c) ? collapsed.filter((x) => x !== c) : collapsed.concat(c);
        prefs.set("collapsed", collapsed); renderNav();
      });
      nav.appendChild(h("div", { class: "nav-group" }, head, closed ? null : items.map(navItem)));
    }
    if (!any) nav.appendChild(XK.ui.emptyState("search", "No tool matches \u201c" + q + "\u201d. Try a shorter word."));
  }

  // ---------- pages ----------
  const main = h("main", { class: "main", id: "main", tabindex: "-1" });
  let current = null;

  /** A faint ⌘K / Ctrl+K badge for the palette triggers. */
  function shortcutBadge() {
    const O = XK.onboarding;
    return O ? h("kbd", { class: "shortcut-badge", "aria-hidden": "true" }, O.shortcutLabel(navigator)) : null;
  }
  /** The Workflow chains row: three compact cards that start a cross-tool hand-off. */
  function chainCards() {
    const O = XK.onboarding;
    if (!O) return null;
    return h("section", { class: "home-group home-chains" },
      h("div", { class: "group-head" }, h("h2", { class: "group-title" }, "Workflow chains"), h("span", { class: "group-note" }, "Results hand over to the next tool")),
      h("div", { class: "cards cards-quick" }, O.CHAINS.map((c) => h("a", { class: "tool-card chain-card", href: c.href },
        h("span", { class: "tool-card-text" }, h("span", { class: "tool-card-title" }, c.title), h("span", { class: "tool-card-sum" }, c.text))))));
  }

  /** Quick-Start Shortcuts: four daily bottlenecks, each one click from the right tool (or the Lab Key drawer). */
  function quickStarts() {
    const sv = (d) => '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + d + "</svg>";
    const items = [
      { t: "Dilution & Master Mix", x: "Calculate stock dilutions, <1 \u00b5L volume alerts, and master mix overage.", href: "#/solution-dilution?tab=dilution", icon: sv('<path d="M6 2h4M7 2v4L3.5 12.5A1.2 1.2 0 0 0 4.6 14h6.8a1.2 1.2 0 0 0 1.1-1.5L9 6V2"/>') },
      { t: "Paste Data to Plot", x: "Paste qPCR, ELISA, or plate numbers for instant stats and clean charts.", href: "#/qpcr-plate", icon: sv('<path d="M2.5 13.5h11M4 13V8M7.5 13V4M11 13V6.5"/>') },
      { t: "Local .FCS Flow", x: "Drop .fcs files in your browser to gate, compensate, and overlay samples.", href: "#/fcs-viewer", icon: sv('<circle cx="5" cy="10.5" r="1.4"/><circle cx="8.5" cy="6" r="1.4"/><circle cx="11.5" cy="9.5" r="1.4"/><path d="M2.5 2.5v11h11"/>') },
      { t: "Bench Cards & Exports", x: "Print clean bench cards for the wet lab, or export 300 DPI PNG, SVG, and PDF.", href: "#/barplot", icon: sv('<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M5 11V8.5M8 11V5.5M11 11V7"/>') },
    ];
    return h("section", { class: "home-quickstarts", "aria-label": "Quick-Start Shortcuts" }, items.map((it) => {
      const inner = [h("span", { class: "qs-ico", "aria-hidden": "true", html: it.icon }),
        h("span", { class: "qs-text" }, h("span", { class: "qs-title" }, it.t), h("span", { class: "qs-sub" }, it.x)),
        h("span", { class: "qs-arrow", "aria-hidden": "true" }, arrowIcon())];
      if (it.drawer) {
        const b = h("button", { type: "button", class: "qs-card", title: it.x }, inner);
        b.addEventListener("click", () => { if (XK.labMemoryUI) XK.labMemoryUI.openKeyDrawer(); });
        return b;
      }
      return h("a", { class: "qs-card", href: it.href, title: it.x }, inner);
    }));
  }
  /** "Guided Bench Workflows": three compact pills; each opens its first tool and turns on the step bar. */
  function workflowPills() {
    const WF = XK.workflows;
    if (!WF) return null;
    return h("section", { class: "home-group home-workflows", "aria-label": "Guided Bench Workflows" },
      h("div", { class: "group-head" }, h("h2", { class: "group-title" }, "Guided Bench Workflows"), h("span", { class: "group-note" }, "A step bar walks you through the tools in order")),
      h("div", { class: "wf-pills" }, WF.WORKFLOWS.map((w) => {
        const b = h("button", { type: "button", class: "wf-pill", "data-workflow": w.id, title: w.steps.map((x) => x.label).join(" \u203a ") },
          h("span", { class: "wf-pill-title" }, w.title), h("span", { class: "wf-pill-steps" }, w.steps.map((x) => x.label).join(" \u203a ")));
        b.addEventListener("click", () => { WF.start(sessionStorage, w.id); location.hash = w.steps[0].href; });
        return b;
      })));
  }
  /** The slim step bar at the top of a tool page while a workflow is open and this tool is one of its steps. */
  function workflowBar(toolId) {
    const WF = XK.workflows;
    let m = null;
    try { m = WF ? WF.barModel(sessionStorage, toolId) : null; } catch (e) { m = null; }
    if (!m) return null;
    const close = h("button", { type: "button", class: "wf-close", "aria-label": "Close workflow", title: "Close workflow" }, "\u00d7");
    const bar = h("div", { class: "wf-bar", role: "status", "data-workflow-bar": m.workflow.id },
      h("span", { class: "wf-bar-name", title: m.workflow.title }, m.workflow.title),
      h("span", { class: "wf-bar-step" }, "Step " + m.index + " of " + m.total + " \u00b7 " + m.current.label),
      m.next ? h("a", { class: "wf-next", href: m.next.href }, ["Next: " + m.next.label, arrowIcon()]) : h("span", { class: "wf-done" }, "Last step"),
      close);
    close.addEventListener("click", () => { WF.dismiss(sessionStorage); bar.remove(); });
    return bar;
  }
  /** First-visit cue flag: "xook_tour_seen" is set once the Quick Tour is opened; storage failures count as not seen. */
  function tourSeen(set) {
    try {
      if (set) { localStorage.setItem("xook_tour_seen", "1"); return true; }
      return localStorage.getItem("xook_tour_seen") === "1";
    } catch (e) { return !!set; }
  }
  /** "Quick Tour": a 10-step spotlight tour. A dark backdrop cuts out the one element each step is about. */
  function quickTour() {
    const key = XK.onboarding ? XK.onboarding.shortcutLabel(navigator) : "Ctrl+K";
    const mq = (q) => (window.matchMedia ? window.matchMedia(q).matches : false);
    // Phone layout: narrow viewport. Touch-only devices get touch wording even on wider screens.
    const narrow = () => mq("(max-width: 767px)");
    const touch = () => narrow() || mq("(hover: none) and (pointer: coarse)");
    // A target counts only if it is rendered, non-empty and at least partly inside the viewport (an off-canvas drawer is not).
    const visible = (el) => {
      if (!el || !el.getBoundingClientRect) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < window.innerWidth && r.top < window.innerHeight * 4;
    };
    // Targets are looked up only through data-tour-target, so desktop and phone DOMs never pick each other's elements.
    const pick = (...names) => {
      for (const n of names) {
        const el = Array.from(document.querySelectorAll('[data-tour-target="' + n + '"]')).find(visible);
        if (el) return el;
      }
      return null;
    };
    const steps = [
      { t: "Your browser-local wet-lab bench", x: () => "Explore open-methodology calculators and visualizers for flow cytometry, cloning and sequences, qPCR, proteins and Western blots, plate assays, and cell culture and solutions. Everything runs 100% locally in your browser with zero logins and complete data privacy.", target: () => pick("hero") },
      { t: "Instant recipes & reagent lookup", x: () => (touch() ? "Tap the search icon" : "Press " + key + " or click the search box") + " to jump to any tool or pull up ready-to-mix lab recipes on the fly. Try typing \u20181x TBST\u2019, \u2018RIPA\u2019, \u2018PBS\u2019 or \u2018TE buffer\u2019 to get exact component weights and volumes immediately.", target: () => pick("search", "search-box"), top: true },
      { t: "Connect workflows with Active Tubes", x: () => "Stop re-typing numbers between steps. Save DNA concentrations, molarities or buffer stocks into virtual Tubes from one calculator, then load them directly into downstream dilution, ligation or master-mix tools.", target: () => pick("tubes"), top: true },
      { t: "Capture every calculation in Bench Log", x: () => (touch() ? "Tap" : "Click") + " \u2018+ Log\u2019 on any tool result to automatically record your inputs, formulas and outputs with a timestamp. Everything is organized locally by date so you can copy or export your entire day\u2019s bench work into your ELN.", target: () => pick("log"), top: true },
      { t: "Pin your daily go-to tools", x: () => (touch() ? "Tap" : "Click") + " the bookmark icon on any card to pin your most-used calculators and recipes under Favorites, keeping them one " + (touch() ? "tap" : "click") + " away right at the top of your screen.", target: () => pick("bookmark"), reveal: true },
      { t: "Execute checklists in distraction-free Bench Mode", x: () => "Queue results into the Bench Sheet, then start Bench Mode for a full-screen checklist with large target volumes, tap-to-strike steps with a soft confirmation chime, an anti-glare dark theme and a screen wake lock. The Bench Sheet scales steps to your sample count, flags sub-microliter pipetting and exports to the Robot Protocol Compiler. The floating Timer offers 1, 5, 15 or 30 minute presets and sends a browser notification where your device supports them. Calculations keep working offline.", target: () => pick("bench-sheet", "timer", "menu") },
      { t: "Warm bench reminders & +10% overage", x: () => "Many recipes and calculators include practical bench reminders from veteran scientists\u2014like cooling agar before adding antibiotics, light-protection alerts, unit guardrails, and a +10% pipetting overage toggle so you never run short on the last tube.", target: () => pick("hero") },
      { t: "Parse raw instrument files in-browser", x: () => "No expensive desktop software needed\u2014drop in raw .fcs flow cytometry files, .ab1 Sanger traces, gel images, or 96-well plate reader matrices to gate, fit 4PL curves, and analyze data locally.", target: () => pick("menu", "menu-list") },
      { t: "Scale, print & compile protocols", x: () => "Open the Bench Sheet to scale every step to your sample count, print a pocket checklist, share a prep handoff link or send the worklist to the Robot Protocol Compiler. Use Save Preset on a recurring calculator to bring back its inputs in one tap.", target: () => pick("bench-sheet", "menu") },
      { t: "One-click ELN copy, bottle labels & URL share", x: () => "Finished a calculation? Hit \u2018Copy for Lab Notebook\u2019 to paste formatted recipes into your lab notebook or team chat, press Print for a clean bottle-label card, or share a URL that restores your exact inputs on a colleague\u2019s screen.", target: () => pick("log") },
    ];
    let i = 0, token = 0;
    const back = h("button", { type: "button", class: "btn qt-back" }, "Back");
    const nextB = h("button", { type: "button", class: "btn btn-primary qt-next" }, "Next");
    const close = h("button", { type: "button", class: "qt-close", "aria-label": "Close tour", title: "Close" }, "\u00d7");
    const title = h("h2", { class: "qt-title", id: "qt-title" }), text = h("p", { class: "qt-text" }), count = h("span", { class: "qt-count" });
    const dlg = h("div", { class: "qt-card", role: "dialog", "aria-modal": "true", "aria-labelledby": "qt-title" }, close, count, title, text, h("div", { class: "qt-actions" }, back, nextB));
    const spot = h("div", { class: "qt-spot", "aria-hidden": "true" });
    const dim = h("div", { class: "qt-dim", "aria-hidden": "true" });
    const scrim = h("div", { class: "qt-scrim" }, dim, spot, dlg);
    let target = null;
    // Read the live rect every call, so the cutout always follows the target through scrolling and layout changes.
    function place() {
      const pad = 6, vw = window.innerWidth, vh = window.innerHeight;
      scrim.classList.toggle("qt-sheet", narrow());
      if (!target || !visible(target)) { spot.style.display = "none"; dim.style.clipPath = ""; dlg.style.cssText = ""; return; }
      const r = target.getBoundingClientRect();
      const x = Math.max(0, r.left - pad), y = Math.max(0, r.top - pad);
      const w = Math.min(vw - x, r.width + pad * 2), hh = Math.min(vh - y, r.height + pad * 2);
      spot.style.display = "block";
      spot.style.left = x + "px"; spot.style.top = y + "px"; spot.style.width = w + "px"; spot.style.height = hh + "px";
      // The dim layer is the whole viewport minus one rectangle (even-odd cutout).
      dim.style.clipPath = 'path(evenodd, "M0 0H' + vw + "V" + vh + "H0z" + "M" + x + " " + y + "h" + w + "v" + hh + "h-" + w + 'z")';
      if (narrow()) { dlg.style.cssText = ""; return; } // phone: the CSS pins the card to the bottom safe area
      const cw = Math.min(380, vw - 24), ch = dlg.offsetHeight || 190;
      const below = r.bottom + pad + 12 + ch <= vh, above = r.top - pad - 12 - ch >= 0;
      const top = below ? r.bottom + pad + 12 : above ? r.top - pad - 12 - ch : Math.max(12, vh - ch - 12);
      const left = Math.min(Math.max(12, r.left), vw - cw - 12);
      dlg.style.position = "fixed"; dlg.style.width = cw + "px"; dlg.style.left = left + "px"; dlg.style.top = top + "px";
    }
    // Follow the page while a smooth scroll settles (scroll events alone can miss the final frames).
    function follow(my) {
      let still = 0, last = "";
      const tick = () => {
        if (my !== token || !scrim.isConnected) return;
        place();
        const sig = target && target.getBoundingClientRect ? Math.round(target.getBoundingClientRect().top) + ":" + Math.round(window.scrollY) : "";
        still = sig === last ? still + 1 : 0; last = sig;
        if (still < 8) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }
    function fill() {
      const my = ++token, st = steps[i];
      count.textContent = "Step " + (i + 1) + " / " + steps.length;
      title.textContent = st.t; text.textContent = st.x();
      back.disabled = i === 0; nextB.textContent = i === steps.length - 1 ? "Finish" : "Next";
      document.body.classList.toggle("qt-reveal", !!st.reveal);
      target = st.target();
      spot.style.display = "none";
      if (target) {
        if (target.closest(".topbar")) {
          // The top bar is sticky: bring the page back to the top so the bar and the card never fight over the same pixels.
          window.scrollTo({ top: 0, behavior: "smooth" });
        } else if (target.closest(".tubes-dock, .sidebar")) {
          // Fixed chrome never scrolls with the page.
        } else if (narrow()) {
          // Centre the target in the free area above the bottom sheet.
          const r = target.getBoundingClientRect(), free = window.innerHeight - (dlg.offsetHeight || 220) - 32;
          window.scrollBy({ top: r.top + r.height / 2 - free / 2, behavior: "smooth" });
        } else if (target.scrollIntoView) target.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
      }
      place();
      follow(my);
    }
    const done = () => { token++; document.body.classList.remove("qt-reveal"); scrim.remove(); document.removeEventListener("keydown", onKey, true); window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
    function onKey(e) { if (e.key === "Escape") { e.preventDefault(); done(); } }
    back.addEventListener("click", () => { if (i > 0) { i--; fill(); } });
    nextB.addEventListener("click", () => { if (i < steps.length - 1) { i++; fill(); } else done(); });
    close.addEventListener("click", done);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", place); window.addEventListener("scroll", place, true);
    document.body.appendChild(scrim);
    fill();
    nextB.focus({ preventScroll: true });
  }

  /**
   * "New here?" row: three short lab stories, each with a one-click start that opens the first tool
   * with example values or example data already in place.
   */
  function walkthroughCards() {
    const O = XK.onboarding;
    if (!O || !O.WALKTHROUGHS) return null;
    const names = (w) => w.tools.map((id) => (byId(id) || {}).title).filter(Boolean).join(" \u203a ");
    return h("section", { class: "home-group home-walk" },
      h("div", { class: "group-head" }, h("h2", { class: "group-title" }, "New here? Start with a real lab walkthrough"),
        h("span", { class: "group-note" }, "Three short stories from the bench, with example data ready to go")),
      h("div", { class: "walk-grid" }, O.WALKTHROUGHS.map((w) => h("article", { class: "walk-card", "data-walkthrough": w.id },
        h("h3", { class: "walk-title" }, w.title),
        h("p", { class: "walk-text" }, w.text),
        h("p", { class: "walk-tools" }, names(w)),
        h("a", { class: "btn btn-primary walk-go", href: w.href }, ["Try this workflow", arrowIcon()])))));
  }

  // Decorative, text-free backdrop for the home hero: a hairline coordinate grid, a DNA double helix
  // and UMAP-style clusters. Right-anchored; CSS fades it out towards the headline.
  const HERO_BACKDROP = (() => {
    let helix1 = "", helix2 = "", rungs = "";
    for (let i = 0; i <= 40; i++) {
      const x = 560 + i * 8.5, a = i * 0.42;
      const y1 = 120 + Math.sin(a) * 38, y2 = 120 - Math.sin(a) * 38;
      helix1 += (i ? "L" : "M") + x.toFixed(1) + " " + y1.toFixed(1);
      helix2 += (i ? "L" : "M") + x.toFixed(1) + " " + y2.toFixed(1);
      if (i % 3 === 0) rungs += "M" + x.toFixed(1) + " " + y1.toFixed(1) + "V" + y2.toFixed(1);
    }
    const dots = (cx, cy, col, pts) => '<g fill="' + col + '" fill-opacity=".34">' + pts.map(([dx, dy, r]) => '<circle cx="' + (cx + dx) + '" cy="' + (cy + dy) + '" r="' + r + '"/>').join("") + "</g>";
    const blob = [[-14, 6, 3], [-6, -10, 2.6], [4, 4, 3.2], [12, -6, 2.4], [-2, 14, 2.8], [16, 12, 2.2], [-18, -4, 2.2], [6, -16, 2.4], [-10, 18, 2]];
    return '<svg viewBox="0 0 1000 240" preserveAspectRatio="xMaxYMid slice" focusable="false">' +
      '<defs><pattern id="hb-grid" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="#0F172A" fill-opacity=".5"/></pattern></defs>' +
      '<rect width="1000" height="240" fill="url(#hb-grid)" opacity=".08"/>' +
      '<path d="M0 60H1000M0 180H1000M720 0V240" stroke="#0F172A" stroke-opacity=".04" fill="none"/>' +
      '<g fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><path d="' + helix1 + '" stroke="#0066FF" stroke-opacity=".18"/><path d="' + helix2 + '" stroke="#06B6D4" stroke-opacity=".18"/><path d="' + rungs + '" stroke="#0D9488" stroke-opacity=".12"/></g>' +
      dots(780, 60, "#0066FF", blob) + dots(870, 190, "#06B6D4", blob.map(([x, y, r]) => [-x, y, r])) + dots(930, 90, "#0D9488", blob.slice(0, 7)) +
      "</svg>";
  })();

  // The Flow & Cytometry tab is a shelf across categories, not a category of its own.
    // Faint monochrome schematics for the two flagship cards (decorative, hidden from assistive tech).
  const FEATURE_ART = {
    "fcs-viewer": '<svg viewBox="0 0 160 110" aria-hidden="true"><path d="M14 8v90h138"/><ellipse cx="88" cy="56" rx="42" ry="24" transform="rotate(-24 88 56)"/><g fill="currentColor" stroke="none"><circle cx="78" cy="60" r="1.6"/><circle cx="92" cy="50" r="1.6"/><circle cx="100" cy="58" r="1.6"/><circle cx="84" cy="68" r="1.6"/><circle cx="70" cy="52" r="1.6"/><circle cx="106" cy="42" r="1.6"/><circle cx="52" cy="82" r="1.6"/><circle cx="126" cy="26" r="1.6"/></g></svg>',
    "plasmid-editor": '<svg viewBox="0 0 160 110" aria-hidden="true"><circle cx="58" cy="55" r="38"/><path d="M58 17v8M20 55h8" stroke-width="1.2"/><path d="M34 30a38 38 0 0 1 46 6" stroke-width="3.4"/><path d="M92 60h60M92 72h60" stroke-width="1.2"/><path d="M118 56v8h8v8" stroke-width="1.6"/></svg>',
    "sequence-converter": '<svg viewBox="0 0 160 110" aria-hidden="true"><path d="M12 30c18 0 18 50 36 50s18-50 36-50 18 50 36 50 18-50 28-50"/><path d="M12 80c18 0 18-50 36-50s18 50 36 50 18-50 36-50 18 50 28 50"/><path d="M30 55h6M66 55h6M102 55h6M138 55h6"/></svg>',
  };
  /** Two editorial cards above the grid: the flagship tools, with a hairline border and a quiet schematic. */
  function featuredCards() {
    const picks = ["plasmid-editor", "fcs-viewer"].map(byId).filter(Boolean);
    if (!picks.length) return null;
    return h("section", { class: "home-group home-featured", "aria-label": "Featured tools" },
      h("div", { class: "feature-grid" }, picks.map((t) => h("a", { class: "feature-card", href: "#/" + t.id },
        h("span", { class: "feature-art", "aria-hidden": "true", html: FEATURE_ART[t.id] || "" }),
        tile(t, "tile-lg"),
        h("span", { class: "feature-text" },
          h("span", { class: "feature-kicker" }, "Featured"),
          h("span", { class: "feature-title" }, t.title),
          h("span", { class: "feature-sum" }, t.summary),
          capsOf(t.id).length ? h("span", { class: "cap-row" }, capsOf(t.id).map(([label, tip]) => h("span", { class: "cap-pill", title: tip }, label))) : null,
          h("span", { class: "feature-go" }, ["Open tool", arrowIcon()])),
        favButton(t.id)))));
  }

  /** The six flagship workbenches as a balanced three-by-two grid with one-line value propositions. */
  function coreCards() {
    const list = (XK.coreWorkbenches || []).filter((c) => byId(c.id));
    if (!list.length) return null;
    return h("section", { class: "home-group home-core", "aria-label": "Core Workbenches" },
      h("div", { class: "group-head" }, h("h2", { class: "group-title" }, "Core Workbenches")),
      h("div", { class: "cards cards-quick" }, list.map((c) => { const t = byId(c.id);
        return h("a", { class: "tool-card", href: "#/" + t.id }, tile(t),
          h("span", { class: "tool-card-text" }, h("span", { class: "tool-card-title" }, t.title), h("span", { class: "tool-card-sum" }, c.line))); })));
  }

  /** A muted card row of the integrated suites, above the discipline groups. */
  function workbenchHome() {
    const W = XK.workbenches;
    if (!W) return null;
    return h("section", { class: "home-group home-workbenches" },
      h("div", { class: "group-head" }, h("h2", { class: "group-title" }, "Workbenches"), h("span", { class: "group-note" }, "End-to-end suites; results hand over between steps")),
      h("div", { class: "cards" }, W.list.map((w) => {
        const t = w.ready && byId(w.id);
        if (!t) return h("div", { class: "tool-card tool-card-soon", "aria-disabled": "true" },
          h("span", { class: "tool-card-text" }, h("span", { class: "tool-card-title" }, w.title), h("span", { class: "tool-card-sum" }, "Planned end-to-end workbench.")), h("span", { class: "soon-pill" }, "Coming soon"));
        return h("a", { class: "tool-card", href: "#/" + w.id }, tile(t), h("span", { class: "tool-card-text" }, h("span", { class: "tool-card-title" }, w.title), h("span", { class: "tool-card-sum" }, t.summary)));
      })));
  }
  // Capability micro-badges on tool cards. Each list was taken from the tool's own code: file inputs,
  // XK.guard wiring and "+ Save Tube" buttons. BOM printing comes from XK.benchBom.supports().
  const CAP_FILE = ["ab1-viewer", "blot-composer", "crispr-edit", "fcs-viewer", "figure-assembler", "pca", "plasmid-editor", "plate-reader-analyzer", "gel-densitometry", "robot-protocol-compiler", "thermocycler-builder"];
  const CAP_GUARD = ["antibody", "bead-cleanup-simulator", "percent-molarity", "robot-protocol-compiler", "thermocycler-builder", "solution-dilution", "dilution", "serial-dilution"];
  const CAP_TUBE = ["fcs-viewer", "gel-densitometry", "roc-auc", "survival-analysis"];
  /** Up to two badges, most distinctive first. */
  function capsOf(id) {
    const out = [];
    if (CAP_FILE.includes(id)) out.push(["Local File", "Opens files from your computer; nothing is uploaded"]);
    if (CAP_GUARD.includes(id)) out.push(["Poka-Yoke", "Built-in guardrails flag unsafe or implausible values"]);
    if (XK.benchBom && XK.benchBom.supports && XK.benchBom.supports(id)) out.push(["BOM \u00b7 Print", "Printable bench card and consumables list"]);
    if (CAP_TUBE.includes(id)) out.push(["Tube Sync", "Results can be saved to Active Tubes"]);
    return out.slice(0, 2);
  }
  function card(t) {
    const suite = XK.workbenches && XK.workbenches.suiteOf(t.id);
    const caps = capsOf(t.id);
    return h("a", { class: "tool-card", href: "#/" + t.id },
      tile(t), h("span", { class: "tool-card-text" }, h("span", { class: "tool-card-title" }, t.title, suite ? h("span", { class: "suite-badge", title: "Also available inside the " + suite.title }, "In Suite") : null), h("span", { class: "tool-card-sum" }, t.summary),
        caps.length ? h("span", { class: "cap-row" }, caps.map(([label, tip]) => h("span", { class: "cap-pill", title: tip }, label))) : null),
      favButton(t.id));
  }

  /**
   * The update capsule: a one-line pill under the hero title that cycles through XK.updates.
   *
   * The queue is generated from the newest "- " bullets of CHANGELOG.md (scripts/changelog-updates.js),
   * so adding a linked bullet there and running the build is all it takes to announce a feature.
   * Rotation pauses while the pointer is over the capsule or focus is inside it, so a link is never
   * pulled away mid-click. Closing stores the newest version in the "seenVersion" preference; the
   * capsule stays hidden until a release with a higher version appears in the changelog.
   */
  function versionCmp(a, b) {
    const pa = String(a).split(".").map(Number), pb = String(b).split(".").map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] || 0) - (pb[i] || 0);
      if (d) return d < 0 ? -1 : 1;
    }
    return 0;
  }
  // Changelog bullets carry HTML entities; the capsule writes plain text, so decode them first.
  function decodeEntities(str) {
    const el = document.createElement("textarea");
    el.innerHTML = String(str).replace(/</g, "&lt;");
    return el.value;
  }
  function updateCapsule() {
    const list = (XK.updates || []).filter((u) => u && u.href && u.title);
    if (!list.length) return null;
    const seen = prefs.get("seenVersion", null);
    if (seen && versionCmp(seen, list[0].version) >= 0) return null;
    let i = 0, paused = false, timer = null;

    const badge = h("span", { class: "uc-badge" });
    const title = h("b", { class: "uc-title" });
    const text = h("span", { class: "uc-text" });
    const body = h("a", { class: "uc-body" }, title, text);
    const live = h("div", { class: "uc-live", "aria-live": "polite", "aria-atomic": "true" }, badge, body);
    const prev = h("button", { type: "button", class: "uc-btn", "aria-label": "Previous update" }, "‹");
    const next = h("button", { type: "button", class: "uc-btn", "aria-label": "Next update" }, "›");
    const close = h("button", { type: "button", class: "uc-btn uc-close", "aria-label": "Dismiss updates" }, "×");
    const box = h("div", { class: "update-capsule", role: "region", "aria-label": "What’s new" },
      live, h("span", { class: "uc-ctrl" }, prev, next, close));

    function fill() {
      const u = list[i];
      const fresh = !seen || versionCmp(u.version, seen) > 0;
      badge.textContent = fresh ? "NEW" : "v" + u.version;
      badge.classList.toggle("is-new", fresh);
      badge.title = u.date ? "Version " + u.version + " · " + u.date : "Version " + u.version;
      title.textContent = decodeEntities(u.title);
      text.textContent = decodeEntities(u.text);
      body.setAttribute("href", u.href);
    }
    function show(n) {
      i = (n + list.length) % list.length;
      live.classList.add("is-out");
      setTimeout(() => { fill(); live.classList.remove("is-out"); }, 160);
    }
    function restart() {
      clearInterval(timer);
      if (list.length > 1) timer = setInterval(() => {
        if (!box.isConnected) { clearInterval(timer); return; }
        if (!paused && !document.hidden) show(i + 1);
      }, 5000);
    }
    // Clicking the capsule opens a short What's New summary; each line there links to the tool itself.
    const pop = h("div", { class: "news-pop", role: "dialog", "aria-label": "What\u2019s new", hidden: "" });
    const wrap = h("div", { class: "uc-wrap" }, box, pop);
    function buildPop() {
      pop.textContent = "";
      const items = XK.onboarding ? XK.onboarding.recentUpdates(list, 3) : list.slice(0, 3);
      items.forEach((u) => pop.appendChild(h("a", { class: "news-item", href: u.href },
        h("b", null, u.title), h("span", null, u.text))));
      pop.appendChild(h("a", { class: "news-all", href: REPO + "/blob/main/CHANGELOG.md", target: "_blank", rel: "noopener" }, ["Full changelog", arrowIcon()]));
    }
    function go() {
      if (pop.hidden) { buildPop(); pop.hidden = false; } else pop.hidden = true;
    }
    pop.addEventListener("click", (e) => { if (e.target.closest("a.news-item")) pop.hidden = true; });
    // Document listeners drop themselves once this capsule has left the page (each home render builds a new one).
    const onDocClick = (e) => {
      if (!wrap.isConnected) { document.removeEventListener("click", onDocClick); document.removeEventListener("keydown", onDocKey); return; }
      if (!pop.hidden && !wrap.contains(e.target)) pop.hidden = true;
    };
    const onDocKey = (e) => { if (e.key === "Escape" && !pop.hidden) pop.hidden = true; };
    document.addEventListener("click", onDocClick);
    document.addEventListener("keydown", onDocKey);
    body.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); go(); });
    box.addEventListener("click", (e) => { if (!e.target.closest("button, a")) { e.stopPropagation(); go(); } });
    prev.addEventListener("click", () => { show(i - 1); restart(); });
    next.addEventListener("click", () => { show(i + 1); restart(); });
    close.addEventListener("click", () => { prefs.set("seenVersion", list[0].version); clearInterval(timer); wrap.remove(); });
    const pause = () => { paused = true; };
    const resume = () => { paused = false; };
    box.addEventListener("mouseenter", pause);
    box.addEventListener("mouseleave", resume);
    box.addEventListener("focusin", pause);
    box.addEventListener("focusout", (e) => { if (!box.contains(e.relatedTarget)) resume(); });
    if (list.length < 2) { prev.hidden = true; next.hidden = true; }
    fill();
    restart();
    return wrap;
  }

  function homePage() {
    const q = search.value.trim();
    // One row: All, Favorites, the flow cytometry shelf, then the real categories (the four most
    // sought first), then links to the static recipe, guide and reference pages.
    const lead = [];
    const cats = categories();
    const ordered = lead.filter((c) => cats.includes(c)).concat(cats.filter((c) => !lead.includes(c)));
    const chips = h("div", { class: "chips", role: "tablist", "aria-label": "Filter by category" },
      [["all", "All"], ["fav", "Favorites"]].concat(ordered.map((c) => [c, c])).map(([k, label]) => {
        const b = h("button", { type: "button", class: "chip" + (filter === k ? " is-active" : ""), role: "tab", "aria-selected": filter === k ? "true" : "false" }, label);
        b.addEventListener("click", () => { filter = k; route(); });
        return b;
      }));
    // The recipes are static pages rather than tools, so they get a link at the end of the row
    // instead of a filter: one click from the home page to all forty of them.
    if (XK.recipeCount) {
      chips.appendChild(h("a", { class: "chip chip-link", href: (XK.root || "") + "recipes.html",
        title: "Standard bench recipes with quantities for 100 mL, 500 mL and 1 L" },
        "Recipes (" + XK.recipeCount + ")"));
    }
    // The long methodology guides are static pages too.
    if (XK.guideCount) {
      chips.appendChild(h("a", { class: "chip chip-link", href: (XK.root || "") + "guides.html",
        title: "Long-form wet-lab and bioinformatics methodology guides" },
        "Guides (" + XK.guideCount + ")"));
    }
    // The reference tables (ladder band sizes, enzyme parameters) are static pages in the same way.
    if (XK.referenceCount) {
      chips.appendChild(h("a", { class: "chip chip-link", href: (XK.root || "") + "reference.html",
        title: "Band sizes for common DNA and protein ladders, and reaction parameters for common restriction enzymes" },
        "Reference tables (" + XK.referenceCount + ")"));
    }
    const sections = [];
    const section = (title, list, note, kind) => list.length && sections.push(h("section", { class: "home-group" + (kind ? " home-" + kind : "") },
      h("div", { class: "group-head" }, h("h2", { class: "group-title" }, title), note ? h("span", { class: "group-note" }, note) : null),
      h("div", { class: "cards" + (kind === "quick" ? " cards-quick" : "") }, list.map(card))));
    if (q) {
      section("Results", tools.filter((t) => matches(t, q)));
    } else if (filter === "all") {
      const feat = featuredCards();
      if (feat) sections.push(feat);
      const own = favorites.concat(recent.filter((id) => !favorites.includes(id)));
      if (own.length) section("Quick access", own.map(byId).filter((t) => t && !t.host).slice(0, 6), "Your pinned and recent tools", "quick");
      const core = coreCards();
      if (core) sections.push(core);
      const wbHome = workbenchHome();
      if (wbHome) sections.push(wbHome);
      const walk = walkthroughCards();
      if (walk) sections.push(walk);
      const chains = chainCards();
      if (chains) sections.push(chains);
      const flows = workflowPills();
      if (flows) sections.push(flows);
      for (const c of categories()) section(c, tools.filter((t) => t.category === c && !isSuiteRoot(t.id)), catInfo(c).blurb);
    } else if (filter === "fav") {
      section("Favorites", favorites.map(byId).filter(Boolean));
      if (!favorites.length) sections.push(h("p", { class: "muted home-empty" }, "Nothing pinned yet. Use the bookmark icon on any tool card to keep it here."));
    } else {
      section(filter, tools.filter((t) => t.category === filter && !isSuiteRoot(t.id)), catInfo(filter).blurb);
    }
    return h("div", { class: "page home" },
      h("header", { class: "hero" },
        h("div", { class: "hero-backdrop", "aria-hidden": "true", html: HERO_BACKDROP }),
        h("div", { class: "hero-top", "data-tour-target": "hero" },
          h("h1", null, "Read the number. ", h("span", { class: "hero-accent" }, "Get it right.")),
          (() => {
            // The divider separates two things, so it shows only when both are on screen: no badges
            // or no count (offline, intranet, no cached file) leaves no dangling "|".
            const divider = h("span", { class: "status-div", "aria-hidden": "true", hidden: "" });
            const have = { badges: false, count: false };
            const sync = () => { if (have.badges && have.count) divider.removeAttribute("hidden"); else divider.setAttribute("hidden", ""); };
            return h("div", { class: "hero-status" },
              badgeRow(() => { have.badges = true; sync(); }),
              divider, visitCount({ bare: true, onShown: () => { have.count = true; sync(); } }));
          })()),
        // The count is the real length of the manifest, so it can never drift from the tool list.
        h("div", { class: "hero-line" },
          h("p", { class: "hero-sub" }, "Browser-local, open-methodology tools for flow cytometry, cloning and sequences, qPCR, proteins and Western blots, plate assays, and cell culture and solutions."),
          !q && filter === "all" ? (() => { const seen = tourSeen(); const b = h("button", { type: "button", class: "hero-tour" + (seen ? "" : " is-new"), title: "A 10-step tour of how to use Xook" }, [XK.ui.glyph("play", 11), h("span", null, "Quick Tour")]); b.addEventListener("click", () => { tourSeen(true); b.classList.remove("is-new"); quickTour(); }); return b; })() : null,
          // Only on an unfiltered, unsearched home page.
          !q && filter === "all" ? updateCapsule() : null),
        !q && filter === "all" && XK.labMemoryUI ? XK.labMemoryUI.metaBar() : null),
      !q && filter === "all" ? quickStarts() : null,
      chips,
      sections.length ? sections : h("p", { class: "muted" }, "No tool matches “" + q + "”."),
      !q && filter === "all" && XK.trust ? XK.trust.strip() : null,
      !q && filter === "all" ? h("aside", { class: "support-banner", "aria-label": "Support Xook" },
        h("p", null, h("strong", null, "Xook is 100% free, browser-local, and open-methodology \u2014 zero uploads, zero paywalls."),
          " If these tools save you hours at the bench, help keep Xook independent."),
        h("a", { class: "support-pill support-pill-lg", href: (XK.site && XK.site.supportUrl) || "https://ko-fi.com/xook", target: "_blank", rel: "noopener noreferrer" }, ["Support Xook on Ko-fi", arrowIcon()])) : null,
      XK.ads && XK.ads.slot("home"),
      pageInfo(null),
      // Curated testimonials sit just above the footer, only on the unfiltered home page.
      !q && filter === "all" && XK.feedback ? XK.feedback.banner() : null);
  }

  /** Launch card for a standalone tool that also lives in a suite (skipped where the tool mounts its own, e.g. the cloning tools and the flow tools). */
  function suiteBanner(t) {
    const W = XK.workbenches;
    if (!W || W.hasOwnHandoff(t.id)) return null;
    return W.launchCard(h, t.id, () => { if (!(XK.pipeline && XK.pipeline.continueInWorkbench(t.id))) location.hash = "#/" + W.suiteOf(t.id).id; });
  }
  /** A quiet inline "Next step" link from an entry calculator into a deeper workflow. */
  function nextStep(t) {
    const list = XK.workbenches && XK.workbenches.NEXT && XK.workbenches.NEXT[t.id];
    if (!list) return null;
    const links = list.filter(([id]) => byId(id));
    if (!links.length) return null;
    const p = h("p", { class: "next-step" }, "Next step: ");
    links.forEach(([id, label], i) => { if (i) p.appendChild(document.createTextNode(" or ")); p.appendChild(h("a", { href: "#/" + id }, label)); });
    return p;
  }
  /** Put the open tool back to its ready-made example, or to its default inputs when it has none (the "Restore example" button on the import banner). */
  XK.restoreDefault = () => {
    const t = activeTool, body = activeBody;
    if (!t || !body || typeof t.render !== "function") return;
    prefs.del("inputs." + t.id);
    if (XK.sessionDraft) XK.sessionDraft.clear(t.id);
    renderTool(t, body, XK.samples && XK.samples.has(t.id) ? XK.samples.linkFor(t.id) : null);
    toast(XK.samples && XK.samples.has(t.id) ? "Example restored" : "Inputs reset");
  };
  function toolPage(t, link) {
    const body = h("div", { class: "tool-body" });
    // Suite members keep the header short: the top bar already carries Share, and Restore example lives in the import bar.
    const inSuitePage = !!(XK.workbenches && XK.workbenches.suiteOf(t.id));
    const actions = h("div", { class: "tool-actions" },
      favButton(t.id, true),
      inSuitePage ? null : actionBtn(ICON.link, "Share", "Copy the result and a link that reopens this tool with your current inputs", () => copyLink(t, body), "copy-link"),
      XK.samples && XK.samples.has(t.id) ? actionBtn(ICON.sparkle, "Load Sample", "Fill this tool with a ready-made example so you can see a result right away", () => { renderTool(t, body, XK.samples.linkFor(t.id)); }, "load-sample") : null);
    const related = tools.filter((x) => x.category === t.category && x.id !== t.id).slice(0, 4);
    const page = h("div", { class: "page tool" },
      workflowBar(t.id),
      h("header", { class: "tool-head" }, pageArt(t), tile(t), h("div", { class: "tool-head-text" }, h("div", { class: "crumb" }, t.category), h("h1", null, t.title), h("p", { class: "lead" }, t.summary)), actions),
      suiteBanner(t),
      body,
      nextStep(t),
      XK.benchCards ? XK.benchCards.render(t.id) : null,
      XK.ads && XK.ads.slot("tool"),
      related.length ? h("section", { class: "related" }, h("h2", { class: "group-title" }, "More " + t.category.toLowerCase() + " tools"), h("div", { class: "cards" }, related.map(card))) : null,
      pageInfo(t.id),
      h("p", { class: "report" }, "Something wrong or missing? ",
        h("a", { href: REPO + "/issues/new?template=wrong_result.md&title=" + encodeURIComponent("[" + t.title + "] "), target: "_blank", rel: "noopener" }, "Tell us on GitHub"), "."));
    if (typeof t.render === "function") renderTool(t, body, link);
    else {
      body.appendChild(h("p", { class: "muted loading" }, "Loading\u2026"));
      loadTool(t)
        .then((full) => { body.innerHTML = ""; renderTool(full, body, link); })
        .catch((e) => { body.innerHTML = ""; body.appendChild(h("p", { class: "error" }, "This tool " + e.message + ". Check your connection and reload the page.")); });
    }
    return page;
  }
  function actionBtn(icon, label, title, fn, feature) {
    const b = h("button", { type: "button", class: "action", title, "data-hint-feature": feature || null }, h("span", { class: "icon", "aria-hidden": "true", html: icon }), h("span", { class: "label" }, label));
    b.addEventListener("click", fn);
    return b;
  }

  // ---------- remembered inputs and share links ----------
  const FIELD_SEL = "input:not([type=file]):not([type=button]):not([type=submit]):not([type=search]):not([data-no-remember]), select:not([data-no-remember]), textarea:not([data-no-remember])";
  const fieldsOf = (el) => Array.from(el.querySelectorAll(FIELD_SEL));
  const signature = (fields) => fields.map((f) => f.tagName[0] + (f.type || "")[0]).join("");
  function readState(fields) {
    return { s: signature(fields), v: fields.map((f) => (f.type === "checkbox" || f.type === "radio" ? (f.checked ? 1 : 0) : f.value)) };
  }
  function applyState(fields, st) {
    if (!st || st.s !== signature(fields) || !Array.isArray(st.v)) return false;
    fields.forEach((f, i) => {
      const v = st.v[i];
      if (f.type === "checkbox" || f.type === "radio") { if (!!v !== f.checked) { f.checked = !!v; if (f.checked) f.dispatchEvent(new Event("change", { bubbles: true })); } }
      else if (f.value !== String(v)) { f.value = v; f.dispatchEvent(new Event("input", { bubbles: true })); f.dispatchEvent(new Event("change", { bubbles: true })); }
    });
    return true;
  }
  /** Render a panel (XK.registerPanel) into a host inside the page of the tool that owns it. */
  XK.embedPanel = (panel, host, link) => renderTool(panel, host, link || null);
  /** Render a registered tool (fetching it first) inside a suite page; `parent` is the suite that owns the page. */
  XK.embedTool = (id, host, link, parent) => {
    const t = byId(id);
    if (!t) return Promise.reject(new Error("unknown tool " + id));
    return loadTool(t).then((real) => { real.parent = parent; renderTool(real, host, link || null); });
  };
  /** On two-column workbenches the methodology and FAQ cards join the right-hand column instead of waiting below the (often taller) left column. Other pages keep them under the tool. */
  function dockExplainers(body) {
    const page = body.closest && body.closest(".page");
    const cards = page && page.querySelector(":scope > .bench-cards");
    if (!cards) return;
    const grid = Array.from(body.querySelectorAll(".tool-grid")).find((g) => g.querySelector(":scope > .inputs:first-child + .result-card"));
    const figures = body.querySelector(":scope > .fig-wrap:not(.fcs-wrap):not(.pm-fig) + details.method");
    const host = body.querySelector(".fcs-wrap > .fig-main") || grid || (figures ? body : null);
    if (host) host.appendChild(cards);
  }

  /** Desktop only: put the caret in the first empty numeric input so typing can start without the mouse. */
  function focusPrimaryInput(body) {
    if (!window.matchMedia || !window.matchMedia("(hover: hover) and (pointer: fine) and (min-width: 1024px)").matches) return;
    setTimeout(() => {
      if (activeBody !== body || (document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName))) return;
      const inputs = Array.from(body.querySelectorAll(".input-group input:not([type=hidden]):not([type=file]):not([type=checkbox]):not([type=radio]), input[type=number]"));
      const ok = (i) => !i.disabled && !i.readOnly && !i.closest("[hidden]") && i.offsetParent !== null;
      const first = inputs.find((i) => ok(i) && i.value === "") || inputs.find(ok);
      if (first) { try { first.focus({ preventScroll: true }); if (first.select) first.select(); } catch (_) { /* ignore */ } }
    }, 60);
  }

  // One-tap volume chips under total-volume inputs; re-scanned when a tool redraws its form (js/lib/bench-ux.js).
  let presetObserver = null, presetBody = null;
  function watchPresets(body) {
    if (!XK.benchUx) return;
    XK.benchUx.scanPresets(body);
    // A panel embedded in a suite page is already watched through the page that holds it.
    if (presetBody && presetBody.isConnected && presetBody !== body && presetBody.contains(body)) return;
    if (presetObserver) presetObserver.disconnect();
    presetBody = body;
    if (typeof MutationObserver === "undefined") return;
    let queued = false;
    presetObserver = new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; if (activeBody === body || body.isConnected) XK.benchUx.scanPresets(body); });
    });
    presetObserver.observe(body, { childList: true, subtree: true });
  }
  if (XK.benchUx) XK.benchUx.wireKeyboard(document);

  function renderTool(t, body, link) {
    body.innerHTML = "";
    activeTool = t; activeBody = body;
    if (XK.grid && XK.grid.live) XK.grid.live.length = 0;   // grids of the previous page are gone
    // A hand-over from another tool (XK.sendTo) is the more deliberate arrival: it is not overwritten
    // by a shared link that happens to be open in the same tab.
    const piping = !!(XK.pipe && XK.pipe.hasPipe(t.id));
    XK.lastResult = null;
    // Paper-only title and date line for Ctrl/Cmd+P; a suite page gets one head, not one per embedded panel.
    const ensureHead = () => { if (!XK.benchUx) return; const top = (body.parentElement && body.parentElement.closest(".tool-body")) || body; if (!top.querySelector(".print-head")) top.insertBefore(XK.benchUx.printHead(t.title), top.firstChild); };
    ensureHead();
    try { t.render(body, link); } catch (e) { body.appendChild(h("p", { class: "error" }, "This tool failed to load: " + e.message)); return; }
    ensureHead();
    watchPresets(body);
    snapshotDefaults(body);
    // Offered after the remembered or shared inputs below were applied, so a value the person set is never overwritten.
    const namedValues = link && link.values ? Array.from(link.values.keys()).filter((k) => k !== "tab") : [];   // ?tab= only picks a suite tab
    const handedOver = piping || !!(link && link.state) || namedValues.length > 0;
    setTimeout(() => { if (activeBody === body) offerAutofill(body, handedOver); }, 0);
    // Guided Tour and Quick Manual buttons for the complex workbenches that registered a tour.
    if (XK.guidedTour) { XK.guidedTour.closeAll(); XK.guidedTour.mount(t.id, body); }
    // A tool that draws its own page can still state its formula and scope: t.method is trusted static HTML.
    if (t.method) body.appendChild(h("details", { class: "card method" }, h("summary", null, "How it's calculated"), h("div", { class: "method-body", html: t.method })));
    if (!t.parent) dockExplainers(body);
    renderTubes();
    // The workflow breadcrumb: only when this tool was reached through Send to, and it survives a refresh.
    const crumb = XK.pipe && XK.pipe.breadcrumb(t.id, t.title);
    if (crumb) body.insertBefore(crumb, body.firstChild);
    const fields = fieldsOf(body);
    focusPrimaryInput(body);
    const shared = link && link.state;
    // The packed form of this release is keyed by label; an older link was positional.
    const packed = shared && !Array.isArray(shared.v) && shared.f && typeof shared.f === "object" ? shared : null;
    let sharedHit = false;
    const presetNote = link && link.preset ? "Loaded shared lab preset \u2014 inputs are ready to run." : (link && link.note) || null;
    if (packed && !piping) sharedHit = applyShared(body, packed);
    if (t.remember === false) {
      if (sharedHit) announceShared(body, presetNote);
      wireDraft(t, body, true, false);   // such a tool keeps its own state; only the leave-page guard applies
      return;
    }
    const legacy = shared && Array.isArray(shared.v) ? shared : null;
    const restored = (legacy && applyState(fields, legacy)) || (!sharedHit && applyState(fields, prefs.get("inputs." + t.id, null)));
    if (sharedHit) announceShared(body, presetNote);
    else if (legacy && restored) toast("Opened with shared inputs");
    // Named values are applied last and win: they are what the sender actually typed.
    if (link && link.values && applyParams(fields, link.values)) toast(link.note || "Opened with shared values");
    let timer = null;
    const save = () => { clearTimeout(timer); timer = setTimeout(() => prefs.set("inputs." + t.id, readState(fieldsOf(body))), 250); };
    body.addEventListener("input", save);
    body.addEventListener("change", save);
    wireDraft(t, body, !!(link && (link.state || (link.values && link.values.size))) || piping || sharedHit, true);
  }

  // ---------- session draft: tables and pasted data survive a refresh; leaving with unrecoverable edits warns ----------
  const guardState = { body: null, dirty: false, hasFile: false, saved: true, flush: null };
  const draftNow = (body) => ({ f: shareValues(body), g: ((XK.grid && XK.grid.live) || []).map((g) => g.value) });
  function wireDraft(t, body, arrivedWithState, keepDraft) {
    const SD = XK.sessionDraft;
    if (!SD) return;
    Object.assign(guardState, { body, dirty: false, hasFile: false, saved: true });
    const now = () => draftNow(body);
    // Offer the previous session, unless this page was opened by a link or a hand-over that carries its own data.
    // Grids register while the tool renders, so the comparison is made once the first paint is done.
    if (!arrivedWithState) {
      setTimeout(() => {
        if (activeBody !== body) return;
        const d = SD.load(t.id);
        if (!d || !SD.differs(d, now())) return;
        const bar = h("div", { class: "pipe-bar draft-bar", role: "status" },
          h("span", { class: "pipe-text" }, "A previous session of this tool was saved on this device."));
        const restore = h("button", { type: "button", class: "btn btn-primary draft-restore" }, "Restore Previous Session");
        const drop = h("button", { type: "button", class: "pipe-x", "aria-label": "Dismiss", title: "Dismiss and forget it" }, "\u00d7");
        restore.addEventListener("click", () => { applyShared(body, d); bar.remove(); toast("Previous session restored"); });
        drop.addEventListener("click", () => { SD.clear(t.id); bar.remove(); });
        bar.append(restore, drop);
        body.insertBefore(bar, body.firstChild);
      }, 0);
    }
    let timer = null;
    const store = () => {
      if (activeBody !== body) return;        // another step of a suite has taken over the page
      guardState.saved = SD.save(t.id, SD.snapshot(now().f, now().g));
    };
    const later = () => { clearTimeout(timer); timer = setTimeout(store, 600); };
    if (keepDraft) ["input", "change", "keyup"].forEach((ev) => body.addEventListener(ev, later));
    body.addEventListener("input", (e) => { if (e.isTrusted) guardState.dirty = true; });
    body.addEventListener("change", (e) => {
      if (!e.isTrusted) return;
      guardState.dirty = true;
      if (e.target && e.target.type === "file" && e.target.files && e.target.files.length) guardState.hasFile = true;
    });
    body.addEventListener("drop", (e) => {
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) { guardState.dirty = true; guardState.hasFile = true; }
    }, true);
    // Work that left the page (a download, a copy, a log entry) is no longer at risk.
    body.addEventListener("click", (e) => {
      const b = e.target && e.target.closest && e.target.closest("button, a");
      if (b && SD.isExportLabel((b.textContent || "") + " " + (b.getAttribute("title") || ""))) { guardState.dirty = false; guardState.hasFile = false; }
    });
    // Tables edited in a grid change without an input event of their own; the page hiding is the last safe moment.
    guardState.flush = keepDraft ? store : null;
  }
  window.addEventListener("pagehide", () => { if (guardState.flush) guardState.flush(); });
  window.addEventListener("beforeunload", (e) => {
    if (XK.sessionDraft && XK.sessionDraft.shouldWarn(guardState)) { e.preventDefault(); e.returnValue = ""; }
  });
  /** Reads both the current UTF-8 packing and the older one; null when it is neither. */
  function decodeState(s) {
    // Size-capped and sanitised: an oversized or malformed hash simply opens the tool with its own defaults.
    const st = XK.share && XK.share.parse(s);
    if (st) return st;
    try {
      if (String(s).length > XK.share.MAX_DECODE) return null;
      return XK.share.sanitize(JSON.parse(decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/"))))));
    } catch (e) { return null; }
  }

  // ---------- Share: the inputs of a tool packed into #/<tool-id>?s=... ----------
  // Header inputs of a grid are part of the grid's own text, so they are not collected twice.
  const shareFieldsOf = (body) => fieldsOf(body).filter((f) => !f.classList.contains("sheet-h"));
  /** {key: string} for every field a link may carry: no files, no hidden search boxes. */
  function shareValues(body) {
    const fields = shareFieldsOf(body), keys = keysOf(fields), out = {};
    // A page with tabs (Solution & Dilution Suite) says which one is open, so a link reopens the same tab.
    const tabHost = (body.closest && body.closest(".tool-body")) || body, tabEl = tabHost.querySelector && tabHost.querySelector("[data-share-tab]");
    if (tabEl) out["Calculator tab"] = tabEl.getAttribute("data-share-tab");
    fields.forEach((f, i) => {
      if (f.type === "radio") { if (f.checked) out[keys[i]] = f.value; return; }
      if (f.type === "checkbox") { out[keys[i]] = f.checked ? "1" : "0"; return; }
      out[keys[i]] = String(f.value == null ? "" : f.value);
    });
    return out;
  }
  /**
   * Put a packed state back, as if typed: grids first (loading one can re-guess the columns a tool
   * offers), then every field, then the fields once more because a tool may rebuild part of its form
   * when its data arrives (qPCR reference genes, for example). Finally one calculation is triggered
   * for a tool whose result waits on a button.
   */
  function applyShared(body, st) {
    const f = st.f || {};
    const source = { has: (k) => Object.prototype.hasOwnProperty.call(f, k), get: (k) => String(f[k]) };
    let hit = false;
    const grids = (XK.grid && XK.grid.live) || [];
    (Array.isArray(st.g) ? st.g : []).forEach((text, i) => {
      if (typeof text !== "string" || !text || !grids[i]) return;
      grids[i].load(text); hit = true;
    });
    if (applyParams(shareFieldsOf(body), source)) hit = true;
    applyParams(shareFieldsOf(body), source);
    if (hit) {
      const go = Array.from(body.querySelectorAll("button.btn-primary:not([disabled])")).find((b) => CALC_BTN.test(b.textContent.trim()));
      if (go) go.click();
    }
    return hit;
  }
  // Only a button that computes is pressed for the person: never one that saves, adds or deletes.
  const CALC_BTN = /^(calculate|run|analy[sz]e|plot|optimi[sz]e|redraw|compute|fit|generate)\b/i;
  function announceShared(body, message) {
    const bar = XK.share && XK.share.notice(message || "Loaded shared parameters");
    if (bar) body.insertBefore(bar, body.firstChild);
  }
  /** The summary of the result on screen, or "" when this tool has not produced one (yet). */
  function resultSummary(body) {
    const last = XK.lastResult;
    if (last && body.contains(last.el)) return XK.share.summarize(last.r);
    // A tool that draws its own result still shows its conclusion in a formula bar.
    const bars = body.querySelectorAll(".formula-text");
    return bars.length ? bars[0].textContent : "";
  }
  async function copyLink(t, body) {
    const packed = XK.share.pack(shareValues(body), ((XK.grid && XK.grid.live) || []).map((g) => g.value));
    // The readable link (#/dilution?c1=10&v2=50) survives a release that adds fields; the packed one is the fallback for long inputs.
    const named = valueLink(t, body);
    const out = XK.share.formatCopy(resultSummary(body), t.id, packed.s, named.length <= 2000 && named.indexOf("?") > -1 ? named : "");
    const note = packed.skipped.length ? " (left out: too large to carry)" : "";
    const msg = out.linkOnly ? "No result yet: link copied" + note : "Copied reproducible result & link" + note;
    try { await navigator.clipboard.writeText(out.text); toast(msg); }
    catch (e) { window.prompt("Copy this text:", out.text); }
  }

  // ---------- share a link that carries the values ----------
  /**
   * A shared link reads like the calculation it opens: #/dilution?c1=10&c2=1&v2=50.
   *
   * The key for a field is its own label, so the link keeps working when a tool gains or loses a
   * field - unlike the packed "?s=" form, which is positional and breaks on the next release. Where a
   * label carries a short symbol in brackets, that symbol is the key, which is both shorter and what
   * the person would have written themselves.
   */
  function slugKey(text) {
    const s = String(text || "").trim();
    const sym = s.match(/\(([A-Za-z][A-Za-z0-9]{0,3})\)/);
    const base = sym ? sym[1] : s.replace(/\([^)]*\)/g, " ");
    return base.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 28);
  }
  function fieldLabel(el) {
    // A control inside its own <label> (the figure tools do this) is named by that label's text,
    // not by the first label found higher up, which would be a neighbour's.
    const wrap = el.closest("label");
    if (wrap) {
      const copy = wrap.cloneNode(true);
      copy.querySelectorAll("input, select, textarea, option").forEach((n) => n.remove());
      const own = copy.textContent.trim();
      if (own) return own;
    }
    let node = el.parentElement, depth = 0;
    while (node && depth++ < 4) {
      const l = node.querySelector("label, .field-label");
      if (l && l.textContent.trim()) return l.textContent.trim();
      node = node.parentElement;
    }
    return "";
  }
  function keyFor(el, i) {
    const aria = el.getAttribute("aria-label") || "";
    // numberField labels its unit menu "<field> unit"; it must not collide with the number itself.
    if (/\sunit$/i.test(aria)) return (slugKey(aria.replace(/\sunit$/i, "")) || "f" + (i + 1)) + "-u";
    if (el.type === "radio") {
      const group = el.closest("[role=radiogroup]");
      return slugKey((group && group.getAttribute("aria-label")) || el.name) || "opt";
    }
    return slugKey(aria || fieldLabel(el)) || "f" + (i + 1);
  }
  /** One key per field, deduplicated; every radio of a group shares the group's key. */
  function keysOf(fields) {
    const used = Object.create(null), groups = Object.create(null);
    return fields.map((f, i) => {
      if (f.type === "radio" && f.name && groups[f.name]) return groups[f.name];
      let k = keyFor(f, i);
      if (used[k]) { let n = 2; while (used[k + "-" + n]) n++; k += "-" + n; }
      used[k] = true;
      if (f.type === "radio" && f.name) groups[f.name] = k;
      return k;
    });
  }
  function paramsOf(fields) {
    const keys = keysOf(fields), out = [];
    fields.forEach((f, i) => {
      if (f.type === "radio") { if (f.checked) out.push([keys[i], f.value]); return; }
      // Both states are written: a receiver whose default differs would otherwise keep their own.
      if (f.type === "checkbox") { out.push([keys[i], f.checked ? "1" : "0"]); return; }
      const v = String(f.value == null ? "" : f.value).trim();
      // A pasted table is data, not a parameter; it would also blow the length a URL can carry.
      if (!v || v.length > 120) return;
      out.push([keys[i], v]);
    });
    return out;
  }
  function applyParams(fields, params) {
    const keys = keysOf(fields);
    let hit = false;
    fields.forEach((f, i) => {
      if (!params.has(keys[i])) return;
      const v = params.get(keys[i]);
      if (f.type === "radio") {
        if (f.value !== v) return;
        hit = true;
        if (!f.checked) { f.checked = true; f.dispatchEvent(new Event("change", { bubbles: true })); }
        return;
      }
      if (f.type === "checkbox") {
        const on = v === "1" || v === "true";
        hit = true;
        if (on !== f.checked) { f.checked = on; f.dispatchEvent(new Event("change", { bubbles: true })); }
        return;
      }
      // A unit the menu no longer offers is left alone rather than silently read as something else.
      if (f.tagName === "SELECT" && !Array.from(f.options).some((o) => o.value === v)) return;
      hit = true;
      if (f.value !== String(v)) {
        f.value = v;
        f.dispatchEvent(new Event("input", { bubbles: true }));
        f.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    return hit;
  }
  function valueLink(t, body) {
    const qs = paramsOf(fieldsOf(body)).map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&");
    return XK.share.ORIGIN + "#/" + t.id + (qs ? "?" + qs : "");
  }

  // ---------- Active Tubes ----------
  let activeTool = null, activeBody = null;
  const TUBES = XK.tubes;

  const tubesLabel = h("span", { class: "tubes-count" }, "Tubes");
  const tubesBadge = h("span", { class: "dock-badge", "aria-hidden": "true", hidden: true });
  const tubesMark = h("span", { class: "tubes-mark", "aria-hidden": "true", html: ICON.tube });
  const tubesBtn = h("button", { type: "button", class: "tubes-btn", "data-tour-target": "tubes", "aria-label": "Tubes", "aria-expanded": "false", "aria-controls": "tubes-panel",
    title: "Values you saved from other tools" },
    tubesMark, tubesLabel, tubesBadge);
  const tubesList = h("div", { class: "tubes-list" });
  const tubesPanel = h("div", { class: "tubes-panel", id: "tubes-panel", hidden: true });

  // "Wet-Lab Quartet": Bench Mode, Timer, Tubes and Bench Log sit together in the top bar, followed by the Support heart.
  const sheetIcon = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" focusable="false"><rect x="3" y="2.2" width="10" height="11.8" rx="1.6"/><path d="M6 2.2V1.2h4v1M5.8 6.2l.8.8 1.4-1.5M9.4 6.4h1.6M5.8 10l.8.8 1.4-1.5M9.4 10.2h1.6"/></svg>';
  const sheetBadge = h("span", { class: "dock-badge", "aria-hidden": "true", hidden: true });
  const sheetPill = h("a", { class: "dock-pill sheet-pill", href: "#/protocol-builder", "data-tour-target": "bench-sheet", "aria-label": "Bench Sheet",
    title: "Plan and scale a run: Bench Sheet, then Bench Mode, then Bench Log" }, h("span", { class: "dock-ico", "aria-hidden": "true", html: sheetIcon }), h("span", { class: "dock-label" }, "Bench Sheet"), sheetBadge);
  function renderSheetBadge() {
    const n = XK.benchSheet ? XK.benchSheet.count() : 0;
    sheetBadge.hidden = !n; sheetBadge.textContent = String(n);
    sheetPill.setAttribute("aria-label", n ? "Bench Sheet, " + n + " steps queued" : "Bench Sheet");
  }
  if (XK.benchSheet) { XK.benchSheet.onChange(renderSheetBadge); renderSheetBadge(); }
  const timerLabel = h("span", { class: "dock-label" }, "Timer");
  const timerBadge = h("span", { class: "dock-badge", "aria-hidden": "true", hidden: true });
  const timerPill = h("button", { type: "button", class: "dock-pill timer-pill", "data-tour-target": "timer", "aria-expanded": "false", "aria-controls": "bt-panel", "aria-label": "Open the bench timer",
    title: "Floating bench timer: 1, 5, 15 or 30 min or a custom time" }, h("span", { class: "dock-ico", "aria-hidden": "true", html: XK.benchTimer.ICON }), timerLabel, timerBadge);
  const tubesDock = h("div", { class: "tubes-dock" }, sheetPill, timerPill, tubesBtn, tubesPanel);
  // "Guides & Tours": the interactive tour menu (js/components/xook-tour.js) sits first in the utility bar.
  if (XK.tour) tubesDock.insertBefore(XK.tour.mount(), sheetPill);
  const benchTimerUi = XK.benchTimer.mount(timerPill, tubesDock, { toast });
  XK.benchTimerUi = benchTimerUi;
  // Durations in steps and bench notes become quiet inline links that start a timer (typography only, no extra buttons).
  (function inlineTimers() {
    const SEL = ".steps li, .bench-notes li";
    let queued = false;
    const run = () => {
      queued = false;
      document.querySelectorAll(SEL).forEach((el) => {
        XK.benchTimer.linkify(el, (sec, phrase) => { benchTimerUi.begin("", sec); toast("Timer started: " + phrase); });
      });
    };
    new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(run); } }).observe(document.body, { childList: true, subtree: true });
    run();
  })();

  /** Every unit the tool on screen offers, read off its own fields - no per-tool list to maintain. */
  function unitsOffered() {
    if (!activeBody) return [];
    const out = [];
    activeBody.querySelectorAll(".input-group select option").forEach((o) => out.push(o.value));
    activeBody.querySelectorAll(".unit-tag").forEach((e) => out.push(e.textContent));
    return out;
  }

  // Values the fields carried when the tool first drew them: "still at its default" is judged against these.
  const fieldDefaults = new WeakMap();
  function snapshotDefaults(body) {
    body.querySelectorAll(".field .input-group input").forEach((i) => fieldDefaults.set(i, i.value));
  }
  /** Every number field of the tool on screen, with the units it offers and whether it is blank or untouched. */
  function fieldInfos() {
    if (!activeBody) return [];
    const out = [];
    activeBody.querySelectorAll(".field").forEach((field) => {
      const input = field.querySelector(".input-group input");
      if (!input) return;
      const select = field.querySelector(".input-group select");
      const tag = field.querySelector(".unit-tag");
      const units = select ? Array.from(select.options).map((o) => o.value) : tag ? [tag.textContent] : [];
      const label = field.querySelector("label");
      const v = input.value.trim();
      out.push({ field, input, select, units, label: (label && label.textContent.trim()) || "this tool",
        empty: v === "" || (fieldDefaults.has(input) && v === String(fieldDefaults.get(input)).trim()) });
    });
    return out;
  }
  /** Write a tube into one of fieldInfos()'s fields (unit menu first), fire the tool's own input events and flash the field. */
  function writeTube(info, tube) {
    const want = TUBES.normUnit(tube.unit);
    if (info.select) {
      const opt = Array.from(info.select.options).find((o) => TUBES.normUnit(o.value) === want);
      if (!opt) return false;
      info.select.value = opt.value;
    }
    info.input.value = tube.value;
    info.input.dispatchEvent(new Event("input", { bubbles: true }));
    if (info.select) info.select.dispatchEvent(new Event("change", { bubbles: true }));
    info.input.classList.add("tube-filled");
    setTimeout(() => info.input.classList.remove("tube-filled"), 1600);
    return true;
  }

  /** Put a tube into the first field whose unit menu offers that very unit. Returns the field's label. */
  function fillTube(tube) {
    const want = TUBES.normUnit(tube.unit);
    if (!want) return null;
    for (const info of fieldInfos()) {
      if (!info.units.some((u) => TUBES.normUnit(u) === want)) continue;
      if (writeTube(info, tube)) return info.label;
    }
    return null;
  }

  /** The slim "Detected in Tube ..." bar above the inputs: only for fields that are blank or still at their default. */
  function offerAutofill(body, handedOver) {
    if (body._tubeBar) body._tubeBar.remove();   // only this body's own bar: a suite nests several panels
    if (handedOver || !XK.tubeUx || !TUBES.count()) return;
    const infos = fieldInfos();
    const offers = XK.tubeUx.autofillOffers(TUBES.all(), infos, 2);
    if (!offers.length || !infos.length) return;
    const bar = h("div", { class: "tube-autofill", role: "status" });
    const items = h("span", { class: "tube-autofill-items" });
    offers.forEach((o) => {
      const t = o.tube;
      const fill = h("button", { type: "button", class: "tube-autofill-fill", title: "Put " + t.value + " " + t.unit + " into this field" }, "Fill " + o.label);
      fill.addEventListener("click", () => {
        const info = fieldInfos().find((x) => x.input === infos[o.field].input);
        if (info && writeTube(info, t)) { fill.disabled = true; fill.textContent = "Filled"; }
      });
      items.appendChild(h("span", { class: "tube-autofill-item" },
        h("span", { class: "tube-autofill-text" }, "Detected in ", h("b", null, t.name), ": " + t.value + (t.unit ? " " + t.unit : "")), fill));
    });
    body._tubeBar = bar;
    const dismiss = h("button", { type: "button", class: "tube-autofill-x", "aria-label": "Dismiss", title: "Dismiss" }, "\u00d7");
    dismiss.addEventListener("click", () => bar.remove());
    bar.append(items, dismiss);
    body.insertBefore(bar, body.firstChild);   // like the shared-link bar: above the whole tool, outside any card a tool redraws
  }

  function localStorageOrNull() { try { return window.localStorage; } catch (e) { return null; } }

  /** A tabular count pill inside a dock button, shown only while the count is above zero. */
  function setBadge(btn, badge, name, n) {
    badge.textContent = n ? String(n) : "";
    badge.hidden = !n;
    btn.setAttribute("aria-label", n ? name + ", " + n + " saved" : name);
  }
  /** A crisp 600 ms highlight that ties a "+ Save Tube" / "+ Log" click to the dock button it fed. */
  const PULSE_MS = 600;
  function pulse(btn) {
    btn.classList.remove("is-pulse");
    void btn.offsetWidth; // restart the animation when two items are saved in a row
    btn.classList.add("is-pulse");
    clearTimeout(btn._pulseTimer);
    btn._pulseTimer = setTimeout(() => btn.classList.remove("is-pulse"), PULSE_MS);
  }
  const pulseDock = () => pulse(tubesBtn);
  /** After an item lands: pulse, toast with a shortcut to the drawer, and open it once on this device's very first save. */
  function cueAfterSave(kind, src, quiet) {
    const isLog = kind === "log";
    const n = isLog ? BLOG.count(BLOG.dateKey()) : TUBES.count();
    if (!isLog) XK.tubeUx.markSeen(localStorageOrNull());   // saving a tube retires the one-time tip for good
    // A dot flies from the button to the dock pill, and the pill pulses when it lands.
    if (src && !isLog) XK.tubeUx.flyTo(src, tubesBtn, () => pulse(tubesBtn)); else
    pulse(isLog ? logBtn : tubesBtn);
    const open = () => (isLog ? openLog(true) : openTubes(true));
    // Deferred so the click that caused the save is not mistaken for an outside click that closes the drawer.
    if (!quiet && TUBES.firstCue(kind)) setTimeout(open, 0);   // a chip hand-over leaves the drawer shut: the next page shows its own bar
    toast(TUBES.cueText(kind, n), { whole: true, fn: () => setTimeout(open, 0) });
  }

  // ---------- Quick Guide card (shared by the Tubes and Bench Log panels) ----------
  const guideOpen = { tube: false, benchlog: false };
  const guideFirst = { tube: true, benchlog: true }; // the first open of a panel in this page load decides auto-show

  /** Decide whether the guide shows when a panel opens: automatically only if never seen on this device. */
  function guideOnOpen(id) {
    if (guideFirst[id]) { guideFirst[id] = false; guideOpen[id] = !XK.quickGuide.seen(id); }
  }
  function closeGuide(id, rerender) {
    if (!guideOpen[id]) return false;
    guideOpen[id] = false; XK.quickGuide.markSeen(id); rerender();
    return true;
  }
  function guideButton(id, rerender) {
    const b = h("button", { type: "button", class: "guide-pill", "aria-expanded": guideOpen[id] ? "true" : "false",
      "aria-controls": "guide-" + id, title: "Show or hide the quick guide" }, "? Quick Guide");
    b.addEventListener("click", (e) => { e.stopPropagation(); if (guideOpen[id]) closeGuide(id, rerender); else { guideOpen[id] = true; rerender(); } });
    return b;
  }
  function guideCard(id, rerender) {
    if (!guideOpen[id]) return null;
    const g = XK.quickGuide.GUIDES[id];
    const bits = (t) => XK.quickGuide.segments(t).map((s) => (s.b ? h("b", null, s.t) : s.t));
    const ok = h("button", { type: "button", class: "guide-ok" }, "Got it");
    ok.addEventListener("click", (e) => { e.stopPropagation(); closeGuide(id, rerender); }); // the card is re-rendered, so the outside-click check must not see a detached target
    return h("div", { class: "guide-card", id: "guide-" + id, role: "region", "aria-label": "Quick Guide" },
      h("h3", { class: "guide-title" }, g.heading),
      h("p", { class: "guide-intro" }, g.intro),
      h("ol", { class: "guide-steps" }, g.steps.map((s) => h("li", null, h("b", { class: "guide-step" }, s.title + ": "), bits(s.text)))),
      h("div", { class: "guide-foot" }, ok));
  }

  // Tubes ticked in the drawer for a batch hand-over; pruned against the rack on every render.
  const tubeSel = new Set();
  const BATCH_TARGETS = [{ id: "stat-test", label: "Send to Stat Test" }, { id: "barplot", label: "Send to Barplot" }];

  function sendTubes(targetId) {
    const picked = TUBES.all().filter((t) => tubeSel.has(t.id));
    const res = XK.pipeData.fromTubes(picked);
    if (res.error) { toast(res.error); return; }
    openTubes(false);
    XK.sendTo(targetId, res.payload, { id: "", title: "Active Tubes" });
  }

  function tubeRow(tube, units, selectable) {
    const canFill = !!activeBody && TUBES.matches(tube, units);
    const name = h("button", { type: "button", class: "tube-name", title: "Rename" }, tube.name);
    name.addEventListener("click", () => {
      const input = h("input", { type: "text", class: "tube-rename", value: tube.name, "aria-label": "Tube name", "data-no-remember": "" });
      const commit = () => { TUBES.rename(tube.id, input.value); renderTubes(); };
      input.addEventListener("keydown", (e) => { if (e.key === "Enter") commit(); if (e.key === "Escape") renderTubes(); });
      input.addEventListener("blur", commit);
      name.replaceWith(input);
      input.focus(); input.select();
    });
    const from = byId(tube.toolId);
    const fill = h("button", { type: "button", class: "tube-fill", disabled: !canFill,
      title: canFill ? "Put this value into the field that takes it" : "No field here takes " + (tube.unit || "this unit") }, "Fill");
    fill.addEventListener("click", () => {
      const where = fillTube(tube);
      toast(where ? "Filled " + tube.name + " into " + where : "No field here takes " + (tube.unit || "this unit"));
      if (where) openTubes(false);
    });
    // U+2398 is tofu on many Windows and Android fonts, so the icon is drawn rather than typed.
    const copy = h("button", { type: "button", class: "tube-icon", title: "Copy the value", "aria-label": "Copy value",
      html: '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M15.5 5.5A2.5 2.5 0 0 0 13 4H6.5A2.5 2.5 0 0 0 4 6.5V13a2.5 2.5 0 0 0 1.5 2.3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>' });
    copy.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(tube.value); toast("Value copied"); } catch (e) { window.prompt("Copy:", tube.value); }
    });
    const del = h("button", { type: "button", class: "tube-icon", title: "Delete this tube", "aria-label": "Delete tube" }, "×");
    del.addEventListener("click", () => { TUBES.remove(tube.id); renderTubes(); });
    let pick = null;
    if (selectable) {
      pick = h("input", { type: "checkbox", class: "tube-pick", "aria-label": "Select " + tube.name, "data-no-remember": "", checked: tubeSel.has(tube.id) });
      pick.addEventListener("click", (e) => e.stopPropagation());
      pick.addEventListener("change", () => { if (pick.checked) tubeSel.add(tube.id); else tubeSel.delete(tube.id); renderTubes(); });
    }
    return h("div", { class: "tube-row" + (canFill ? " is-match" : "") + (selectable ? " is-selectable" : "") },
      h("div", { class: "tube-head" }, pick, name, h("span", { class: "tube-from" }, from ? from.title : tube.toolId || "")),
      h("div", { class: "tube-value" }, tube.value, tube.unit ? h("span", { class: "tube-unit" }, tube.unit) : null),
      h("div", { class: "tube-acts" }, fill, copy, del));
  }

  function labelSelect(key, options, dflt, label) {
    const cur = prefs.get(key, dflt);
    const sel = h("select", { class: "tube-label-select", "aria-label": label, "data-no-remember": "" },
      Object.keys(options).map((k) => h("option", { value: k, selected: k === cur }, options[k])));
    sel.addEventListener("click", (e) => e.stopPropagation());
    sel.addEventListener("change", () => prefs.set(key, sel.value));
    return sel;
  }
  /** "+ Bench Sheet": queue the headline lines of a result (table rows, then steps) on the Bench Sheet. */
  function addToSheetButton(r, t) {
    if (!XK.benchSheet || t.id === "protocol-builder") return null;
    const b = h("button", { type: "button", class: "pill-btn bs-add", title: "Queue this result on your Bench Sheet (plan, scale, then run in Bench Mode)" }, "+ Bench Sheet");
    b.addEventListener("click", () => {
      const steps = XK.benchSheet.fromResult(r, t.title);
      if (!steps.length) { toast("Nothing to queue from this result."); return; }
      const n = XK.benchSheet.append(steps, t.title);
      if (n < 0) { toast("The Bench Sheet is full (" + XK.benchSheet.MAX_STEPS + " steps)."); return; }
      toast("Added " + steps.length + (steps.length === 1 ? " step" : " steps") + " to the Bench Sheet (" + n + " queued).");
      sheetPill.classList.remove("is-pulse"); void sheetPill.offsetWidth; sheetPill.classList.add("is-pulse");
      setTimeout(() => sheetPill.classList.remove("is-pulse"), 700);
    });
    return b;
  }

  /** "Save Preset": keep the current inputs of a recurring calculator in localStorage and reload or delete them from a small menu. */
  const PRESET_KEY = "xk.presets", PRESET_MAX = 8;
  function readPresets(id) {
    try { const all = JSON.parse(localStorage.getItem(PRESET_KEY) || "{}"); return Array.isArray(all[id]) ? all[id].filter((p) => p && typeof p.name === "string" && typeof p.s === "string") : []; }
    catch (e) { return []; }
  }
  function writePresets(id, list) {
    try { const all = JSON.parse(localStorage.getItem(PRESET_KEY) || "{}"); all[id] = list; localStorage.setItem(PRESET_KEY, JSON.stringify(all)); return true; }
    catch (e) { return false; }
  }
  function presetControls(t, body) {
    const wrap = h("span", { class: "preset-ctl" });
    const save = h("button", { type: "button", class: "pill-btn preset-save", title: "Save the current inputs as a preset on this device" }, "Save Preset");
    const sel = h("select", { class: "preset-select", "aria-label": "Saved presets", "data-no-remember": "" });
    const del = h("button", { type: "button", class: "pill-btn preset-del", title: "Delete the selected preset" }, "Delete");
    function refresh() {
      const list = readPresets(t.id);
      sel.textContent = "";
      sel.appendChild(h("option", { value: "" }, "Presets (" + list.length + ")"));
      list.forEach((p, i) => sel.appendChild(h("option", { value: String(i) }, p.name)));
      sel.hidden = del.hidden = !list.length;
    }
    save.addEventListener("click", () => {
      const packed = XK.share.pack(shareValues(body), ((XK.grid && XK.grid.live) || []).map((g) => g.value));
      if (packed.skipped.length) { toast("Inputs are too large to save as a preset."); return; }
      const list = readPresets(t.id);
      const d = new Date(), pad = (n) => String(n).padStart(2, "0");
      list.unshift({ name: "Preset " + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()), s: packed.s });
      if (!writePresets(t.id, list.slice(0, PRESET_MAX))) { toast("Could not save the preset on this device."); return; }
      refresh(); toast("Preset saved on this device");
    });
    sel.addEventListener("change", () => {
      const p = readPresets(t.id)[Number(sel.value)];
      const st = p && decodeState(p.s);
      if (st && applyShared(body, st)) toast("Loaded " + p.name);
      sel.value = "";
    });
    del.addEventListener("click", () => {
      const i = Number(sel.value);
      if (!sel.value) { toast("Pick a preset in the menu first."); return; }
      const list = readPresets(t.id); list.splice(i, 1); writePresets(t.id, list); refresh(); toast("Preset deleted");
    });
    refresh();
    wrap.append(save, sel, del);
    return wrap;
  }

  /** "Print Label": opens a small dialog with the label size, then prints a thermal label or saves a one-label vector PDF. */
  function printLabelButton(r, t) {
    const head = r.primary || (r.rows && r.rows[0] && { label: r.rows[0][0], value: r.rows[0][1] });
    if (!head || head.value == null || head.value === "") return null;
    const b = h("button", { type: "button", class: "pill-btn print-label-btn", title: "Print or save a label for this result" }, "Print Label");
    const savePdf = async (btn) => {
      btn.disabled = true;
      try {
        await loadScript(LIBS.pdfsvg); await loadScript(LIBS.labelpdf);
        const tube = { id: "label", name: String(head.label || t.title), value: String(head.value), unit: "", toolId: t.id, updatedAt: Date.now() };
        const bytes = XK.labelPdf.build([tube], { page: prefs.get("labelPage", "letter"), size: prefs.get("labelSize", "micro"), toolTitle: () => t.title });
        const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
        const a = h("a", { href: url, download: "xook-label.pdf" });
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        toast("Label saved");
      } catch (e) { toast("Could not build the label"); }
      btn.disabled = false;
    };
    const printThermal = async (size, meta) => {
      const body = document.querySelector(".tool-body");
      const parts = body && XK.benchBom ? XK.benchBom.collect(body) : [];
      if (!parts.length) { toast("Nothing to print yet"); return; }
      try { await loadScript(LIBS.labelprint); } catch (e) { toast("Could not build the label"); return; }
      if (XK.trackMetric) XK.trackMetric("thermal_label_printed", t.id);
      XK.labelPrint.print(t.title, parts, size, meta);
    };
    b.addEventListener("click", async () => {
      try { await loadScript(LIBS.labelprint); } catch (e) { /* the dialog still offers the PDF */ }
      const sizes = (XK.labelPrint && XK.labelPrint.SIZES) || {};
      const sel = h("select", { id: "pl-size", class: "pl-size" }, Object.keys(sizes).map((k) => h("option", { value: k }, sizes[k].label)));
      if (XK.labelPrint) sel.value = XK.labelPrint.sizeKey();
      sel.addEventListener("change", () => { if (XK.labelPrint) XK.labelPrint.setSizeKey(sel.value); });
      const close = () => { overlay.remove(); document.removeEventListener("keydown", onKey, true); b.focus({ preventScroll: true }); };
      const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } };
      const printBtn = h("button", { type: "button", class: "btn" }, "Print");
      const pdfBtn = h("button", { type: "button", class: "pill-btn" }, "Save PDF");
      // Storage temperature and creator initials are remembered on this device and printed on the label footer.
      const lm = XK.labelPrint ? XK.labelPrint.loadMeta() : { storage: "", initials: "" };
      const storageIn = h("input", { type: "text", id: "pl-storage", class: "pl-input", maxlength: "12", placeholder: "4 \u00b0C", value: lm.storage, autocomplete: "off" });
      const initialsIn = h("input", { type: "text", id: "pl-initials", class: "pl-input", maxlength: "6", placeholder: "AB", value: lm.initials, autocomplete: "off" });
      const metaNow = () => ({ storage: storageIn.value, initials: initialsIn.value });
      const preview = h("div", { class: "pl-preview", "aria-label": "Label preview" });
      const paintPreview = () => {
        preview.textContent = "";
        if (!XK.labelPrint) return;
        const parts = document.querySelector(".tool-body") && XK.benchBom ? XK.benchBom.collect(document.querySelector(".tool-body")) : [];
        const lab = XK.labelPrint.node(XK.labelPrint.model(t.title, parts, sel.value, null, metaNow()));
        lab.removeAttribute("aria-hidden"); lab.classList.add("is-preview");
        preview.appendChild(lab);
      };
      [storageIn, initialsIn].forEach((i) => i.addEventListener("input", () => { if (XK.labelPrint) XK.labelPrint.saveMeta(metaNow()); paintPreview(); }));
      sel.addEventListener("change", paintPreview);
      printBtn.addEventListener("click", () => { const m = metaNow(); close(); printThermal(sel.value, m); });
      pdfBtn.addEventListener("click", async () => { await savePdf(pdfBtn); close(); });
      const card = h("div", { class: "pl-card", role: "dialog", "aria-modal": "true", "aria-label": "Print label" },
        h("h3", { class: "pl-title" }, "Print Label"),
        h("p", { class: "pl-sub", title: t.title }, String(head.label || t.title) + ": " + String(head.value)),
        sizes && Object.keys(sizes).length ? h("div", { class: "pl-row" }, h("label", { for: "pl-size" }, "Label size"), sel) : null,
        XK.labelPrint ? h("div", { class: "pl-row pl-meta" }, h("label", { for: "pl-storage" }, "Storage"), storageIn, h("label", { for: "pl-initials" }, "Initials"), initialsIn) : null,
        XK.labelPrint ? preview : null,
        h("div", { class: "pl-actions" }, h("button", { type: "button", class: "pill-btn" }, "Cancel"), pdfBtn, XK.labelPrint ? printBtn : null));
      paintPreview();
      card.querySelector(".pl-actions .pill-btn").addEventListener("click", close);
      const overlay = h("div", { class: "pl-overlay no-print" }, card);
      overlay.addEventListener("mousedown", (e) => { if (e.target === overlay) close(); });
      document.body.appendChild(overlay);
      document.addEventListener("keydown", onKey, true);
      (XK.labelPrint ? printBtn : pdfBtn).focus({ preventScroll: true });
    });
    return b;
  }

  async function printLabels(btn) {
    const all = TUBES.all();
    const picked = all.filter((t) => tubeSel.has(t.id));
    const rack = picked.length ? picked : all;
    if (!rack.length) { toast("There are no tubes to label yet"); return; }
    btn.disabled = true;
    try {
      await loadScript(LIBS.pdfsvg); await loadScript(LIBS.labelpdf);
      const bytes = XK.labelPdf.build(rack, { page: prefs.get("labelPage", "letter"), size: prefs.get("labelSize", "micro"),
        toolTitle: (id) => { const t = byId(id); return t ? t.title : ""; } });
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      const a = h("a", { href: url, download: "xook-tube-labels.pdf" });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast("Label sheet saved (" + rack.length + (rack.length === 1 ? " label)" : " labels)"));
    } catch (e) { toast("Could not build the label sheet"); }
    btn.disabled = !TUBES.count();
  }

  function renderTubes() {
    const list = TUBES.all();
    setBadge(tubesBtn, tubesBadge, "Tubes", list.length);
    tubesBtn.classList.toggle("has-tubes", list.length > 0);
    tubesMark.innerHTML = list.length ? ICON.tubeFull : ICON.tube;
    tubesBtn.title = list.length ? "Active Tubes (" + list.length + "): hover for a quick preview" : "Values you saved from other tools";
    const units = unitsOffered();
    tubesList.innerHTML = "";
    Array.from(tubeSel).forEach((id) => { if (!list.some((t) => t.id === id)) tubeSel.delete(id); });
    const selectable = list.length >= 2;
    if (!list.length) {
      tubesList.appendChild(XK.ui.emptyState("tube",
        "Nothing saved yet. Use ", h("b", null, "+ Save Tube"), " on any result to keep it here."));
    } else {
      list.slice().reverse().forEach((t) => tubesList.appendChild(tubeRow(t, units, selectable)));
    }
    tubesPanel.innerHTML = "";
    const clearAll = h("button", { type: "button", class: "tube-clear" }, "Clear all");
    clearAll.addEventListener("click", () => { TUBES.clear(); renderTubes(); });
    // A null child would be written into the panel as the text "null", so absent parts are left out.
    let batch = null;
    if (selectable) {
      const all = h("button", { type: "button", class: "tube-clear" }, tubeSel.size === list.length ? "Select none" : "Select all");
      all.addEventListener("click", (e) => { e.stopPropagation(); /* the panel is re-rendered, so the outside-click check must not see a detached target */ if (tubeSel.size === list.length) tubeSel.clear(); else list.forEach((t) => tubeSel.add(t.id)); renderTubes(); });
      batch = h("div", { class: "tubes-batch" },
        h("div", { class: "tubes-batch-row" }, h("span", { class: "hint" }, tubeSel.size + " selected. Tubes whose names end in a number (Ctrl_1, Ctrl_2) form one group."), all),
        h("div", { class: "tubes-batch-row" }, BATCH_TARGETS.map((tg) => {
          const b = h("button", { type: "button", class: "btn btn-arrow tube-send", disabled: tubeSel.size < 2,
            title: tubeSel.size < 2 ? "Tick at least two tubes" : "Open " + tg.label.replace("Send to ", "") + " with the ticked tubes" }, tg.label);
          b.addEventListener("click", () => sendTubes(tg.id));
          return b;
        })));
    }
    // Print Labels (PDF): ticked tubes when there are any, otherwise the whole rack.
    const elnBtn = elnButton("tube-clear tube-eln", !list.length);
    const printBtn = h("button", { type: "button", class: "tube-clear tube-print", disabled: !list.length,
      title: "Download a vector PDF sheet of tube labels" }, "Print Labels (PDF)");
    printBtn.addEventListener("click", () => printLabels(printBtn));
    const labelOpts = h("div", { class: "tubes-labelopts" },
      h("span", { class: "hint" }, "Label sheet"),
      labelSelect("labelPage", { letter: "Letter", a4: "A4" }, "letter", "Page size"),
      labelSelect("labelSize", { micro: "Microtube 2 \u00d7 0.75 in", cryo: "Cryovial 1.28 \u00d7 0.5 in" }, "micro", "Label size"));
    tubesPanel.append.apply(tubesPanel, [
      h("div", { class: "tubes-head" }, h("b", null, "Active Tubes"), guideButton("tube", renderTubes),
        h("span", { class: "tubes-cap" }, list.length + " / " + TUBES.MAX), elnBtn, printBtn),
      list.length ? labelOpts : null,
      guideCard("tube", renderTubes),
      tubesList,
      batch,
      h("div", { class: "tubes-foot" },
        h("span", { class: "hint" }, activeBody ? "Highlighted tubes fit a field on this page." : "Open a tool to fill a tube into it."),
        list.length ? clearAll : null)].filter(Boolean));
  }

  // ---------- quick preview and the lab notebook note ----------
  const elnText = () => XK.tubeUx.elnNote(TUBES.all(), { now: new Date(), toolTitle: (id) => { const t = byId(id); return t ? t.title : ""; } });
  /** A "Copy as ELN Note" button: timestamped Markdown of every tube on the rack, with a brief Copied! state. */
  function elnButton(cls, disabled) {
    const b = h("button", { type: "button", class: cls, disabled: !!disabled, title: "Copy the tubes as a timestamped note for an electronic lab notebook" }, "Copy as ELN Note");
    b.addEventListener("click", async (e) => {
      e.stopPropagation(); // the drawer is not re-rendered by this click, but the outside-click closer must not run
      const text = elnText();
      if (XK.trackMetric) XK.trackMetric("eln_copied", current || "");
      try { await navigator.clipboard.writeText(text); }
      catch (err) { const ta = h("textarea", null); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); } catch (_) {} ta.remove(); }
      b.textContent = "Copied!"; b.classList.add("ok");
      setTimeout(() => { b.textContent = "Copy as ELN Note"; b.classList.remove("ok"); }, 1400);
    });
    return b;
  }
  const peek = h("div", { class: "tubes-peek", id: "tubes-peek", role: "tooltip", hidden: true });
  tubesDock.appendChild(peek);
  let peekTimer = null;
  function showPeek() {
    const list = TUBES.all();
    if (!list.length || !tubesPanel.hasAttribute("hidden")) return;
    const recent = list.slice(-3).reverse();
    peek.textContent = "";
    peek.append.apply(peek, [
      h("div", { class: "peek-head" }, h("b", null, "Active Tubes"), h("span", { class: "tubes-cap" }, list.length + " / " + TUBES.MAX)),
      recent.map((t) => { const src = byId(t.toolId); return h("div", { class: "peek-row" },
        h("span", { class: "peek-name", title: t.name }, t.name),
        h("span", { class: "peek-val" }, t.value + (t.unit ? " " + t.unit : "")),
        src ? h("span", { class: "peek-from", title: src.title }, src.title) : null); }),
      list.length > 3 ? h("div", { class: "peek-more" }, "+ " + (list.length - 3) + " more in the rack") : null,
      h("div", { class: "peek-foot" }, elnButton("tube-clear tube-eln", false))].flat().filter(Boolean));   // append(null) would write the text "null"
    peek.removeAttribute("hidden");
  }
  const hidePeek = () => { clearTimeout(peekTimer); peek.setAttribute("hidden", ""); };
  // Hover preview is for a mouse; touch and keyboard use the drawer, which carries the same button.
  const canHover = () => window.matchMedia && window.matchMedia("(hover: hover)").matches;
  tubesBtn.addEventListener("mouseenter", () => { if (canHover()) { clearTimeout(peekTimer); peekTimer = setTimeout(showPeek, 200); } });
  tubesDock.addEventListener("mouseleave", hidePeek);
  tubesBtn.addEventListener("click", hidePeek);

  function openTubes(on) {
    const show = on === undefined ? tubesPanel.hasAttribute("hidden") : on;
    if (show) { guideOnOpen("tube"); renderTubes(); benchTimerUi.minimize(); }
    if (show) tubesPanel.removeAttribute("hidden"); else tubesPanel.setAttribute("hidden", "");
    tubesBtn.setAttribute("aria-expanded", show ? "true" : "false");
    tubesDock.classList.toggle("is-open", show);
  }
  tubesBtn.addEventListener("click", (e) => { e.stopPropagation(); openTubes(); });
  document.addEventListener("click", (e) => { if (!tubesDock.contains(e.target)) openTubes(false); });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || tubesPanel.hasAttribute("hidden")) return;
    // Escape closes the guide first; a second press closes the panel.
    if (!closeGuide("tube", renderTubes)) openTubes(false);
  });
  TUBES.onChange(() => { if (!tubesPanel.hasAttribute("hidden")) renderTubes(); });
  // A "+ Save Tube" button inside a tool (XK.tubes.saveButton) announces itself with this event.
  document.addEventListener("xk:tube-saved", () => {
    const a = document.activeElement;
    renderTubes(); cueAfterSave("tube", a && a.tagName === "BUTTON" ? a : null);
  });

  // ---------- Today's Bench Log ----------
  const BLOG = XK.benchLog;
  let logDate = BLOG.dateKey();
  const logLabel = h("span", { class: "log-count", "data-short": "Log" }, "Bench Log");
  const logBadge = h("span", { class: "dock-badge", "aria-hidden": "true", hidden: true });
  const logBtn = h("button", { type: "button", class: "log-btn", "data-tour-target": "log", "aria-expanded": "false", "aria-controls": "log-panel",
    title: "Open your 7-day Bench Log", "aria-label": "Open your 7-day Bench Log" },
    h("span", { class: "log-ico", "aria-hidden": "true", html: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" focusable="false"><rect x="3" y="2" width="10" height="12" rx="1.5"/><path d="M6 5.5h4M6 8h4M6 10.5h2"/></svg>' }), logLabel, logBadge);
  const logList = h("div", { class: "tubes-list log-list" });
  const logPanel = h("div", { class: "log-panel", id: "log-panel", hidden: true });
  tubesBtn.after(logBtn);
  tubesDock.appendChild(logPanel);

  // ---------- History: the tools opened most recently on this browser ----------
  const historyIcon = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M2.6 8a5.4 5.4 0 1 0 1.6-3.8L2.6 5.8M2.6 2.6v3.2h3.2M8 5.2V8l2 1.3"/></svg>';
  const historyBtn = h("button", { type: "button", class: "dock-pill history-pill", "aria-expanded": "false", "aria-controls": "history-panel", "aria-label": "Recently used tools", title: "Recently used tools" },
    h("span", { class: "dock-ico", "aria-hidden": "true", html: historyIcon }), h("span", { class: "dock-label" }, "History"));
  const historyPanel = h("div", { class: "history-panel", id: "history-panel", hidden: true });
  logBtn.after(historyBtn);
  tubesDock.appendChild(historyPanel);
  function renderHistory() {
    if (historyPanel.hasAttribute("hidden")) return;
    const here = activeTool && activeTool.id;
    const list = recent.filter((id) => id !== here && tools.some((t) => t.id === id)).slice(0, 8).map(byId);
    const clear = h("button", { type: "button", class: "tube-clear" }, "Clear history");
    clear.addEventListener("click", (e) => { e.stopPropagation(); recent = []; prefs.set("recent", recent); renderHistory(); });
    historyPanel.replaceChildren(...[
      h("div", { class: "tubes-head" }, h("b", null, "Recently used")),
      list.length
        ? h("ul", { class: "history-list" }, list.map((t) => h("li", null,
          h("a", { class: "history-item", href: "#/" + t.id, onclick: () => openHistory(false) },
            h("span", { class: "history-name" }, t.title), h("span", { class: "history-cat" }, t.category)))))
        : h("p", { class: "history-empty" }, "Tools you open will be listed here."),
      list.length ? h("div", { class: "tubes-foot" }, clear) : null].filter(Boolean));
  }
  function openHistory(on) {
    const show = on === undefined ? historyPanel.hasAttribute("hidden") : on;
    if (show) { openTubes(false); openLog(false); benchTimerUi.minimize(); historyPanel.removeAttribute("hidden"); renderHistory(); }
    else historyPanel.setAttribute("hidden", "");
    historyBtn.setAttribute("aria-expanded", show ? "true" : "false");
  }
  historyBtn.addEventListener("click", (e) => { e.stopPropagation(); openHistory(); });
  tubesBtn.addEventListener("click", () => openHistory(false));
  document.addEventListener("click", (e) => { if (!tubesDock.contains(e.target)) openHistory(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !historyPanel.hasAttribute("hidden")) openHistory(false); });

  const cleanText = (n) => (n ? (n.textContent || "").replace(/\s+/g, " ").trim() : "");

  /** Read the tool on screen: its inputs with units, and the result block the clicked formula bar sits in. */
  function captureLog(formula, anchor) {
    if (!activeTool || !activeBody) return null;
    const inputs = [];
    activeBody.querySelectorAll(".field").forEach((field) => {
      if (field.closest("[hidden]")) return;
      const label = cleanText(field.querySelector("label, .field-label"));
      if (!label) return;
      const input = field.querySelector(".input-group input, textarea");
      const select = field.querySelector("select");
      const checked = field.querySelector(".segmented input:checked");
      if (input && input.value.trim()) {
        const unit = field.querySelector(".input-group select") ? select.value : cleanText(field.querySelector(".unit-tag"));
        const v = input.value.trim();
        inputs.push({ label, value: v.length > 200 ? v.slice(0, 200) + "..." : v, unit });
      } else if (select && !input) {
        const opt = select.selectedOptions && select.selectedOptions[0];
        inputs.push({ label, value: opt ? cleanText(opt) : select.value });
      } else if (checked) {
        const l = field.querySelector('label[for="' + checked.id + '"]');
        inputs.push({ label, value: cleanText(l) || checked.value });
      }
    });
    const scope = (anchor && anchor.parentElement) || activeBody;
    const rows = [];
    scope.querySelectorAll(".rows dt").forEach((dt) => rows.push([cleanText(dt), cleanText(dt.nextElementSibling)]));
    const pl = scope.querySelector(".primary-label"), pv = scope.querySelector(".primary-value");
    return {
      tool: activeTool.title, toolId: activeTool.id, inputs, formula,
      result: pl || pv ? { label: cleanText(pl), value: cleanText(pv) } : null,
      rows,
      warnings: Array.from(scope.querySelectorAll(".bench-alert")).map((a) => cleanText(a)),
    };
  }
  XK.logHook = (formula, anchor) => {
    const cap = captureLog(formula, anchor);
    if (!cap) { toast("Open a tool to log its result."); return false; }
    const res = BLOG.add(cap);
    if (!res.ok) { toast(res.error); return false; }
    cueAfterSave("log");
    return true;
  };

  function logRow(e, date) {
    const del = h("button", { type: "button", class: "tube-icon log-del", title: "Delete this entry", "aria-label": "Delete entry" }, "×");
    del.addEventListener("click", () => { BLOG.remove(date, e.id); });
    const bits = e.inputs.map((i) => i.label + " " + i.value + (i.unit ? " " + i.unit : "")).join("; ");
    return h("div", { class: "log-row" },
      h("div", { class: "log-main" },
        h("div", { class: "tube-head" }, h("b", { class: "log-time" }, e.time), h("span", { class: "log-tool" }, e.tool)),
        bits ? h("div", { class: "tube-value log-inputs" }, bits) : null,
        e.result ? h("div", { class: "log-result" }, (e.result.label ? e.result.label + ": " : "") + e.result.value) : null,
        e.warnings.length ? h("div", { class: "log-warn" }, "! " + e.warnings.join(" ")) : null),
      del);
  }

  function renderLog() {
    const today = BLOG.dateKey();
    const n = BLOG.count(today);
    setBadge(logBtn, logBadge, "Open your 7-day Bench Log", n);
    logBtn.classList.toggle("has-tubes", n > 0);
    if (logPanel.hasAttribute("hidden")) return;
    const days = BLOG.dates();
    if (days.indexOf(today) < 0) days.unshift(today);
    if (days.indexOf(logDate) < 0) logDate = today;
    const entries = BLOG.get(logDate);
    const pick = h("select", { class: "log-date", "aria-label": "Bench Log date" }, days.map((d) =>
      h("option", { value: d }, d === today ? d + " (today)" : d)));
    pick.value = logDate;
    pick.addEventListener("change", () => { logDate = pick.value; renderLog(); });
    logList.innerHTML = "";
    if (!entries.length) {
      logList.appendChild(XK.ui.emptyState("log",
        "Nothing logged for this day. Use ", h("b", null, "+ Log"), " next to any result to record it."));
    } else {
      entries.slice().reverse().forEach((e) => logList.appendChild(logRow(e, logDate)));
    }
    const copy = h("button", { type: "button", class: "btn-copy log-eln", disabled: entries.length ? null : "" }, "Copy for ELN (Markdown)");
    copy.addEventListener("click", async () => {
      const text = BLOG.toMarkdown(logDate);
      if (XK.trackMetric) XK.trackMetric("eln_copied", "bench-log");
      try { await navigator.clipboard.writeText(text); }
      catch (err) { const t = h("textarea", null); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand("copy"); } catch (_) {} t.remove(); }
      copy.textContent = "Copied"; copy.classList.add("ok");
      setTimeout(() => { copy.textContent = "Copy for ELN (Markdown)"; copy.classList.remove("ok"); }, 1600);
    });
    const clear = h("button", { type: "button", class: "tube-clear" }, "Clear day");
    clear.addEventListener("click", () => { BLOG.clearDay(logDate); });
    logPanel.innerHTML = "";
    logPanel.append.apply(logPanel, [
      h("div", { class: "tubes-head" }, h("b", null, "Bench Log"), guideButton("benchlog", renderLog), pick,
        h("span", { class: "tubes-cap" }, entries.length + " / " + BLOG.MAX_PER_DAY)),
      guideCard("benchlog", renderLog),
      logList,
      h("div", { class: "tubes-foot log-foot" }, copy, entries.length ? clear : null)].filter(Boolean));
  }

  function openLog(on) {
    const show = on === undefined ? logPanel.hasAttribute("hidden") : on;
    if (show) { openTubes(false); benchTimerUi.minimize(); logPanel.removeAttribute("hidden"); } else logPanel.setAttribute("hidden", "");
    logBtn.setAttribute("aria-expanded", show ? "true" : "false");
    if (show) { guideOnOpen("benchlog"); renderLog(); }
  }
  XK.openLog = () => openLog(true);
  logBtn.addEventListener("click", (e) => { e.stopPropagation(); openHistory(false); openLog(); });
  document.addEventListener("click", (e) => { if (!tubesDock.contains(e.target)) openLog(false); });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || logPanel.hasAttribute("hidden")) return;
    if (!closeGuide("benchlog", renderLog)) openLog(false);
  });
  BLOG.onChange(renderLog);
  tubesBtn.addEventListener("click", () => openLog(false));
  renderLog();

  // The buttons that act on a finished result (js/ui.js calls these, in this order).
  // Bench Mode comes first: at the bench it is the one being aimed at with a gloved hand.
  XK.resultHooks.push((r) => (activeTool ? XK.benchMode.button(r, { toolId: activeTool.id, title: activeTool.title }) : null));
  /** The "+ Save Tube" button of a result, or null when the result holds no single number. */
  function saveTubeButton(r) {
    if (!activeTool || !r || !r.primary) return null;
    const raw = r.primary.value instanceof Node ? r.primary.value.textContent : r.primary.value;
    const got = r.save || TUBES.parseValue(raw);
    if (!got || !got.value) return null;
    const b = h("button", { type: "button", class: "pill-btn save-tube-btn", title: TUBES.SAVE_TIP }, "+ Save Tube");
    b.addEventListener("click", () => {
      const res = saveResult(got);
      if (!res) return;
      b.textContent = "Saved"; b.classList.add("ok");
      setTimeout(() => { b.textContent = "+ Save Tube"; b.classList.remove("ok"); }, 1600);
      cueAfterSave("tube", b);
    });
    return b;
  }
  /** Save a parsed result number to the rack. Returns the new tube, or null (with a toast) when the rack is full. */
  function saveResult(got) {
    const res = TUBES.add({ value: got.value, unit: got.unit, toolId: activeTool.id });
    if (!res.ok) { toast(res.error); return null; }
    renderTubes();
    return res.tube;
  }
  // "Save & continue" chips under a finished result: save the number, then open the calculator that takes it.
  XK.resultExtras.push((r) => {
    if (!activeTool || !r || !r.primary || !XK.tubeUx) return null;
    const raw = r.primary.value instanceof Node ? r.primary.value.textContent : r.primary.value;
    const got = r.save || TUBES.parseValue(raw);
    if (!got || !got.value) return null;
    const chips = XK.tubeUx.chipsFor(got.unit, activeTool.id);
    if (!chips.length) return null;
    const row = h("div", { class: "next-chips" }, h("span", { class: "next-chips-label" }, ["Save & continue", arrowIcon()]));
    chips.forEach((c) => {
      const b = h("button", { type: "button", class: "next-chip", title: "Save this result to a Tube and open " + c.label }, c.label);
      b.addEventListener("click", () => {
        const last = TUBES.all().pop();
        const same = last && last.value === String(got.value) && last.unit === got.unit && last.toolId === activeTool.id;
        if (!same && !saveResult(got)) return;
        cueAfterSave("tube", b, true);
        setTimeout(() => { location.hash = c.hash; }, 160);
      });
      row.appendChild(b);
    });
    return row;
  });
  // "Continue Workflow": save the number and open the next bench tool (js/lib/continue-flow.js has the chain).
  XK.resultExtras.push((r) => {
    if (!activeTool || !r || !r.primary || !XK.continueFlow || !XK.continueFlow.forTool(activeTool.id)) return null;
    const id = activeTool.id;
    return XK.continueFlow.node({
      toolId: id,
      payload: typeof r.continuePayload === "function" ? r.continuePayload : null,
      save: () => {
        const raw = r.primary.value instanceof Node ? r.primary.value.textContent : r.primary.value;
        const got = r.save || TUBES.parseValue(raw);
        if (!got || !got.value) return null;
        const last = TUBES.all().pop();
        if (last && last.value === String(got.value) && last.unit === got.unit && last.toolId === id) return last;
        return saveResult(got);
      },
    });
  });
  // Bench checklist and tube view for the recipe tools (js/components/pipetting-checklist.js).
  XK.resultDecorators.push((r, el) => { if (XK.pipettingChecklist && activeTool) XK.pipettingChecklist.decorate(r, el, activeTool.id); });
  // "Copy for Lab Notebook": a plain-text summary of the result and the inputs that produced it (js/lib/bench-ux.js).
  XK.resultExtras.push((r, card) => {
    if (!activeTool || !XK.benchUx || !r || !(r.primary || (r.rows && r.rows.length) || r.table)) return null;
    const t = activeTool, body = activeBody;
    const getInputs = () => Array.from(body.querySelectorAll(".field")).slice(0, 14).map((f) => {
      const lab = f.querySelector("label"), inp = f.querySelector("input:not([type=checkbox]):not([type=file]), select");
      if (!lab || !inp || f.offsetParent === null) return null;
      const unit = f.querySelector(".input-group select, .unit-tag");
      const v = inp.tagName === "SELECT" ? (inp.selectedOptions[0] ? inp.selectedOptions[0].textContent : "") : inp.value;
      return [lab.textContent.trim(), String(v).trim() + (unit && inp !== unit && String(v).trim() ? " " + (unit.tagName === "SELECT" ? unit.value : unit.textContent.trim()) : "")];
    }).filter(Boolean);
    // One action row: Bench Sheet (primary), Save Tube, Log (the formula bar's own button, moved here), notebook copy, label, preset.
    const log = card && card.querySelector(".formula-log");
    if (log) { log.classList.remove("formula-copy"); log.classList.add("pill-btn"); }
    return XK.ui.h("div", { class: "eln-row no-print" }, addToSheetButton(r, t), saveTubeButton(r), log, XK.benchUx.elnButton(r, { title: t.title, toolId: t.id, getInputs }), printLabelButton(r, t), presetControls(t, body));
  });
  // The method attribution strip under a result (js/lib/method-strip.js decides which tools have one).
  XK.resultStrips.push((r) => (activeTool && XK.methodStrip ? XK.methodStrip.row(activeTool.id, r) : null));

  // ---------- static page content (SEO article from the HTML) ----------
  // The article is in the HTML so search engines see it without running scripts.
  // It belongs to one page; on any other page it is taken out of the document.
  const infoEl = document.getElementById("page-info");
  const infoFor = infoEl ? infoEl.getAttribute("data-tool") || "" : null;
  if (infoEl) infoEl.remove();
  // The static footer of the page source (for crawlers that run no script) gives way to the app's own.
  const staticFooter = document.getElementById("static-footer");
  if (staticFooter) staticFooter.remove();
  // The article opens with an <h1> so that the raw HTML names the page without a script running.
  // Once the app is up, the page header carries that title, so the spare heading comes out.
  if (infoEl) { const seoH1 = infoEl.querySelector(".seo-h1"); if (seoH1) seoH1.remove(); }
  // The methodology and bench questions are drawn as accordions under the tool (js/lib/bench-cards.js); the copy in the HTML is for crawlers.
  if (infoEl) infoEl.querySelectorAll("[data-bench-static]").forEach((n) => n.remove());
  // The written background is worth having for readers and for search engines, but it is long and it
  // is not what anyone came for. It is folded away on a phone and open on a wide screen; either way
  // the text is in the page.
  function pageInfo(toolId) {
    if (!infoEl || infoFor !== (toolId || "")) return null;
    const wrap = h("details", { class: "info-wrap" },
      h("summary", null, toolId ? "How it works, and common questions" : "About Xook, and common questions"));
    if (window.innerWidth >= 900) wrap.setAttribute("open", "");
    wrap.appendChild(infoEl);
    return wrap;
  }

  // ---------- optional local-mirror badge ----------
  // An intranet mirror publishes /sync-status.json ({syncedAt, commit}); the public site has none. The file is
  // only requested off the public hosts, so xook.uk never logs a 404, and any failure is swallowed.
  const PUBLIC_HOSTS = /^(?:www\.)?xook\.uk$/i;
  let mirror = null, mirrorAsked = false;
  const mirrorText = (m) => "Mirror synced: " + m.syncedAt + (m.commit ? " (" + m.commit + ")" : "");
  function paintMirror() {
    document.querySelectorAll(".sync-badge").forEach((el) => { el.textContent = mirrorText(mirror); el.hidden = false; });
  }
  function askMirror() {
    if (mirrorAsked) return;
    mirrorAsked = true;
    if (PUBLIC_HOSTS.test(location.hostname) || typeof fetch !== "function") return;
    fetch((XK.root || "") + "sync-status.json", { cache: "no-store" })
      .then((r) => (r.ok && /json/i.test(r.headers.get("content-type") || "") ? r.json() : null))
      .then((j) => {
        if (!j || typeof j.syncedAt !== "string" || !j.syncedAt.trim()) return;
        const clip = (v, n) => String(v == null ? "" : v).replace(/[^\w .:+\-/]/g, "").slice(0, n);
        mirror = { syncedAt: clip(j.syncedAt, 40), commit: clip(j.commit, 12) };
        if (mirror.syncedAt) paintMirror(); else mirror = null;
      })
      .catch(() => { /* no status file, or not JSON: nothing to show */ });
  }

  function footer() {
    askMirror();
    const badge = h("span", { class: "sync-badge", title: "This copy of Xook is a local mirror", hidden: !mirror });
    if (mirror) badge.textContent = mirrorText(mirror);
    return h("footer", { class: "site-footer page" },
      h("span", null, "Xook v" + XK.version + " · free and open source (MIT) · © 2026 Xook Lab", badge),
      h("nav", { "aria-label": "Site" },
        h("a", { href: (XK.root || "") + "about.html" }, "About"),
        h("a", { href: (XK.root || "") + "guides.html" }, "Guides"),
        h("a", { href: (XK.root || "") + "privacy.html" }, "Privacy Policy"),
        h("a", { href: (XK.root || "") + "terms.html" }, "Terms of Use"),
        h("a", { href: (XK.root || "") + "contact.html" }, "Contact"),
        h("a", { class: "support-link", href: (XK.site && XK.site.supportUrl) || "https://ko-fi.com/xook", target: "_blank", rel: "noopener noreferrer", title: (XK.site && XK.site.supportLabel) || "Support Xook Development" }, "Support Xook on Ko-fi"),
        h("a", { href: REPO, target: "_blank", rel: "noopener" }, "GitHub"),
        h("a", { href: "https://github.com/HIUWAHWONG/HPDFTool", target: "_blank", rel: "noopener" }, "HPDFTool")),
      // Institutional trust strip: research-use notice and the three pages a lab manager looks for.
      h("div", { class: "site-compliance" },
        h("span", { class: "zero-pii-note" }, "Zero-PII Policy: Your inputs, sequences, and files never leave your browser. We count only anonymous aggregate button clicks (e.g., recipe exports) with no cookies or IP tracking to guide tool improvements."),
        h("span", null, "Research Use Only (RUO) \u00b7 Not for clinical diagnostic procedures."),
        h("nav", { "aria-label": "Compliance" },
          h("a", { href: (XK.root || "") + "privacy.html" }, "Privacy (100% Browser-Local)"),
          h("a", { href: (XK.root || "") + "about.html#editorial-policy" }, "Methodology & Benchmarks"),
          h("a", { href: "mailto:contact@xook.uk?subject=Lab%20%2F%20Enterprise%20inquiry" }, "Lab / Enterprise Inquiries"))));
  }

  // ---------- routing ----------
  function parseHash() {
    const raw = (location.hash || "").replace(/^#\/?/, "");
    const [path, query] = raw.split("?");
    const params = new URLSearchParams(query || "");
    // "s" is the packed form an older Copy link produced; everything else is a named input value, so
    // a shared link stays readable and survives a tool gaining or losing a field.
    // "preset" (a team preset link) and "embed" are page modes, not input values.
    const values = [...params.keys()].filter((k) => k !== "s" && k !== "preset" && k !== "embed").length ? params : null;
    const id = decodeURIComponent(path);
    // A figure dropped back in for re-editing leaves its tool state here for the tool it belongs to.
    const pend = XK.pendingShared && XK.pendingShared.tool === id ? XK.pendingShared : null;
    if (pend) XK.pendingShared = null;
    // A team preset carries one tool's inputs; it only applies to the tool it was made for. It may ride in
    // the real query (?preset=) or in the hash, and it never touches the visitor's own saved defaults.
    let preset = null;
    const presetRaw = params.get("preset") || new URLSearchParams(location.search).get("preset");
    if (presetRaw && !pend && XK.embed) {
      const p = XK.embed.presetDecode(presetRaw);
      if (p && p.tool === id) { preset = p; if (XK.trackMetric) XK.trackMetric("team_preset_shared", id); }
    }
    return { id, shared: pend ? pend.state : preset ? preset.state : params.get("s") ? decodeState(params.get("s")) : null, values, preset: !!preset };
  }
  function badgePage() {
    const page = h("div", { class: "page" }, h("p", { class: "muted loading" }, "Loading\u2026"));
    withBadges((b) => { if (b) { page.innerHTML = ""; page.appendChild(b.page()); } });
    return page;
  }

  /**
   * Point the address bar at the page this view would have been, for analytics that count paths.
   *
   * Only the path is touched; the hash and the query stay exactly as they are, because the router
   * reads the hash and copied links carry their inputs in it. replaceState is what a single-page
   * beacon listens for, so no event needs dispatching by hand.
   */
  function virtualPath(slug) {
    try {
      const want = (location.pathname.replace(/[^/]*$/, "") || "/") + slug;
      if (want === location.pathname) return;
      history.replaceState(history.state, "", want + location.search + location.hash);
    } catch (e) { /* a file:// copy, or a browser that refuses: the tool still works */ }
  }

  // The page scrolls on the window, and css sets scroll-behavior: smooth, which would animate the jump
  // and let the taller tool page cancel it. A route change must land at the top at once.
  let lastRouteId;
  function jumpToTop() {
    try { window.scrollTo({ top: 0, left: 0, behavior: "instant" }); } catch (e) { window.scrollTo(0, 0); }
  }

  /**
   * A walkthrough link ends in ?try=1: press the tool's own "Load example/demo" button once it exists.
   * A tool loaded on demand renders a moment after the route, so look for the button for a few seconds.
   */
  function loadSampleWhenReady(toolId) {
    const O = XK.onboarding;
    let tries = 0;
    const look = () => {
      if (current !== toolId) return;
      const btn = [...main.querySelectorAll("button")].find((b) => O && O.SAMPLE_BUTTON.test(b.textContent.trim()));
      if (btn) { btn.click(); return; }
      if (++tries < 30) setTimeout(look, 100);
    };
    setTimeout(look, 0);
  }

  // ---------- Lab Memory hooks: capture, restore and history recording ----------
  let userTouched = false;   // history records only what a person actually did on this page, not a remembered refill
  let histTimer = null;
  XK.captureInputs = () => (activeBody ? shareValues(activeBody) : {});
  XK.restoreInputs = (slug, inputs) => {
    const packed = XK.share.pack(inputs || {}, []).s;
    const hash = "#/" + slug + (packed ? "?s=" + packed : "");
    if (location.hash === hash) route(); else location.hash = hash;
  };
  XK.reloadFavorites = () => { favorites = prefs.get("favorites", []).filter(byId); renderNav(); };
  /** Called by js/ui.js after each result: a settled calculation (1.5 s without change) joins the history. */
  XK.onResult = (r, el) => {
    clearTimeout(histTimer);
    // Embed mode: every settled result goes to the host page, whether or not anyone touched the form.
    if (XK.embed.active && activeBody && current && activeBody.contains(el)) XK.embed.emit(current, shareValues(activeBody), XK.embed.resultData(r));
    if (!userTouched || !XK.labMemory) return;
    histTimer = setTimeout(() => {
      if (!activeTool || !activeBody || !activeBody.contains(el)) return;
      const head = r && r.primary;
      const val = head ? String(head.value instanceof Node ? head.value.textContent : head.value).trim() : "";
      if (!val) return;
      XK.labMemory.recordCalc({ slug: current || activeTool.id, title: activeTool.title, inputs: shareValues(activeBody), summary: String(head.label).trim() + ": " + val });
    }, 1500);
  };
  ["input", "change"].forEach((t) => main.addEventListener(t, (e) => { if (e.isTrusted) userTouched = true; }, true));
  // A tool that draws its own result page posts no structured result; in embed mode its on-screen summary is sent instead.
  let embedTimer = null;
  if (XK.embed.active) ["input", "change"].forEach((t) => main.addEventListener(t, () => {
    const started = Date.now();
    clearTimeout(embedTimer);
    embedTimer = setTimeout(() => {
      if (!activeBody || !current || XK.embed.lastAt() >= started) return;
      const summary = resultSummary(activeBody);
      if (summary) XK.embed.emit(current, shareValues(activeBody), { summary });
    }, 700);
  }, true));

  function route() {
    // A Magic Link (#key=XOOK-...) restores the profile, then the address bar goes back to the home page.
    const magicKey = XK.labMemory ? XK.labMemory.keyFromHash(location.hash) : "";
    if (magicKey) {
      history.replaceState(null, "", location.pathname + location.search + "#/");
      XK.labMemory.applyKey(magicKey).then((res) => {
        if (res.ok) { XK.reloadFavorites(); toast("Lab profile restored from key"); } else toast(res.error);
        route();
      });
      return;
    }
    // An invite link (#pass=XOOK-PASS-...) opens the Lab Pass review. It never applies itself.
    const invite = XK.labAuth ? XK.labAuth.passFromHash(location.hash) : "";
    if (invite) {
      history.replaceState(null, "", location.pathname + location.search + "#/");
      if (XK.labAuthUI) XK.labAuthUI.review(invite);
      route();
      return;
    }
    const { id, shared, values, preset } = parseHash();
    // Only a change of page scrolls; a same-page update (Share link restore, query-only hash) stays put.
    const pageChanged = id !== lastRouteId;
    lastRouteId = id;
    // #/log is not a page: it opens the Bench Log drawer over the home page.
    const wantLog = id === "log";
    if (id === "badges") {
      current = null;
      document.body.classList.remove("is-home");
      main.innerHTML = "";
      main.appendChild(badgePage());
      main.appendChild(footer());
      document.title = "Achievements · Xook";
      document.body.classList.remove("nav-open");
      renderNav();
      if (pageChanged) jumpToTop();
      return;
    }
    // A tool folded into another keeps its old address: #/seq-tools opens #/sequence-converter.
    // "tool|tab" means the old tool is now a tab of the new one: the tab rides along as ?tab=.
    const aliasSpec = ((XK.toolAliases || {})[id] || "").split("|"), aliasTo = aliasSpec[0], aliasTab = aliasSpec[1];
    if (aliasTo && byId(aliasTo)) {
      let hash = location.hash.replace(/^#\/?[^?]*/, "#/" + aliasTo);
      if (aliasTab) hash += (hash.indexOf("?") < 0 ? "?" : "&") + "tab=" + aliasTab;
      location.hash = hash; return;
    }
    const t = byId(id);
    current = t ? t.id : null;
    // A chain of Send to hops belongs to the tool it ended on; any other page ends it.
    if (XK.pipe) XK.pipe.settleChain(t ? t.id : "");
    if (t) markSeen(t.id);
    if (t && XK.labMemory) XK.labMemory.recordVisit(t.id);
    userTouched = false;
    activeTool = null; activeBody = null;
    // A tool that carries more state than its fields - a graph, a layout - reads its own parameter
    // here. The address bar is tidied up at the end of this function and a tool loaded on demand
    // renders after that, so the values have to be put somewhere that outlives the hash.
    XK.linkParams = values;
    main.innerHTML = "";
    document.body.classList.toggle("is-home", !t);   // the home page gets the white canvas (css/app.css)
    main.appendChild(t ? toolPage(t, { state: shared, values, preset }) : homePage());
    main.appendChild(footer());
    document.title = t ? t.title + " · Xook" : "Xook · Free lab calculators and tools";
    virtualPath(t ? t.id + "-calculator" : "");
    document.body.classList.remove("nav-open");
    renderNav();
    if (t) {
      noteBadge({ tool: t.id, category: t.category });
      recent = [t.id].concat(recent.filter((x) => x !== t.id)).slice(0, 9);
      prefs.set("recent", recent);
      prefs.set("paletteRecent", XK.commandPalette.pushRecent(prefs.get("paletteRecent", []), t.id));
      main.focus({ preventScroll: true });
      if (shared || values) history.replaceState(null, "", preset ? location.pathname + XK.embed.withoutParam(location.search, "preset") + "#/" + t.id : "#/" + t.id);
      if (XK.embed.active) { XK.embed.setCredit(t.id); if (XK.trackMetric) XK.trackMetric("embed_loaded", t.id); }
    }
    renderTubes();
    if (t && values && values.get("try")) loadSampleWhenReady(t.id);
    if (pageChanged && !wantLog) jumpToTop();
    if (wantLog) { history.replaceState(null, "", "#/"); openLog(true); }
  }

  // ---------- events ----------
  const palette = XK.commandPalette.mount({
    entries: XK.commandPalette.buildEntries(tools, XK.pageIndex || []),
    getRecent: () => prefs.get("paletteRecent", []).filter(byId),
  });
  search.addEventListener("input", () => { renderNav(); if (!current) route(); });
  search.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { const first = tools.find((t) => matches(t, search.value.trim())); if (first) { location.hash = "#/" + first.id; search.blur(); } }
    if (e.key === "Escape") { search.value = ""; renderNav(); if (!current) route(); search.blur(); }
  });
  clear.addEventListener("click", () => { search.value = ""; search.focus(); renderNav(); if (!current) route(); });
  // Capture phase plus preventDefault/stopPropagation: the page claims Ctrl/Cmd+K before the browser or any
  // other handler can send focus to the address bar.
  document.addEventListener("keydown", (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || "") || (document.activeElement || {}).isContentEditable;
    if (typeof e.key === "string" && e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey) && !e.altKey) { e.preventDefault(); e.stopPropagation(); palette.open(); }
    else if (e.key === "/" && !typing && !palette.isOpen() && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); palette.open(); }
  }, { capture: true });
  // Ctrl/Cmd+Enter copies the primary result (the tool's own Copy button, so the text is identical) and says so inline.
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.defaultPrevented) return;
    if (palette.isOpen() || !activeBody) return;
    const btn = activeBody.querySelector(".result-actions .btn-copy");
    if (!btn || btn.disabled || btn.closest("[hidden]")) return;
    e.preventDefault();
    btn.click();
    toast("Copied");
  });
  // Escape closes the innermost open popover (disclosure menus, details popovers) when nothing above it handled the key.
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    const open = document.querySelector("details.popover[open], details[data-popover][open], [data-popover]:not([hidden])");
    if (!open) return;
    if (open.tagName === "DETAILS") open.removeAttribute("open"); else open.hidden = true;
  });
  window.addEventListener("hashchange", route);
  for (const ev of ["pointerenter", "focusin", "touchstart"]) {
    document.addEventListener(ev, (e) => {
      const a = e.target.closest && e.target.closest('a[href^="#/"]');
      if (a) prefetch(decodeURIComponent(a.getAttribute("href").replace(/^#\/?/, "").split("?")[0]));
    }, { capture: true, passive: true });
  }

  // Install as an app (Chrome, Edge, Android). Safari users use "Add to Home Screen".
  let installEvent = null;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvent = e; installBtn.classList.remove("is-hidden"); });
  installBtn.addEventListener("click", async () => {
    if (!installEvent) return;
    installEvent.prompt();
    try { await installEvent.userChoice; } catch (e) { /* ignore */ }
    installEvent = null; installBtn.classList.add("is-hidden");
  });
  // A new release installs in the background (the worker skips waiting), but this page keeps the old scripts
  // until it reloads. A small dismissible pill offers that reload. Nothing here needs the network: offline or
  // on an intranet mirror the update check simply fails and no pill appears.
  XK.showUpdatePill = function () {
    if (document.querySelector(".update-pill")) return;
    const reload = h("button", { type: "button", class: "update-pill-go" }, "Reload");
    const close = h("button", { type: "button", class: "update-pill-x", "aria-label": "Dismiss update notice", title: "Dismiss" }, "\u00d7");
    const pill = h("div", { class: "update-pill", role: "status" }, h("span", { class: "update-pill-text" }, "New Xook update ready"), reload, close);
    reload.addEventListener("click", () => location.reload());
    close.addEventListener("click", () => pill.remove());
    document.body.appendChild(pill);
  };
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol) && location.hostname !== "localhost") {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (hadController) XK.showUpdatePill(); });
    window.addEventListener("load", () => {
      navigator.serviceWorker.register((XK.root || "") + "sw.js").then((reg) => {
        const check = () => { try { reg.update().catch(() => {}); } catch (e) { /* ignore */ } };
        document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
      }).catch(() => {});
    });
  }

  const menuBtn = h("button", { type: "button", class: "menu-btn", "data-tour-target": "menu", "aria-label": "Show tools", "aria-controls": "sidebar" }, h("span"), h("span"), h("span"));
  menuBtn.addEventListener("click", () => document.body.classList.toggle("nav-open"));
  const scrim = h("div", { class: "scrim", "aria-hidden": "true" });
  scrim.addEventListener("click", () => document.body.classList.remove("nav-open"));
  const paletteBtn = h("button", { type: "button", class: "palette-trigger", id: "palette-trigger", "data-tour-target": "search", "aria-label": "Search tools, recipes and references", title: "Jump to\u2026 (Ctrl+K)" }, h("span", { class: "palette-icon", "aria-hidden": "true", html: '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="6.8" cy="6.8" r="4.6"/><path d="M10.3 10.3L14 14"/></svg>' }), h("span", { class: "palette-label" }, "Search"), shortcutBadge());
  // A small inline "Copied" pill next to whatever was clicked, for every successful clipboard write (tables, values, scripts).
  (function copiedPill() {
    const cb = navigator.clipboard;
    if (!cb || typeof cb.writeText !== "function" || cb.__xkPill) return;
    let last = null;
    document.addEventListener("click", (e) => { last = e.target && e.target.closest ? e.target.closest("button, a, [role=button], td, output, code, pre") : null; }, true);
    const orig = cb.writeText.bind(cb);
    cb.writeText = function (text) {
      const done = orig(text);
      const anchor = last;
      Promise.resolve(done).then(() => {
        if (!anchor || !anchor.getBoundingClientRect) return;
        const r = anchor.getBoundingClientRect();
        const pill = h("span", { class: "copied-pill", role: "status" }, "Copied");
        pill.style.left = Math.max(8, Math.min(window.innerWidth - 80, r.left + r.width / 2 - 28)) + "px";
        pill.style.top = Math.max(8, r.top - 30) + "px";
        document.body.appendChild(pill);
        setTimeout(() => pill.remove(), 1300);
      }, () => {});
      return done;
    };
    cb.__xkPill = true;
  })();
  // One delegated listener serves every element carrying the palette-trigger class.
  document.addEventListener("click", (e) => { if (e.target.closest && e.target.closest(".palette-trigger")) palette.open(); });
  // The header Support pill opens a small menu (donate link or the feedback modal) instead of leaving the page at once.
  const supportUrl = (XK.site && XK.site.supportUrl) || "https://ko-fi.com/xook";
  const supportPill = h("button", { type: "button", class: "support-pill", "aria-haspopup": "menu", "aria-expanded": "false", title: "Support Xook" },
      h("span", { class: "sp-icon", "aria-hidden": "true", html: XK.site.supportIcon }), h("span", null, "Support", h("span", { class: "sp-long" }, " Xook")));
  let supportMenu = null;
  function closeSupportMenu(refocus) {
    if (!supportMenu) return;
    supportMenu.remove(); supportMenu = null;
    supportPill.setAttribute("aria-expanded", "false");
    document.removeEventListener("keydown", onSupportKey, true);
    document.removeEventListener("pointerdown", onSupportOutside, true);
    window.removeEventListener("resize", closeSupportMenu);
    if (refocus) supportPill.focus();
  }
  function onSupportKey(e) {
    if (e.key === "Escape") { e.stopPropagation(); closeSupportMenu(true); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const items = Array.from(supportMenu.querySelectorAll("[role=menuitem]"));
      const i = items.indexOf(document.activeElement);
      e.preventDefault();
      items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus();
    }
  }
  function onSupportOutside(e) { if (supportMenu && !supportMenu.contains(e.target) && !supportPill.contains(e.target)) closeSupportMenu(false); }
  function menuIcon(d) { return h("span", { class: "sm-ico", "aria-hidden": "true", html: '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>' }); }
  function openSupportMenu() {
    const donate = h("a", { class: "sm-item", role: "menuitem", href: supportUrl, target: "_blank", rel: "noopener noreferrer", onclick: () => closeSupportMenu(false) },
      menuIcon('<path d="M8 13.6S2.4 10.3 2.4 6.2a2.9 2.9 0 0 1 5.6-1 2.9 2.9 0 0 1 5.6 1c0 4.1-5.6 7.4-5.6 7.4z"/>'),
      h("span", { class: "sm-txt" }, h("strong", null, "Support Xook"), h("small", null, "Chip in on Ko-fi")));
    const review = h("button", { type: "button", class: "sm-item", role: "menuitem",
      onclick: () => { closeSupportMenu(false); if (XK.feedback) XK.feedback.open(); } },
      menuIcon('<path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.2L8 11.4l-3.8 2.1.7-4.2-3.1-3 4.3-.6z"/>'),
      h("span", { class: "sm-txt" }, h("strong", null, "Leave a review"), h("small", null, "Tell us what works or what to fix")));
    supportMenu = h("div", { class: "support-menu", role: "menu", "aria-label": "Support Xook" }, donate, review);
    document.body.appendChild(supportMenu);
    const r = supportPill.getBoundingClientRect(), w = supportMenu.offsetWidth;
    supportMenu.style.top = Math.round(r.bottom + 8) + "px";
    supportMenu.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)) + "px";
    supportPill.setAttribute("aria-expanded", "true");
    document.addEventListener("keydown", onSupportKey, true);
    document.addEventListener("pointerdown", onSupportOutside, true);
    window.addEventListener("resize", closeSupportMenu);
    donate.focus();
  }
  supportPill.addEventListener("click", () => { if (supportMenu) closeSupportMenu(false); else openSupportMenu(); });
  const topbar = h("header", { class: "topbar" }, menuBtn, h("a", { class: "brand-name", href: "#/" }, "Xook"), paletteBtn);

  // Brand links always land on the home page: clear the search, close the drawer, and
  // re-render even when the hash is already "#/" (no hashchange fires then).
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("a.brand, a.brand-name");
    if (!a || e.defaultPrevented || e.button > 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    document.body.classList.remove("nav-open");
    if (search.value) { search.value = ""; }
    const wasHome = location.hash === "" || location.hash === "#/" || location.hash === "#";
    if (location.hash !== "#/") location.hash = "#/";
    if (wasHome) { renderNav(); route(); jumpToTop(); }
  });

  document.getElementById("app").append(topbar, sidebar, scrim, main, tubesDock, toastEl);
  // On phones the Tubes/Log dock lives inside the top bar's flex row, so it can never be positioned past the viewport edge
  // (a fixed dock anchors to the layout viewport, which iOS Safari may widen). On wider screens it stays the floating dock.
  const phoneBar = window.matchMedia ? window.matchMedia("(max-width: 1079px)") : null;
  function placeDock() {
    // The Support heart is the last pill of the dock, in the top bar on phones and in the floating dock on desktop.
    if (phoneBar && phoneBar.matches) topbar.appendChild(tubesDock);
    else document.getElementById("app").insertBefore(tubesDock, toastEl);
    tubesDock.appendChild(supportPill);
  }
  placeDock();
  if (phoneBar && phoneBar.addEventListener) phoneBar.addEventListener("change", placeDock);
  renderTubes();
  // Re-check a stored Lab Pass (signature, expiry, revocation) without blocking the first paint.
  // Only a stored pass delays the first route, and only by the local signature check (a few milliseconds).
  if (XK.labAuth && XK.labAuth.hasStored()) XK.labAuth.init().then(route, route); else route();
  if (stars) stars.load();
})(window.XK);
