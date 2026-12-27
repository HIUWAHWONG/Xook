/**
 * Xook anonymous workflow counter: Cloudflare Worker + KV (binding XOOK_METRICS).
 *
 * POST /api/metrics          body {"e": "<allowlisted event>", "t": "<tool slug, optional>"} -> 204
 * GET  /api/metrics/summary  Authorization: Bearer <ADMIN_STATS_TOKEN> -> JSON totals
 *
 * Privacy: the handler never reads CF-Connecting-IP, the User-Agent, cookies or any other header
 * except Content-Length, Authorization (summary only) and Origin (same-origin check). It stores
 * integers under counter keys only. KV increments are read-modify-write and eventually consistent,
 * so simultaneous events can be undercounted slightly; these are diligence-grade aggregates.
 */
const EVENTS = ["bom_exported", "fcs_parsed_local", "bench_card_printed", "eln_copied", "tube_handoff", "sync_key_created", "team_preset_shared", "embed_loaded"];
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MAX_BODY = 256;
const ALLOWED_ORIGINS = ["https://xook.uk", "https://www.xook.uk"];

function cors(origin) {
  const ok = origin && (ALLOWED_ORIGINS.includes(origin) || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
  return ok ? { "access-control-allow-origin": origin, vary: "Origin" } : { vary: "Origin" };
}
async function bump(kv, key) {
  const n = parseInt((await kv.get(key)) || "0", 10);
  await kv.put(key, String((Number.isFinite(n) ? n : 0) + 1));
}
function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function summary(kv) {
  const out = { total: {}, tool: {}, month: {} };
  let cursor;
  do {
    const page = await kv.list({ cursor });
    for (const k of page.keys) {
      const v = parseInt((await kv.get(k.name)) || "0", 10) || 0;
      const p = k.name.split(":");
      if (p[0] === "total") out.total[p[1]] = v;
      else if (p[0] === "tool") (out.tool[p[1]] = out.tool[p[1]] || {})[p[2]] = v;
      else if (p[0] === "month") (out.month[p[1]] = out.month[p[1]] || {})[p[2]] = v;
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return out;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("origin");
    const h = cors(origin);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...h, "access-control-allow-methods": "POST, GET", "access-control-allow-headers": "content-type, authorization", "access-control-max-age": "86400" } });

    if (url.pathname === "/api/metrics" && request.method === "POST") {
      if (!env.XOOK_METRICS) return new Response(null, { status: 204, headers: h });
      if (origin && !h["access-control-allow-origin"]) return new Response(null, { status: 403 });
      if (Number(request.headers.get("content-length") || 0) > MAX_BODY) return new Response(null, { status: 413 });
      const text = await request.text();
      if (text.length > MAX_BODY) return new Response(null, { status: 413 });
      let b;
      try { b = JSON.parse(text); } catch (e) { return new Response(null, { status: 400 }); }
      if (!b || typeof b !== "object" || !EVENTS.includes(b.e)) return new Response(null, { status: 400 });
      const tool = typeof b.t === "string" && SLUG.test(b.t) ? b.t : "";
      const month = new Date().toISOString().slice(0, 7);
      const kv = env.XOOK_METRICS;
      const ops = [bump(kv, "total:" + b.e), bump(kv, "month:" + month + ":" + b.e)];
      if (tool) ops.push(bump(kv, "tool:" + b.e + ":" + tool));
      await Promise.all(ops);
      return new Response(null, { status: 204, headers: h });
    }

    if (url.pathname === "/api/metrics/summary" && request.method === "GET") {
      const auth = request.headers.get("authorization") || "";
      if (!env.ADMIN_STATS_TOKEN || !env.XOOK_METRICS || !safeEqual(auth, "Bearer " + env.ADMIN_STATS_TOKEN)) return new Response("Unauthorized", { status: 401, headers: { "www-authenticate": "Bearer" } });
      return new Response(JSON.stringify(await summary(env.XOOK_METRICS), null, 2), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
    }
    return new Response(null, { status: 404 });
  },
};
