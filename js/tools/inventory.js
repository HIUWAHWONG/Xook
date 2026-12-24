/* Reagent and supply inventory: what you have, where it is, what is running out or expiring. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;
  const L = XK.labdata, D = XK.data;

  const COLS = [
    { key: "name", label: "Item", w: "2fr", placeholder: "Anti-PAX5 (CST 8970)" },
    { key: "cat", label: "Catalog / lot", w: "1.1fr", placeholder: "8970S" },
    { key: "location", label: "Location", w: "1.2fr", placeholder: "−20 #1, door" },
    { key: "qty", label: "Qty", w: ".6fr", type: "number", placeholder: "2" },
    { key: "unit", label: "Unit", w: ".7fr", placeholder: "vials" },
    { key: "min", label: "Min", w: ".6fr", type: "number", placeholder: "1" },
    { key: "expiry", label: "Expiry", w: "1fr", type: "date" },
    { key: "owner", label: "Owner", w: ".8fr", placeholder: "XH" },
  ];

  XK.registerTool({
    id: "inventory", title: "Reagent inventory", symbol: "In", category: "Solutions & Cell Culture",
    remember: false,
    summary: "Track reagents and supplies with locations, and see what is low or expiring.",
    keywords: "inventory reagent stock antibody enzyme kit supplies expiry expiration low stock order list lab management",
    render(root) {
      const store = XK.store("inventory", { items: [] });
      const st = store.data;
      if (!Array.isArray(st.items)) st.items = [];
      let filter = "all", query = "";

      const search = h("input", { type: "search", placeholder: "Search items, locations, owners", "aria-label": "Search inventory" });
      const clear = h("button", { type: "button", class: "search-clear", "aria-label": "Clear", title: "Clear" }, "×");
      search.addEventListener("input", () => { query = search.value.trim().toLowerCase(); clear.classList.toggle("is-visible", !!query); render(); });
      clear.addEventListener("click", () => { search.value = ""; query = ""; clear.classList.remove("is-visible"); render(); });

      const chips = h("div", { class: "chips small" });
      const table = h("div", { class: "inv-table" });
      const summary = h("div", { class: "inv-summary" });
      const alertHost = h("div", { class: "inv-alerts" });

      function visible() {
        return st.items.filter((it) => {
          if (query) {
            const hay = COLS.map((c) => it[c.key]).concat(it.notes).filter(Boolean).join(" ").toLowerCase();
            if (hay.indexOf(query) < 0) return false;
          }
          if (filter === "all") return true;
          const s = L.itemStatus(it);
          if (filter === "attention") return s.key !== "ok";
          return s.key === filter;
        });
      }

      function render() {
        const counts = L.inventorySummary(st.items);
        const attention = counts.expired + counts.out + counts.expiring + counts.low;
        // Things that make the list untrustworthy or that will bite this week.
        const names = {}, dup = [];
        st.items.forEach((it) => { const k = String(it.name || "").trim().toLowerCase(); if (!k) return; if (names[k] && !dup.includes(k)) dup.push(k); names[k] = true; });
        const neg = st.items.filter((it) => Number(it.qty) < 0).length;
        const noLoc = st.items.filter((it) => String(it.name || "").trim() && !String(it.location || "").trim()).length;
        const warn = [];
        if (counts.expired) warn.push({ level: "err", text: counts.expired + " item" + (counts.expired === 1 ? " is" : "s are") + " past expiry. Do not use them for anything that needs to be reproducible; discard or re-validate them." });
        if (counts.out) warn.push({ level: "err", text: counts.out + " item" + (counts.out === 1 ? " is" : "s are") + " out of stock. Use Order list to export them." });
        if (neg) warn.push(neg + " item" + (neg === 1 ? " has" : "s have") + " a negative quantity: check the entry.");
        if (dup.length) warn.push("Duplicate item names: " + dup.slice(0, 3).join(", ") + (dup.length > 3 ? ", ..." : "") + ". Two rows for the same reagent drift apart; merge them or add the lot number.");
        if (noLoc) warn.push(noLoc + " item" + (noLoc === 1 ? " has" : "s have") + " no location, so nobody can find " + (noLoc === 1 ? "it" : "them") + ".");
        alertHost.innerHTML = "";
        const aEl = XK.benchAlerts(warn); if (aEl) alertHost.appendChild(aEl);
        summary.innerHTML = "";
        summary.append(
          stat(st.items.length, "items"),
          stat(counts.expired + counts.out, "expired or out", counts.expired + counts.out ? "err" : ""),
          stat(counts.expiring, "expiring soon", counts.expiring ? "warn" : ""),
          stat(counts.low, "low stock", counts.low ? "warn" : ""));
        chips.innerHTML = "";
        for (const [key, label] of [["all", "All"], ["attention", "Needs attention (" + attention + ")"], ["expired", "Expired"], ["expiring", "Expiring"], ["low", "Low"], ["out", "Out"]]) {
          const b = h("button", { type: "button", class: "chip" + (filter === key ? " is-active" : "") }, label);
          b.addEventListener("click", () => { filter = key; render(); });
          chips.appendChild(b);
        }

        const rows = visible().slice().sort((a, b) => L.itemStatus(a).weight - L.itemStatus(b).weight || String(a.name || "").localeCompare(b.name || ""));
        table.innerHTML = "";
        const style = `--cols:${COLS.map((c) => c.w).join(" ")}`;
        const head = h("div", { class: "inv-row inv-head", style });
        for (const c of COLS) head.appendChild(h("span", null, c.label));
        head.appendChild(h("span", null, "Status"));
        head.appendChild(h("span", null, ""));
        table.appendChild(head);
        if (!rows.length) {
          table.appendChild(h("p", { class: "muted pad" }, st.items.length ? "Nothing matches this filter." : "No items yet. Add your first reagent below, or import a CSV."));
        }
        for (const it of rows) {
          const s = L.itemStatus(it);
          const row = h("div", { class: "inv-row", style });
          for (const c of COLS) {
            const inp = h("input", { type: c.type || "text", value: it[c.key] || "", placeholder: c.placeholder || "", "aria-label": c.label,
              inputmode: c.type === "number" ? "decimal" : null });
            inp.addEventListener("input", () => { it[c.key] = inp.value; store.touch(); });
            inp.addEventListener("change", render);
            row.appendChild(inp);
          }
          row.appendChild(h("span", { class: "badge " + s.tone }, s.label));
          const del = h("button", { type: "button", class: "btn-icon", title: "Remove", "aria-label": "Remove " + (it.name || "item") }, "×");
          del.addEventListener("click", () => { st.items.splice(st.items.indexOf(it), 1); store.touch(); render(); });
          row.appendChild(del);
          table.appendChild(row);
        }
      }
      function stat(n, label, tone) {
        return h("div", { class: "stat" + (tone ? " " + tone : "") }, h("strong", null, String(n)), h("span", null, label));
      }

      function addItem() {
        st.items.unshift({ name: "", qty: "", unit: "", min: "", location: "", expiry: "", owner: "", cat: "" });
        filter = "all"; query = ""; search.value = "";
        store.touch(); render();
        const first = table.querySelector(".inv-row:not(.inv-head) input");
        if (first) first.focus();
      }
      function exportCSV() {
        if (!st.items.length) { XK.toast("Nothing to export yet"); return; }
        D.download("reagent_inventory.csv", D.toCSV(COLS.map((c) => c.label).concat("Status"),
          st.items.map((it) => COLS.map((c) => it[c.key] || "").concat(L.itemStatus(it).label))));
      }
      function exportOrderList() {
        const need = st.items.filter((it) => ["expired", "out", "low", "expiring"].includes(L.itemStatus(it).key));
        if (!need.length) { XK.toast("Nothing needs ordering"); return; }
        D.download("to_order.csv", D.toCSV(["Item", "Catalog / lot", "Qty", "Unit", "Owner", "Why"],
          need.map((it) => [it.name, it.cat, it.qty, it.unit, it.owner, L.itemStatus(it).label])));
      }
      function importCSV() {
        const input = h("input", { type: "file", accept: ".csv,.tsv,.txt", style: "display:none", "data-no-remember": true });
        input.addEventListener("change", async () => {
          const file = input.files[0]; input.remove();
          if (!file) return;
          const rows = D.parseCSV(await file.text());
          if (rows.length < 2) { XK.toast("That file has no rows"); return; }
          const head = rows[0].map((x) => x.trim().toLowerCase());
          const idx = {};
          const alias = { name: ["item", "name", "reagent", "product"], cat: ["catalog", "cat", "catalogue", "catalog / lot", "lot", "cat#"],
            location: ["location", "where", "storage"], qty: ["qty", "quantity", "amount", "count"], unit: ["unit", "units"],
            min: ["min", "minimum", "reorder", "threshold"], expiry: ["expiry", "expiration", "expires", "exp date", "expiry date"],
            owner: ["owner", "who", "person", "initials"] };
          for (const c of COLS) idx[c.key] = head.findIndex((hh) => alias[c.key].some((a) => hh === a || hh.startsWith(a)));
          let added = 0;
          for (const r of rows.slice(1)) {
            const it = {};
            for (const c of COLS) it[c.key] = idx[c.key] >= 0 ? (r[idx[c.key]] || "").trim() : "";
            if (it.expiry) { const d = new Date(it.expiry); if (!isNaN(d)) it.expiry = d.toISOString().slice(0, 10); }
            if (Object.values(it).some(Boolean)) { st.items.push(it); added++; }
          }
          store.touch(); render();
          XK.toast(added + " items imported");
        });
        document.body.appendChild(input); input.click();
      }

      root.appendChild(D.dataBar(store, {}));
      root.appendChild(h("div", { class: "card" }, summary, alertHost,
        h("div", { class: "inv-controls" },
          h("div", { class: "search-box wide" }, search, clear),
          h("button", { type: "button", class: "btn btn-primary", onclick: addItem }, "+ Add item"),
          h("button", { type: "button", class: "btn", onclick: importCSV }, "Import CSV"),
          h("button", { type: "button", class: "btn", onclick: exportCSV }, "Export CSV"),
          h("button", { type: "button", class: "btn", onclick: exportOrderList }, "Order list")),
        chips, h("div", { class: "table-scroll" }, table)));
      root.appendChild(h("details", { class: "card method" }, h("summary", null, "How it works"),
        h("div", { class: "method-body", html:
          "<p>An item is <b>low</b> when its quantity is at or below the minimum you set, <b>expiring</b> within 30 days of today, and <b>expired</b> after that date. " +
          "Items that need attention sort to the top.</p>" +
          "<p><b>Import CSV</b> matches columns by name (Item, Catalog, Location, Qty, Unit, Min, Expiry, Owner), so an existing spreadsheet usually comes in as it is. " +
          "<b>Order list</b> exports only what needs restocking, ready to paste into a purchase request.</p>" +
          "<p>Your inventory stays on your computer. Use <b>Save</b> to keep it in a file on a shared drive so the lab works from one list.</p>" })));
      render();
    },
  });
})(window.XK);
