/* Equipment maintenance and calibration schedule, with a calendar export. */
(function (XK) {
  "use strict";
  const { h } = XK.ui;
  const L = XK.labdata, D = XK.data;

  const COLS = [
    { key: "name", label: "Equipment", w: "1.6fr", placeholder: "Pipette P200 #3" },
    { key: "task", label: "Task", w: "1.3fr", placeholder: "Calibration" },
    { key: "location", label: "Location", w: "1fr", placeholder: "Bench 2" },
    { key: "last", label: "Last done", w: "1fr", type: "date" },
    { key: "everyDays", label: "Every (days)", w: ".8fr", type: "number", placeholder: "365" },
    { key: "owner", label: "Responsible", w: ".9fr", placeholder: "XH" },
  ];
  const PRESETS = [
    { name: "Pipette set", task: "Calibration", everyDays: 365 },
    { name: "Biosafety cabinet", task: "Certification", everyDays: 365 },
    { name: "−80 °C freezer", task: "Clean filter / check alarm", everyDays: 182 },
    { name: "Liquid nitrogen tank", task: "Top up and check level", everyDays: 30 },
    { name: "Centrifuge", task: "Service and rotor check", everyDays: 365 },
    { name: "CO2 incubator", task: "Clean and calibrate CO2", everyDays: 91 },
    { name: "Autoclave", task: "Spore test", everyDays: 30 },
    { name: "Water bath", task: "Clean and refill", everyDays: 30 },
  ];

  XK.registerTool({
    id: "maintenance", title: "Equipment schedule", symbol: "Eq", category: "Solutions & Cell Culture",
    remember: false,
    summary: "Keep calibration and service dates, see what is overdue, and export to your calendar.",
    keywords: "equipment maintenance calibration service schedule pipette biosafety cabinet autoclave reminder due ics calendar",
    render(root) {
      const store = XK.store("maintenance", { items: [] });
      const st = store.data;
      if (!Array.isArray(st.items)) st.items = [];
      const table = h("div", { class: "inv-table" });
      const summary = h("div", { class: "inv-summary" });
      const alertHost = h("div", { class: "inv-alerts" });

      function render() {
        const counts = { overdue: 0, soon: 0, ok: 0, unknown: 0 };
        for (const it of st.items) counts[L.dueStatus(it).key]++;
        const warn = [];
        if (counts.overdue) warn.push({ level: "warn", text: counts.overdue + " item" + (counts.overdue === 1 ? " is" : "s are") + " overdue. Data from equipment past its calibration or service date can be questioned later: flag it in the notebook until it is done." });
        if (counts.unknown) warn.push(counts.unknown + " item" + (counts.unknown === 1 ? " has" : "s have") + " no usable last-done date or interval, so no due date can be worked out.");
        const badInt = st.items.filter((it) => it.everyDays !== "" && it.everyDays !== undefined && !(Number(it.everyDays) > 0)).length;
        if (badInt) warn.push(badInt + " item" + (badInt === 1 ? " has" : "s have") + " an interval that is not a positive number of days.");
        const future = st.items.filter((it) => it.last && new Date(it.last) > new Date()).length;
        if (future) warn.push(future + " item" + (future === 1 ? " has" : "s have") + " a last-done date in the future: check the year.");
        alertHost.innerHTML = "";
        const aEl = XK.benchAlerts(warn); if (aEl) alertHost.appendChild(aEl);
        summary.innerHTML = "";
        summary.append(
          stat(st.items.length, "items"),
          stat(counts.overdue, "overdue", counts.overdue ? "err" : ""),
          stat(counts.soon, "due within 2 weeks", counts.soon ? "warn" : ""),
          stat(counts.ok, "on schedule", "ok"));

        const rows = st.items.slice().sort((a, b) => L.dueStatus(a).weight - L.dueStatus(b).weight || String(a.name || "").localeCompare(b.name || ""));
        table.innerHTML = "";
        const style = `--cols:${COLS.map((c) => c.w).join(" ")}`;
        const head = h("div", { class: "inv-row inv-head", style });
        for (const c of COLS) head.appendChild(h("span", null, c.label));
        head.appendChild(h("span", null, "Next due"));
        head.appendChild(h("span", null, ""));
        table.appendChild(head);
        if (!rows.length) table.appendChild(h("p", { class: "muted pad" }, "Nothing scheduled yet. Add equipment below, or pick one of the common items."));
        for (const it of rows) {
          const s = L.dueStatus(it);
          const row = h("div", { class: "inv-row", style });
          for (const c of COLS) {
            const inp = h("input", { type: c.type || "text", value: it[c.key] || "", placeholder: c.placeholder || "", "aria-label": c.label,
              inputmode: c.type === "number" ? "numeric" : null });
            inp.addEventListener("input", () => { it[c.key] = inp.value; store.touch(); });
            inp.addEventListener("change", render);
            row.appendChild(inp);
          }
          row.appendChild(h("span", { class: "badge " + s.tone }, s.label));
          const actions = h("div", { class: "row-inline tight" },
            h("button", { type: "button", class: "btn-icon", title: "Mark done today", "aria-label": "Mark done today",
              onclick: () => { it.last = new Date().toISOString().slice(0, 10); store.touch(); render(); XK.toast("Marked done today"); } }, XK.ui.glyph("check")),
            h("button", { type: "button", class: "btn-icon", title: "Remove", "aria-label": "Remove",
              onclick: () => { st.items.splice(st.items.indexOf(it), 1); store.touch(); render(); } }, "×"));
          row.appendChild(actions);
          table.appendChild(row);
        }
      }
      function stat(n, label, tone) { return h("div", { class: "stat" + (tone ? " " + tone : "") }, h("strong", null, String(n)), h("span", null, label)); }

      function add(preset) {
        st.items.unshift(Object.assign({ name: "", task: "", location: "", last: new Date().toISOString().slice(0, 10), everyDays: "365", owner: "" }, preset || {}));
        store.touch(); render();
        const first = table.querySelector(".inv-row:not(.inv-head) input");
        if (first) first.focus();
      }
      function exportICS() {
        const { text, count } = L.toICS(st.items);
        if (!count) { XK.toast("Add a last-done date and an interval first"); return; }
        D.download("lab_equipment.ics", text, "text/calendar;charset=utf-8");
        XK.toast(count + " events — open the file to add them to your calendar");
      }
      function exportCSV() {
        if (!st.items.length) { XK.toast("Nothing to export yet"); return; }
        D.download("equipment_schedule.csv", D.toCSV(COLS.map((c) => c.label).concat(["Next due", "Status"]),
          st.items.map((it) => { const s = L.dueStatus(it); return COLS.map((c) => it[c.key] || "").concat([s.next || "", s.label]); })));
      }

      const presetSel = h("select", { "aria-label": "Common equipment" },
        h("option", { value: "" }, "Add common equipment…"),
        PRESETS.map((p, i) => h("option", { value: String(i) }, p.name + " — " + p.task)));
      presetSel.addEventListener("change", () => {
        const i = parseInt(presetSel.value, 10);
        if (!isNaN(i)) add(Object.assign({}, PRESETS[i], { everyDays: String(PRESETS[i].everyDays) }));
        presetSel.value = "";
      });

      root.appendChild(D.dataBar(store, {}));
      root.appendChild(h("div", { class: "card" }, summary, alertHost,
        h("div", { class: "inv-controls" },
          h("button", { type: "button", class: "btn btn-primary", onclick: () => add() }, "+ Add equipment"),
          presetSel,
          h("button", { type: "button", class: "btn", onclick: exportICS }, "Add to calendar (.ics)"),
          h("button", { type: "button", class: "btn", onclick: exportCSV }, "Export CSV")),
        h("div", { class: "table-scroll" }, table)));
      root.appendChild(h("details", { class: "card method" }, h("summary", null, "How it works"),
        h("div", { class: "method-body", html:
          "<p>Next due = last done + the interval in days. An item is <b>overdue</b> past that date and <b>due soon</b> within 14 days of it. " +
          "The check button marks a task done today and moves the next date forward.</p>" +
          "<p><b>Add to calendar</b> downloads an .ics file with one all-day event per item and a reminder a week before. " +
          "Open it to add the events to Outlook, Google Calendar or Apple Calendar. Export again after you change dates to refresh them.</p>" +
          "<p>Common intervals: pipette calibration and biosafety cabinet certification yearly, spore tests monthly, nitrogen levels weekly or monthly. " +
          "Follow your institution's requirements where they differ.</p>" })));
      render();
    },
  });
})(window.XK);
