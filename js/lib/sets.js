/* Set intersections, for when there are too many sets to draw as circles.

   Three sets fit in a Venn diagram, four is already hard to read, and past that the picture stops
   being a picture. The arithmetic underneath is the same either way: give every element a bitmask
   of which sets hold it, and the elements sharing a mask are an intersection.

   One thing worth being clear about, because it is the usual misreading of an UpSet plot. These
   regions are disjoint: the bar labelled "A and B" holds what is in A and B *and in nothing else*,
   not the whole of A ∩ C as a Venn diagram's overlap would. That is what lets the bars be read as
   a partition — their sizes add up to the number of distinct elements, which a Venn's regions do
   not. `sharedBy` gives the other reading when that is what you want.

   Pure functions over arrays of strings. No DOM, no drawing. */
(function (root) {
  "use strict";

  /**
   * Split pasted text into a list of items.
   *
   * People paste a column out of a spreadsheet, a comma-separated line, or something with stray
   * quotes and trailing commas left by a script. All three are the same list, so all three are read
   * the same way. The first spelling of a repeated item is the one kept, so a list pasted as
   * written reads back as written even when matching ignores case.
   */
  function parseList(text, opts) {
    const o = Object.assign({ caseInsensitive: false }, opts || {});
    const raw = String(text || "")
      .split(/[\n\r,;\t]+/)
      .map((s) => s.trim().replace(/^["']+|["']+$/g, "").trim())
      .filter(Boolean);
    const seen = new Map();
    for (const item of raw) {
      const key = o.caseInsensitive ? item.toUpperCase() : item;
      if (!seen.has(key)) seen.set(key, item);
    }
    return { items: [...seen.values()], duplicates: raw.length - seen.size, total: raw.length };
  }

  /** The key an element is matched by. The only place case folding happens. */
  const keyOf = (item, ci) => (ci ? String(item).toUpperCase() : String(item));

  /**
   * Every intersection present in the data, as an UpSet layout needs them.
   *
   * `sets` is [{ name, items }]. An element in sets 0 and 2 of five gets mask 0b00101; every
   * element with that mask belongs to exactly "in set 1 and set 3, and no others".
   *
   * With `includeEmpty` the combinations nothing falls into are listed too, at size 0. That is only
   * worth asking for with a handful of sets, since it is 2^n − 1 rows: eight sets is 255 of them.
   */
  function intersections(sets, opts) {
    const o = Object.assign({ caseInsensitive: false, includeEmpty: false, sort: "size", limit: 0, minDegree: 1 }, opts || {});
    if (!Array.isArray(sets) || sets.length < 2) throw new Error("Give at least two sets to intersect.");
    if (sets.length > 16) throw new Error("Sixteen sets is already 65,535 possible intersections; this is not the tool for that.");

    const n = sets.length;
    const maskOf = new Map();
    const labelOf = new Map();
    sets.forEach((s, i) => {
      for (const item of s.items || []) {
        const k = keyOf(item, o.caseInsensitive);
        if (!k) continue;
        maskOf.set(k, (maskOf.get(k) || 0) | (1 << i));
        if (!labelOf.has(k)) labelOf.set(k, item);
      }
    });

    const byMask = new Map();
    for (const [k, mask] of maskOf) {
      if (!byMask.has(mask)) byMask.set(mask, []);
      byMask.get(mask).push(labelOf.get(k));
    }

    const rows = [];
    const add = (mask, items) => {
      const members = [];
      for (let i = 0; i < n; i++) if (mask & (1 << i)) members.push(i);
      if (members.length < o.minDegree) return;
      rows.push({ mask, sets: members, degree: members.length, size: items.length,
        items: items.slice().sort((a, b) => String(a).localeCompare(String(b))) });
    };
    if (o.includeEmpty) {
      for (let mask = 1; mask < (1 << n); mask++) add(mask, byMask.get(mask) || []);
    } else {
      for (const [mask, items] of byMask) add(mask, items);
    }

    sortRows(rows, o.sort);
    const limited = o.limit > 0 ? rows.slice(0, o.limit) : rows;
    return {
      intersections: limited,
      hidden: rows.length - limited.length,
      hiddenElements: rows.slice(limited.length).reduce((t, r) => t + r.size, 0),
      shown: limited.reduce((t, r) => t + r.size, 0),
      total: rows.reduce((t, r) => t + r.size, 0),
      elements: maskOf.size,
      setSizes: sets.map((s) => new Set((s.items || []).map((x) => keyOf(x, o.caseInsensitive)).filter(Boolean)).size),
      names: sets.map((s) => s.name),
    };
  }

  /**
   * Order the bars.
   *
   * "size" is what a reader usually wants: the biggest overlap first. "degree" groups by how many
   * sets are involved, which is how you read off what is unique to one set against what everything
   * shares. Ties break on the other key and then on the mask, so the same data always draws in the
   * same order rather than depending on how a Map happened to enumerate.
   */
  function sortRows(rows, how) {
    if (how === "degree") rows.sort((a, b) => a.degree - b.degree || b.size - a.size || a.mask - b.mask);
    else rows.sort((a, b) => b.size - a.size || a.degree - b.degree || a.mask - b.mask);
    return rows;
  }

  /** Everything in all of the given sets, whatever else it is also in — the Venn reading. */
  function sharedBy(sets, indices, opts) {
    const o = Object.assign({ caseInsensitive: false }, opts || {});
    if (!indices || !indices.length) return [];
    const keep = new Map();
    for (const item of sets[indices[0]].items || []) keep.set(keyOf(item, o.caseInsensitive), item);
    for (const i of indices.slice(1)) {
      const here = new Set((sets[i].items || []).map((x) => keyOf(x, o.caseInsensitive)));
      for (const k of [...keep.keys()]) if (!here.has(k)) keep.delete(k);
    }
    return [...keep.values()].sort((a, b) => String(a).localeCompare(String(b)));
  }

  /**
   * The seven (or three) regions of a 2- or 3-set Venn diagram, each with its genes.
   *
   * Regions are disjoint: the mask-3 region of three sets is "A and B but not C". `mask` has bit i
   * set when the region lies inside set i, so a click at a point can be mapped to a region by testing
   * which circles contain it. Empty regions are kept (at size 0) so the diagram can label them.
   * Anything past three sets is ignored, because a circle diagram stops being readable there.
   */
  function venn(sets, opts) {
    const o = Object.assign({ caseInsensitive: true }, opts || {});
    const used = (sets || []).slice(0, 3);
    if (used.length < 2) throw new Error("Give two or three lists for a Venn diagram.");
    const n = used.length;
    const parsed = used.map((s) => parseList((s.items || []).join ? (s.items || []).join("\n") : s.items, { caseInsensitive: o.caseInsensitive }));
    const res = intersections(used.map((s, i) => ({ name: s.name, items: parsed[i].items })),
      { caseInsensitive: o.caseInsensitive, includeEmpty: true });
    const byMask = new Map(res.intersections.map((r) => [r.mask, r]));
    const names = used.map((s) => s.name);
    const regions = [];
    for (let mask = 1; mask < (1 << n); mask++) {
      const r = byMask.get(mask);
      const members = [];
      for (let i = 0; i < n; i++) if (mask & (1 << i)) members.push(i);
      const label = members.length === 1 ? "Only in " + names[members[0]]
        : members.length === n ? "In all " + n + " lists"
          : members.map((i) => names[i]).join(" & ") + " only";
      regions.push({ mask, sets: members, label, size: r ? r.size : 0, items: r ? r.items : [] });
    }
    return {
      n, names, regions, union: res.elements, setSizes: res.setSizes,
      duplicates: parsed.map((p) => p.duplicates), raw: parsed.map((p) => p.total),
    };
  }

  const csvCell = (v) => (/[",\r\n]/.test(v) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));

  /** One region as a one-column CSV with the region's label as the header. */
  function regionCSV(region) {
    return [csvCell(region.label)].concat(region.items.map(csvCell)).join("\n") + "\n";
  }

  /** Every region side by side: one column per region, padded to the longest. */
  function allRegionsCSV(result) {
    const cols = result.regions;
    const rows = Math.max(0, ...cols.map((r) => r.items.length));
    const lines = [cols.map((r) => csvCell(r.label)).join(",")];
    for (let i = 0; i < rows; i++) lines.push(cols.map((r) => (i < r.items.length ? csvCell(r.items[i]) : "")).join(","));
    return lines.join("\n") + "\n";
  }

  /**
   * Items that look like spreadsheet-mangled gene symbols: MARCH1 becomes "1-Mar", SEPT9 "9-Sep"
   * (or "Sep-09" depending on locale). Those never match the symbol in another list.
   */
  function excelDateGenes(items) {
    const mon = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)";
    const re = new RegExp("^(?:\\d{1,2}-" + mon + "|" + mon + "-\\d{1,2})$", "i");
    return (items || []).filter((x) => re.test(String(x).trim()));
  }

  const api = { parseList, intersections, sortRows, sharedBy, venn, regionCSV, allRegionsCSV, excelDateGenes };
  root.XK = root.XK || {};
  root.XK.sets = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
