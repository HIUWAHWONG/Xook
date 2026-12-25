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

  // Perpetual holiday badge definitions: one entry per badge (id, tooltip, accentColor, 16px monochrome
  // line icon). Only the badge takes accentColor; the rest of the UI stays neutral. Which badge is
  // active is computed for any year by getActiveHoliday() below, so nothing needs updating each year.
  var HOLIDAY_THEMES = [
    { id: "new-year", tooltip: "Happy New Year from Xook", accentColor: "#D97706",
      svg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>' },
    { id: "lunar-new-year", tooltip: "Happy Lunar New Year", accentColor: "#B91C1C",
      svg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 3h6M12 3v2M7 8a5 5 0 0 1 10 0v6a5 5 0 0 1-10 0V8zM12 19v3M9 22h6M7 11h10"/></svg>' },
    { id: "women-in-science", tooltip: "International Day of Women and Girls in Science", accentColor: "#7C3AED",
      svg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="1.5"/><ellipse cx="12" cy="12" rx="9" ry="3.5" transform="rotate(30 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="3.5" transform="rotate(150 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="3.5" transform="rotate(90 12 12)"/></svg>' },
    { id: "valentines-day", tooltip: "Happy Valentine's Day", accentColor: "#BE123C",
      svg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 20.5s-7-4.5-7-10a4.2 4.2 0 0 1 7-3.1A4.2 4.2 0 0 1 19 10.5c0 5.5-7 10-7 10z"/></svg>' },
    { id: "pi-day", tooltip: "Happy Pi Day (3.14)", accentColor: "#2563EB",
      svg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 7h16M9 7v11a2 2 0 0 1-2 2M15 7v9a2 2 0 0 0 2 2h1"/></svg>' },
    { id: "st-patricks-day", tooltip: "Happy St. Patrick's Day", accentColor: "#15803D",
      svg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 13c-1.5-2.5-4.5-3-5.5-1s.5 4.5 3.5 4c-3-.5-4.5 2-3.5 4s4 1.5 5.5-1M12 13c1.5-2.5 4.5-3 5.5-1s-.5 4.5-3.5 4c3-.5 4.5 2 3.5 4s-4 1.5-5.5-1M12 13v8"/></svg>' },
    { id: "easter", tooltip: "Happy Easter", accentColor: "#7E22CE",
      svg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3c-4 0-7 5.5-7 10.5A7 7 0 0 0 12 21a7 7 0 0 0 7-7.5C19 8.5 16 3 12 3z"/><path d="M5.5 12.5c2.5-1.5 4 1.5 6.5 0s4-1.5 6.5 0"/></svg>' },
    { id: "earth-day", tooltip: "Earth Day", accentColor: "#15803D",
      svg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>' },
    { id: "dna-day", tooltip: "Celebrating DNA Day", accentColor: "#059669",
      svg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M7 3c0 5 10 5 10 9s-10 4-10 9M17 3c0 5-10 5-10 9s10 4 10 9M8.5 6.5h7M8.5 17.5h7"/></svg>' },
    { id: "independence-day", tooltip: "Happy 4th of July", accentColor: "#1D4ED8",
      svg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polygon points="12 2 14.9 8.6 22 9.3 16.6 14 18.2 21 12 17.3 5.8 21 7.4 14 2 9.3 9.1 8.6 12 2"/></svg>' },
    { id: "qixi-festival", tooltip: "Happy Qixi Festival", accentColor: "#9D174D",
      svg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 18C7 11 17 11 20 18"/><circle cx="7" cy="9" r="1.5"/><circle cx="17" cy="9" r="1.5"/></svg>' },
    { id: "mid-autumn-festival", tooltip: "Happy Mid-Autumn Festival", accentColor: "#B45309",
      svg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z"/><circle cx="17.5" cy="6.5" r="1"/></svg>' },
    { id: "nobel-week", tooltip: "Nobel Prize Week", accentColor: "#B45309",
      svg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="9" r="6"/><path d="M8.5 14.5L7 21l5-2.5L17 21l-1.5-6.5"/></svg>' },
    { id: "halloween", tooltip: "Happy Halloween", accentColor: "#C2410C",
      svg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 4c0-1.5 1-2 2-2M8 7c-3 0-5 2.5-5 6s2 6 5 6h8c3 0 5-2.5 5-6s-2-6-5-6H8z"/><path d="M12 7v12M8.5 7.5c-1 3.5-1 7.5 0 11M15.5 7.5c1 3.5 1 7.5 0 11"/></svg>' },
    { id: "thanksgiving", tooltip: "Happy Thanksgiving", accentColor: "#B45309",
      svg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 2v19M12 6l-4-3M12 6l4-3M12 11l-5-3.5M12 11l5-3.5M12 16l-4-3M12 16l4-3"/></svg>' },
    { id: "winter-holidays", tooltip: "Season's Greetings from Xook", accentColor: "#0F766E",
      svg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 2v20M4.93 7l14.14 10M19.07 7L4.93 17M12 5l-2-2M12 5l2-2M12 19l-2 2M12 19l2 2"/></svg>' }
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
  root.XOOK_SUPPORT_ICON = XOOK_SUPPORT_ICON;
  root.XOOK_SUPPORT_URL = XOOK_SUPPORT_URL;
  root.XOOK_SUPPORT_LABEL = XOOK_SUPPORT_LABEL;
  root.XK = root.XK || {};
  root.XK.site = { supportUrl: XOOK_SUPPORT_URL, supportLabel: XOOK_SUPPORT_LABEL, supportIcon: XOOK_SUPPORT_ICON, holidays: HOLIDAY_THEMES, getActiveHoliday: getActiveHoliday };
})(typeof window !== "undefined" ? window : globalThis);
