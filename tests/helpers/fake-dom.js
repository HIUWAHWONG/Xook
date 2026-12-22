/* A very small DOM for the figure tests: elements with attributes, children and text, a
   selector-free querySelectorAll("*"), cloneNode, and an XMLSerializer. Enough for plot.js,
   figui.js and the print engine to run under Node. */
class El {
  constructor(tag) { this.tagName = tag; this.localName = tag; this._a = new Map(); this.children = []; this.parentNode = null; this._text = ""; }
  get attributes() { return Array.from(this._a, ([name, value]) => ({ name, value })); }
  setAttribute(k, v) { this._a.set(k, String(v)); }
  getAttribute(k) { return this._a.has(k) ? this._a.get(k) : null; }
  removeAttribute(k) { this._a.delete(k); }
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  get firstChild() { return this.children[0] || null; }
  get textContent() { return this.children.length ? this.children.map((c) => c.textContent).join("") : this._text; }
  set textContent(v) { this.children = []; this._text = String(v); }
  querySelectorAll(sel) {
    const out = [];
    const walk = (n) => { for (const c of n.children) { out.push(c); walk(c); } };
    walk(this);
    if (sel === "*") return out;
    const m = /^(\w+)(?:\[([\w-]+)\])?$/.exec(sel);
    return out.filter((e) => e.tagName === m[1] && (!m[2] || e.getAttribute(m[2]) !== null));
  }
  cloneNode() {
    const c = new El(this.tagName);
    for (const [k, v] of this._a) c._a.set(k, v);
    c._text = this._text;
    for (const ch of this.children) c.appendChild(ch.cloneNode());
    return c;
  }
}
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function serialize(e) {
  const attrs = e.attributes.map((a) => ` ${a.name}="${esc(a.value).replace(/"/g, "&quot;")}"`).join("");
  const inner = e.children.length ? e.children.map(serialize).join("") : esc(e._text);
  return inner ? `<${e.tagName}${attrs}>${inner}</${e.tagName}>` : `<${e.tagName}${attrs}/>`;
}
function install() {
  globalThis.document = { createElementNS: (ns, tag) => new El(tag) };
  globalThis.XMLSerializer = class { serializeToString(e) { return serialize(e); } };
  return El;
}
module.exports = { El, install, serialize };
