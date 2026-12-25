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
  // active, one variant replaces the Xook "X" mark in the sidebar (same 30px box, no layout shift). Each variant is a
  // cute character-style X (24x24 viewBox, a bold X body plus festive accessories) with its own colours; shapes that
  // are white carry a muted outline so they stay visible on both light and dark tiles. Push more SVG strings into a
  // holiday's variants array to add designs; one is chosen per session. Which holiday is active is computed for any
  // year by getActiveHoliday() below, so nothing needs updating each year.
  var HOLIDAY_THEMES = [
    { id: "winter-holidays", tooltip: "Season's Greetings from Xook", accentColor: "#EF4444",
      variants: [
      // Bold X wearing a red and white Santa hat on its top-left arm
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6.5 7.5L17.5 19.5M17.5 7.5L6.5 19.5" stroke="#38BDF8" stroke-width="3.2" stroke-linecap="round"/><path d="M3.5 8.5C4.5 4.2 8.5 2.5 12.5 4.5L10.5 9.2L3.5 8.5Z" fill="#EF4444"/><rect x="2.8" y="7.6" width="8.4" height="2.4" rx="1.2" transform="rotate(8 2.8 7.6)" fill="#F8FAFC" stroke="#94A3B8" stroke-width="0.6"/><circle cx="13.2" cy="4.8" r="1.7" fill="#F8FAFC" stroke="#94A3B8" stroke-width="0.6"/></svg>',
      // Rudolph X with reindeer antlers and a red nose
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8.5 6.5V3M8.5 4.5L6.8 3.2M15.5 6.5V3M15.5 4.5L17.2 3.2" stroke="#D97706" stroke-width="1.6" stroke-linecap="round"/><path d="M6.5 7.5L17.5 19.5M17.5 7.5L6.5 19.5" stroke="#38BDF8" stroke-width="3.2" stroke-linecap="round"/><circle cx="12" cy="13.5" r="2.2" fill="#EF4444"/></svg>'
      ] },
    { id: "new-year", tooltip: "Happy New Year from Xook", accentColor: "#F59E0B",
      variants: [
      // Bold X wearing a party cone hat with confetti
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6.5 8L17.5 20M17.5 8L6.5 20" stroke="#38BDF8" stroke-width="3.2" stroke-linecap="round"/><path d="M5.5 8.2L7.2 2.5L11.2 7.2Z" fill="#F59E0B"/><circle cx="7.2" cy="2" r="1.2" fill="#F43F5E"/><circle cx="17.5" cy="4.5" r="1" fill="#FBBF24"/><circle cx="20" cy="8" r="0.9" fill="#34D399"/></svg>',
      // X lighting up a firework burst at its top-right arm
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6.5 8.5L17.5 20M17.5 8.5L6.5 20" stroke="#38BDF8" stroke-width="3.2" stroke-linecap="round"/><path d="M18 2v2.4M18 8.6V11M13.6 6.5h2.4M20 6.5h2.4M15 3.5l1.6 1.6M19.4 7.9L21 9.5M21 3.5l-1.6 1.6M16.6 7.9L15 9.5" stroke="#F59E0B" stroke-width="1.3" stroke-linecap="round"/><circle cx="5" cy="4.5" r="1" fill="#F43F5E"/><circle cx="3.5" cy="9" r="0.9" fill="#34D399"/></svg>'
      ] },
    { id: "lunar-new-year", tooltip: "Happy Lunar New Year", accentColor: "#EF4444",
      variants: [
      // Bold X in a red and gold cap with a mini hanging lantern
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6.5 8L17.5 20M17.5 8L6.5 20" stroke="#F87171" stroke-width="3.2" stroke-linecap="round"/><path d="M8.2 7.2C8.2 4.8 15.8 4.8 15.8 7.2H8.2Z" fill="#DC2626"/><rect x="7.8" y="6.8" width="8.4" height="1.5" rx="0.75" fill="#FBBF24"/><circle cx="12" cy="4.2" r="1.2" fill="#FBBF24"/><line x1="18.5" y1="8.5" x2="18.5" y2="11" stroke="#FBBF24" stroke-width="1.2"/><rect x="16.8" y="10.8" width="3.4" height="4" rx="1.5" fill="#EF4444" stroke="#FBBF24" stroke-width="0.9"/></svg>',
      // X holding a red envelope with a gold seal
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6.5 6.5L17.5 18.5M17.5 6.5L6.5 18.5" stroke="#F87171" stroke-width="3.2" stroke-linecap="round"/><rect x="12.8" y="13" width="7.4" height="9.4" rx="1.4" fill="#DC2626" stroke="#FBBF24" stroke-width="0.9"/><circle cx="16.5" cy="16.8" r="1.6" fill="#FBBF24"/><path d="M12.8 14.6l3.7 2.2 3.7-2.2" stroke="#FBBF24" stroke-width="0.8" stroke-linecap="round"/></svg>'
      ] },
    { id: "valentines-day", tooltip: "Happy Valentine's Day", accentColor: "#F43F5E",
      variants: [
      // Cupid X with small angel wings and a floating pink heart
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6 11C3 8.6 1.8 12.6 3.6 14.6C4.4 15.4 5.4 15 6.3 14.2Z" fill="#F8FAFC" stroke="#94A3B8" stroke-width="0.6"/><path d="M18 11C21 8.6 22.2 12.6 20.4 14.6C19.6 15.4 18.6 15 17.7 14.2Z" fill="#F8FAFC" stroke="#94A3B8" stroke-width="0.6"/><path d="M7 8L17 19.5M17 8L7 19.5" stroke="#38BDF8" stroke-width="3.2" stroke-linecap="round"/><path d="M12 6.8C12 6.8 9.2 5 9.2 3.2C9.2 2.2 10 1.5 10.9 1.5C11.4 1.5 11.8 1.8 12 2.2C12.2 1.8 12.6 1.5 13.1 1.5C14 1.5 14.8 2.2 14.8 3.2C14.8 5 12 6.8 12 6.8Z" fill="#F43F5E"/></svg>',
      // X with a pink heart at its heart and love sparks
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6.5 6.5L17.5 19.5M17.5 6.5L6.5 19.5" stroke="#38BDF8" stroke-width="3.2" stroke-linecap="round"/><path d="M12 16.2S8.2 13.8 8.2 11.2A2.3 2.3 0 0 1 12 9.7 2.3 2.3 0 0 1 15.8 11.2C15.8 13.8 12 16.2 12 16.2Z" fill="#F43F5E" stroke="#FFF1F2" stroke-width="0.8"/><path d="M20 3.2v2.6M18.7 4.5h2.6M3.6 18.4v2.2M2.5 19.5h2.2" stroke="#F43F5E" stroke-width="1.2" stroke-linecap="round"/></svg>'
      ] },
    { id: "women-in-science", tooltip: "International Day of Women and Girls in Science", accentColor: "#A855F7",
      variants: [
      // Scientist X wearing lab safety goggles
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6.5 6.5L17.5 19.5M17.5 6.5L6.5 19.5" stroke="#38BDF8" stroke-width="3.2" stroke-linecap="round"/><rect x="6.5" y="9.2" width="4.8" height="3.4" rx="1.4" fill="#1E293B" stroke="#C084FC" stroke-width="1.4"/><rect x="12.7" y="9.2" width="4.8" height="3.4" rx="1.4" fill="#1E293B" stroke="#C084FC" stroke-width="1.4"/><line x1="11.3" y1="10.8" x2="12.7" y2="10.8" stroke="#C084FC" stroke-width="1.4"/></svg>'
      ] },
    { id: "pi-day", tooltip: "Happy Pi Day (3.14)", accentColor: "#3B82F6",
      variants: [
      // Scholar X wearing a mortarboard cap with a tassel
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6.5 8.5L17.5 20M17.5 8.5L6.5 20" stroke="#38BDF8" stroke-width="3.2" stroke-linecap="round"/><polygon points="12,2.5 19,5.5 12,8.5 5,5.5" fill="#1D4ED8" stroke="#93C5FD" stroke-width="1"/><path d="M18 6V9.5" stroke="#FBBF24" stroke-width="1.4" stroke-linecap="round"/></svg>'
      ] },
    { id: "st-patricks-day", tooltip: "Happy St. Patrick's Day", accentColor: "#22C55E",
      variants: [
      // Leprechaun X wearing a green top hat with a gold buckle
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6.5 8.5L17.5 20M17.5 8.5L6.5 20" stroke="#38BDF8" stroke-width="3.2" stroke-linecap="round"/><rect x="8.2" y="2.5" width="7.6" height="4.8" rx="1" fill="#16A34A"/><rect x="6.5" y="6.8" width="11" height="1.8" rx="0.9" fill="#15803D"/><rect x="10.8" y="5.2" width="2.4" height="1.8" stroke="#FBBF24" stroke-width="1"/></svg>'
      ] },
    { id: "easter", tooltip: "Happy Easter", accentColor: "#EC4899",
      variants: [
      // Bunny X with floppy rabbit ears
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><ellipse cx="9.2" cy="5.2" rx="1.8" ry="3.8" transform="rotate(-10 9.2 5.2)" fill="#F8FAFC" stroke="#94A3B8" stroke-width="0.6"/><ellipse cx="9.2" cy="5.4" rx="0.8" ry="2.4" transform="rotate(-10 9.2 5.4)" fill="#F472B6"/><path d="M13.5 8.2C13.8 5.2 15.8 3.2 17.5 4.2C18.5 4.8 17.2 7.2 15.2 8.4" fill="#F8FAFC" stroke="#94A3B8" stroke-width="0.6"/><path d="M6.5 8.5L17.5 20M17.5 8.5L6.5 20" stroke="#38BDF8" stroke-width="3.2" stroke-linecap="round"/></svg>',
      // X hugging a painted Easter egg
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6.5 7.5L17.5 19.5M17.5 7.5L6.5 19.5" stroke="#38BDF8" stroke-width="3.2" stroke-linecap="round"/><ellipse cx="12" cy="13.5" rx="3.6" ry="4.6" fill="#C084FC" stroke="#F5F3FF" stroke-width="0.8"/><path d="M8.6 13.2l1.7-1.5 1.7 1.5 1.7-1.5 1.7 1.5" stroke="#FDE68A" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>'
      ] },
    { id: "earth-day", tooltip: "Earth Day", accentColor: "#22C55E",
      variants: [
      // Eco X sprouting green leaves
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12 8.5V4.5" stroke="#22C55E" stroke-width="1.8" stroke-linecap="round"/><path d="M12 5.5C12 3.2 15.5 2.5 16.5 4.5C15.5 6.5 12 6.2 12 5.5Z" fill="#22C55E"/><path d="M12 6.5C12 4.5 8.8 3.8 8 5.6C8.8 7.4 12 7.2 12 6.5Z" fill="#4ADE80"/><path d="M6.5 8.5L17.5 20M17.5 8.5L6.5 20" stroke="#38BDF8" stroke-width="3.2" stroke-linecap="round"/></svg>'
      ] },
    { id: "dna-day", tooltip: "Celebrating DNA Day", accentColor: "#10B981",
      variants: [
      // Bio-X shaped as a double helix with base-pair rungs
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6 5C8.5 9 15.5 15 18 19M18 5C15.5 9 8.5 15 6 19" stroke="#38BDF8" stroke-width="3" stroke-linecap="round"/><line x1="8" y1="7.5" x2="16" y2="7.5" stroke="#34D399" stroke-width="1.6" stroke-linecap="round"/><line x1="8" y1="16.5" x2="16" y2="16.5" stroke="#FBBF24" stroke-width="1.6" stroke-linecap="round"/></svg>'
      ] },
    { id: "independence-day", tooltip: "Happy 4th of July", accentColor: "#EF4444",
      variants: [
      // Patriotic X wearing a red, white and blue top hat
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6.5 8.5L17.5 20M17.5 8.5L6.5 20" stroke="#38BDF8" stroke-width="3.2" stroke-linecap="round"/><rect x="8.2" y="2.5" width="7.6" height="4.8" rx="1" fill="#EF4444"/><rect x="8.2" y="5" width="7.6" height="2.2" fill="#1D4ED8"/><rect x="6.5" y="6.8" width="11" height="1.6" rx="0.8" fill="#F8FAFC" stroke="#94A3B8" stroke-width="0.6"/><circle cx="12" cy="6.1" r="0.8" fill="#F8FAFC"/></svg>'
      ] },
    { id: "qixi-festival", tooltip: "Happy Qixi Festival", accentColor: "#EC4899",
      variants: [
      // Qixi X with two magpies meeting above it
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6.5 8.5L17.5 20M17.5 8.5L6.5 20" stroke="#38BDF8" stroke-width="3.2" stroke-linecap="round"/><path d="M3.8 6.2C5 4 7.4 3.8 9 5.2L11 4.4 9.6 6.8C8 8 5.2 8 3.8 6.2Z" fill="#1E293B" stroke="#F472B6" stroke-width="0.8" stroke-linejoin="round"/><path d="M20.2 6.2C19 4 16.6 3.8 15 5.2L13 4.4 14.4 6.8C16 8 18.8 8 20.2 6.2Z" fill="#1E293B" stroke="#F472B6" stroke-width="0.8" stroke-linejoin="round"/><circle cx="12" cy="2.6" r="0.9" fill="#F472B6"/></svg>'
      ] },
    { id: "mid-autumn-festival", tooltip: "Happy Mid-Autumn Festival", accentColor: "#D97706",
      variants: [
      // X in front of a glowing full moon
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="12" cy="12" r="9.2" fill="#FEF3C7" stroke="#F59E0B" stroke-width="1"/><path d="M7 7.5L17 17.5M17 7.5L7 17.5" stroke="#38BDF8" stroke-width="3.2" stroke-linecap="round"/><circle cx="17.6" cy="5.8" r="0.9" fill="#FBBF24"/></svg>',
      // X holding a round mooncake with a petal pattern
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6.5 6.5L17.5 18.5M17.5 6.5L6.5 18.5" stroke="#38BDF8" stroke-width="3.2" stroke-linecap="round"/><circle cx="12" cy="13" r="4.6" fill="#B45309" stroke="#FDE68A" stroke-width="0.9"/><path d="M12 9.8v6.4M8.8 13h6.4M9.8 10.8l4.4 4.4M14.2 10.8l-4.4 4.4" stroke="#FDE68A" stroke-width="0.8" stroke-linecap="round"/></svg>'
      ] },
    { id: "nobel-week", tooltip: "Nobel Prize Week", accentColor: "#D97706",
      variants: [
      // X wearing a gold medal on a ribbon
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6.5 5.5L17.5 17.5M17.5 5.5L6.5 17.5" stroke="#38BDF8" stroke-width="3.2" stroke-linecap="round"/><path d="M8.4 12.5L12 17.2 15.6 12.5" stroke="#F43F5E" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="18.6" r="3.2" fill="#FBBF24" stroke="#B45309" stroke-width="0.9"/><path d="M12 16.9l.5 1.1 1.2.1-.9.8.3 1.2-1.1-.6-1.1.6.3-1.2-.9-.8 1.2-.1z" fill="#B45309"/></svg>'
      ] },
    { id: "halloween", tooltip: "Happy Halloween", accentColor: "#EA580C",
      variants: [
      // Witch-hat X with a gold buckle band
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6.5 9.5L17.5 21M17.5 9.5L6.5 21" stroke="#A78BFA" stroke-width="3.2" stroke-linecap="round"/><path d="M12 1.5L16.4 8.2H7.6Z" fill="#6D28D9"/><rect x="5.6" y="7.8" width="12.8" height="1.9" rx="0.95" fill="#4C1D95"/><rect x="10.4" y="6.4" width="3.2" height="1.5" fill="#FBBF24"/></svg>',
      // X in front of a little pumpkin with a green stem
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><ellipse cx="12" cy="13.2" rx="7.2" ry="6" fill="#F97316"/><path d="M12 7.4V5" stroke="#16A34A" stroke-width="1.8" stroke-linecap="round"/><path d="M7.5 9.5L16.5 18.5M16.5 9.5L7.5 18.5" stroke="#1E293B" stroke-width="3.2" stroke-linecap="round"/></svg>'
      ] },
    { id: "thanksgiving", tooltip: "Happy Thanksgiving", accentColor: "#D97706",
      variants: [
      // X with an autumn leaf on its top-left arm
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6.5 8.5L17.5 20M17.5 8.5L6.5 20" stroke="#38BDF8" stroke-width="3.2" stroke-linecap="round"/><path d="M3.6 8.6C3.2 4.6 6.8 2.4 10.4 3.2C10.8 6.8 8 9.6 3.6 8.6Z" fill="#EA580C"/><path d="M4.2 8L9 4" stroke="#7C2D12" stroke-width="0.8" stroke-linecap="round"/></svg>',
      // X wearing an acorn cap
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6.5 8.5L17.5 20M17.5 8.5L6.5 20" stroke="#38BDF8" stroke-width="3.2" stroke-linecap="round"/><ellipse cx="12" cy="6.6" rx="4.6" ry="3.2" fill="#92400E"/><rect x="11.2" y="2.4" width="1.6" height="2" rx="0.8" fill="#78350F"/><path d="M8.4 5.8h7.2M8.6 7.2h6.8" stroke="#D97706" stroke-width="0.7" stroke-linecap="round"/></svg>'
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
