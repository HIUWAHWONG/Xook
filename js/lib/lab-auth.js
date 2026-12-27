/*
 * Xook - Lab Pass: optional, offline-capable signing for labs that want one shared figure standard.
 *
 * Nothing here gates a tool. Every calculator and plot works with no pass, no key and no account; a pass
 * only tells the figure exporter which house style to apply (see js/lib/figure-standard.js).
 *
 * Authority:  a lab owner generates an ECDSA P-256 key pair in the browser (Web Crypto). The private key
 *             never leaves the machine except as a passphrase-protected ".xookkey" file: PBKDF2-SHA-256
 *             derives an AES-256-GCM key that encrypts the private JWK.
 * Member Pass: "XOOK-PASS-<payload>.<signature>", both Base64url. The payload is compact JSON
 *             {v, o: organisation, r: MEMBER | LAB_ADMIN, e: expiry (ms), i: pass id, t: issued (ms),
 *              k: public key (65-byte uncompressed point, Base64url), s: figure standard}.
 *             The signature is ECDSA/SHA-256 over the payload's exact UTF-8 bytes (64-byte P1363 form).
 * Trust:      trust on first use. A pass whose key fingerprint is not pinned yet is shown to the person,
 *             who must confirm it once. A different key presenting the same organisation name is refused
 *             until the person replaces the pin on purpose. Pins live in localStorage ("xook_labauth_v1").
 * Revocation: an optional static file labs/revoked.json ({"v":1,"passes":[ids],"keys":[fingerprints]}) is
 *             fetched with no-store; if it cannot be reached the pass stays valid (fail-open, offline use).
 * Honest limit: a signature proves that the holder of the pinned key issued the pass and that nobody edited
 *             it. It does not prove who the key belongs to; the fingerprint must be compared out of band.
 *
 * No DOM access, so the page builder and the unit tests can load it in a bare sandbox.
 */
