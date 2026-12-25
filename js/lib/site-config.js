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
  // active, one variant is layered ON TOP of the original Xook split-X mark in the sidebar (same 30px tile, no layout
  // shift), so the real logo stays recognisable. A variant is a fragment of SVG elements in the mark's 32x32 viewBox
  // (hats, ears, antlers and the like) wrapped in <g class="holiday-deco">; the X arm tips sit at (8,8), (24,8),
  // (8,24) and (24,24) and its centre at (16,16). White shapes carry a muted outline so they stay visible on light
  // and dark tiles. Push more fragments into a holiday's variants array to add designs; one is chosen per session.
  // Which holiday is active is computed for any year by getActiveHoliday() below, so nothing needs updating each year.
  var HOLIDAY_THEMES = [
    { id: "winter-holidays", tooltip: "Season's Greetings from Xook", accentColor: "#EF4444",
      variants: [
      // Santa hat on the top-left arm
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(8 9) scale(.78)"><path d="M-4 -1C-3.5 -5.5 1.5 -7 5 -4.5L3 -0.8Z" fill="#EF4444"/><rect x="-4.6" y="-2.2" width="9" height="2.4" rx="1.2" transform="rotate(-10)" fill="#F8FAFC" stroke="#94A3B8" stroke-width=".7"/><circle cx="5.2" cy="-4.8" r="1.8" fill="#F8FAFC" stroke="#94A3B8" stroke-width=".7"/></g></g>',
      // Reindeer antlers and a red nose
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6.5V2M9 4L6.6 2.2M23 6.5V2M23 4L25.4 2.2" stroke="#D97706" stroke-width="1.8" fill="none"/><circle cx="16" cy="16" r="2.6" fill="#EF4444" stroke="#FEE2E2" stroke-width=".8"/></g>'
      ] },
    { id: "new-year", tooltip: "Happy New Year from Xook", accentColor: "#F59E0B",
      variants: [
      // Party cone hat with confetti
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(8 9) scale(.78)"><path d="M-3.5 -1L-.5 -7.5L3.5 -1.5Z" fill="#F59E0B"/><circle cx="-.5" cy="-8" r="1.3" fill="#F43F5E"/></g><circle cx="19" cy="3.2" r=".9" fill="#F43F5E"/><circle cx="27" cy="5" r="1" fill="#FBBF24"/><circle cx="29" cy="11" r=".9" fill="#34D399"/></g>',
      // Firework burst at the top-right arm
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(25.5 6)"><g stroke="#F59E0B" stroke-width="1.3" fill="none"><line x1="2.5" y1="0.0" x2="5.2" y2="0.0"/><line x1="1.77" y1="1.77" x2="3.68" y2="3.68"/><line x1="0.0" y1="2.5" x2="0.0" y2="5.2"/><line x1="-1.77" y1="1.77" x2="-3.68" y2="3.68"/><line x1="-2.5" y1="0.0" x2="-5.2" y2="0.0"/><line x1="-1.77" y1="-1.77" x2="-3.68" y2="-3.68"/><line x1="0.0" y1="-2.5" x2="0.0" y2="-5.2"/><line x1="1.77" y1="-1.77" x2="3.68" y2="-3.68"/></g></g><circle cx="4" cy="4.5" r="1" fill="#F43F5E"/><circle cx="3" cy="28" r=".9" fill="#34D399"/></g>'
      ] },
    { id: "lunar-new-year", tooltip: "Happy Lunar New Year", accentColor: "#EF4444",
      variants: [
      // Red and gold cap with a hanging lantern
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(8 9) scale(.78)"><path d="M-3.8 -1C-3.8 -5.8 3.8 -5.8 3.8 -1Z" fill="#DC2626"/><rect x="-4.2" y="-2.2" width="8.4" height="1.8" rx=".9" fill="#FBBF24"/><circle cx="0" cy="-5.6" r="1.3" fill="#FBBF24"/></g><line x1="27" y1="9" x2="27" y2="12" stroke="#FBBF24" stroke-width="1.2"/><rect x="25" y="12" width="4" height="5.2" rx="2" fill="#EF4444" stroke="#FBBF24" stroke-width=".9"/></g>',
      // Red envelope in the corner
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><rect x="21" y="19" width="8" height="10.5" rx="1.5" fill="#DC2626" stroke="#FBBF24" stroke-width=".9"/><circle cx="25" cy="24.5" r="1.8" fill="#FBBF24"/><path d="M21 21l4 2.6 4-2.6" fill="none" stroke="#FBBF24" stroke-width=".8"/></g>'
      ] },
    { id: "valentines-day", tooltip: "Happy Valentine's Day", accentColor: "#F43F5E",
      variants: [
      // Angel wings and a floating heart
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><path d="M7 13C2 9.5 .5 15 3 17.5C4 18.5 5.5 18 7 16.5Z" fill="#F8FAFC" stroke="#94A3B8" stroke-width=".7"/><path d="M25 13C30 9.5 31.5 15 29 17.5C28 18.5 26.5 18 25 16.5Z" fill="#F8FAFC" stroke="#94A3B8" stroke-width=".7"/><g transform="translate(16 4.2)"><path d="M0 4C0 4 -3.6 1.8 -3.6 -.6C-3.6 -1.8 -2.7 -2.6 -1.7 -2.6C-.9 -2.6 -.3 -2.2 0 -1.6C.3 -2.2 .9 -2.6 1.7 -2.6C2.7 -2.6 3.6 -1.8 3.6 -.6C3.6 1.8 0 4 0 4Z" fill="#F43F5E"/></g></g>',
      // Heart in the gap with love sparks
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 16.2) scale(1.15)"><path d="M0 4C0 4 -3.6 1.8 -3.6 -.6C-3.6 -1.8 -2.7 -2.6 -1.7 -2.6C-.9 -2.6 -.3 -2.2 0 -1.6C.3 -2.2 .9 -2.6 1.7 -2.6C2.7 -2.6 3.6 -1.8 3.6 -.6C3.6 1.8 0 4 0 4Z" fill="#F43F5E" stroke="#FFF1F2" stroke-width=".8"/></g><path d="M28 3v3M26.5 4.5h3M4 26v2.4M2.8 27.2h2.4" stroke="#F43F5E" stroke-width="1.2" fill="none"/></g>'
      ] },
    { id: "women-in-science", tooltip: "International Day of Women and Girls in Science", accentColor: "#A855F7",
      variants: [
      // Lab safety goggles across the mark
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g fill="#C084FC" fill-opacity=".2" stroke="#C084FC" stroke-width="1.6"><rect x="8.5" y="13.6" width="7" height="5" rx="2"/><rect x="16.5" y="13.6" width="7" height="5" rx="2"/></g><path d="M15.5 16h1M8.5 16H4M23.5 16H28" stroke="#C084FC" stroke-width="1.6" fill="none"/></g>'
      ] },
    { id: "pi-day", tooltip: "Happy Pi Day (3.14)", accentColor: "#3B82F6",
      variants: [
      // Mortarboard cap with a tassel
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(8 9) scale(.78)"><polygon points="0,-8 7,-5 0,-2 -7,-5" fill="#1D4ED8" stroke="#93C5FD" stroke-width=".9"/><path d="M5.6 -4.3V-.6" stroke="#FBBF24" stroke-width="1.4" fill="none"/></g></g>'
      ] },
    { id: "st-patricks-day", tooltip: "Happy St. Patrick's Day", accentColor: "#22C55E",
      variants: [
      // Green top hat with a gold buckle
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(8 9) scale(.78)"><rect x="-3.8" y="-8" width="7.6" height="5.6" rx="1" fill="#16A34A"/><rect x="-5.6" y="-3" width="11.2" height="2" rx="1" fill="#15803D"/><rect x="-1.2" y="-5.4" width="2.4" height="1.8" fill="none" stroke="#FBBF24" stroke-width="1"/></g></g>'
      ] },
    { id: "easter", tooltip: "Happy Easter", accentColor: "#EC4899",
      variants: [
      // Floppy bunny ears
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(8 9) scale(.78)"><ellipse cx="-1" cy="-6" rx="1.8" ry="4.2" transform="rotate(-12 -1 -6)" fill="#F8FAFC" stroke="#94A3B8" stroke-width=".7"/><ellipse cx="-1" cy="-5.8" rx=".8" ry="2.6" transform="rotate(-12 -1 -6)" fill="#F472B6"/></g><g transform="translate(24 9) scale(.78)"><ellipse cx="1" cy="-6" rx="1.8" ry="4.2" transform="rotate(12 1 -6)" fill="#F8FAFC" stroke="#94A3B8" stroke-width=".7"/><ellipse cx="1" cy="-5.8" rx=".8" ry="2.6" transform="rotate(12 1 -6)" fill="#F472B6"/></g></g>',
      // Painted Easter egg in the corner
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="25" cy="23" rx="3.6" ry="4.6" fill="#C084FC" stroke="#F5F3FF" stroke-width=".8"/><path d="M21.6 23l1.7-1.5 1.7 1.5 1.7-1.5 1.7 1.5" fill="none" stroke="#FDE68A" stroke-width="1.1"/></g>'
      ] },
    { id: "earth-day", tooltip: "Earth Day", accentColor: "#22C55E",
      variants: [
      // Green sprout on the top-left arm
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6.2V1.8" stroke="#22C55E" stroke-width="1.6" fill="none"/><path d="M8 3.6C8 1 12 .5 13 2.8C12 5 8 4.6 8 3.6Z" fill="#22C55E"/><path d="M8 4.4C8 2.2 4.4 1.6 3.6 3.6C4.4 5.6 8 5.4 8 4.4Z" fill="#4ADE80"/></g>'
      ] },
    { id: "dna-day", tooltip: "Celebrating DNA Day", accentColor: "#10B981",
      variants: [
      // Base-pair rungs across the arms
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><path d="M12 12H20" stroke="#34D399" stroke-width="1.6" fill="none"/><path d="M12 20H20" stroke="#FBBF24" stroke-width="1.6" fill="none"/><path d="M10 10H22" stroke="#F472B6" stroke-width="1.4" fill="none"/></g>'
      ] },
    { id: "independence-day", tooltip: "Happy 4th of July", accentColor: "#EF4444",
      variants: [
      // Red, white and blue top hat
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(8 9) scale(.78)"><rect x="-3.8" y="-8" width="7.6" height="5.6" rx="1" fill="#EF4444"/><rect x="-3.8" y="-5" width="7.6" height="2.4" fill="#1D4ED8"/><rect x="-5.6" y="-3" width="11.2" height="2" rx="1" fill="#F8FAFC" stroke="#94A3B8" stroke-width=".7"/></g></g>'
      ] },
    { id: "qixi-festival", tooltip: "Happy Qixi Festival", accentColor: "#EC4899",
      variants: [
      // Two magpies meeting above the mark
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(9 4.5)"><path d="M-4.5 1.5C-3 -2 -.5 -2.4 1.5 -1L3.5 -1.8 2 1C.5 2.4 -2.5 2.6 -4.5 1.5Z" fill="#1E293B" stroke="#F472B6" stroke-width=".8"/></g><g transform="translate(23 4.5) scale(-1 1)"><path d="M-4.5 1.5C-3 -2 -.5 -2.4 1.5 -1L3.5 -1.8 2 1C.5 2.4 -2.5 2.6 -4.5 1.5Z" fill="#1E293B" stroke="#F472B6" stroke-width=".8"/></g><circle cx="16" cy="3" r="1" fill="#F472B6"/></g>'
      ] },
    { id: "mid-autumn-festival", tooltip: "Happy Mid-Autumn Festival", accentColor: "#D97706",
      variants: [
      // Glowing full moon behind the mark
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><circle cx="16" cy="16" r="13.4" fill="#FDE68A" fill-opacity=".3" stroke="#F59E0B" stroke-width="1"/><circle cx="26" cy="5.5" r="1" fill="#FBBF24"/></g>',
      // Mooncake in the corner
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><circle cx="25" cy="24" r="4.6" fill="#B45309" stroke="#FDE68A" stroke-width=".9"/><path d="M25 20.8v6.4M21.8 24h6.4M22.7 21.7l4.6 4.6M27.3 21.7l-4.6 4.6" fill="none" stroke="#FDE68A" stroke-width=".8"/></g>'
      ] },
    { id: "nobel-week", tooltip: "Nobel Prize Week", accentColor: "#D97706",
      variants: [
      // Gold medal on a ribbon
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><path d="M11 17.5L16 24L21 17.5" fill="none" stroke="#F43F5E" stroke-width="1.8"/><circle cx="16" cy="26.4" r="3.6" fill="#FBBF24" stroke="#B45309" stroke-width=".9"/><circle cx="16" cy="26.4" r="1.2" fill="#B45309"/></g>'
      ] },
    { id: "halloween", tooltip: "Happy Halloween", accentColor: "#EA580C",
      variants: [
      // Witch hat with a gold buckle
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(8 9) scale(.78)"><path d="M0 -9L4.8 -2.6H-4.8Z" fill="#6D28D9"/><rect x="-6.6" y="-3" width="13.2" height="2.2" rx="1.1" fill="#4C1D95"/><rect x="-1.6" y="-4.6" width="3.2" height="1.5" fill="#FBBF24"/></g></g>',
      // Little pumpkin in the corner
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="27" cy="27" rx="3.8" ry="3.2" fill="#F97316" stroke="#9A3412" stroke-width=".7"/><path d="M27 23.8V22" stroke="#16A34A" stroke-width="1.6" fill="none"/></g>'
      ] },
    { id: "thanksgiving", tooltip: "Happy Thanksgiving", accentColor: "#D97706",
      variants: [
      // Autumn leaf on the top-left arm
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(8 9) scale(.78)"><path d="M-4.5 -.5C-5 -5.5 -.5 -8 4 -7C4.4 -2.6 1 .6 -4.5 -.5Z" fill="#EA580C"/><path d="M-3.6 -1L2.6 -5.8" stroke="#7C2D12" stroke-width=".8" fill="none"/></g></g>',
      // Acorn cap
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(8 9) scale(.78)"><ellipse cx="0" cy="-4" rx="4.8" ry="3.3" fill="#92400E"/><rect x="-.8" y="-8.4" width="1.6" height="2.2" rx=".8" fill="#78350F"/><path d="M-3.8 -4.6H3.8M-3.4 -3.2H3.4" stroke="#D97706" stroke-width=".7" fill="none"/></g></g>'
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
