/*
 * Xook - thermocycler and incubator profile builder: the pure logic.
 *
 * A profile is a lid temperature, a block volume and a list of stages. A stage repeats its steps
 * `cycles` times; a step has a block temperature, a hold in seconds, an optional ramp rate (C/s) and an
 * optional per-cycle temperature change (`delta`, for touchdown). From one profile this file computes
 *   - the temperature-vs-time timeline and the total run time (holds exact, ramps modelled),
 *   - an Opentrons Thermocycler Module Gen2 Python protocol,
 *   - a PyLabRobot script that runs the same stages,
 *   - the annealing temperature and extension time suggested by a primer pair.
 *
 * Ramps are a model: the time to move between two block temperatures at the instrument rate (default
 * 4.0 C/s heating and 2.0 C/s cooling, typical of a Peltier block) or at the rate set on the step. Lid
 * warm-up and the time to reach the first temperature from the room are not part of the run time.
 *
 * No DOM here: plain data in, plain data out, tested in Node.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const LIMITS = { tMin: 4, tMax: 99, lidMin: 37, lidMax: 110, cyclesMax: 99, rampMin: 0.1, rampMax: 10, secMax: 86400, volMax: 100 };
  const DEFAULT_RATES = { heat: 4.0, cool: 2.0 };
  const AMBIENT = 22;
  const API_LEVEL = "2.16";
  const PROTOCOL_SCHEMA = "xook.thermal-profile/1";

  // Polymerase extension speeds in seconds per kb. Typical vendor figures; the polymerase's own datasheet wins.
  const POLYMERASES = {
    taq: { label: "Taq (60 s/kb)", secPerKb: 60 },
    phusion: { label: "Phusion / Q5 (30 s/kb)", secPerKb: 30 },
    fast: { label: "Fast polymerase (15 s/kb)", secPerKb: 15 },
    pfu: { label: "Pfu (120 s/kb)", secPerKb: 120 },
  };

  const num = (x) => (x === "" || x === null || x === undefined ? NaN : Number(String(x).replace(",", ".")));
  const fmt = (x) => (Number.isInteger(x) ? String(x) : String(Math.round(x * 100) / 100));
  const py = (s) => JSON.stringify(String(s));
  const pyId = (s) => String(s || "protocol").replace(/[^A-Za-z0-9_]+/g, "_").replace(/^_+|_+$/g, "") || "protocol";

  /** A duration typed by a person, in seconds: "90", "1:30" (m:ss), "1:02:03", "2m", "1h30m" or "45s". NaN when it is not one of those. */
  function parseDuration(x) {
    if (typeof x === "number") return x;
    const s = String(x === null || x === undefined ? "" : x).trim().toLowerCase().replace(",", ".");
    if (!s) return NaN;
    if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
    let m = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(s);
    if (m) return m[3] !== undefined ? +m[1] * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2];
    m = /^(?:(\d+(?:\.\d+)?)\s*h)?\s*(?:(\d+(?:\.\d+)?)\s*m(?:in)?)?\s*(?:(\d+(?:\.\d+)?)\s*s(?:ec)?)?$/.exec(s);
    if (m && (m[1] || m[2] || m[3])) return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
    return NaN;
  }

  /** Seconds as hh:mm:ss. */
  function hms(sec) {
    if (!(sec >= 0) || !isFinite(sec)) return "00:00:00";
    const s = Math.round(sec);
    const p = (n) => String(n).padStart(2, "0");
    return p(Math.floor(s / 3600)) + ":" + p(Math.floor((s % 3600) / 60)) + ":" + p(s % 60);
  }

  const step = (temp, sec, extra) => Object.assign({ temp, sec, ramp: null, delta: 0, role: "" }, extra || {});
  const stage = (name, cycles, steps) => ({ name, cycles, steps });

  // ---------------------------------------------------------------- presets
  const PRESETS = {
    pcr3: { label: "Standard 3-step PCR", build: () => ({ name: "Standard 3-step PCR", lid: 105, volume: 50, holdTemp: 4, stages: [
      stage("Initial denaturation", 1, [step(95, 180)]),
      stage("Cycling", 30, [step(95, 30), step(58, 30, { role: "anneal" }), step(72, 60, { role: "extend" })]),
      stage("Final extension", 1, [step(72, 300)]),
    ] }) },
    touchdown: { label: "Touchdown PCR", build: () => ({ name: "Touchdown PCR", lid: 105, volume: 50, holdTemp: 4, stages: [
      stage("Initial denaturation", 1, [step(95, 180)]),
      stage("Touchdown (-1 \u00b0C per cycle)", 10, [step(95, 30), step(65, 30, { role: "anneal", delta: -1 }), step(72, 60, { role: "extend" })]),
      stage("Cycling", 20, [step(95, 30), step(55, 30, { role: "anneal" }), step(72, 60, { role: "extend" })]),
      stage("Final extension", 1, [step(72, 300)]),
    ] }) },
    fastqpcr: { label: "2-step fast qPCR", build: () => ({ name: "2-step fast qPCR", lid: 105, volume: 20, holdTemp: null, stages: [
      stage("Polymerase activation", 1, [step(95, 20)]),
      stage("Cycling", 40, [step(95, 3), step(60, 30, { role: "anneal" })]),
    ] }) },
    gibson: { label: "Gibson assembly 50 \u00b0C", build: () => ({ name: "Gibson assembly 50 C", lid: 75, volume: 20, holdTemp: 4, stages: [
      stage("Assembly", 1, [step(50, 3600)]),
    ] }) },
    digest: { label: "Restriction digest and heat inactivation", build: () => ({ name: "Restriction digest and heat inactivation", lid: 75, volume: 50, holdTemp: 4, stages: [
      stage("Digest", 1, [step(37, 3600)]),
      stage("Heat inactivation", 1, [step(65, 1200)]),
    ] }) },
  };

  /** A fresh copy of a preset profile, with the default instrument rates. */
  function preset(id) {
    const p = PRESETS[id] || PRESETS.pcr3;
    return Object.assign(p.build(), { rates: Object.assign({}, DEFAULT_RATES) });
  }

  const clone = (p) => JSON.parse(JSON.stringify(p));

  // ---------------------------------------------------------------- checks
  /** Clean a profile that came from text fields: numbers are numbers, empty rates are null. Returns a new profile. */
  function normalize(p) {
    const q = clone(p || {});
    q.lid = num(q.lid); q.volume = num(q.volume);
    q.holdTemp = q.holdTemp === null || q.holdTemp === "" || q.holdTemp === undefined ? null : num(q.holdTemp);
    q.rates = { heat: num(q.rates && q.rates.heat) || DEFAULT_RATES.heat, cool: num(q.rates && q.rates.cool) || DEFAULT_RATES.cool };
    q.stages = (q.stages || []).map((s) => ({ name: String(s.name || "").trim(), cycles: num(s.cycles), steps: (s.steps || []).map((x) => ({
      temp: num(x.temp), sec: parseDuration(x.sec), ramp: x.ramp === null || x.ramp === "" || x.ramp === undefined ? null : num(x.ramp),
      delta: x.delta === "" || x.delta === undefined || x.delta === null ? 0 : num(x.delta), role: x.role || "" })) }));
    return q;
  }

  /** Errors block the export; warnings are shown beside the result. */
  function validate(raw) {
    const p = normalize(raw), errors = [], warnings = [];
    if (!p.stages.length) errors.push("Add at least one stage.");
    if (!(p.lid >= LIMITS.lidMin && p.lid <= LIMITS.lidMax)) errors.push("The lid temperature must be between " + LIMITS.lidMin + " and " + LIMITS.lidMax + " \u00b0C.");
    if (!(p.volume > 0 && p.volume <= LIMITS.volMax)) errors.push("The block volume must be between 1 and " + LIMITS.volMax + " \u00b5L.");
    if (p.holdTemp !== null && !(p.holdTemp >= LIMITS.tMin && p.holdTemp <= LIMITS.tMax)) errors.push("The final hold must be between " + LIMITS.tMin + " and " + LIMITS.tMax + " \u00b0C.");
    p.stages.forEach((s, i) => {
      const w = "Stage " + (i + 1) + (s.name ? " (" + s.name + ")" : "");
      if (!(Number.isInteger(s.cycles) && s.cycles >= 1 && s.cycles <= LIMITS.cyclesMax)) errors.push(w + ": cycles must be a whole number from 1 to " + LIMITS.cyclesMax + ".");
      if (!s.steps.length) errors.push(w + " has no steps.");
      s.steps.forEach((x, j) => {
        const t = w + ", step " + (j + 1);
        if (!(x.temp >= LIMITS.tMin && x.temp <= LIMITS.tMax)) errors.push(t + ": temperature must be between " + LIMITS.tMin + " and " + LIMITS.tMax + " \u00b0C.");
        else if (s.cycles > 1 && x.delta) {
          const last = x.temp + x.delta * (s.cycles - 1);
          if (!(last >= LIMITS.tMin && last <= LIMITS.tMax)) errors.push(t + ": the per-cycle change takes the last cycle to " + fmt(last) + " \u00b0C, outside " + LIMITS.tMin + "\u2013" + LIMITS.tMax + " \u00b0C.");
        }
        if (!(x.sec >= 1 && x.sec <= LIMITS.secMax)) errors.push(t + ": duration must be between 1 s and 24 h.");
        if (x.ramp !== null && !(x.ramp >= LIMITS.rampMin && x.ramp <= LIMITS.rampMax)) errors.push(t + ": ramp rate must be between " + LIMITS.rampMin + " and " + LIMITS.rampMax + " \u00b0C/s.");
        if (!isFinite(x.delta)) errors.push(t + ": the per-cycle change must be a number.");
      });
    });
    if (!errors.length) {
      if (p.stages.some((s) => s.steps.some((x) => x.temp > 95 && x.sec > 600))) warnings.push("A long hold above 95 \u00b0C damages most polymerases and evaporates the sample.");
      if (p.lid < Math.max(0, ...p.stages.map((s) => Math.max(...s.steps.map((x) => x.temp)))) + 5) warnings.push("The lid should sit at least 5 \u00b0C above the hottest block step, or condensation forms under it.");
      if (p.stages.some((s) => s.steps.some((x) => x.temp < 10 && x.sec > 3600))) warnings.push("A long hold near 4 \u00b0C is better left to the final hold: it has no time limit there.");
    }
    return { errors, warnings, profile: p };
  }

  // ---------------------------------------------------------------- timeline
  /** One entry per step executed, in order, with the temperature each cycle really uses. */
  function unroll(raw) {
    const p = normalize(raw), out = [];
    p.stages.forEach((s, si) => {
      for (let c = 0; c < s.cycles; c++) s.steps.forEach((x, xi) => {
        out.push({ stage: si, cycle: c, step: xi, temp: Math.round((x.temp + (x.delta || 0) * c) * 100) / 100, sec: x.sec, ramp: x.ramp });
      });
    });
    return out;
  }

  /**
   * The temperature curve and the run time. points are {t, T} corners of the curve (seconds, \u00b0C), starting at
   * the first step's temperature at t = 0. holdSec is exact; rampSec is the modelled time between steps.
   */
  function timeline(raw) {
    const p = normalize(raw), steps = unroll(p);
    const points = [], marks = [];
    let t = 0, hold = 0, ramp = 0, prev = null;
    steps.forEach((x) => {
      if (prev !== null && x.temp !== prev) {
        const rate = x.ramp || (x.temp > prev ? p.rates.heat : p.rates.cool);
        const dt = Math.abs(x.temp - prev) / rate;
        t += dt; ramp += dt;
      }
      if (!points.length) points.push({ t: 0, T: x.temp });
      else points.push({ t, T: x.temp });
      marks.push({ t, stage: x.stage, cycle: x.cycle });
      t += x.sec; hold += x.sec;
      points.push({ t, T: x.temp });
      prev = x.temp;
    });
    return { points, marks, holdSec: hold, rampSec: ramp, totalSec: t, steps: steps.length, endlessHold: p.holdTemp };
  }

  // ---------------------------------------------------------------- primers to Ta and extension
  /** Suggested annealing temperature (the lower primer Tm minus 5 \u00b0C) and extension time for an amplicon. */
  function fromPrimers(o) {
    const tmF = num(o.tmF), tmR = num(o.tmR), bp = num(o.bp), rate = (POLYMERASES[o.polymerase] || POLYMERASES.taq).secPerKb;
    const out = { ta: NaN, extSec: NaN, note: "" };
    const tms = [tmF, tmR].filter((x) => isFinite(x));
    if (tms.length) out.ta = Math.min(Math.max(Math.round((Math.min(...tms) - 5) * 10) / 10, 40), 72);
    if (bp > 0) out.extSec = Math.max(10, Math.ceil((bp / 1000) * rate));
    out.note = "Ta = lower primer Tm \u2212 5 \u00b0C (a Taq-style rule of thumb; Q5 and Phusion publish their own Ta calculators). Extension = amplicon length \u00d7 polymerase speed, at least 10 s.";
    return out;
  }

  /** Put Ta and the extension time into the cycling stages of a profile. A touchdown stage starts above Ta and ends one degree over it. */
  function applyPcr(raw, o) {
    const q = clone(raw);
    q.stages.forEach((s) => {
      const cyc = num(s.cycles) > 1;
      s.steps.forEach((x) => {
        if (x.role === "anneal" && cyc && isFinite(o.ta)) {
          // A touchdown step starts high and ends one cycle's change above Ta, then the plain cycling stage takes over at Ta.
          x.temp = num(x.delta) ? Math.min(LIMITS.tMax, Math.round((o.ta - x.delta * s.cycles) * 10) / 10) : o.ta;
        }
        if (x.role === "extend" && cyc && isFinite(o.extSec)) x.sec = o.extSec;
      });
    });
    return q;
  }

  // ---------------------------------------------------------------- exports
  const stepsLiteral = (steps, indent) => "[\n" + steps.map((x) => indent + "    " + x + ",").join("\n") + "\n" + indent + "]";

  /**
   * The Opentrons lines that run a validated profile once the module is loaded and the lid is closed at temperature:
   * every stage, the final hold and the shut-down. opt: {comments, tcVar}. The module variable is "tc" unless tcVar says otherwise.
   */
  function otRunLines(p, opt) {
    const L = [], vol = p.volume, T = (opt && opt.tcVar) || "tc", c = (t) => { if (!opt || opt.comments !== false) L.push(t); };
    p.stages.forEach((s, i) => {
      c("    # Stage " + (i + 1) + (s.name ? ": " + s.name : "") + (s.cycles > 1 ? " (" + s.cycles + " cycles)" : ""));
      const hasDelta = s.steps.some((x) => x.delta), hasRamp = s.steps.some((x) => x.ramp);
      const prof = (ind, tempOf) => s.steps.map((x) => "{\"temperature\": " + tempOf(x) + ", \"hold_time_seconds\": " + fmt(x.sec) + "}");
      const block = (x, temp, ind) => ind + "" + T + ".set_block_temperature(" + temp + ", hold_time_seconds=" + fmt(x.sec) + ", block_max_volume=" + fmt(vol) + (x.ramp ? ", ramp_rate=" + fmt(x.ramp) : "") + ")";
      if (s.cycles === 1) {
        s.steps.forEach((x) => L.push(block(x, fmt(x.temp), "    ")));
      } else if (hasDelta) {
        L.push("    for cycle in range(" + s.cycles + "):");
        if (hasRamp) s.steps.forEach((x) => L.push(block(x, x.delta ? "round(" + fmt(x.temp) + " + (" + fmt(x.delta) + ") * cycle, 2)" : fmt(x.temp), "        ")));
        else L.push("        " + T + ".execute_profile(", "            steps=" + stepsLiteral(prof("", (x) => (x.delta ? "round(" + fmt(x.temp) + " + (" + fmt(x.delta) + ") * cycle, 2)" : fmt(x.temp))), "            ") + ",", "            repetitions=1,", "            block_max_volume=" + fmt(vol) + ",", "        )");
      } else if (hasRamp) {
        L.push("    for cycle in range(" + s.cycles + "):");
        s.steps.forEach((x) => L.push(block(x, fmt(x.temp), "        ")));
      } else {
        L.push("    " + T + ".execute_profile(", "        steps=" + stepsLiteral(prof("", (x) => fmt(x.temp)), "        ") + ",", "        repetitions=" + s.cycles + ",", "        block_max_volume=" + fmt(vol) + ",", "    )");
      }
      L.push("");
    });
    if (p.holdTemp !== null) { c("    # Hold until someone removes the plate. The block stays at this temperature after the protocol ends."); L.push("    " + T + ".set_block_temperature(" + fmt(p.holdTemp) + ")"); }
    else L.push("    " + T + ".deactivate_block()");
    L.push("    " + T + ".deactivate_lid()", "    protocol.comment(\"Profile finished. Open the lid and collect the plate.\")");
    return L;
  }

  /** An Opentrons Python protocol for the Thermocycler Module Gen2 (OT-2 or Flex). */
  function toOpentrons(raw, o) {
    const v = validate(raw);
    if (v.errors.length) return { error: v.errors[0], text: "" };
    const p = v.profile, opt = o || {}, vol = p.volume;
    const flex = opt.robot === "flex", L = [], c = (t) => { if (opt.comments !== false) L.push(t); };
    const title = opt.title || p.name || "Xook thermocycler profile";
    L.push("from opentrons import protocol_api", "", "requirements = {\"robotType\": \"" + (flex ? "Flex" : "OT-2") + "\", \"apiLevel\": \"" + API_LEVEL + "\"}",
      "metadata = {\"protocolName\": " + py(title) + ", \"description\": \"Thermal profile written by Xook (xook.uk).\"}", "", "", "def run(protocol: protocol_api.ProtocolContext):");
    c("    # Thermocycler Module Gen2. On an OT-2 it takes slots 7, 8, 10 and 11; on a Flex, B1 and A1.");
    L.push("    tc = protocol.load_module(\"thermocyclerModuleV2\")", "    plate = tc.load_labware(\"nest_96_wellplate_100ul_pcr_full_skirt\")", "");
    L.push("    tc.open_lid()", "    protocol.pause(\"Load the plate into the thermocycler, then press Resume.\")", "    tc.close_lid()", "    tc.set_lid_temperature(" + fmt(p.lid) + ")", "");
    L.push(...otRunLines(p, opt));
    return { text: L.join("\n") + "\n", error: "" };
  }

  /**
   * The PyLabRobot lines that run a validated profile on a set-up thermocycler: the stages, lid, run, hold and shut-down.
   * opt: {comments, tcVar, profileVar}. The module variable is "tc" and the protocol variable "profile" unless set.
   */
  function plrRunLines(p, opt) {
    const L = [], T = (opt && opt.tcVar) || "tc", c = (t) => { if (!opt || opt.comments !== false) L.push(t); };
    const hasDelta = p.stages.some((s) => s.cycles > 1 && s.steps.some((x) => x.delta));
    const rate = (x) => (x.ramp ? ", rate=" + fmt(x.ramp) : "");
    const stageLines = [], PV = (opt && opt.profileVar) || "profile";
    p.stages.forEach((s) => {
      if (!opt || opt.comments !== false) stageLines.push("        # " + (s.name || "Stage"));
      if (s.steps.some((x) => x.delta) && s.cycles > 1) {
        // PyLabRobot repeats a stage unchanged, so a stage whose temperature moves each cycle is written out one cycle at a time.
        for (let k = 0; k < s.cycles; k++) stageLines.push("        Stage(steps=[" + s.steps.map((x) => "Step(temperature=[" + fmt(Math.round((x.temp + (x.delta || 0) * k) * 100) / 100) + "], hold_seconds=" + fmt(x.sec) + rate(x) + ")").join(", ") + "], repeats=1),");
      } else stageLines.push("        Stage(steps=[" + s.steps.map((x) => "Step(temperature=[" + fmt(x.temp) + "], hold_seconds=" + fmt(x.sec) + rate(x) + ")").join(", ") + "], repeats=" + s.cycles + "),");
    });
    if (hasDelta) c("    # Touchdown: each cycle is its own stage because PyLabRobot repeats a stage at one temperature.");
    L.push("    " + PV + " = Protocol(stages=[", ...stageLines, "    ])", "", "    await " + T + ".close_lid()", "    await " + T + ".set_lid_temperature([" + fmt(p.lid) + "])", "    await " + T + ".wait_for_lid()",
      "    await " + T + ".run_protocol(" + PV + ", block_max_volume=" + fmt(p.volume) + ")", "    await " + T + ".wait_for_profile_completion()");
    if (p.holdTemp !== null) L.push("    await " + T + ".set_block_temperature([" + fmt(p.holdTemp) + "])"); else L.push("    await " + T + ".deactivate_block()");
    L.push("    await " + T + ".deactivate_lid()", "    await " + T + ".open_lid()");
    return L;
  }

  /** A PyLabRobot script. DRY_RUN prints the profile with the chatterbox backend and touches no hardware. */
  function toPyLabRobot(raw, o) {
    const v = validate(raw);
    if (v.errors.length) return { error: v.errors[0], text: "" };
    const p = v.profile, opt = o || {}, L = [], c = (t) => { if (opt.comments !== false) L.push(t); };
    const title = opt.title || p.name || "Xook thermocycler profile";
    L.push("\"\"\"" + String(title).replace(/"/g, "'") + " (thermal profile written by Xook, xook.uk).\"\"\"", "import asyncio", "",
      "from pylabrobot.thermocycling import OpentronsThermocyclerModuleV2, ThermocyclerChatterboxBackend, OpentronsThermocyclerBackend",
      "from pylabrobot.thermocycling.standard import Protocol, Stage, Step", "");
    c("# Leave DRY_RUN = True to print the profile without touching a robot.");
    L.push("DRY_RUN = True", "OT_ROBOT_IP = \"OT_ROBOT_IP\"", "OT_MODULE_ID = \"THERMOCYCLER_MODULE_ID\"  # the \"id\" of the module in GET http://<robot>:31950/modules", "", "", "async def main():");
    L.push("    if DRY_RUN:", "        backend = ThermocyclerChatterboxBackend()", "    else:", "        import ot_api  # pip install pylabrobot[opentrons]", "", "        ot_api.set_host(OT_ROBOT_IP)", "        ot_api.set_port(31950)", "        backend = OpentronsThermocyclerBackend(opentrons_id=OT_MODULE_ID)",
      "    tc = OpentronsThermocyclerModuleV2(name=\"tc\", opentrons_id=OT_MODULE_ID, backend=backend)", "    await tc.setup()", "");
    L.push(...plrRunLines(p, opt));
    L.push("", "", "asyncio.run(main())");
    return { text: L.join("\n") + "\n", error: "" };
  }

  // ---------------------------------------------------------------- hand-over to other tools
  /**
   * The profile as a pipe packet: lid_temp_c plus a flat steps[] (one entry per step, with its stage number, cycles and
   * the per-cycle change), and the units it is in. The robot protocol compiler rebuilds the profile from exactly this.
   */
  function toPipe(raw) {
    const v = validate(raw);
    if (v.errors.length) return null;
    const p = v.profile, steps = [];
    p.stages.forEach((s, si) => s.steps.forEach((x) => steps.push({ stage: si + 1, stage_name: s.name, temp_c: x.temp, duration_s: x.sec, cycles: s.cycles,
      delta_c: x.delta || 0, ramp_c_s: x.ramp, role: x.role || "" })));
    return { kind: "thermal-profile", name: p.name || "", lid_temp_c: p.lid, block_volume_ul: p.volume, final_hold_c: p.holdTemp, total_s: Math.round(timeline(p).totalSec), steps,
      units: { lid_temp_c: { dim: "temp", unit: "\u00b0C" }, final_hold_c: { dim: "temp", unit: "\u00b0C" }, block_volume_ul: { dim: "volume", unit: "\u00b5L" }, total_s: { dim: "time", unit: "s" } } };
  }

  /** A profile (the shape the builder edits) from a thermal-profile packet, or null when it is not one or does not validate. */
  function fromPipe(payload) {
    if (!payload || payload.kind !== "thermal-profile" || !Array.isArray(payload.steps) || !payload.steps.length) return null;
    const stages = [];
    payload.steps.forEach((x) => {
      const n = Math.max(1, Math.floor(num(x.stage)) || 1);
      let s = stages.find((q) => q.n === n);
      if (!s) { s = { n, name: x.stage_name || "", cycles: x.cycles, steps: [] }; stages.push(s); }
      s.steps.push({ temp: x.temp_c, sec: x.duration_s, ramp: x.ramp_c_s === undefined ? null : x.ramp_c_s, delta: x.delta_c || 0, role: x.role || "" });
    });
    stages.sort((a, b) => a.n - b.n);
    const raw = { name: payload.name || "", lid: payload.lid_temp_c, volume: payload.block_volume_ul, holdTemp: payload.final_hold_c === undefined ? null : payload.final_hold_c,
      rates: Object.assign({}, DEFAULT_RATES), stages: stages.map((s) => ({ name: s.name, cycles: s.cycles, steps: s.steps })) };
    return validate(raw).errors.length ? null : normalize(raw);
  }

  /** The profile as the JSON the bridge and other tools can read. */
  function toJson(raw, meta) {
    const p = normalize(raw), tl = timeline(p);
    return JSON.stringify({ schema: PROTOCOL_SCHEMA, version: (meta && meta.version) || "", name: p.name, lid_c: p.lid, block_volume_ul: p.volume, final_hold_c: p.holdTemp,
      stages: p.stages, total_seconds: Math.round(tl.totalSec), hold_seconds: tl.holdSec }, null, 2);
  }

  /** The one-line Bench Log entry. */
  function logLine(raw) {
    const p = normalize(raw), tl = timeline(p);
    const st = p.stages.map((s) => (s.cycles > 1 ? s.cycles + "\u00d7(" : "") + s.steps.map((x) => fmt(x.temp) + " \u00b0C " + fmt(x.sec) + " s").join(", ") + (s.cycles > 1 ? ")" : "")).join("; ");
    return "Thermal profile \"" + (p.name || "custom") + "\": lid " + fmt(p.lid) + " \u00b0C, " + fmt(p.volume) + " \u00b5L; " + st + (p.holdTemp !== null ? "; hold " + fmt(p.holdTemp) + " \u00b0C" : "") + "; run time " + hms(tl.totalSec);
  }

  XK.thermo = { LIMITS, DEFAULT_RATES, POLYMERASES, PRESETS, PROTOCOL_SCHEMA, API_LEVEL, hms, parseDuration, preset, normalize, validate, unroll, timeline, fromPrimers, applyPcr, otRunLines, plrRunLines, toOpentrons, toPyLabRobot, toPipe, fromPipe, toJson, logLine };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.thermo;
})(typeof globalThis !== "undefined" ? globalThis : this);
