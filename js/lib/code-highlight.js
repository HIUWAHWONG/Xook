/*
 * Xook - zero-dependency Python syntax highlighting for protocol script previews.
 *
 * XK.codeHighlight.tokenize(text) splits the raw script into plain/comment/string/keyword/number tokens.
 * XK.codeHighlight.toHtml(text) returns the same tokens as HTML with &, < and > escaped first.
 * XK.codeView(text, opts) builds a <div class="code-view"> holding a "Copy code" button and a <pre><code>
 * block. The raw text is kept on the element (el.raw / el.getText()), so Copy and file downloads always
 * export the exact, unformatted script; the colours are presentation only.
 */
(function (root) {
  "use strict";
  const XK = root.XK = root.XK || {};
  const KEYWORDS = ["def", "from", "import", "return", "for", "in", "if", "else", "elif", "True", "False", "None", "as", "with", "while", "class", "not", "and", "or", "is", "pass", "try", "except", "lambda"];
  // One scan, first match wins: comment, then string (triple-quoted first), then keyword, then number.
  const RE = new RegExp(
    "(#[^\\n]*)|(\"\"\"[\\s\\S]*?\"\"\"|'''[\\s\\S]*?'''|\"(?:[^\"\\\\\\n]|\\\\.)*\"|'(?:[^'\\\\\\n]|\\\\.)*')|\\b(" + KEYWORDS.join("|") + ")\\b|(\\b\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?\\b)", "g");
  const CLASSES = { comment: "hl-c", string: "hl-s", keyword: "hl-k", number: "hl-n" };

  function tokenize(text) {
    const src = String(text === null || text === undefined ? "" : text), out = [];
    let last = 0, m;
    RE.lastIndex = 0;
    while ((m = RE.exec(src))) {
      if (m.index > last) out.push({ type: "plain", text: src.slice(last, m.index) });
      out.push({ type: m[1] !== undefined ? "comment" : m[2] !== undefined ? "string" : m[3] !== undefined ? "keyword" : "number", text: m[0] });
      last = m.index + m[0].length;
      if (m[0].length === 0) RE.lastIndex++;
    }
    if (last < src.length) out.push({ type: "plain", text: src.slice(last) });
    return out;
  }

  const escapeHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  function toHtml(text) {
    return tokenize(text).map((t) => (t.type === "plain" ? escapeHtml(t.text) : '<span class="' + CLASSES[t.type] + '">' + escapeHtml(t.text) + "</span>")).join("");
  }

  function codeView(text, opts) {
    const o = opts || {};
    const code = document.createElement("code");
    const pre = document.createElement("pre");
    pre.className = "code-pre"; pre.tabIndex = 0;
    pre.appendChild(code);
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "code-copy"; btn.textContent = "Copy code";
    btn.setAttribute("aria-label", "Copy code to the clipboard");
    const wrap = document.createElement("div");
    wrap.className = "code-view" + (o.class ? " " + o.class : "");
    if (!o.noCopy) wrap.appendChild(btn);
    wrap.appendChild(pre);
    wrap.raw = "";
    wrap.getText = () => wrap.raw;
    wrap.setText = (t) => {
      wrap.raw = String(t === null || t === undefined ? "" : t);
      code.textContent = "";
      for (const tk of tokenize(wrap.raw)) {
        if (tk.type === "plain") code.appendChild(document.createTextNode(tk.text));
        else { const s = document.createElement("span"); s.className = CLASSES[tk.type]; s.textContent = tk.text; code.appendChild(s); }
      }
      btn.disabled = !wrap.raw;
    };
    wrap.setText(text);
    btn.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(wrap.raw); if (XK.toast) XK.toast("Code copied"); }
      catch (e) { if (XK.toast) XK.toast("Copy blocked by the browser: select the code and copy it by hand"); }
    });
    return wrap;
  }

  XK.codeHighlight = { tokenize, toHtml, escapeHtml, KEYWORDS };
  XK.codeView = codeView;
})(typeof globalThis !== "undefined" ? globalThis : this);
