/* Xook - app shell: navigation, search, favorites, recent tools, remembered inputs, share links, routing.
 * Tools register themselves in js/tools/ (LK.registerTool). */
(function (LK) {
  "use strict";
  const { h } = LK.ui;
  const REPO = "https://github.com/HIUWAHWONG/Xook";

  // ---------- categories ----------
  const CATEGORIES = [
    { name: "Solutions & buffers", cls: "cat-sol", blurb: "Molarity, dilutions and recipes" },
    { name: "Cloning & PCR", cls: "cat-clone", blurb: "Primers, digests, assembly, PCR" },
    { name: "Sequences", cls: "cat-seq", blurb: "Sequence tools, CRISPR, alignment" },
    { name: "DNA, RNA & protein", cls: "cat-mol", blurb: "Quantify, convert and normalise" },
    // "Equipment & bench" held one tool and "Cell culture" held two. A heading above a single
    // item is not a category, it is a second name for that item, so the two were folded together.
    { name: "Cell culture & bench", cls: "cat-cell", blurb: "Counting, seeding, passaging and spins" },
    { name: "Data & plots", cls: "cat-data", blurb: "Analyse results and make figures" },
    { name: "Lab management", cls: "cat-lab", blurb: "Plates, boxes, labels, inventory" },
    { name: "Simulations & workflows", cls: "cat-sim", blurb: "Visual protocol graphs and equation sandboxes" },
  ];
  const catInfo = (name) => CATEGORIES.find((c) => c.name === name) || { name, cls: "cat-other", blurb: "" };

  // ---------- preferences (safe localStorage) ----------
  const prefs = {
    get(k, d) { try { const v = localStorage.getItem("lk." + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("lk." + k, JSON.stringify(v)); } catch (e) { /* private mode or full */ } },
    del(k) { try { localStorage.removeItem("lk." + k); } catch (e) { /* ignore */ } },
  };
  LK.prefs = prefs;

  // The manifest lists every tool without its code, so the shell can show them all
  // while only the tool being opened is downloaded (see loadTool).
  const tools = (LK.toolManifest || []).map((m) => Object.assign({}, m));
  for (const real of LK.tools) {        // a tool page loads its own tool up front
    const i = tools.findIndex((t) => t.id === real.id);
    if (i >= 0) tools[i] = Object.assign(tools[i], real); else tools.push(real);
  }
  tools.sort((a, b) => a.title.localeCompare(b.title));
  const byId = (id) => tools.find((t) => t.id === id);

  // An empty list means the page and its scripts came from different releases — a stale service
  // worker or proxy. Nothing can be shown in that state, so drop the caches and load once more.
  if (!tools.length && !sessionStorage.getItem("lk-reloaded")) {
    try { sessionStorage.setItem("lk-reloaded", "1"); } catch (e) { /* private mode */ }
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
  const LIBS = LK.libs || { plot: "js/lib/plot.js", stats: "js/lib/stats.js", figui: "js/lib/figui.js",
    grid: "js/lib/grid.js", badges: "js/lib/badges.js" };
  const scripts = {};
  function loadScript(src) {
    if (scripts[src]) return scripts[src];
    return (scripts[src] = new Promise((resolve, reject) => {
      const el = document.createElement("script");
      el.src = src + (LK.buildId ? "?v=" + LK.buildId : "");
      el.async = false;                                   // keep execution in the order requested
      el.onload = () => resolve();
      el.onerror = () => { delete scripts[src]; reject(new Error(src + " could not be downloaded")); };
      document.head.appendChild(el);
    }));
  }
  LK.registerTool = (def) => {
    const i = tools.findIndex((t) => t.id === def.id);
    if (i >= 0) Object.assign(tools[i], def);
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
    renderNav();
    document.querySelectorAll('[data-fav="' + id + '"]').forEach(syncFavButton);
  }
  function syncFavButton(b) {
    const on = favorites.includes(b.dataset.fav);
    b.classList.toggle("is-on", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
    b.title = on ? "Remove from favorites" : "Add to favorites";
    const label = b.querySelector(".label");
    if (label) label.textContent = on ? "Favorited" : "Favorite";
  }
  function favButton(id, withLabel) {
    const b = h("button", { type: "button", class: "fav-btn" + (withLabel ? " action" : ""), "data-fav": id },
      h("span", { class: "icon", "aria-hidden": "true", html: ICON.star }), withLabel ? h("span", { class: "label" }) : null);
    b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); toggleFavorite(id); });
    syncFavButton(b);
    return b;
  }

  function matches(tool, q) {
    if (!q) return true;
    const hay = (tool.title + " " + tool.summary + " " + tool.category + " " + (tool.keywords || "")).toLowerCase();
    return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.indexOf(w) >= 0);
  }
  // Each tool has a line icon (js/icons.js); the two-letter symbol is the fallback.
  const ICON_ATTRS = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"';
  // The home page's backdrop: the tools' own icons, stripped of their tiles, scattered and faded.
  // Positions come from a golden-ratio walk rather than random numbers, so the arrangement is the
  // same on every visit and spreads evenly however wide the page is.
  const ART = [["molarity", "sol"], ["oligo", "clone"], ["plate", "lab"], ["centrifuge", "eq"],
    ["doseresponse", "data"], ["dilution", "sol"], ["heatmap", "data"], ["plasmid-map", "clone"],
    ["protein-mw", "mol"], ["barplot", "data"], ["boxes", "lab"], ["qpcr", "mol"],
    ["restriction", "clone"], ["cells", "cell"], ["labels", "lab"], ["stdcurve", "data"],
    ["buffers", "sol"], ["gibson", "clone"], ["timers", "lab"], ["pca", "data"]];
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
      const art = (LK.icons || {})[id];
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
    const family = tools.filter((o) => o.category === t.category && (LK.icons || {})[o.id]);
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
      if (!(n >= 0)) return;
      el.innerHTML = EYE + "<b>" + n.toLocaleString() + "</b>"
        + (bare ? "" : "<span>" + (n === 1 ? "visit" : "visits") + "</span>");
      el.removeAttribute("hidden");
    };
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem("lk-visits") || "null"); } catch (e) { /* private mode */ }
    if (cached && cached.n) show(cached.n);                       // last known figure, straight away
    const today = new Date().toISOString().slice(0, 10);
    const counted = visitPosted || (cached && cached.day === today)
      || (LK.devIgnored && LK.devIgnored());   // ?dev=1 browsers read the figure, never add to it
    const method = counted ? "GET" : "POST";
    if (method === "POST") visitPosted = true;
    const ask = (retry) => fetch("/api/hits", { method, headers: { accept: "application/json" }, cache: "no-store" })
      .then((r) => (r.ok && r.status !== 204 ? r.json() : null))
      .then((d) => {
        if (!d || typeof d.visits !== "number") return;
        show(d.visits);
        try { localStorage.setItem("lk-visits", JSON.stringify({ n: d.visits, day: today })); } catch (e) { /* ignore */ }
      })
      .catch(() => { if (retry) setTimeout(() => ask(false), 1500); });  // one retry: a cold start can be slow
    ask(true);
    return el;
  }

  // Badges are a small aside: the library loads only when the page is idle, and a failure to load
  // it must never matter. LK.data.download and the figure exports are the two places worth noting
  // besides opening a tool, and both are single choke points.
  let badgeLib = null;
  function withBadges(fn) {
    if (badgeLib) return badgeLib.then(fn).catch(() => {});
    const start = () => { badgeLib = loadScript(LIBS.badges).then(() => LK.badges); badgeLib.then(fn).catch(() => {}); };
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
  LK.noteBadge = noteBadge;

  /**
   * The two simulators, shown once and then dismissable.
   *
   * It sits above the filter chips rather than among the cards, because it is an announcement and
   * not a category. Dismissal is stored against the version that made it, so the same banner never
   * comes back, and a later release can introduce its own without reusing a stale dismissal.
   */
  function spotlight() {
    if (prefs.get("dismissedSpotlight", null) === LK.version) return null;
    const items = [
      { id: "lab-flow", tag: "NEW \u00b7 WORKFLOW", title: "Wet-lab flow simulator",
        sub: "Wire protocols, track volumes & simulate virtual gels" },
      { id: "biochem-sim", tag: "INTERACTIVE \u00b7 5-IN-1", title: "Biochem equation visualizer",
        sub: "Explore Hill, PCR, titration, FRET & peak curves" },
    ].filter((x) => byId(x.id));
    if (!items.length) return null;

    const box = h("section", { class: "spotlight", "aria-label": "Featured tools" });
    const close = h("button", { type: "button", class: "spotlight-x", "aria-label": "Dismiss featured tools" }, "\u00d7");
    close.addEventListener("click", () => {
      prefs.set("dismissedSpotlight", LK.version);
      box.remove();
    });
    box.appendChild(close);
    const grid = h("div", { class: "spotlight-grid" },
      items.map((x) => h("a", { class: "spotlight-card", href: "#/" + x.id },
        tile(byId(x.id)),
        h("span", { class: "spotlight-text" },
          h("span", { class: "spotlight-tag" }, x.tag),
          h("b", null, x.title),
          h("span", { class: "spotlight-sub" }, x.sub)),
        h("span", { class: "spotlight-go", "aria-hidden": "true" }, "\u2192"))));
    box.appendChild(grid);
    return box;
  }

  function tile(t, cls) {
    const art = (LK.icons || {})[t.id];
    const el = h("span", { class: "tile " + catInfo(t.category).cls + (cls ? " " + cls : ""), "aria-hidden": "true" });
    if (art) el.innerHTML = "<svg " + ICON_ATTRS + ">" + art + "</svg>";
    else el.textContent = t.symbol || t.title.slice(0, 2);
    return el;
  }

  const ICON = {
    star: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
    link: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    reset: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    print: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M7 9V3.5h10V9M7 17.5H5a1.5 1.5 0 0 1-1.5-1.5v-5A1.5 1.5 0 0 1 5 9.5h14a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 1-1.5 1.5h-2M7 14h10v6.5H7z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
    flask: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M9 3h6M10 3v6.2L4.6 18.4A1.8 1.8 0 0 0 6.2 21h11.6a1.8 1.8 0 0 0 1.6-2.6L14 9.2V3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M7.2 15h9.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    // The mark is a Maya bar-and-dot numeral: three dots over a bar, which is eight. Drawn as plain
    // geometry it also reads as a scale, which suits a page of measurements, and it belongs to no
    // one discipline the way a flask did.
    mark: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><circle cx="7" cy="8.4" r="1.75"/><circle cx="12" cy="8.4" r="1.75"/><circle cx="17" cy="8.4" r="1.75"/><rect x="4.2" y="14" width="15.6" height="3.4" rx="1.7"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M8 10l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };

  // ---------- toast ----------
  const toastEl = h("div", { class: "toast", role: "status", "aria-live": "polite" });
  let toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg; toastEl.classList.add("is-visible");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove("is-visible"), 1800);
  }
  LK.toast = toast;

  // ---------- sidebar ----------
  const search = h("input", { type: "search", id: "search", placeholder: "Search " + tools.length + " tools…", autocomplete: "off", "aria-label": "Search tools" });
  const kbd = h("kbd", { class: "search-kbd", "aria-hidden": "true", title: "Press / to search" }, "/");
  const clear = h("button", { type: "button", class: "search-clear", "aria-label": "Clear search", title: "Clear" }, "×");
  const nav = h("nav", { class: "nav", "aria-label": "Tools" });
  const installBtn = h("button", { type: "button", class: "install-btn is-hidden" }, "Install app");
  const sidebar = h("aside", { class: "sidebar", id: "sidebar" },
    h("div", { class: "brand-row" },
      h("a", { class: "brand", href: "#/" },
        h("span", { class: "brand-mark", "aria-hidden": "true", html: ICON.mark }),
        h("span", null, h("span", { class: "brand-name" }, "Xook"),
          h("span", { class: "brand-sub" }, "\u201cshohk\u201d \u00b7 Calculate · Plot · Simulate"))),
      h("a", { class: "brand-out", href: "https://github.com/HIUWAHWONG/HPDFTool", target: "_blank",
        rel: "noopener", title: "HPDFTool \u2014 a free offline Windows PDF toolkit" }, "HPDFTool \u2197")),
    h("div", { class: "search-box" }, search, kbd, clear),
    installBtn,
    nav,
    h("div", { class: "sidebar-foot" },
      h("a", { href: REPO, target: "_blank", rel: "noopener" }, "GitHub"),
      h("a", { href: REPO + "/issues/new?template=tool_request.md", target: "_blank", rel: "noopener" }, "Suggest a tool"),
      h("span", { class: "version" }, "v" + LK.version)));

  function navItem(t) {
    return h("a", { href: "#/" + t.id, class: "nav-item" + (current === t.id ? " is-active" : ""), "aria-current": current === t.id ? "page" : null },
      tile(t), h("span", { class: "nav-text" }, t.title));
  }
  function renderNav() {
    const q = search.value.trim();
    clear.classList.toggle("is-visible", q.length > 0);
    kbd.classList.toggle("is-hidden", q.length > 0);
    nav.innerHTML = "";
    let any = false;
    const favs = favorites.map(byId).filter((t) => t && matches(t, q));
    if (favs.length) {
      any = true;
      nav.appendChild(h("div", { class: "nav-group" }, h("div", { class: "nav-title" }, "Favorites"), favs.map(navItem)));
    }
    for (const c of categories()) {
      const items = tools.filter((t) => t.category === c && matches(t, q));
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
    if (!any) nav.appendChild(h("p", { class: "muted nav-empty" }, "No tool matches “" + q + "”."));
  }

  // ---------- pages ----------
  const main = h("main", { class: "main", id: "main", tabindex: "-1" });
  let current = null;

  function card(t) {
    return h("a", { class: "tool-card", href: "#/" + t.id },
      tile(t), h("span", { class: "tool-card-text" }, h("span", { class: "tool-card-title" }, t.title), h("span", { class: "tool-card-sum" }, t.summary)),
      favButton(t.id));
  }

  function homePage() {
    const q = search.value.trim();
    const chips = h("div", { class: "chips", role: "tablist", "aria-label": "Filter by category" },
      [["all", "All tools"]].concat(favorites.length ? [["fav", "Favorites"]] : []).concat(categories().map((c) => [c, c])).map(([k, label]) => {
        const b = h("button", { type: "button", class: "chip" + (filter === k ? " is-active" : ""), role: "tab", "aria-selected": filter === k ? "true" : "false" }, label);
        b.addEventListener("click", () => { filter = k; route(); });
        return b;
      }));
    const sections = [];
    const section = (title, list, note, kind) => list.length && sections.push(h("section", { class: "home-group" + (kind ? " home-" + kind : "") },
      h("div", { class: "group-head" }, h("h2", { class: "group-title" }, title), note ? h("span", { class: "group-note" }, note) : null),
      h("div", { class: "cards" + (kind === "quick" ? " cards-quick" : "") }, list.map(card))));
    if (q) {
      section("Results", tools.filter((t) => matches(t, q)));
    } else if (filter === "all") {
      const own = favorites.concat(recent.filter((id) => !favorites.includes(id)));
      const picks = own.concat((LK.mostUsed || []).filter((id) => !own.includes(id)))
        .map(byId).filter(Boolean).slice(0, 9);
      section(own.length ? "Quick access" : "Most used", picks,
        own.length ? "Your pinned and recent tools" : null, "quick");
      for (const c of categories()) section(c, tools.filter((t) => t.category === c), catInfo(c).blurb);
    } else if (filter === "fav") {
      section("Favorites", favorites.map(byId).filter(Boolean));
    } else {
      section(filter, tools.filter((t) => t.category === filter), catInfo(filter).blurb);
    }
    return h("div", { class: "page home" },
      h("header", { class: "hero" },
        h("div", { class: "hero-top" },
          h("h1", null, "Read the number. Get it right."),
          (() => {
            const divider = h("span", { class: "status-div", "aria-hidden": "true", hidden: "" });
            return h("div", { class: "hero-status" },
              badgeRow(() => divider.removeAttribute("hidden")),
              divider, visitCount({ bare: true }));
          })())),
      // Only on the unfiltered, unsearched home page: anywhere else it is in the way.
      !q && filter === "all" ? spotlight() : null,
      chips,
      sections.length ? sections : h("p", { class: "muted" }, "No tool matches “" + q + "”."),
      LK.ads && LK.ads.slot("home"),
      pageInfo(null));
  }

  function toolPage(t, shared) {
    const body = h("div", { class: "tool-body" });
    const actions = h("div", { class: "tool-actions" },
      favButton(t.id, true),
      actionBtn(ICON.link, "Copy link", "Copy a link to this tool with your current inputs", () => copyLink(t, body)),
      t.remember === false ? null : actionBtn(ICON.reset, "Reset", "Restore the default inputs", () => { prefs.del("inputs." + t.id); renderTool(t, body, null); toast("Inputs reset"); }),
      actionBtn(ICON.print, "Print", "Print or save as PDF", () => window.print()));
    const related = tools.filter((x) => x.category === t.category && x.id !== t.id).slice(0, 4);
    const page = h("div", { class: "page tool" },
      h("a", { class: "back", href: "#/" }, "← All tools"),
      h("header", { class: "tool-head" }, pageArt(t), tile(t), h("div", { class: "tool-head-text" }, h("div", { class: "crumb" }, t.category), h("h1", null, t.title), h("p", { class: "lead" }, t.summary)), actions),
      body,
      LK.ads && LK.ads.slot("tool"),
      related.length ? h("section", { class: "related" }, h("h2", { class: "group-title" }, "More " + t.category.toLowerCase() + " tools"), h("div", { class: "cards" }, related.map(card))) : null,
      pageInfo(t.id),
      h("p", { class: "report" }, "Something wrong or missing? ",
        h("a", { href: REPO + "/issues/new?template=wrong_result.md&title=" + encodeURIComponent("[" + t.title + "] "), target: "_blank", rel: "noopener" }, "Tell us on GitHub"), "."));
    if (typeof t.render === "function") renderTool(t, body, shared);
    else {
      body.appendChild(h("p", { class: "muted loading" }, "Loading\u2026"));
      loadTool(t)
        .then((full) => { body.innerHTML = ""; renderTool(full, body, shared); })
        .catch((e) => { body.innerHTML = ""; body.appendChild(h("p", { class: "error" }, "This tool " + e.message + ". Check your connection and reload the page.")); });
    }
    return page;
  }
  function actionBtn(icon, label, title, fn) {
    const b = h("button", { type: "button", class: "action", title }, h("span", { class: "icon", "aria-hidden": "true", html: icon }), h("span", { class: "label" }, label));
    b.addEventListener("click", fn);
    return b;
  }

  // ---------- remembered inputs and share links ----------
  const FIELD_SEL = "input:not([type=file]):not([type=button]):not([type=submit]):not([type=search]):not([data-no-remember]), select, textarea";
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
  function renderTool(t, body, shared) {
    body.innerHTML = "";
    try { t.render(body); } catch (e) { body.appendChild(h("p", { class: "error" }, "This tool failed to load: " + e.message)); return; }
    if (t.remember === false) return;
    const fields = fieldsOf(body);
    const restored = (shared && applyState(fields, shared)) || applyState(fields, prefs.get("inputs." + t.id, null));
    if (shared && restored) toast("Opened with shared inputs");
    let timer = null;
    const save = () => { clearTimeout(timer); timer = setTimeout(() => prefs.set("inputs." + t.id, readState(fieldsOf(body))), 250); };
    body.addEventListener("input", save);
    body.addEventListener("change", save);
  }
  function encodeState(st) {
    const json = JSON.stringify(st);
    return btoa(unescape(encodeURIComponent(json))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function decodeState(s) {
    try { return JSON.parse(decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/"))))); } catch (e) { return null; }
  }
  async function copyLink(t, body) {
    const base = location.href.split("#")[0];
    let url = base + "#/" + t.id;
    if (t.remember !== false) {
      const enc = encodeState(readState(fieldsOf(body)));
      if (enc.length < 6000) url += "?s=" + enc;
    }
    try { await navigator.clipboard.writeText(url); toast("Link copied"); }
    catch (e) { window.prompt("Copy this link:", url); }
  }

  // ---------- static page content (SEO article from the HTML) ----------
  // The article is in the HTML so search engines see it without running scripts.
  // It belongs to one page; on any other page it is taken out of the document.
  const infoEl = document.getElementById("page-info");
  const infoFor = infoEl ? infoEl.getAttribute("data-tool") || "" : null;
  if (infoEl) infoEl.remove();
  // The article opens with an <h1> so that the raw HTML names the page without a script running.
  // Once the app is up, the page header carries that title, so the spare heading comes out.
  if (infoEl) { const seoH1 = infoEl.querySelector(".seo-h1"); if (seoH1) seoH1.remove(); }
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

  function footer() {
    return h("footer", { class: "site-footer page" },
      h("span", null, "Xook · free and open source (MIT) · © 2026 Xiaohua Huang"),
      h("nav", { "aria-label": "Site" },
        h("a", { href: "about.html" }, "About & contact"),
        h("a", { href: "privacy.html" }, "Privacy"),
        h("a", { href: REPO, target: "_blank", rel: "noopener" }, "GitHub"),
        h("a", { href: "https://github.com/HIUWAHWONG/HPDFTool", target: "_blank", rel: "noopener" }, "HPDFTool")));
  }

  // ---------- routing ----------
  function parseHash() {
    const raw = (location.hash || "").replace(/^#\/?/, "");
    const [path, query] = raw.split("?");
    const params = new URLSearchParams(query || "");
    return { id: decodeURIComponent(path), shared: params.get("s") ? decodeState(params.get("s")) : null };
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

  function route() {
    const { id, shared } = parseHash();
    if (id === "badges") {
      current = null;
      main.innerHTML = "";
      main.appendChild(badgePage());
      main.appendChild(footer());
      document.title = "Achievements · Xook";
      document.body.classList.remove("nav-open");
      renderNav();
      window.scrollTo(0, 0);
      return;
    }
    const t = byId(id);
    current = t ? t.id : null;
    main.innerHTML = "";
    main.appendChild(t ? toolPage(t, shared) : homePage());
    main.appendChild(footer());
    document.title = t ? t.title + " · Xook" : "Xook · Free lab calculators and tools";
    virtualPath(t ? t.id + "-calculator" : "");
    document.body.classList.remove("nav-open");
    renderNav();
    if (t) {
      noteBadge({ tool: t.id, category: t.category });
      recent = [t.id].concat(recent.filter((x) => x !== t.id)).slice(0, 8);
      prefs.set("recent", recent);
      window.scrollTo(0, 0);
      main.focus({ preventScroll: true });
      if (shared) history.replaceState(null, "", "#/" + t.id);
    }
  }

  // ---------- events ----------
  search.addEventListener("input", () => { renderNav(); if (!current) route(); });
  search.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { const first = tools.find((t) => matches(t, search.value.trim())); if (first) { location.hash = "#/" + first.id; search.blur(); } }
    if (e.key === "Escape") { search.value = ""; renderNav(); if (!current) route(); search.blur(); }
  });
  clear.addEventListener("click", () => { search.value = ""; search.focus(); renderNav(); if (!current) route(); });
  document.addEventListener("keydown", (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || "") || (document.activeElement || {}).isContentEditable;
    if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) { e.preventDefault(); document.body.classList.add("nav-open"); search.focus(); search.select(); }
    else if (e.key === "/" && !typing) { e.preventDefault(); document.body.classList.add("nav-open"); search.focus(); }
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
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol) && location.hostname !== "localhost") {
    window.addEventListener("load", () => navigator.serviceWorker.register((LK.root || "") + "sw.js").catch(() => {}));
  }

  const menuBtn = h("button", { type: "button", class: "menu-btn", "aria-label": "Show tools", "aria-controls": "sidebar" }, h("span"), h("span"), h("span"));
  menuBtn.addEventListener("click", () => document.body.classList.toggle("nav-open"));
  const scrim = h("div", { class: "scrim", "aria-hidden": "true" });
  scrim.addEventListener("click", () => document.body.classList.remove("nav-open"));
  const topbar = h("header", { class: "topbar" }, menuBtn, h("a", { class: "brand-name", href: "#/" }, "Xook"));

  document.getElementById("app").append(topbar, sidebar, scrim, main, toastEl);
  route();
})(window.LK);
