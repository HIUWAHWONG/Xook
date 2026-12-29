/* Custom-volume scaler for the recipe pages: type a final volume and the quantity table is rescaled.
   It reads the 100 mL column of the table, and does nothing unless every row is exactly proportional
   across the 100 mL, 500 mL and 1 L columns (a recipe with a one-off row, such as an additive that is
   only added at 1X, is left alone rather than scaled wrongly). */
(function () {
  "use strict";
  var table = document.querySelector("table.recipe-table");
  if (!table) return;
  var parse = function (t) {
    var m = String(t).replace(/\u00b5/g, "u").trim().match(/^([\d.]+)\s*(mL|L|g|mg|uL|kg)$/);
    if (!m) return null;
    var f = { mL: 1, L: 1000, uL: 0.001, g: 1, mg: 0.001, kg: 1000 }[m[2]];
    return { v: parseFloat(m[1]) * f, kind: /L$/.test(m[2]) ? "vol" : "mass" };
  };
  var rows = Array.prototype.slice.call(table.tBodies[0].rows).map(function (tr) {
    var c = tr.cells, a = parse(c[1].textContent), b = parse(c[2].textContent), d = parse(c[3].textContent);
    return a && b && d && a.kind === b.kind && Math.abs(b.v - 5 * a.v) < 1e-6 * Math.max(1, b.v) && Math.abs(d.v - 10 * a.v) < 1e-6 * Math.max(1, d.v)
      ? { name: c[0].textContent, base: a.v, kind: a.kind, water: /,\s*to$/i.test(c[0].textContent) } : null;
  });
  if (rows.some(function (r) { return !r; })) return;
  var fmt = function (v, kind) {
    var n = function (x) { return String(Number(x.toPrecision(3))); };
    if (kind === "vol") return v < 1 ? n(v * 1000) + " \u00b5L" : v >= 1000 ? n(v / 1000) + " L" : n(v) + " mL";
    return v < 1 ? n(v * 1000) + " mg" : n(v) + " g";
  };
  var box = document.createElement("div");
  box.className = "recipe-scale";
  var label = document.createElement("label");
  label.textContent = "Custom final volume (mL) ";
  var input = document.createElement("input");
  input.type = "text"; input.inputMode = "decimal"; input.placeholder = "e.g. 250"; input.setAttribute("aria-label", "Custom final volume in millilitres");
  label.appendChild(input);
  var out = document.createElement("div");
  out.className = "recipe-scale-out";
  box.appendChild(label); box.appendChild(out);
  var wrap = table.closest(".table-wrap") || table;
  wrap.parentNode.insertBefore(box, wrap.nextSibling);
  input.addEventListener("input", function () {
    var V = parseFloat(input.value);
    out.textContent = "";
    if (!(V > 0)) return;
    var ul = document.createElement("ul");
    rows.forEach(function (r) {
      var li = document.createElement("li");
      li.textContent = r.name.replace(/,\s*to$/i, " to") + ": " + (r.water ? fmt(V, "vol") : fmt(r.base * V / 100, r.kind));
      ul.appendChild(li);
    });
    out.appendChild(ul);
  });
})();
