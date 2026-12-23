/* Xook site configuration: the one place to edit the community support link.
 *
 * XOOK_SUPPORT_URL is where every "Support Open Tools" link and the optional callout in the FCS
 * analyzer point. It is a placeholder until the site owner creates a real page: change the URL
 * below and run `npm run build`; the static pages are generated from this same value, so nothing
 * else needs editing. XOOK_SUPPORT_LABEL is the wording used for the callout and the footer link
 * title. Nothing here is sent anywhere; the link is a plain anchor the visitor may follow. */
(function (root) {
  "use strict";
  var XOOK_SUPPORT_URL = "https://ko-fi.com/xook";
  var XOOK_SUPPORT_LABEL = "Support Xook Development";
  // One shared 14x14 heart outline (stroke-only, inherits currentColor); build-pages.mjs reads this
  // same string into the static page template, so the app shell and static pages always match.
  var XOOK_SUPPORT_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 20.5S3.5 15 3.5 8.8A4.8 4.8 0 0 1 12 5.8a4.8 4.8 0 0 1 8.5 3c0 6.2-8.5 11.7-8.5 11.7Z"/></svg>';
  root.XOOK_SUPPORT_ICON = XOOK_SUPPORT_ICON;
  root.XOOK_SUPPORT_URL = XOOK_SUPPORT_URL;
  root.XOOK_SUPPORT_LABEL = XOOK_SUPPORT_LABEL;
  root.XK = root.XK || {};
  root.XK.site = { supportUrl: XOOK_SUPPORT_URL, supportLabel: XOOK_SUPPORT_LABEL, supportIcon: XOOK_SUPPORT_ICON };
})(typeof window !== "undefined" ? window : globalThis);
