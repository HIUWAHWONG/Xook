/* Solution & Dilution Suite: molarity and mass, C1V1 stock dilution and serial dilution as three tabs of one page.
 * The three calculators are panels (js/lib/panel-*.js, XK.registerPanel) that the shell renders exactly as it
 * renders a tool, so their remembered inputs, Share links and hand-overs keep working under their old names. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;

  const TABS = [
    { id: "molarity", label: "Molarity & mass" },
    { id: "dilution", label: "Stock dilution (C1V1)" },
    { id: "serial-dilution", label: "Serial dilution" },
  ];
  const PREF = "solutionDilutionTab";

  XK.registerTool({
    id: "solution-dilution", title: "Solution & Dilution Suite", symbol: "Sd", category: "Solutions & Cell Culture",
    summary: "Molarity and mass, C1V1 stock dilution and serial dilution series in one three-tab workbench.",
    needs: ["benchdiagrams", "equationlock", "panelmolarity", "paneldilution", "panelserial"],
    keywords: "molarity calculator mass volume concentration molecular weight c1v1 dilution calculator stock dilute serial dilution series standard curve fold titration solution preparation",
    remember: false,
    render(root, link) {
      const known = (id) => TABS.some((t) => t.id === id);
      const fromLink = () => {
        const v = link && link.values && link.values.get && link.values.get("tab");
        const f = link && link.state && link.state.f && link.state.f["Calculator tab"];
        return known(v) ? v : known(f) ? f : null;
      };
      let saved = null;
      try { saved = XK.prefs && XK.prefs.get(PREF, null); } catch (e) { saved = null; }
      let current = fromLink() || (known(saved) ? saved : "molarity");
      let firstLink = link || null;   // a shared link restores the first panel only

      const strip = h("div", { class: "sd-tabs", role: "tablist", "aria-label": "Calculator" });
      const host = h("div", { class: "sd-panel", role: "tabpanel" });
      const buttons = {};
      function show(id, withLink) {
        current = id;
        strip.setAttribute("data-share-tab", id);
        for (const t of TABS) { buttons[t.id].setAttribute("aria-selected", t.id === id ? "true" : "false"); buttons[t.id].classList.toggle("is-active", t.id === id); }
        const panel = XK.panels && XK.panels[id];
        if (!panel) { host.textContent = "This calculator could not be loaded."; return; }
        panel.parent = "solution-dilution";
        if (XK.embedPanel) XK.embedPanel(panel, host, withLink || null);
      }
      for (const t of TABS) {
        const b = h("button", { type: "button", class: "sd-tab", role: "tab", "data-tab": t.id }, t.label);
        b.addEventListener("click", () => {
          if (t.id === current) return;
          try { XK.prefs && XK.prefs.set(PREF, t.id); } catch (e) { /* private mode */ }
          show(t.id, null);
        });
        buttons[t.id] = b; strip.appendChild(b);
      }
      root.appendChild(strip);
      root.appendChild(host);
      show(current, firstLink);
      firstLink = null;
    },
  });
})(window.XK);
