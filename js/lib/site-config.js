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
  // active, one variant is layered ON TOP of the original Xook split-X mark in the sidebar (same 40px tile, no layout
  // shift), so the real logo stays recognisable. A variant is a fragment of SVG elements in the mark's 32x32 viewBox,
  // wrapped in <g class="holiday-deco">. Every accessory is drawn upright in local coordinates (base at the origin,
  // about 13 units tall, 35-42% of the icon height), then placed on the top-right arm tip of the X at (24, 9.2) and tilted
  // 18-22 degrees. Light shapes carry a 1px #CBD5E1 outline so they stay visible on light and dark tiles. Push more fragments into a holiday's variants array to add designs; one is chosen per session.
  // Which holiday is active is computed for any year by getActiveHoliday() below, so nothing needs updating each year.
  var HOLIDAY_THEMES = [
    { id: "winter-holidays", tooltip: "Season's Greetings from Xook", accentColor: "#EF4444",
      variants: [
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 9.2) rotate(22)"><path d="M-5.5 0C-5.5 -7 -1.5 -12 3.8 -11.6C8 -11.2 10.2 -8 9.8 -4.2C8 -5.6 6.4 -3.4 5.5 0Z" fill="#DC2626" stroke="#991B1B" stroke-width=".7"/><rect x="-6.6" y="-2.8" width="13.2" height="3.6" rx="1.8" fill="#FFFFFF" stroke="#CBD5E1" stroke-width=".8"/><circle cx="9.8" cy="-4" r="2.4" fill="#FFFFFF" stroke="#CBD5E1" stroke-width=".8"/></g></g>',
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 9.2) rotate(20)"><path d="M-1 0L-2 -6.5M-2 -6.5L-5.5 -9.5M-2 -6.5L-2.5 -12M1.5 0L3 -6.5M3 -6.5L6.5 -9.5M3 -6.5L3.5 -12" fill="none" stroke="#92400E" stroke-width="1.7"/></g></g>'
      ] },
    { id: "new-year", tooltip: "Happy New Year from Xook", accentColor: "#F59E0B",
      variants: [
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 9.2) rotate(20)"><path d="M-6 0L-6.6 -9.6L-3 -5.6L0 -11.6L3 -5.6L6.6 -9.6L6 0Z" fill="#F59E0B" stroke="#B45309" stroke-width=".8"/><circle cx="0" cy="-3" r="1.1" fill="#DC2626"/><circle cx="-6.6" cy="-9.8" r="1.2" fill="#FDE68A"/><circle cx="0" cy="-11.8" r="1.2" fill="#FDE68A"/><circle cx="6.6" cy="-9.8" r="1.2" fill="#FDE68A"/></g></g>',
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 9.2) rotate(22)"><path d="M-5 0L0 -13L5 0Z" fill="#F43F5E" stroke="#BE123C" stroke-width=".8"/><path d="M-3 -4.6H3M-1.6 -8.6H1.6" stroke="#FFFFFF" stroke-width="1.2" fill="none"/><circle cx="0" cy="-13" r="1.6" fill="#FBBF24" stroke="#B45309" stroke-width=".6"/></g></g>'
      ] },
    { id: "lunar-new-year", tooltip: "Happy Lunar New Year", accentColor: "#EF4444",
      variants: [
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 9.2) rotate(20)"><path d="M0 -13V-11.4" stroke="#B45309" stroke-width="1.2"/><rect x="-2.6" y="-12" width="5.2" height="2" rx=".8" fill="#F59E0B" stroke="#B45309" stroke-width=".6"/><ellipse cx="0" cy="-6.2" rx="5.2" ry="4.6" fill="#DC2626" stroke="#991B1B" stroke-width=".7"/><path d="M0 -10.8V-1.6" stroke="#FBBF24" stroke-width=".8" fill="none"/><rect x="-2.6" y="-2.2" width="5.2" height="1.8" rx=".8" fill="#F59E0B" stroke="#B45309" stroke-width=".6"/><path d="M0 -.4V1.4" stroke="#F59E0B" stroke-width="1.2"/></g></g>',
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 9.2) rotate(20)"><rect x="-4.4" y="-12" width="8.8" height="12" rx="1.4" fill="#DC2626" stroke="#FBBF24" stroke-width=".8"/><path d="M-4.4 -8L0 -5.2L4.4 -8" fill="none" stroke="#FBBF24" stroke-width=".8"/><circle cx="0" cy="-5.2" r="1.7" fill="#FBBF24"/></g></g>'
      ] },
    { id: "valentines-day", tooltip: "Happy Valentine's Day", accentColor: "#F43F5E",
      variants: [
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 9.2) rotate(18)"><g transform="translate(-3.4 -.8) scale(.82)"><path  d="M0 0C-6.2 -4.2 -6.8 -9.4 -3.3 -10.8C-1.7 -11.4 -.4 -10.6 0 -9.3C.4 -10.6 1.7 -11.4 3.3 -10.8C6.8 -9.4 6.2 -4.2 0 0Z" fill="#FDA4AF" stroke="#FB7185" stroke-width=".8"/></g><g transform="translate(2.2 1.2)"><path  d="M0 0C-6.2 -4.2 -6.8 -9.4 -3.3 -10.8C-1.7 -11.4 -.4 -10.6 0 -9.3C.4 -10.6 1.7 -11.4 3.3 -10.8C6.8 -9.4 6.2 -4.2 0 0Z" fill="#E11D48" stroke="#9F1239" stroke-width=".8"/></g></g></g>',
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 9.2) rotate(22)"><g transform="translate(0 1.2) scale(1.08)"><path  d="M0 0C-6.2 -4.2 -6.8 -9.4 -3.3 -10.8C-1.7 -11.4 -.4 -10.6 0 -9.3C.4 -10.6 1.7 -11.4 3.3 -10.8C6.8 -9.4 6.2 -4.2 0 0Z" fill="#E11D48" stroke="#9F1239" stroke-width=".8"/></g><g transform="translate(6.6 -9.4) scale(.4)"><path  d="M0 0C-6.2 -4.2 -6.8 -9.4 -3.3 -10.8C-1.7 -11.4 -.4 -10.6 0 -9.3C.4 -10.6 1.7 -11.4 3.3 -10.8C6.8 -9.4 6.2 -4.2 0 0Z" fill="#FDA4AF" stroke="#FB7185" stroke-width=".8"/></g></g></g>'
      ] },
    { id: "women-in-science", tooltip: "International Day of Women and Girls in Science", accentColor: "#A855F7",
      variants: [
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 9.2) rotate(20)"><path d="M-1.9 -12.4H1.9V-7.6L6.2 -1.2C6.8 -.2 6.1 .8 5 .8H-5C-6.1 .8 -6.8 -.2 -6.2 -1.2L-1.9 -7.6Z" fill="#F8FAFC" stroke="#94A3B8" stroke-width=".8"/><path d="M-4.6 -3.2H4.6L6.2 -1.2C6.8 -.2 6.1 .8 5 .8H-5C-6.1 .8 -6.8 -.2 -6.2 -1.2Z" fill="#A855F7"/><circle cx="1" cy="-1.6" r=".9" fill="#F5D0FE"/></g></g>'
      ] },
    { id: "pi-day", tooltip: "Happy Pi Day (3.14)", accentColor: "#3B82F6",
      variants: [
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 9.2) rotate(20)"><path d="M-4.6 -5.6V-1.4C-2 .4 2 .4 4.6 -1.4V-5.6" fill="#1E40AF" stroke="#1E3A8A" stroke-width=".7"/><polygon points="0,-12.8 8.4,-8.4 0,-4 -8.4,-8.4" fill="#1D4ED8" stroke="#1E3A8A" stroke-width=".7"/><path d="M6.4 -8.2V-3" stroke="#FBBF24" stroke-width="1.2" fill="none"/><circle cx="6.4" cy="-2.6" r="1.1" fill="#FBBF24"/></g></g>'
      ] },
    { id: "st-patricks-day", tooltip: "Happy St. Patrick's Day", accentColor: "#22C55E",
      variants: [
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 9.2) rotate(20)"><rect x="-8" y="-3" width="16" height="3.2" rx="1.6" fill="#16A34A" stroke="#14532D" stroke-width=".7"/><rect x="-4.6" y="-12.6" width="9.2" height="10" rx="1.2" fill="#16A34A" stroke="#14532D" stroke-width=".7"/><rect x="-4.6" y="-6.2" width="9.2" height="3" fill="#14532D"/><rect x="-1.7" y="-6.6" width="3.4" height="3.8" rx=".5" fill="none" stroke="#F59E0B" stroke-width="1"/></g></g>'
      ] },
    { id: "easter", tooltip: "Happy Easter", accentColor: "#EC4899",
      variants: [
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 9.2) rotate(20)"><g transform="rotate(-12 -3 0)"><ellipse cx="-3" cy="-6.6" rx="2.7" ry="6.4" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1"/><ellipse cx="-3" cy="-6.2" rx="1.2" ry="4.2" fill="#F472B6"/></g><g transform="rotate(14 3.4 0)"><ellipse cx="3.4" cy="-7" rx="2.7" ry="6.4" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1"/><ellipse cx="3.4" cy="-6.6" rx="1.2" ry="4.2" fill="#F472B6"/></g></g></g>',
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 9.2) rotate(18)"><ellipse cx="0" cy="-6.4" rx="5" ry="6.6" fill="#F9A8D4" stroke="#BE185D" stroke-width=".8"/><path d="M-4.9 -7.4L-2.5 -9L0 -7.4L2.5 -9L4.9 -7.4" fill="none" stroke="#FFFFFF" stroke-width="1.2"/><path d="M-4.4 -3.8L-2 -2.4L0 -3.8L2 -2.4L4.4 -3.8" fill="none" stroke="#A78BFA" stroke-width="1.1"/></g></g>'
      ] },
    { id: "earth-day", tooltip: "Earth Day", accentColor: "#22C55E",
      variants: [
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 9.2) rotate(18)"><path d="M0 .6V-7.6" stroke="#15803D" stroke-width="1.7" fill="none"/><path d="M0 -6.6C0 -11.6 6.6 -13 8.4 -9.6C6.6 -6 1 -5.6 0 -6.6Z" fill="#22C55E" stroke="#15803D" stroke-width=".7"/><path d="M0 -4.4C0 -8 -6 -9 -7.2 -6.2C-5.8 -3 -.4 -2.8 0 -4.4Z" fill="#4ADE80" stroke="#15803D" stroke-width=".7"/></g></g>'
      ] },
    { id: "dna-day", tooltip: "Celebrating DNA Day", accentColor: "#10B981",
      variants: [
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 9.2) rotate(18)"><path d="M-3.4 .4C-3.4 -4 3.4 -4 3.4 -6.4S-3.4 -9 -3.4 -12.8" fill="none" stroke="#10B981" stroke-width="1.6"/><path d="M3.4 .4C3.4 -4 -3.4 -4 -3.4 -6.4S3.4 -9 3.4 -12.8" fill="none" stroke="#0EA5E9" stroke-width="1.6"/><path d="M-2.4 -9.6H2.4M-2.4 -3.2H2.4" stroke="#F59E0B" stroke-width="1.2" fill="none"/></g></g>'
      ] },
    { id: "independence-day", tooltip: "Happy 4th of July", accentColor: "#EF4444",
      variants: [
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 9.2) rotate(20)"><rect x="-8" y="-3" width="16" height="3.2" rx="1.6" fill="#FFFFFF" stroke="#CBD5E1" stroke-width=".8"/><rect x="-4.6" y="-12.8" width="9.2" height="10" rx="1.2" fill="#1D4ED8" stroke="#1E3A8A" stroke-width=".7"/><rect x="-4.6" y="-6" width="9.2" height="3" fill="#DC2626"/><g transform="translate(0 -9.4)"><polygon points="0.00,-2.20 0.53,-0.73 2.09,-0.68 0.86,0.28 1.29,1.78 0.00,0.90 -1.29,1.78 -0.86,0.28 -2.09,-0.68 -0.53,-0.73" fill="#FFFFFF" stroke="#FFFFFF" stroke-width=".7"/></g></g></g>'
      ] },
    { id: "qixi-festival", tooltip: "Happy Qixi Festival", accentColor: "#EC4899",
      variants: [
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 9.2) rotate(18)"><g transform="translate(0 -6.4)"><polygon points="0.00,-6.60 1.65,-2.27 6.28,-2.04 2.66,0.87 3.88,5.34 0.00,2.80 -3.88,5.34 -2.66,0.87 -6.28,-2.04 -1.65,-2.27" fill="#FBBF24" stroke="#B45309" stroke-width=".7"/></g><g transform="translate(6.4 -1.4) scale(.42)"><path  d="M0 0C-6.2 -4.2 -6.8 -9.4 -3.3 -10.8C-1.7 -11.4 -.4 -10.6 0 -9.3C.4 -10.6 1.7 -11.4 3.3 -10.8C6.8 -9.4 6.2 -4.2 0 0Z" fill="#EC4899" stroke="#BE185D" stroke-width=".8"/></g></g></g>'
      ] },
    { id: "mid-autumn-festival", tooltip: "Happy Mid-Autumn Festival", accentColor: "#D97706",
      variants: [
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 9.2) rotate(18)"><circle cx="0" cy="-6.4" r="6.2" fill="#FDE68A" stroke="#D97706" stroke-width=".8"/><circle cx="-2" cy="-8.2" r="1.3" fill="#FCD34D"/><circle cx="2.2" cy="-4.6" r="1.7" fill="#FCD34D"/><circle cx="2.4" cy="-9" r=".8" fill="#FCD34D"/></g></g>',
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 9.2) rotate(18)"><circle cx="0" cy="-5.4" r="5.8" fill="#B45309" stroke="#FDE68A" stroke-width=".8"/><path d="M0 -9.4V-1.4M-4 -5.4H4M-2.9 -8.3L2.9 -2.5M2.9 -8.3L-2.9 -2.5" fill="none" stroke="#FDE68A" stroke-width=".8"/></g></g>'
      ] },
    { id: "nobel-week", tooltip: "Nobel Prize Week", accentColor: "#D97706",
      variants: [
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 9.2) rotate(18)"><path d="M-4 1L-.6 -4.2M4 1L.6 -4.2" fill="none" stroke="#E11D48" stroke-width="2.6"/><circle cx="0" cy="-8.2" r="4.9" fill="#FBBF24" stroke="#B45309" stroke-width=".8"/><circle cx="0" cy="-8.2" r="2.7" fill="none" stroke="#B45309" stroke-width=".8"/></g></g>'
      ] },
    { id: "halloween", tooltip: "Happy Halloween", accentColor: "#EA580C",
      variants: [
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 9.2) rotate(22)"><ellipse cx="0" cy="-1.8" rx="8.2" ry="2.3" fill="#4C1D95" stroke="#2E1065" stroke-width=".7"/><path d="M-3.4 -2.4C-2.4 -7 -.6 -10 2.6 -13C3 -10.4 4.2 -7.6 3.6 -2.4Z" fill="#4C1D95" stroke="#2E1065" stroke-width=".7"/><path d="M-3 -4.4H3.4L3.6 -2.6H-3.2Z" fill="#F59E0B"/></g></g>',
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 9.2) rotate(18)"><ellipse cx="0" cy="-5" rx="6.6" ry="5.2" fill="#F97316" stroke="#9A3412" stroke-width=".8"/><path d="M-2.4 -9.6C-4 -6.6 -4 -3.4 -2.4 -.6M2.4 -9.6C4 -6.6 4 -3.4 2.4 -.6" fill="none" stroke="#9A3412" stroke-width=".7"/><path d="M0 -10.2V-12.6" stroke="#15803D" stroke-width="1.6" fill="none"/></g></g>'
      ] },
    { id: "thanksgiving", tooltip: "Happy Thanksgiving", accentColor: "#D97706",
      variants: [
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 9.2) rotate(20)"><polygon points="0,-13 2,-9.6 4.6,-10.4 3.8,-6.6 7,-6 5,-3.6 6,-1.6 1,-2.4 1,.6 -1,.6 -1,-2.4 -6,-1.6 -5,-3.6 -7,-6 -3.8,-6.6 -4.6,-10.4 -2,-9.6" fill="#EA580C" stroke="#9A3412" stroke-width=".7"/><path d="M0 .6V-8" stroke="#9A3412" stroke-width=".7" fill="none"/></g></g>',
      '<g class="holiday-deco" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(24 9.2) rotate(20)"><rect x="-8" y="-3" width="16" height="3.2" rx="1.6" fill="#1E293B" stroke="#0F172A" stroke-width=".7"/><path d="M-4.6 -2.6L-3.8 -12.4H3.8L4.6 -2.6Z" fill="#1E293B" stroke="#0F172A" stroke-width=".7"/><path d="M-4.4 -6.2H4.4L4.6 -3.6H-4.6Z" fill="#D97706"/><rect x="-1.6" y="-6.4" width="3.2" height="3.2" rx=".4" fill="none" stroke="#FDE68A" stroke-width=".9"/></g></g>'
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
  // Anonymous workflow counter endpoint (see js/lib/telemetry.js). Empty string disables it.
  var XOOK_METRICS_ENDPOINT = "/api/metrics";
  root.XK.site = { metricsEndpoint: XOOK_METRICS_ENDPOINT, supportUrl: XOOK_SUPPORT_URL, supportLabel: XOOK_SUPPORT_LABEL, supportIcon: XOOK_SUPPORT_ICON, holidays: HOLIDAY_THEMES, getActiveHoliday: getActiveHoliday, getHolidayVariant: getHolidayVariant };
})(typeof window !== "undefined" ? window : globalThis);
