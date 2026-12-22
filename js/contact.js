/*
 * Contact page form (contact.html). Posts JSON to Web3Forms, which emails the maintainer; there is no
 * Xook server. The access key is a public form key by design: it can only deliver mail to its owner.
 * The page works without this script only as a mailto fallback written in the page itself.
 */
(function () {
  "use strict";
  var ENDPOINT = "https://api.web3forms.com/submit";
  var ACCESS_KEY = "a23e0f2a-b75a-4c1d-97d8-fecf8859842a";
  var form = document.getElementById("contact-form");
  if (!form) return;
  var status = document.getElementById("cf-status");
  var send = document.getElementById("cf-send");

  function say(text, bad) {
    status.textContent = text;
    status.style.color = bad ? "#b3261e" : "";
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var f = form.elements;
    if (f.botcheck && f.botcheck.checked) { say("Thank you."); return; }
    var message = String(f.message.value || "").trim();
    if (!message) { say("Please write a short message first.", true); f.message.focus(); return; }
    var email = String(f.email.value || "").trim();
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { say("That email address does not look right. You can leave it empty.", true); f.email.focus(); return; }
    var payload = {
      access_key: ACCESS_KEY, subject: "Xook contact: " + f.type.value, from_name: "Xook Contact Page",
      botcheck: false, name: String(f.name.value || "").trim().slice(0, 80) || "Anonymous", type: f.type.value,
      message: message.slice(0, 4000), page: location.href
    };
    if (email) payload.email = email;
    send.disabled = true;
    say("Sending\u2026");
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, 10000) : null;
    fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload), signal: ctl ? ctl.signal : undefined })
      .then(function (res) { return res.json().catch(function () { return null; }).then(function (data) { return res.ok && (!data || data.success !== false); }); })
      .then(function (ok) {
        if (ok) { say("Thank you. Your message was sent."); form.reset(); }
        else say("The message could not be sent. Please write to xh.huang@live.cn instead.", true);
      })
      .catch(function () { say("Could not reach the form service. Please write to xh.huang@live.cn instead.", true); })
      .then(function () { if (timer) clearTimeout(timer); send.disabled = false; });
  });
})();