(function (root) {
  "use strict";
  const XK = (root.XK = root.XK || {});

  const STORE_KEY = "xook_labauth_v1";
  const PASS_PREFIX = "XOOK-PASS-";
  const MAX_PASS_CHARS = 4096;
  const MAX_PINS = 8;
  const PBKDF2_ITER = 310000;
  const MIN_PASSPHRASE = 10;
  const ROLES = ["MEMBER", "LAB_ADMIN"];
  const FONT_KEYS = ["sans", "arial", "helvetica", "system"];
  const DPI_CHOICES = [300, 600, 1000];
  const OKABE = ["#0072B2", "#E69F00", "#009E73", "#D55E00", "#56B4E9", "#CC79A7", "#F0E442", "#000000"];

  const subtle = () => (root.crypto && root.crypto.subtle) || null;
  const rand = (n) => root.crypto.getRandomValues(new Uint8Array(n));

  // ---------- encoding ----------
  const enc = (s) => new TextEncoder().encode(s);
  const dec = (b) => new TextDecoder().decode(b);
  function b64u(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function unb64u(str) {
    if (!/^[A-Za-z0-9_-]*$/.test(str)) throw new Error("bad encoding");
    const p = String(str).replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(p + "=".repeat((4 - (p.length % 4)) % 4));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  const hex = (bytes) => Array.from(bytes, (x) => x.toString(16).padStart(2, "0")).join("");

  // ---------- keys ----------
  const rawPublic = (jwk) => { const r = new Uint8Array(65); r[0] = 4; r.set(unb64u(jwk.x), 1); r.set(unb64u(jwk.y), 33); return r; };
  function jwkFromRaw(raw) {
    if (raw.length !== 65 || raw[0] !== 4) throw new Error("bad public key");
    return { kty: "EC", crv: "P-256", x: b64u(raw.slice(1, 33)), y: b64u(raw.slice(33)), ext: true };
  }
  /** SHA-256 of the raw public key, as 64 lowercase hex characters. */
  async function fingerprint(pubRawB64) { return hex(new Uint8Array(await subtle().digest("SHA-256", unb64u(pubRawB64)))); }
  /** "ab12 cd34 ..." in groups of four, for reading aloud or comparing on a poster. */
  const fingerprintLabel = (fp, groups) => String(fp).slice(0, (groups || 8) * 4).replace(/(.{4})(?=.)/g, "$1 ");

  async function generateKeyPair() {
    const kp = await subtle().generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    return { privateJwk: await subtle().exportKey("jwk", kp.privateKey), publicJwk: await subtle().exportKey("jwk", kp.publicKey) };
  }

  async function passKey(passphrase, salt, iter, usage) {
    const base = await subtle().importKey("raw", enc(passphrase), "PBKDF2", false, ["deriveKey"]);
    return subtle().deriveKey({ name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, usage);
  }

  /** Passphrase-protected private key file text (.xookkey). The plain private key is never written. */
  async function exportKeyFile(privateJwk, publicJwk, passphrase, orgName, iterations) {
    if (String(passphrase || "").length < MIN_PASSPHRASE) throw new Error("Use a passphrase of at least " + MIN_PASSPHRASE + " characters.");
    const iter = iterations || PBKDF2_ITER, salt = rand(16), iv = rand(12);
    const key = await passKey(passphrase, salt, iter, ["encrypt"]);
    const ct = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv }, key, enc(JSON.stringify(privateJwk))));
    return JSON.stringify({ app: "xook", type: "xookkey", v: 1, org: cleanOrg(orgName), pub: b64u(rawPublic(publicJwk)),
      kdf: { alg: "PBKDF2-SHA256", iter, salt: b64u(salt) }, cipher: { alg: "AES-256-GCM", iv: b64u(iv) }, ct: b64u(ct) }, null, 1);
  }
  /** Decrypts a .xookkey file. Throws one plain message for a wrong passphrase or a damaged file. */
  async function importKeyFile(text, passphrase) {
    const bad = new Error("Wrong passphrase, or this is not a Xook key file.");
    let f;
    try { f = JSON.parse(String(text)); } catch (e) { throw bad; }
    if (!f || f.app !== "xook" || f.type !== "xookkey" || f.v !== 1 || !f.kdf || !f.cipher || !f.ct || !f.pub) throw bad;
    const iter = Number(f.kdf.iter);
    if (!(iter >= 1000 && iter <= 5000000)) throw bad;
    try {
      const key = await passKey(String(passphrase || ""), unb64u(f.kdf.salt), iter, ["decrypt"]);
      const plain = await subtle().decrypt({ name: "AES-GCM", iv: unb64u(f.cipher.iv) }, key, unb64u(f.ct));
      const privateJwk = JSON.parse(dec(new Uint8Array(plain)));
      const publicJwk = jwkFromRaw(unb64u(f.pub));
      if (privateJwk.x !== publicJwk.x || privateJwk.y !== publicJwk.y) throw bad;
      return { privateJwk, publicJwk, org: cleanOrg(f.org) };
    } catch (e) { throw bad; }
  }

  // ---------- figure standard (compact, sanitised on every read) ----------
  const hexColour = (c) => (/^#[0-9a-fA-F]{6}$/.test(String(c)) ? String(c).toUpperCase() : null);
  const clampNum = (v, lo, hi, dflt) => { const n = Number(v); return isFinite(n) && n >= lo && n <= hi ? +n.toFixed(2) : dflt; };
  /** Anything outside the allow-lists falls back to the defaults, so a signed pass cannot inject markup or odd fonts. */
  function cleanStandard(s) {
    s = s && typeof s === "object" ? s : {};
    let p = "okabe";
    if (Array.isArray(s.p)) {
      const colours = s.p.map(hexColour).filter(Boolean).slice(0, 8);
      if (colours.length >= 2) p = colours;
    }
    return { f: FONT_KEYS.includes(s.f) ? s.f : "sans", tk: clampNum(s.tk, 6, 24, 11), lb: clampNum(s.lb, 6, 28, 12),
      ax: clampNum(s.ax, 0.5, 3, 1.25), p, d: DPI_CHOICES.includes(Number(s.d)) ? Number(s.d) : 300 };
  }
  function compactStandard(s) {
    const d = cleanStandard({}), out = {};
    for (const k of Object.keys(s)) if (JSON.stringify(s[k]) !== JSON.stringify(d[k])) out[k] = s[k];
    return out;
  }
  function cleanOrg(v) { return String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f<>"`]/g, "").replace(/\s+/g, " ").trim().slice(0, 60); }

  // ---------- passes ----------
  /** Signs and returns "XOOK-PASS-<payload>.<signature>". */
  async function signPass(o) {
    const org = cleanOrg(o.orgName);
    if (!org) throw new Error("Enter the organisation name to show on the pass.");
    if (!ROLES.includes(o.role)) throw new Error("Choose a role.");
    const now = o.now || Date.now();
    if (!(o.expiresAt > now)) throw new Error("The expiry date must be in the future.");
    // Times are stored in seconds and only non-default standard fields are written, to keep the invite QR code small.
    const payload = { v: 1, o: org, r: o.role, e: Math.floor(o.expiresAt / 1000), i: o.id || b64u(rand(6)), t: Math.floor(now / 1000),
      k: b64u(rawPublic(o.publicJwk)), s: compactStandard(cleanStandard(o.standard)) };
    const body = enc(JSON.stringify(payload));
    const priv = await subtle().importKey("jwk", o.privateJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    const sig = new Uint8Array(await subtle().sign({ name: "ECDSA", hash: "SHA-256" }, priv, body));
    return PASS_PREFIX + b64u(body) + "." + b64u(sig);
  }

  /** Accepts a bare pass, or any text or link that contains one. */
  function extractPass(text) {
    const m = /XOOK-PASS-[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.exec(String(text || ""));
    return m ? m[0] : "";
  }

  /** Checks the signature and the shape only; trust, expiry and revocation are judged by assess(). */
  async function verifyPass(text, now) {
    const fail = (error) => ({ ok: false, error });
    const pass = extractPass(text);
    if (!pass || pass.length > MAX_PASS_CHARS) return fail("This is not a Xook Member Pass.");
    const m = /^XOOK-PASS-([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(pass);
    if (!m) return fail("This is not a Xook Member Pass.");
    let bodyBytes, sig, p;
    try { bodyBytes = unb64u(m[1]); sig = unb64u(m[2]); p = JSON.parse(dec(bodyBytes)); } catch (e) { return fail("This pass is damaged."); }
    if (!p || p.v !== 1 || typeof p.k !== "string" || typeof p.o !== "string" || !ROLES.includes(p.r) || !isFinite(p.e) || typeof p.i !== "string") return fail("This pass is damaged.");
    let valid = false;
    try {
      const pub = await subtle().importKey("raw", unb64u(p.k), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
      valid = await subtle().verify({ name: "ECDSA", hash: "SHA-256" }, pub, sig, bodyBytes);
    } catch (e) { valid = false; }
    if (!valid) return fail("The signature does not match: this pass was edited or is not genuine.");
    const org = cleanOrg(p.o);
    if (!org) return fail("This pass has no organisation name.");
    const expiresAt = p.e * 1000;
    return { ok: true, pass, org, role: p.r, expiresAt, issuedAt: (Number(p.t) || 0) * 1000, id: String(p.i).slice(0, 40),
      standard: cleanStandard(p.s), fingerprint: await fingerprint(p.k), expired: expiresAt <= (now || Date.now()) };
  }

  // ---------- trust, pins and revocation ----------
  let memory = null;
  function store() { try { return root.localStorage || null; } catch (e) { return null; } }
  function readState() {
    let raw = null;
    try { const s = store(); raw = s ? JSON.parse(s.getItem(STORE_KEY) || "null") : memory; } catch (e) { raw = null; }
    const out = { v: 1, pins: [], pass: "" };
    if (raw && typeof raw === "object") {
      if (Array.isArray(raw.pins)) out.pins = raw.pins.filter((x) => x && /^[0-9a-f]{64}$/.test(x.fp)).map((x) => ({ fp: x.fp, org: cleanOrg(x.org), at: Number(x.at) || 0 })).slice(0, MAX_PINS);
      if (typeof raw.pass === "string" && raw.pass.length <= MAX_PASS_CHARS) out.pass = raw.pass;
    }
    return out;
  }
  function writeState(st) {
    try { const s = store(); if (s) s.setItem(STORE_KEY, JSON.stringify(st)); else memory = st; return true; } catch (e) { memory = st; return false; }
  }

  /**
   * Judges a verified pass: "invalid" | "revoked" | "expired" | "trusted" | "key-changed" | "needs-trust".
   * `revoked` is the parsed labs/revoked.json or null.
   */
  function assess(v, revoked) {
    if (!v || !v.ok) return "invalid";
    if (revoked && ((Array.isArray(revoked.passes) && revoked.passes.includes(v.id)) || (Array.isArray(revoked.keys) && revoked.keys.includes(v.fingerprint)))) return "revoked";
    if (v.expired) return "expired";
    const pins = readState().pins;
    if (pins.some((p) => p.fp === v.fingerprint)) return "trusted";
    if (pins.some((p) => p.org.toLowerCase() === v.org.toLowerCase())) return "key-changed";
    return "needs-trust";
  }
  /** Pins a key. A key already pinned for the same organisation is replaced only when `replace` is true. */
  function trust(v, replace) {
    const st = readState();
    const same = st.pins.filter((p) => p.org.toLowerCase() === v.org.toLowerCase() && p.fp !== v.fingerprint);
    if (same.length && !replace) return false;
    st.pins = st.pins.filter((p) => !same.includes(p) && p.fp !== v.fingerprint);
    st.pins.unshift({ fp: v.fingerprint, org: v.org, at: Date.now() });
    st.pins = st.pins.slice(0, MAX_PINS);
    writeState(st);
    return true;
  }
  const pins = () => readState().pins;
  function forget(fp) { const st = readState(); st.pins = st.pins.filter((p) => p.fp !== fp); if (current && current.fingerprint === fp) { st.pass = ""; current = null; } writeState(st); notify(); }

  async function fetchRevoked() {
    const f = root.fetch;
    if (typeof f !== "function") return null;
    try {
      const ctl = typeof AbortController === "function" ? new AbortController() : null;
      const timer = ctl ? setTimeout(() => ctl.abort(), 3000) : null;
      const res = await f((XK.root || "") + "labs/revoked.json", { cache: "no-store", signal: ctl ? ctl.signal : undefined });
      if (timer) clearTimeout(timer);
      if (!res || !res.ok) return null;
      const j = await res.json();
      return j && j.v === 1 ? j : null;
    } catch (e) { return null; }
  }

  // ---------- the active pass ----------
  let current = null;           // {pass, org, role, expiresAt, id, fingerprint, standard} while a trusted pass is active
  const listeners = [];
  const notify = () => listeners.slice().forEach((fn) => { try { fn(current); } catch (e) { /* a broken listener must not stop the others */ } });
  const onChange = (fn) => { listeners.push(fn); };
  /** The active, trusted, unexpired, unrevoked pass, or null. Synchronous: call init() once at start-up. */
  const active = () => current;

  const hasStored = () => !!readState().pass;
  /**
   * Re-checks the stored pass. The signature, expiry and pin are checked locally first and published at once
   * (the promise resolves then), so the page can draw with the lab standard without waiting for the network.
   * The revocation list is fetched afterwards; a revoked pass is dropped and listeners are told.
   */
  async function init() {
    const st = readState();
    current = null;
    if (!st.pass) { notify(); return null; }
    const v = await verifyPass(st.pass);
    const local = assess(v, null);
    if (local === "trusted") current = v;
    else if (local === "expired" || local === "invalid") { st.pass = ""; writeState(st); }
    notify();
    if (current) fetchRevoked().then((rev) => {
      if (current === v && assess(v, rev) === "revoked") { const s2 = readState(); s2.pass = ""; writeState(s2); current = null; notify(); }
    });
    return current;
  }
  /** Makes a verified, trusted pass the active one. Returns false when it is not trusted yet. */
  async function activate(v) {
    if (assess(v, await fetchRevoked()) !== "trusted") return false;
    const st = readState(); st.pass = v.pass; writeState(st);
    current = v; notify();
    return true;
  }
  function deactivate() { const st = readState(); st.pass = ""; writeState(st); current = null; notify(); }

  // ---------- sharing ----------
  function siteBase(loc) {
    const l = loc || root.location || {};
    return String(l.origin && l.origin !== "null" ? l.origin + (l.pathname || "/") : "https://xook.uk/");
  }
  const inviteLink = (pass, loc) => siteBase(loc) + "#pass=" + pass;
  function passFromHash(hash) {
    const m = /^#pass=(XOOK-PASS-[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(String(hash || ""));
    return m ? m[1] : "";
  }
  const isEmail = (s) => /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(String(s || "").trim());
  function mailtoInvite(email, v, link) {
    const exp = new Date(v.expiresAt).toISOString().slice(0, 10);
    const body = ["You are invited to use the " + v.org + " figure standard in Xook.", "",
      "Open this link to review and apply the pass (all Xook tools stay free with or without it):", link, "",
      "Role: " + v.role + " | Valid until: " + exp,
      "Key fingerprint (compare with your PI before you trust it): " + fingerprintLabel(v.fingerprint, 8), "",
      "Or paste this pass into Lab Key & Backup > Lab Pass:", v.pass].join("\r\n");
    return "mailto:" + encodeURIComponent(String(email).trim()).replace(/%40/g, "@") + "?subject=" + encodeURIComponent(v.org + " Xook lab pass") + "&body=" + encodeURIComponent(body);
  }

  XK.labAuth = { STORE_KEY, PASS_PREFIX, ROLES, FONT_KEYS, DPI_CHOICES, OKABE, MIN_PASSPHRASE, PBKDF2_ITER,
    generateKeyPair, exportKeyFile, importKeyFile, signPass, verifyPass, extractPass, assess, trust, pins, forget,
    fingerprint, fingerprintLabel, publicRaw: (jwk) => b64u(rawPublic(jwk)), cleanStandard, cleanOrg, init, hasStored, activate, deactivate, active, onChange,
    inviteLink, passFromHash, mailtoInvite, isEmail, fetchRevoked };
})(typeof globalThis !== "undefined" ? globalThis : this);
