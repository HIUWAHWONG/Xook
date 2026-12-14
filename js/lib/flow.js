/* Wet-lab flow: topological evaluation of a protocol graph.
 *
 * The graph is deliberately dumb about layout - that belongs to the tool - and knows only about
 * tubes. A tube is a volume in microlitres and a list of species with an *amount*, never a
 * concentration: amounts add when tubes are combined, concentrations do not, and keeping amounts is
 * what makes C1V1 fall out of the arithmetic rather than being applied as a separate rule.
 */
(function (root) {
  "use strict";
  const LK = (root.LK = root.LK || {});

  /** A species as it travels: amount is pmol for DNA and arbitrary units otherwise. */
  function species(name, amount, extra) {
    return Object.assign({ name, amount, kind: "other", bp: null, tInact: null, active: true, sediments: false }, extra || {});
  }

  const KINDS = {
    dna: { sediments: false, tInact: null },
    enzyme: { sediments: false, tInact: 65 },      // most restriction enzymes; overridable per stock
    protein: { sediments: false, tInact: 70 },
    cells: { sediments: true, tInact: null },
    buffer: { sediments: false, tInact: null },
  };

  /** Microfuge rotors top out around here; above it a tube is more likely to fail than the sample. */
  const MAX_RCF = 21000;

  function emptyTube() { return { volume: 0, species: [] }; }

  /** Combine tubes: volumes add, and so do amounts of the same species. */
  function combine(tubes) {
    const out = emptyTube();
    for (const t of tubes) {
      if (!t) continue;
      out.volume += t.volume;
      for (const s of t.species) {
        const seen = out.species.find((x) => x.name === s.name && x.kind === s.kind && x.bp === s.bp);
        if (seen) { seen.amount += s.amount; seen.active = seen.active && s.active; }
        else out.species.push(Object.assign({}, s));
      }
    }
    return out;
  }

  /** Scale a tube to a fraction of itself, which is what taking an aliquot does. */
  function aliquot(tube, fraction) {
    return { volume: tube.volume * fraction,
      species: tube.species.map((s) => Object.assign({}, s, { amount: s.amount * fraction })) };
  }

  const num = (v, fallback) => { const n = Number(v); return Number.isFinite(n) ? n : fallback; };

  /**
   * Evaluate the graph.
   *
   * Returns the order it ran in, the tube on every output port, and every issue found. An issue
   * with level "err" means the step as described cannot happen - a negative volume, an enzyme used
   * after it was killed - and the tool draws those nodes in red.
   */
  function evaluate(graph) {
    const nodes = graph.nodes || [], edges = graph.edges || [];
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const issues = [];
    const add = (nodeId, level, text) => issues.push({ nodeId, level, text });

    // Kahn's algorithm, so a cycle is reported rather than hung on.
    const indeg = new Map(nodes.map((n) => [n.id, 0]));
    const outs = new Map(nodes.map((n) => [n.id, []]));
    for (const e of edges) {
      if (!byId.has(e.from) || !byId.has(e.to)) continue;
      indeg.set(e.to, indeg.get(e.to) + 1);
      outs.get(e.from).push(e);
    }
    const queue = nodes.filter((n) => indeg.get(n.id) === 0).map((n) => n.id);
    const order = [];
    while (queue.length) {
      const id = queue.shift();
      order.push(id);
      for (const e of outs.get(id)) {
        indeg.set(e.to, indeg.get(e.to) - 1);
        if (indeg.get(e.to) === 0) queue.push(e.to);
      }
    }
    if (order.length !== nodes.length) {
      for (const n of nodes) if (!order.includes(n.id)) add(n.id, "err", "This step is part of a loop, so it has no order to run in. Remove a connection.");
      return { order, ports: {}, issues, cyclic: true };
    }

    // How many edges leave each port, so an aliquot taken twice splits rather than doubling.
    const fanOut = new Map();
    for (const e of edges) {
      const key = e.from + "|" + (e.fromPort || "out");
      fanOut.set(key, (fanOut.get(key) || 0) + 1);
    }

    const ports = {};                       // nodeId -> { portName: tube }
    const inputsOf = (id) => edges.filter((e) => e.to === id).map((e) => {
      const src = ports[e.from];
      const tube = src && src[e.fromPort || "out"];
      if (!tube) return null;
      const share = fanOut.get(e.from + "|" + (e.fromPort || "out")) || 1;
      return share > 1 ? aliquot(tube, 1 / share) : tube;
    }).filter(Boolean);

    for (const id of order) {
      const n = byId.get(id);
      const p = n.params || {};
      const ins = inputsOf(id);

      if (n.type === "stock") {
        const volume = num(p.volume, 0);
        const conc = num(p.conc, 0);
        if (volume <= 0) add(id, "err", "A stock needs a volume greater than zero.");
        if (conc < 0) add(id, "err", "A concentration cannot be negative.");
        const kind = KINDS[p.kind] ? p.kind : "other";
        const defaults = KINDS[kind] || { sediments: false, tInact: null };
        ports[id] = { out: { volume: Math.max(0, volume), species: conc > 0 ? [species(p.name || "Reagent", conc * Math.max(0, volume), {
          kind, bp: p.bp ? num(p.bp, null) : null,
          cutsTo: String(p.cutsTo || "").split(/[\s,;]+/).map(Number).filter((x) => x > 0),
          tInact: p.tInact === undefined || p.tInact === null || p.tInact === "" ? defaults.tInact : num(p.tInact, defaults.tInact),
          sediments: defaults.sediments })] : [] } };
        continue;
      }

      if (!ins.length) {
        add(id, "err", "Nothing is connected to this step, so there is nothing for it to act on.");
        ports[id] = { out: emptyTube(), sup: emptyTube(), pellet: emptyTube() };
        continue;
      }

      if (n.type === "mix") {
        const merged = combine(ins);
        const target = num(p.finalVolume, 0);
        let tube = merged;
        if (target > 0) {
          const diluent = target - merged.volume;
          if (diluent < -1e-9) {
            add(id, "err", "The parts come to " + merged.volume.toFixed(2) + " µL, more than the "
              + target.toFixed(2) + " µL this step is made up to. Take less of something, or raise the final volume.");
          } else {
            // Diluent carries no species, so amounts stay put and every concentration falls by the
            // same factor - C1V1, without a separate rule for it.
            tube = { volume: target, species: merged.species };
          }
        }
        ports[id] = { out: tube };
        continue;
      }

      if (n.type === "incubate") {
        const temp = num(p.temp, 37), minutes = num(p.minutes, 0);
        if (minutes < 0) add(id, "err", "A time cannot be negative.");
        if (temp < -80 || temp > 110) add(id, "err", "A temperature of " + temp + " °C is outside anything a block or bath will do.");
        const tube = combine(ins);

        /* A digest, if there is anything alive to do it.
         *
         * The graph holds no sequence, so a template says what it would be cut into and the step
         * decides whether that happens: an enzyme already killed by an earlier heat step cannot cut,
         * which is the mistake this is here to show. Mass splits in proportion to length, because a
         * longer fragment carries more of it. The cut is applied before inactivation below, so a
         * stop step kills the enzyme it has already finished using.
         */
        const liveEnzyme = tube.species.some((s) => s.kind === "enzyme" && s.active);
        if (liveEnzyme && temp >= -20 && temp <= 50) {
          const cut = [];
          for (const s of tube.species.slice()) {
            if (s.kind !== "dna" || !Array.isArray(s.cutsTo) || !s.cutsTo.length) continue;
            const total = s.cutsTo.reduce((a, b) => a + b, 0);
            if (!(total > 0)) continue;
            const i = tube.species.indexOf(s);
            tube.species.splice(i, 1, ...s.cutsTo.map((bp) => Object.assign({}, s, {
              name: s.name + " " + bp + " bp", bp, cutsTo: null, amount: s.amount * (bp / total) })));
            cut.push(s.name);
          }
          if (cut.length) add(id, "info", cut.join(", ") + " is cut here into "
            + tube.species.filter((x) => x.kind === "dna").length + " fragments.");
        }

        const killed = [];
        tube.species = tube.species.map((s) => {
          if (s.active && s.tInact !== null && temp >= s.tInact) { killed.push(s.name); return Object.assign({}, s, { active: false }); }
          return s;
        });
        if (killed.length) add(id, "warn", killed.join(", ") + " is inactivated at or above "
          + Math.min(...tube.species.filter((s) => killed.includes(s.name)).map((s) => s.tInact)) + " °C, so "
          + (killed.length === 1 ? "it is" : "they are") + " dead after this step. That is deliberate in a stop step and a "
          + "mistake in a reaction step.");
        ports[id] = { out: tube };
        continue;
      }

      if (n.type === "spin") {
        const rcf = num(p.rcf, 0), minutes = num(p.minutes, 0);
        if (rcf <= 0) add(id, "err", "A spin needs a speed greater than zero.");
        if (rcf > MAX_RCF) add(id, "err", rcf.toLocaleString() + " × g is past what a microfuge rotor is rated for ("
          + MAX_RCF.toLocaleString() + " × g); at that speed the tube fails before the sample does.");
        if (minutes <= 0) add(id, "warn", "A spin of zero minutes separates nothing.");
        const tube = combine(ins);
        const pelletVol = Math.min(tube.volume, Math.max(0, num(p.pelletVolume, 5)));
        const sup = { volume: Math.max(0, tube.volume - pelletVol), species: [] };
        const pellet = { volume: pelletVol, species: [] };
        for (const s of tube.species) {
          // What sediments goes down whole; what does not stays with the liquid it is dissolved in,
          // so a little of it is carried over in the pellet's own volume.
          if (s.sediments) pellet.species.push(Object.assign({}, s));
          else {
            const carry = tube.volume > 0 ? pelletVol / tube.volume : 0;
            sup.species.push(Object.assign({}, s, { amount: s.amount * (1 - carry) }));
            if (carry > 0) pellet.species.push(Object.assign({}, s, { amount: s.amount * carry }));
          }
        }
        if (!tube.species.some((s) => s.sediments)) add(id, "warn",
          "Nothing in this tube sediments, so the pellet is only the volume left behind. A spin separates cells or a "
          + "precipitate; it does not concentrate something that is dissolved.");
        ports[id] = { out: sup, sup, pellet };
        continue;
      }

      if (n.type === "readout") {
        const tube = combine(ins);
        if (tube.volume <= 0) add(id, "err", "Nothing arrives here: the volume is zero.");
        ports[id] = { out: tube };
        continue;
      }

      add(id, "err", "Unknown step type “" + n.type + "”.");
      ports[id] = { out: emptyTube() };
    }

    return { order, ports, issues, cyclic: false };
  }

  /* ---------- sharing a graph ----------
   *
   * A workflow travels as the graph itself, not as a reference to one stored somewhere: the link
   * works offline, from a message, with nothing of the sender's kept on a server. Positions ride
   * along because the layout is part of what was drawn.
   *
   * The fields are short because the whole thing has to survive being pasted into a chat window.
   */
  function pack(state) {
    const nodes = (state.nodes || []).map((n) => [n.id, n.type, Math.round(n.x), Math.round(n.y), n.params || {}]);
    const edges = (state.edges || []).map((e) => [e.from, e.fromPort || "out", e.to, e.toPort || "in"]);
    const json = JSON.stringify({ v: 1, n: nodes, e: edges });
    // base64url: a hash carrying "+" or "/" is mangled by half the places a link is pasted into.
    const b64 = btoa(unescape(encodeURIComponent(json)));
    return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function unpack(text) {
    try {
      const b64 = String(text || "").replace(/-/g, "+").replace(/_/g, "/");
      const data = JSON.parse(decodeURIComponent(escape(atob(b64))));
      if (!data || !Array.isArray(data.n)) return null;
      const nodes = data.n.map(([id, type, x, y, params]) => ({ id: String(id), type: String(type),
        x: Number(x) || 0, y: Number(y) || 0, params: params && typeof params === "object" ? params : {} }));
      const ids = new Set(nodes.map((n) => n.id));
      // A wire to a block that is not in the link would evaluate as a missing input rather than
      // fail, so it is dropped here instead of quietly changing the result.
      const edges = (Array.isArray(data.e) ? data.e : [])
        .map(([from, fromPort, to, toPort]) => ({ from: String(from), fromPort: String(fromPort || "out"),
          to: String(to), toPort: String(toPort || "in") }))
        .filter((e) => ids.has(e.from) && ids.has(e.to));
      return nodes.length ? { nodes, edges } : null;
    } catch (e) { return null; }
  }

  /** Concentration of each species in a tube, in the same units the stock was given in. */
  function concentrations(tube) {
    if (!tube || !(tube.volume > 0)) return [];
    return tube.species.map((s) => Object.assign({}, s, { conc: s.amount / tube.volume }));
  }

  LK.flow = { evaluate, concentrations, combine, aliquot, species, pack, unpack, KINDS, MAX_RCF };
})(typeof globalThis !== "undefined" ? globalThis : this);
