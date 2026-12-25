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

  // Perpetual holiday logo definitions: one entry per holiday (id, tooltip, accentColor, variants). When a holiday is
  // active, one variant replaces the Xook "X" mark in the sidebar (same box, no layout shift). Only the mark takes
  // accentColor; var(--holiday-hole) is the tile colour for cut-outs and follows the light/dark theme. Which holiday
  // is active is computed for any year by getActiveHoliday() below, so nothing needs updating each year.
  var HOLIDAY_THEMES = [
    { id: "new-year", tooltip: "Happy New Year from Xook", accentColor: "#D97706",
      // Each entry is a full-mark replacement (24x24 viewBox, X silhouette); push more SVG strings to add designs.
      variants: [
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>'
      ] },
    { id: "lunar-new-year", tooltip: "Happy Lunar New Year", accentColor: "#DC2626",
      // Each entry is a full-mark replacement (24x24 viewBox, X silhouette); push more SVG strings to add designs.
      variants: [
      // Chinese knot X
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width=" stroke-linejoin="round"" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/><rect x="9.5" y="9.5" width="5" height="5" transform="rotate(45 12 12)" fill="var(--holiday-hole, #fff)"/></svg>'
      ] },
    { id: "women-in-science", tooltip: "International Day of Women and Girls in Science", accentColor: "#8B5CF6",
      // Each entry is a full-mark replacement (24x24 viewBox, X silhouette); push more SVG strings to add designs.
      variants: [
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(45 12 12)"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(-45 12 12)"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/></svg>'
      ] },
    { id: "valentines-day", tooltip: "Happy Valentine's Day", accentColor: "#E11D48",
      // Each entry is a full-mark replacement (24x24 viewBox, X silhouette); push more SVG strings to add designs.
      variants: [
      // Ribbon X with center heart
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M5 5l4.5 4.5M19 5l-4.5 4.5M5 19l4.5-4.5M19 19l-4.5-4.5"/><path d="M12 15.2s-3.5-2.2-3.5-4.7a2.1 2.1 0 0 1 3.5-1.5 2.1 2.1 0 0 1 3.5 1.5c0 2.5-3.5 4.7-3.5 4.7z"/></svg>'
      ] },
    { id: "pi-day", tooltip: "Happy Pi Day (3.14)", accentColor: "#3B82F6",
      // Each entry is a full-mark replacement (24x24 viewBox, X silhouette); push more SVG strings to add designs.
      variants: [
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M5 6c4 0 9 7 14 13M19 6c-5 6-10 13-14 13"/><path d="M6 5h12"/></svg>'
      ] },
    { id: "st-patricks-day", tooltip: "Happy St. Patrick's Day", accentColor: "#16A34A",
      // Each entry is a full-mark replacement (24x24 viewBox, X silhouette); push more SVG strings to add designs.
      variants: [
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/><circle cx="12" cy="8.5" r="2"/><circle cx="8.5" cy="12" r="2"/><circle cx="15.5" cy="12" r="2"/></svg>'
      ] },
    { id: "easter", tooltip: "Happy Easter", accentColor: "#9333EA",
      // Each entry is a full-mark replacement (24x24 viewBox, X silhouette); push more SVG strings to add designs.
      variants: [
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M5 5l4 4M19 5l-4 4M5 19l4-4M19 19l-4-4"/><ellipse cx="12" cy="12" rx="3.5" ry="4.5"/></svg>'
      ] },
    { id: "earth-day", tooltip: "Earth Day", accentColor: "#16A34A",
      // Each entry is a full-mark replacement (24x24 viewBox, X silhouette); push more SVG strings to add designs.
      variants: [
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>'
      ] },
    { id: "dna-day", tooltip: "Celebrating DNA Day", accentColor: "#10B981",
      // Each entry is a full-mark replacement (24x24 viewBox, X silhouette); push more SVG strings to add designs.
      variants: [
      // Double-helix X
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M5 4c3 4 11 12 14 16M19 4c-3 4-11 12-14 16"/><path d="M7.5 7.5h9M7.5 16.5h9"/></svg>'
      ] },
    { id: "independence-day", tooltip: "Happy 4th of July", accentColor: "#2563EB",
      // Each entry is a full-mark replacement (24x24 viewBox, X silhouette); push more SVG strings to add designs.
      variants: [
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4l5 5M20 4l-5 5M4 20l5-5M20 20l-5-5"/><polygon points="12 8 13.2 10.6 16 11 14 13 14.5 15.8 12 14.4 9.5 15.8 10 13 8 11 10.8 10.6 12 8"/></svg>'
      ] },
    { id: "qixi-festival", tooltip: "Happy Qixi Festival", accentColor: "#DB2777",
      // Each entry is a full-mark replacement (24x24 viewBox, X silhouette); push more SVG strings to add designs.
      variants: [
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M4 17c4-7 12-7 16 0M4 7c4 7 12 7 16 0"/><circle cx="7" cy="12" r="1" fill="currentColor"/><circle cx="17" cy="12" r="1" fill="currentColor"/></svg>'
      ] },
    { id: "mid-autumn-festival", tooltip: "Happy Mid-Autumn Festival", accentColor: "#D97706",
      // Each entry is a full-mark replacement (24x24 viewBox, X silhouette); push more SVG strings to add designs.
      variants: [
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><circle cx="12" cy="12" r="7.5" stroke-dasharray="3 2"/><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>'
      ] },
    { id: "nobel-week", tooltip: "Nobel Prize Week", accentColor: "#D97706",
      // Each entry is a full-mark replacement (24x24 viewBox, X silhouette); push more SVG strings to add designs.
      variants: [
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/><circle cx="12" cy="12" r="4.5" fill="var(--holiday-hole, #fff)"/></svg>'
      ] },
    { id: "halloween", tooltip: "Happy Halloween", accentColor: "#EA580C",
      // Each entry is a full-mark replacement (24x24 viewBox, X silhouette); push more SVG strings to add designs.
      variants: [
      // Cobweb X
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M4 4l16 16M20 4L4 20"/><path d="M8.5 8.5Q12 10 15.5 8.5M15.5 8.5Q14 12 15.5 15.5M15.5 15.5Q12 14 8.5 15.5M8.5 15.5Q10 12 8.5 8.5"/></svg>'
      ] },
    { id: "thanksgiving", tooltip: "Happy Thanksgiving", accentColor: "#D97706",
      // Each entry is a full-mark replacement (24x24 viewBox, X silhouette); push more SVG strings to add designs.
      variants: [
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/><path d="M8 5v3H5M16 5v3h3M8 19v-3H5M16 19v-3h3"/></svg>'
      ] },
    { id: "winter-holidays", tooltip: "Season's Greetings from Xook", accentColor: "#38BDF8",
      // Each entry is a full-mark replacement (24x24 viewBox, X silhouette); push more SVG strings to add designs.
      variants: [
      // Snowflake X
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/><path d="M8 5v3H5M16 5v3h3M8 19v-3H5M16 19v-3h3"/><circle cx="12" cy="12" r="2"/></svg>'
      ] }
  ];

  // Fixed Gregorian dates as "MM-DD" ranges (inclusive), recurring every year.
  var FIXED_HOLIDAYS = [
    ["new-year", "01-01", "01-02"], ["women-in-science", "02-11", "02-11"], ["valentines-day", "02-14", "02-14"],
    ["pi-day", "03-14", "03-14"], ["st-patricks-day", "03-17", "03-17"], ["earth-day", "04-22", "04-22"],
    ["dna-day", "04-25", "04-25"], ["independence-day", "07-04", "07-04"], ["nobel-week", "10-04", "10-11"],
    ["halloween", "10-31", "10-31"], ["winter-holidays", "12-24", "12-26"]
  ];

  // Years in which the runtime's Chinese calendar data puts Lunar New Year on the wrong day (the new moon falls
  // within minutes of local midnight). Maps year -> official "MM-DD"; checked against published calendars.
  var LUNAR_NEW_YEAR_FIX = { 2027: "02-06" };

  // Chinese lunar month and day for a date via the native Intl API. Returns null when the runtime has no
  // Chinese calendar, or for a leap month (the month string then carries a suffix such as "2bis").
  function getLunarMonthDay(date) {
    try {
      var parts = new Intl.DateTimeFormat("en-u-ca-chinese", { month: "numeric", day: "numeric" }).formatToParts(date);
      var ms = "", ds = "";
      for (var i = 0; i < parts.length; i++) {
        if (parts[i].type === "month") ms = parts[i].value;
        if (parts[i].type === "day") ds = parts[i].value;
      }
      if (!/^\d{1,2}$/.test(ms) || !/^\d{1,2}$/.test(ds)) return null;
      return { month: parseInt(ms, 10), day: parseInt(ds, 10) };
    } catch (e) { return null; }
  }

  // Gregorian Easter Sunday (Meeus/Jones/Butcher algorithm).
  function getEasterSunday(year) {
    var a = year % 19, b = Math.floor(year / 100), c = year % 100;
    var d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    var h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
    var l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    var month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(year, month - 1, day);
  }

  // US Thanksgiving: the 4th Thursday of November.
  function getThanksgivingDate(year) {
    var first = 1 + ((4 - new Date(year, 10, 1).getDay() + 7) % 7);
    return new Date(year, 10, first + 21);
  }

  function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function pad2(n) { return ("0" + n).slice(-2); }

  // Lunar New Year's Eve through lunar day 3.
  function isLunarNewYearWindow(date) {
    var fix = LUNAR_NEW_YEAR_FIX[date.getFullYear()];
    if (fix) {
      var start = new Date(date.getFullYear(), parseInt(fix.slice(0, 2), 10) - 1, parseInt(fix.slice(3), 10));
      return !(date < addDays(start, -1) || date > addDays(start, 2));
    }
    var ly = getLunarMonthDay(date);
    if (ly && ly.month === 1 && ly.day >= 1 && ly.day <= 3) return true;
    var next = getLunarMonthDay(addDays(date, 1));
    return !!(next && next.month === 1 && next.day === 1);
  }

  function themeById(id) {
    for (var i = 0; i < HOLIDAY_THEMES.length; i++) if (HOLIDAY_THEMES[i].id === id) return HOLIDAY_THEMES[i];
    return null;
  }

  // Resolve the active holiday for any year. The ?holiday=<id> query override wins (for previews and tests);
  // otherwise lunar, floating and fixed rules are tried in that order. Returns null when nothing applies.
  function getActiveHoliday(date) {
    date = date || new Date();
    if (typeof window !== "undefined" && window.location) {
      var m = /[?&]holiday=([^&#]*)/.exec(window.location.search || "") || /[?&]holiday=([^&#]*)/.exec(window.location.hash || "");
      if (m) return themeById(decodeURIComponent(m[1]));
    }
    var y = date.getFullYear();
    if (isLunarNewYearWindow(date)) return themeById("lunar-new-year");
    var ly = getLunarMonthDay(date);
    if (ly && ly.month === 7 && ly.day === 7) return themeById("qixi-festival");
    if (ly && ly.month === 8 && ly.day === 15) return themeById("mid-autumn-festival");
    var easter = getEasterSunday(y);
    if (sameDay(date, easter) || sameDay(date, addDays(easter, 1))) return themeById("easter");
    if (sameDay(date, getThanksgivingDate(y))) return themeById("thanksgiving");
    var md = pad2(date.getMonth() + 1) + "-" + pad2(date.getDate());
    for (var i = 0; i < FIXED_HOLIDAYS.length; i++) {
      if (md >= FIXED_HOLIDAYS[i][1] && md <= FIXED_HOLIDAYS[i][2]) return themeById(FIXED_HOLIDAYS[i][0]);
    }
    return null;
  }

  // Pick one variant of a holiday: ?variant=<index> previews a specific design; otherwise a random one is chosen
  // once per session (sessionStorage) so it does not change while navigating. Falls back to the first variant.
  function getHolidayVariant(theme) {
    if (!theme || !theme.variants || !theme.variants.length) return "";
    var n = theme.variants.length, idx = -1;
    try {
      var m = typeof window !== "undefined" && window.location && /[?&]variant=(\d+)/.exec((window.location.search || "") + (window.location.hash || ""));
      if (m) return theme.variants[parseInt(m[1], 10) % n];
      var key = "xk.holiday." + theme.id, store = typeof window !== "undefined" && window.sessionStorage;
      var saved = store && store.getItem(key);
      if (saved !== null && saved !== false && saved !== "" && /^\d+$/.test(String(saved))) idx = parseInt(saved, 10);
      if (idx < 0 || idx >= n) { idx = Math.floor(Math.random() * n); if (store) store.setItem(key, String(idx)); }
    } catch (e) { if (idx < 0 || idx >= n) idx = 0; }
    return theme.variants[idx];
  }
  root.XOOK_SUPPORT_ICON = XOOK_SUPPORT_ICON;
  root.XOOK_SUPPORT_URL = XOOK_SUPPORT_URL;
  root.XOOK_SUPPORT_LABEL = XOOK_SUPPORT_LABEL;
  root.XK = root.XK || {};
  root.XK.site = { supportUrl: XOOK_SUPPORT_URL, supportLabel: XOOK_SUPPORT_LABEL, supportIcon: XOOK_SUPPORT_ICON, holidays: HOLIDAY_THEMES, getActiveHoliday: getActiveHoliday, getHolidayVariant: getHolidayVariant };
})(typeof window !== "undefined" ? window : globalThis);
