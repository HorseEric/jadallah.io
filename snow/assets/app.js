/* Snow forecast, main page. Vanilla JS, no dependencies.
   MOUNTAINS: data/sites.json lists the mountains (CONTRACT.md "MAMMOTH PAGE CONTRACT"). Two or more ready ones are
   shown as tabs; the choice is kept in the URL as ?m=<id> (the default mountain has no ?m). Without sites.json the
   page reads the un-prefixed files, as it always did: data/forecast.json, data/obs.json and data/scoreboard_live.json
   (data/scoreboard.json as a fallback). Everything about a mountain (names, time zone, which point is summit / mid /
   base, odds thresholds, credits, caveats) is read from its JSON; the only built-in mountain facts are the defaults
   in SV below, used when the JSON carries none (files written before the second mountain existed).
   ?sample=1 reads sample/ instead; ?sample=<name> reads sample/<name>/ (see tools/make_sample.py).

   THE HEADLINE NUMBER is the NIGHT window of each ski day (4 pm the day before to 9 am, "by first chair"):
   points[].ski_days[].night.snow_in, with p10..p90 as the likely range and night.p_snow_ge as the odds.
   The DAY window (9 am to 4 pm, "while you ski") is always the secondary number. Every repeated number on
   this page is read from those two blocks of the summit / mid / base points, never from best_day text.
   Clock labels come from the JSON (ski_days[].night.label / .day.label, windows.*.local) or from Intl.
   If windows.ok is not true the page falls back to the older 24 h totals and says so in a banner.
   Numbers are shown as the JSON gives them. Everything from JSON is written with textContent. */
(function () {
  'use strict';

  /* The built-in mountain: what the page assumes when neither sites.json nor forecast.json "mountain" says otherwise. */
  var SV = { id: 'sun_valley', name: 'Sun Valley', mountain: 'Bald Mountain', short: 'Baldy', region: 'Idaho', timeZone: 'America/Boise', group: 'baldy',
    avalanche: 'Sawtooth Avalanche Center' };
  var LOC = { dataDir: 'data', sampleDir: 'sample', timeZone: SV.timeZone, staleHours: 30 };
  var M = null;                    // the mountain on screen: see mtnProfile()
  var DETAILS = 'details.html';
  var SVGNS = 'http://www.w3.org/2000/svg';
  var uid = 0, CLOCK = null, QS = '';
  function nowMs() { return CLOCK !== null ? CLOCK : Date.now(); }
  function str(v) { return typeof v === 'string' && v ? v : null; }
  /* One mountain as the page uses it. `site` is its sites.json entry (or null), `fc` its forecast.json (or null).
     builtin = Sun Valley: only then do the page's own Sun Valley sentences apply; any other mountain gets its
     caveats from its JSON (forecast.json trust[] and page_text{}) or neutral words. */
  function mtnProfile(site, fc) {
    var m = fc && fc.mountain && typeof fc.mountain === 'object' ? fc.mountain : {};
    site = site || {};
    var id = str(m.id) || str(site.id) || SV.id, builtin = id === SV.id;
    function pick(k) { return str(m[k]) || str(site[k]) || (builtin ? SV[k] : null); }
    var p = { id: id, builtin: builtin, name: pick('name') || id, mountain: pick('mountain') || pick('name') || id, region: pick('region') };
    p.short = pick('short') || p.mountain;
    p.place = pick('place') || [p.name, p.region].filter(Boolean).join(', ');
    p.timeZone = str(m.timezone) || str(site.timezone) || (builtin ? SV.timeZone : 'UTC');
    p.roles = m.roles && typeof m.roles === 'object' ? m.roles : null;
    p.group = str(m.point_group) || (builtin ? SV.group : 'mountain');
    return p;
  }
  /* Sentences that state a finding about one mountain. Sun Valley's are built in (its JSON predates this);
     another mountain supplies its own in forecast.json page_text{} or gets the neutral wording. */
  var TEXT = {
    temp_est: ['Model temperatures, typically off by 4 to 5 \u00b0F. There is no thermometer on Baldy.', 'Model temperatures, not yet checked against a thermometer here.'],
    wind_est: ['Wind is a model estimate, never checked on Baldy.', 'Wind is a model estimate, not yet checked against a sensor here.'],
    rain_est: ['The rain/snow split at the base has never been checked.', 'The rain/snow split at the base has never been checked.'],
    big_odds_est: ['Very few nights this big exist to check it against.', 'Very few nights this big exist to check it against.'],
    day_range_untested: ['In testing this range was too narrow.', 'This range has not been tested here.'],
    score_none: ['Tested on past winters at nearby snow gauges, not on Baldy.', 'Not yet graded on this mountain.'],
    score_24h: ['That test is on 24 h water totals at nearby gauges, not on first-chair snow on Baldy.', 'That test is on 24 h water totals at nearby gauges, not on first-chair snow on the mountain.']
  };
  function txt(key) {
    var o = state.fc && state.fc.page_text && str(state.fc.page_text[key]);
    return o || TEXT[key][M && M.builtin ? 0 : 1];
  }

  /* ---------- tiny DOM helpers ---------- */
  function add(node, kids) {
    for (var i = 0; i < kids.length; i++) {
      var k = kids[i];
      if (k === null || k === undefined || k === false) continue;
      if (Array.isArray(k)) add(node, k);
      else node.appendChild(typeof k === 'object' ? k : document.createTextNode(String(k)));
    }
    return node;
  }
  function setAttrs(node, attrs) {
    if (!attrs) return node;
    Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'text') node.textContent = v;
      else if (k === 'on') Object.keys(v).forEach(function (ev) { node.addEventListener(ev, v[ev]); });
      else node.setAttribute(k, v === true ? '' : v);
    });
    return node;
  }
  function h(tag, attrs) { return add(setAttrs(document.createElement(tag), attrs), Array.prototype.slice.call(arguments, 2)); }
  function s(tag, attrs) { return add(setAttrs(document.createElementNS(SVGNS, tag), attrs), Array.prototype.slice.call(arguments, 2)); }
  function $(id) { return document.getElementById(id); }
  function fill(id, kids) { var n = $(id); if (!n) return; n.textContent = ''; add(n, [kids]); }
  function na(msg) { return h('p', { class: 'na', text: msg || 'Not available yet.' }); }

  /* ---------- formatting ---------- */
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function get(o, path) {
    var parts = path.split('.');
    for (var i = 0; i < parts.length; i++) { if (o === null || o === undefined) return undefined; o = o[parts[i]]; }
    return o;
  }
  function fmtSnow(v) {              // inches of snow, the way a skier says it
    if (!isNum(v)) return '\u2013';
    if (v < 0.05) return '0';
    if (v < 2) return String(Math.round(v * 10) / 10);
    return String(Math.round(v));
  }
  function fmtFt(v) { return isNum(v) ? Math.round(v).toLocaleString('en-US') + ' ft' : '\u2013'; }
  function fmtPct(p) { return isNum(p) ? Math.round(p * 100) + '%' : '\u2013'; }
  function fmtRange(q) {
    if (!q || !isNum(q.p10) || !isNum(q.p90)) return null;
    var a = fmtSnow(q.p10), b = fmtSnow(q.p90);
    return a === b ? a : a + ' to ' + b;
  }
  function parseDate(str) {
    if (typeof str !== 'string') return null;
    var d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(str) ? str + 'T00:00:00Z' : str);
    return isNaN(d.getTime()) ? null : d;
  }
  function ms(str) { var d = parseDate(str); return d ? d.getTime() : null; }
  function fmtDay(str, opts) {       // a calendar date, no time-zone shift
    var d = parseDate(str);
    if (!d) return str || '\u2013';
    var o = { timeZone: 'UTC' };
    Object.keys(opts).forEach(function (k) { o[k] = opts[k]; });
    return d.toLocaleDateString('en-US', o);
  }
  function fmtWhen(str, opts) {      // an instant, on the mountain's clock
    var d = parseDate(str);
    if (!d) return null;
    var o = { timeZone: LOC.timeZone };
    Object.keys(opts).forEach(function (k) { o[k] = opts[k]; });
    try { return d.toLocaleString('en-US', o); } catch (e) { return d.toUTCString(); }
  }
  var W_FULL = { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' };
  function fmtHour(iso) {            // "9 AM", "8:30 AM": the minutes only when there are some
    var d = parseDate(iso);
    if (!d) return null;
    var hm = fmtWhen(iso, { hour: 'numeric', minute: '2-digit' });
    return hm ? hm.replace(':00', '') : null;
  }
  function boiseDate(t) {            // YYYY-MM-DD on the mountain's calendar
    try { return new Date(t).toLocaleDateString('en-CA', { timeZone: LOC.timeZone }); } catch (e) { return new Date(t).toISOString().slice(0, 10); }
  }
  function fmtClock(str) {           // "10:09 AM", with the weekday when it is not today
    var d = parseDate(str);
    if (!d) return null;
    var o = { hour: 'numeric', minute: '2-digit' };
    if (boiseDate(d.getTime()) !== boiseDate(nowMs())) o.weekday = 'short';
    return fmtWhen(str, o);
  }
  function fmtSpan(a, b) {           // "Fri 8 pm to Sat 8 pm MST"
    function part(str, zone) {
      var d = parseDate(str), o = {};
      if (!d) return null;
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: LOC.timeZone, weekday: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short' })
          .formatToParts(d).forEach(function (x) { o[x.type] = x.value; });
      } catch (e) { return null; }
      return { text: o.weekday + ' ' + o.hour + (o.minute && o.minute !== '00' ? ':' + o.minute : '') + ' ' + String(o.dayPeriod || '').toLowerCase(), zone: o.timeZoneName || '' };
    }
    var x = part(a), y = part(b);
    if (x && y) return x.text + (x.zone !== y.zone ? ' ' + x.zone : '') + ' to ' + y.text + ' ' + y.zone;
    if (y) return 'until ' + y.text + ' ' + y.zone;
    if (x) return 'from ' + x.text + ' ' + x.zone;
    return null;
  }
  function ago(str) {
    var d = parseDate(str);
    if (!d) return null;
    var hrs = (nowMs() - d.getTime()) / 36e5;
    if (hrs < 0) return null;
    if (hrs < 1) return Math.max(1, Math.round(hrs * 60)) + ' min ago';
    if (hrs < 48) return Math.round(hrs) + ' h ago';
    return Math.round(hrs / 24) + ' days ago';
  }
  function safeUrl(u) {
    if (typeof u !== 'string' || !u) return null;
    try {
      var x = new URL(u, document.baseURI);
      return (x.protocol === 'https:' || x.protocol === 'http:' || x.protocol === 'file:') ? x.href : null;
    } catch (e) { return null; }
  }
  function cap(t) { return t ? t.charAt(0).toUpperCase() + t.slice(1) : t; }
  function getJSON(url) {
    if (!url) return Promise.resolve(null);
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) return null;
      return r.json().catch(function () { return null; });
    }).catch(function () { return null; });
  }

  /* ---------- the forecast, as this page uses it ---------- */
  function freshState(compact) {
    return { fc: null, obs: null, pts: [], roleOf: {}, win: false, days: [], byLead: {}, rank: {}, bestLead: null, heroLead: null, sel: null, axis: null, maxAll: 0, quiet: false, compact: !!compact };
  }
  var state = freshState(false);
  var HASH_DONE = false;             // a #trust-... address is scrolled to once per page load, after the items exist

  function byLeadIn(list, lead) {
    list = Array.isArray(list) ? list : [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].lead_day === lead) return list[i];
    return null;
  }
  /* One record per point and day: { night, day, total }. In the 24 h fallback "night" is the old 24 h block and
     the other two are null, so the page still draws (under a banner that says what the numbers are). */
  function rec(pt, lead) {
    if (!pt) return null;
    if (state.win) return byLeadIn(pt.ski_days, lead);
    var d = byLeadIn(pt.days, lead);
    return d ? { night: d, day: null, total: null } : null;
  }
  function build(fc) {
    state.fc = fc;
    // The three mountain points: the pids named in mountain.roles, else every point of the mountain's group. Highest first.
    var all = (Array.isArray(fc.points) ? fc.points : []).filter(Boolean), roles = M.roles, rolePid = {};
    if (roles) ['summit', 'mid', 'base'].forEach(function (k) { if (str(roles[k])) rolePid[roles[k]] = k; });
    state.pts = all.filter(function (p) { return roles ? !!rolePid[p.pid] : p.group === M.group; })
      .sort(function (a, b) { return (b.elev_ft || 0) - (a.elev_ft || 0); });
    state.roleOf = {};
    state.pts.forEach(function (p, i) { state.roleOf[p.pid] = rolePid[p.pid] || (i === 0 ? 'summit' : i === state.pts.length - 1 ? 'base' : 'mid'); });
    var summit = state.pts[0];
    state.win = get(fc, 'windows.ok') === true && Array.isArray(fc.ski_days) && fc.ski_days.length > 0 && !!summit && Array.isArray(summit.ski_days);
    var t = nowMs(), today = boiseDate(t);
    var tomorrow = new Date(ms(today) + 864e5).toISOString().slice(0, 10);
    var curIdx = get(fc, 'windows.current_ski_day.index');      // the pipeline's own "today", used when a day has no clock times
    var rk = get(fc, 'best_day.ranking');
    state.rank = {};
    (Array.isArray(rk) ? rk : []).forEach(function (r) { if (r && isNum(r.lead_day)) state.rank[r.lead_day] = r; });
    var src = state.win ? fc.ski_days : (Array.isArray(fc.days) ? fc.days : []);
    state.days = src.filter(function (d) { return d && isNum(d.lead_day); }).map(function (d, idx) {
      var r = state.rank[d.lead_day] || {}, o = { lead: d.lead_day, meta: d };
      if (state.win) {
        o.date = d.ski_date;
        o.nightLabel = get(d, 'night.label') || null;
        o.dayLabel = get(d, 'day.label') || null;
        o.nightEnd = ms(get(d, 'night.end_utc'));
        o.dayEnd = ms(get(d, 'day.end_utc'));
        o.nightStart = ms(get(d, 'night.start_utc'));
        o.over = o.dayEnd !== null ? t >= o.dayEnd : (d.over === true || (isNum(curIdx) && idx < curIdx));
        o.nightDone = o.nightEnd !== null ? t >= o.nightEnd : false;
      } else {
        o.date = d.valid_date;
        o.nightLabel = d.window || null;
        o.dayLabel = null;
        o.over = r.ski_day_over === true;
        o.nightDone = d.ended === true || r.snow_day_ended === true;
      }
      o.today = o.date === today;
      o.tomorrow = o.date === tomorrow;
      return o;
    }).sort(function (a, b) { return a.lead - b.lead; });
    state.byLead = {};
    state.days.forEach(function (d) { state.byLead[d.lead] = d; });

    // The headline day is the NEXT FIRST CHAIR: today's until about noon (3 h after the night ends), then tomorrow's.
    var open = state.days.filter(function (d) { return !d.over; }), hero = open[0] || null;
    if (hero && open[1] && (state.win ? (hero.nightEnd !== null && t >= hero.nightEnd + 3 * 36e5) : hero.nightDone)) hero = open[1];
    state.heroLead = hero ? hero.lead : null;
    // best day ahead: highest score from the headline day on
    var best = null;
    state.days.forEach(function (d) {
      var r = state.rank[d.lead];
      if (!r || !isNum(r.score) || d.over || !hero || d.lead < hero.lead) return;
      if (best === null || r.score > state.rank[best].score) best = d.lead;
    });
    state.bestLead = best;

    // one inch scale for the week (summit) and one blanket scale for the mountain (all three points)
    var maxV = 0, maxAll = 0, maxMid = 0;
    state.days.forEach(function (d) {
      state.pts.forEach(function (p, i) {
        var x = rec(p, d.lead);
        ['night', 'day'].forEach(function (w) {
          var q = x && x[w] && x[w].snow_in;
          if (q && isNum(q.p90)) { if (w === 'night') maxAll = Math.max(maxAll, q.p90); if (i === 0) maxV = Math.max(maxV, q.p90); }
          if (i === 0 && w === 'night' && q && isNum(q.p50)) maxMid = Math.max(maxMid, q.p50);
        });
      });
      var n = nwsNight(summit, d.lead);
      if (n !== null) maxV = Math.max(maxV, n);
    });
    var step = maxV <= 9 ? 3 : maxV <= 24 ? 6 : maxV <= 60 ? 12 : 24;
    state.axis = { step: step, top: Math.max(step * 2, Math.ceil(maxV / step - 1e-9) * step) };
    state.maxAll = maxAll;
    state.quiet = maxMid < 0.5;          // no real snow on any morning this week
    if (state.quiet) state.bestLead = null;   // nothing to rank on snow: no day is flagged best
  }
  var ROLE_LABEL = { summit: 'Summit', mid: 'Mid', base: 'Base' };
  function label(p) { return ROLE_LABEL[state.roleOf[p.pid]] || p.name || p.pid; }
  function isLow(lead) {
    var x = rec(state.pts[0], lead), n = x && x.night, r = state.rank[lead];
    if (n && n.confidence === 'low') return true;
    if (n && Array.isArray(n.flags) && n.flags.indexOf('long_lead_low_skill') >= 0) return true;
    if (!state.win && lead > 5) return true;
    return !!(r && r.confidence === 'low');
  }
  /* NWS, shown beside ours. Missing or flagged: every lookup returns null and the page simply leaves it out. */
  function nwsPoint(pt) {
    var n = state.fc && state.fc.nws;
    if (!state.win || !n || n.ok !== true || !pt) return null;
    var list = Array.isArray(n.points) ? n.points : [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].pid === pt.pid) return list[i];
    return null;
  }
  function nwsWin(pt, lead, w) {
    var p = nwsPoint(pt), d = p && byLeadIn(p.ski_days, lead);
    return d && d[w] ? d[w] : null;
  }
  function nwsNight(pt, lead) {          // a number only when NWS covers the whole night
    var x = nwsWin(pt, lead, 'night');
    return x && x.complete === true && isNum(x.snow_in) ? x.snow_in : null;
  }
  function baseRain(lead) {              // rain at the base: the base point's own snow share, night first
    var base = state.pts[state.pts.length - 1], x = rec(base, lead) || {};
    var a = get(x, 'night.pct_snow'), b = get(x, 'day.pct_snow');
    var vals = [a, b].filter(isNum), min = vals.length ? Math.min.apply(null, vals) : null;
    var when = isNum(a) && a < 0.85 ? 'night' : isNum(b) && b < 0.85 ? 'day' : null;
    var both = isNum(a) && a < 0.85 && isNum(b) && b < 0.85;
    var words = both ? 'before first chair and while the lifts run' : when === 'night' ? 'before first chair' : when === 'day' ? 'while the lifts run' : null;
    return { night: isNum(a) ? a : null, day: isNum(b) ? b : null, min: min, when: when, words: words };
  }

  /* ---------- drawn icons (24 px grid, one stroke, currentColor) ---------- */
  var ICON = {
    flake: 'M12 2.5v19M3.8 7.25l16.4 9.5M3.8 16.75l16.4-9.5M9.6 4.4L12 6.6l2.4-2.2M9.6 19.6L12 17.4l2.4 2.2M4.2 10.4l3.1-.9-.8-3.1M19.8 13.6l-3.1.9.8 3.1M4.2 13.6l3.1.9-.8 3.1M19.8 10.4l-3.1-.9.8-3.1',
    wind: 'M2.5 8.5h10.2a2.6 2.6 0 1 0-2.5-3.3M2.5 12.5h15.6a2.9 2.9 0 1 1-2.8 3.7M2.5 16.5h7.2a2.3 2.3 0 1 1-2.2 3',
    temp: 'M10 13.6V5a2 2 0 0 1 4 0v8.6a4.2 4.2 0 1 1-4 0zM12 9.5v6M12 15.7a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z',
    rain: 'M12 3.2c3.2 4.1 5.6 7.4 5.6 10.6a5.6 5.6 0 0 1-11.2 0c0-3.2 2.4-6.500 5.6-10.6zM9.3 14.4a2.8 2.8 0 0 0 2.2 2.7',
    up: 'M4 17l6-6 4 3.500 6-7.500M15.500 7H20v4.500',
    down: 'M4 7l6 6 4-3.500 6 7.500M15.500 17H20v-4.500',
    fresh: 'M3 18.500c2.500-2.600 5-2.600 7.500 0s5 2.600 7.500 0 2.200-1.600 3-1.900M12 3.500v9M8.200 5.700l7.600 4.600M8.200 10.300l7.600-4.600',
    stake: 'M9.500 3h5v15.500h-5zM9.500 6.500h2.200M9.500 9.500h2.200M9.500 12.500h2.200M9.500 15.500h2.200M3 18.500c3-1.400 5-1.400 6.500 0M14.500 18.500c2-1.400 4-1.400 6.500 0M3 21h18',
    ruler: 'M8 2.500h8v19H8zM8 6.500h3.500M8 10.500h5M8 14.500h3.500M8 18.500h5',
    moon: 'M19.500 14.200A8 8 0 0 1 9.800 4.500a8 8 0 1 0 9.700 9.700zM15.500 3.500v3M14 5h3',
    clock: 'M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17zM12 7.500V12l3 2',
    range: 'M2.500 12h19M2.500 9.500v5M21.500 9.500v5M7 8.500h9v7H7zM11 6v12',
    lifts: 'M2.500 6.500l19-3M7 5.800v4M5 9.800h4v4.200H5zM16 4.400v6M14 10.400h4v4.200h-4zM3 20.500h18',
    nws: 'M4 20.500h16M6 20.500V10M18 20.500V10M12 20.500V10M3.500 10L12 3.500l8.500 6.500z',
    slide: 'M2.500 20.500h19L13 4.500 9.600 10.600 7.600 9 2.500 20.500zM13 11v4.200M13 17.600v.2',
    warn: 'M12 3.500L21.500 20h-19zM12 9.500v5M12 17.200v.600',
    star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.700 1-5.800-4.300-4.100 5.900-.800z',
    sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.500v2.500M12 19v2.500M2.500 12H5M19 12h2.500M5.300 5.300l1.800 1.800M16.900 16.900l1.800 1.800M5.300 18.700l1.800-1.800M16.900 7.100l1.800-1.800'
  };
  function icon(name) {
    return s('svg', { class: 'ico', viewBox: '0 0 24 24', width: 24, height: 24, 'aria-hidden': 'true', focusable: 'false' }, s('path', { d: ICON[name] }));
  }
  /* Day picture: a cloud with one to three flakes by the night's amount, a bare cloud when no new snow.
     Sky cover is not forecast, so there is never a sun. A drop joins when rain may mix in at the base. */
  function dayIcon(p50, rain) {
    var g = s('svg', { class: 'ico day-ic', viewBox: '0 0 32 32', width: 32, height: 32, 'aria-hidden': 'true', focusable: 'false' });
    if (!isNum(p50) || p50 < 0.5) {
      g.appendChild(s('path', { class: 'thin', d: 'M9.6 22a5 5 0 0 1 .5-10 7 7 0 0 1 13.4 1.8 4.2 4.2 0 0 1-.8 8.2z' }));
      return g;
    }
    g.appendChild(s('path', { d: 'M9.6 18.5a5 5 0 0 1 .5-10 7 7 0 0 1 13.4 1.8 4.2 4.2 0 0 1-.8 8.2z' }));
    var n = p50 >= 6 ? 3 : p50 >= 2 ? 2 : 1, xs = n === 3 ? [10, 16, 22] : n === 2 ? [12.5, 19.5] : [16];
    xs.forEach(function (x, i) {
      var y = 24.5 + (n === 3 && i === 1 ? 2 : 0);
      if (rain && i === xs.length - 1 && n > 1) g.appendChild(s('path', { class: 'fl', d: 'M' + x + ' ' + (y - 3) + 'c1.500 1.900 2.200 3 2.200 4a2.200 2.200 0 0 1-4.400 0c0-1 .7-2.100 2.200-4z' }));
      else g.appendChild(s('path', { class: 'fl', d: 'M' + x + ' ' + (y - 2.4) + 'v4.8M' + (x - 2.1) + ' ' + (y - 1.2) + 'l4.2 2.4M' + (x - 2.1) + ' ' + (y + 1.2) + 'l4.2-2.4' }));
    });
    return g;
  }
  /* A small "est." mark. A tap goes to the matching item of "How much to trust this" and opens it (the reason is written there,
     so a phone, which shows no tooltip, loses nothing). */
  function est(title, key) {
    return h('a', { class: 'est', href: '#trust' + (key ? '-' + key : ''), 'aria-label': 'estimate: why', title: (title || 'An estimate, not a measurement.') + ' See \u201cHow much to trust this\u201d.', text: 'est.',
      on: { click: function (ev) {
        var el = (key && $('trust-' + key)) || $('trust');
        if (!el) return;
        ev.preventDefault();
        if (el.tagName === 'DETAILS') el.open = true;
        el.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
        el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
      } } });
  }
  function withEst(text, title, key) {      // the mark is tied to the last word so it never wraps alone
    var t = String(text), i = t.lastIndexOf(' ');
    return [i < 0 ? '' : t.slice(0, i + 1), h('span', { class: 'nowrap' }, t.slice(i + 1), '\u00a0', est(title, key))];
  }
  function pips(conf) {
    var i = ['low', 'medium', 'high'].indexOf(conf) + 1;
    if (i < 1) return null;
    var box = h('span', { class: 'pips', role: 'img', 'aria-label': 'Confidence ' + conf });
    for (var k = 1; k <= 3; k++) box.appendChild(h('span', { class: k <= i ? 'on' : '' }));
    return box;
  }
  function rand(seed) { var x = seed * 9301 + 49297; return function () { x = (x * 9301 + 49297) % 233280; return x / 233280; }; }
  function hatch(defs, id, soft) {
    defs.appendChild(s('pattern', { id: id, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
      s('rect', { width: 6, height: 6, class: 'hatch-bg' }), s('line', { x1: 0, y1: 0, x2: 0, y2: 6, class: soft ? 'hatch-ln soft' : 'hatch-ln' })));
  }

  /* ---------- issued line and warnings ---------- */
  function renderIssued(fc) {
    var stamp = fc.generated_utc || fc.init_utc, when = fmtWhen(stamp, W_FULL), bits = [];
    bits.push(when ? 'Issued ' + when + (ago(stamp) ? ' (' + ago(stamp) + ')' : '') : 'Issue time not available');
    var init = parseDate(fc.init_utc);
    if (init) bits.push('from the ' + ('0' + init.getUTCHours()).slice(-2) + 'Z model runs of ' + fmtDay(fc.init_utc.slice(0, 10), { month: 'short', day: 'numeric' }));
    $('issued').textContent = bits.join(', ') + '.';

    var warn = [], d = parseDate(stamp);
    if (d) {
      var hrs = (nowMs() - d.getTime()) / 36e5;
      if (hrs > LOC.staleHours) warn.push(['Out of date.', 'This forecast is ' + Math.round(hrs) + ' hours old. The daily update has not arrived; the days below may be wrong.']);
    }
    if (!state.win) {
      var kind = get(fc, 'windows.legacy_24h.label') || get(fc, 'days.0.kind') || '24 h totals';
      warn.push(['First-chair numbers are missing from this run.', 'The amounts below are the older ' + kind + ' totals, not the snow from the afternoon before to first chair.']);
    }
    var bad = (Array.isArray(fc.sources) ? fc.sources : []).filter(function (x) { return x && x.ok === false; });
    if (typeof fc.ended_note === 'string' && fc.ended_note) warn.push(['Note:', fc.ended_note]);
    // A missing source on its own is one small line under the issue time; with a bigger warning it joins the banner.
    var missText = bad.length ? bad.map(function (x) { return x.name + (x.note ? ' (' + x.note + ')' : ''); }).join(', ') + '.' : null, miss = $('missing');
    if (missText && warn.length) warn.push(['Missing from this run:', missText]);
    if (miss) { miss.textContent = ''; miss.hidden = !(missText && !warn.length); if (!miss.hidden) add(miss, [h('strong', { text: 'Missing from this run: ' }), missText]); }
    var b = $('banner');
    b.textContent = '';
    if (warn.length) b.appendChild(h('div', { class: 'warn' }, warn.map(function (w) { return h('p', null, h('strong', { text: w[0] + ' ' }), w[1]); })));
    b.hidden = !warn.length;
  }
  /* Active National Weather Service alerts: one compact line each, with their hours and a link. */
  function renderAlerts(fc) {
    var box = $('alerts'), n = fc.nws, t = nowMs();
    box.textContent = '';
    var list = n && n.ok === true && n.alerts_ok !== false && Array.isArray(n.alerts) ? n.alerts : [];
    list = list.filter(function (a) { var e = a && ms(a.ends || a.expires); return a && a.event && (e === null || e > t); });
    list.forEach(function (a) {
      var span = fmtSpan(a.onset, a.ends), url = safeUrl(a.link) || safeUrl(n.link);
      box.appendChild(h('p', { class: 'alert' }, icon('warn'),
        h('span', { class: 'alert-t' }, h('b', { text: a.event }), span ? h('span', { class: 'alert-w', text: span }) : null,
          typeof a.what === 'string' && a.what ? h('span', { class: 'alert-x', title: a.what, text: a.what }) : null),
        url ? h('a', { class: 'alert-a', href: url, rel: 'noopener', text: (typeof a.link_text === 'string' && a.link_text) || 'National Weather Service' }) : h('span', { class: 'alert-a', text: 'National Weather Service' })));
    });
    box.hidden = !list.length;
  }

  /* ---------- hero: the answer ---------- */
  function oddsFor(n) {              // the odds worth quoting for a night: the first threshold near its middle amount
    var p = n && n.p_snow_ge, m = get(n || {}, 'snow_in.p50');
    if (!p || !isNum(m)) return null;
    var k = m >= 4 ? '6' : m >= 1.5 ? '3' : '1';
    // A forecast that carries thresholds above 12 in (a mountain of big storms) is quoted further up its own ladder.
    if (oddsKeys(p).some(function (x) { return Number(x) > 12; })) {
      oddsKeys(p).forEach(function (x) { var v = Number(x); if (v >= 12 && m >= v * 0.75 && isNum(p[x])) k = x; });
    }
    return isNum(p[k]) ? { k: k, p: p[k] } : null;
  }
  /* A threshold from windows.odds_untested_from_in up (12 in or more only) is not confirmed by the hindcast: wherever
     it is quoted it carries the est. mark. The answer quotes 12 in or more only for a forecast that carries
     thresholds above 12 in, so a page without them never shows this mark in the answer. */
  function oddsUntested(k) {
    var from = get(state.fc || {}, 'windows.odds_untested_from_in');
    if (!isNum(from)) from = 12;
    return Number(k) >= from && Number(k) >= 12;
  }
  function oddsKeys(p) {             // the thresholds a block carries, smallest first: "1", "3", "6", "12" (+ "18", "24" ...)
    return Object.keys(p || {}).filter(function (k) { return isNum(Number(k)) && Number(k) > 0; }).sort(function (a, b) { return Number(a) - Number(b); });
  }
  /* The measured first-chair numbers: the snow stake where there is one, else obs.json "measured" (same three
     blocks since_4pm / last_night / last_day from another instrument, with its own words). */
  function measuredSrc() { var o = state.obs || {}; return o.stake || o.measured || null; }
  function onStake() { var o = state.obs || {}; return o.stake ? 'on the stake' : (o.measured && str(o.measured.where_words)) || 'on the stake'; }
  function stakeNight(d) {           // the stake's measured total for that ski day's night, when it has one
    var ln = get(measuredSrc() || {}, 'last_night');
    return state.win && d && ln && ln.ski_date === d.date && ln.usable !== false && isNum(ln.snow_in) ? ln : null;
  }
  function dayName(d, long) { return d.today ? 'today' : d.tomorrow ? 'tomorrow' : fmtDay(d.date, { weekday: long ? 'long' : 'short' }); }
  /* The day window in a few words: "+0.7", "up to 1.7" when the middle is nothing but the top is not, "none". */
  function dayPlus(dq, low) {
    if (!dq || !isNum(dq.p50)) return null;
    if (dq.p50 < 0.05) return isNum(dq.p90) && dq.p90 >= 0.5 ? 'up to ' + fmtSnow(dq.p90) : 'none';
    return (low ? '~' : '+') + fmtSnow(dq.p50);
  }
  function stakeSoFar(d) {            // the board's reading for a night still under way, when it is a current one
    var s4 = get(measuredSrc() || {}, 'since_4pm');
    if (!state.win || !d || d.nightDone || !s4 || s4.usable === false || s4.current === false || !isNum(s4.snow_in)) return null;
    return d.nightStart !== null && ms(s4.since_utc) === d.nightStart ? s4 : null;
  }
  /* The largest words on the page: the next first chair. The best day ahead is one line under it. */
  function renderAnswer() {
    var lead = state.heroLead, d = state.byLead[lead];
    if (!d) { fill('answer', na(state.days.length ? 'Every ski day in this forecast is over. Waiting for the next update.' : 'Forecast not available yet.')); return; }
    var x = rec(state.pts[0], lead) || {}, n = x.night || {}, q = n.snow_in, dq = get(x, 'day.snow_in'), low = isLow(lead);
    var name = dayName(d, true), measured = d.nightDone ? stakeNight(d) : null, soFar = stakeSoFar(d);
    var amt = q && isNum(q.p50) ? fmtSnow(q.p50) : null;
    var big = state.win ? ['First chair ', h('em', { text: name }), ': '] : [h('em', { text: cap(name) }), ': '];
    if (measured) big.push(h('em', { class: 'nowrap', text: fmtSnow(measured.snow_in) + ' in' }), ' of new snow ' + onStake() + '.');
    else if (amt === null) big.push('no amount yet.');
    else if (amt === '0') big.push('no new snow' + (q && isNum(q.p90) && q.p90 >= 1 ? ' likely.' : '.'));
    else big.push('about ', h('em', { class: 'nowrap', text: amt + ' in' }), ' of new snow' + (d.nightDone ? ' was forecast.' : state.win ? '.' : ' in 24 hours.'));

    var o = oddsFor(n), rng = fmtRange(q), nws = nwsNight(state.pts[0], lead), np = nwsPoint(state.pts[0]), dp = dayPlus(dq, low);
    function item(dt, b, unit, mark) { return h('div', null, h('dt', { text: dt }), h('dd', null, h('b', { text: b }), unit ? h('span', { class: 'unit', text: unit }) : null, mark ? [' ', mark] : null)); }
    var list = [
      measured && amt !== null ? item('Forecast was', amt, ' in' + (rng ? ', ' + rng : '')) : null,
      !measured && rng ? item('Likely range, summit', rng, ' in') : null,
      soFar ? item(cap(onStake()) + ' so far', fmtSnow(soFar.snow_in), ' in' + (fmtClock(soFar.as_of_utc) ? ' at ' + fmtClock(soFar.as_of_utc) : '')) : null,
      !measured && o ? item('Chance of ' + o.k + ' in or more', fmtPct(o.p), null, oddsUntested(o.k) ? est(txt('big_odds_est'), 'odds') : null) : null,
      dp ? item('While you ski', dp, dp === 'none' ? '' : ' in') : null,
      nws !== null ? item('NWS, same night' + (np && isNum(np.cell_elev_ft) ? ', ' + fmtFt(np.cell_elev_ft) : ''), fmtSnow(nws), ' in') : null
    ].filter(Boolean);
    var conf = n.confidence || get(state.rank[lead] || {}, 'confidence');
    if (conf && list.length < 4) list.push(h('div', null, h('dt', { text: 'Confidence' }), h('dd', { class: 'nowrap' }, pips(conf), h('b', { class: 'word', text: cap(conf) }))));

    var b = state.byLead[state.bestLead], bx = b && rec(state.pts[0], b.lead), bq = get(bx || {}, 'night.snow_in.p50'), also;
    if (state.quiet) also = h('p', { class: 'also', text: 'No real snow by first chair on any morning this week.' });
    else if (b && b.lead === lead) also = h('p', { class: 'also' }, icon('star'), h('span', null, 'Also the ', h('b', { text: 'best day ahead' }), ' on this forecast.'));
    else if (b) also = h('p', { class: 'also' }, icon('star'), h('span', null, h('b', { text: 'Best day ahead: ' + cap(dayName(b, true)) }),
      isNum(bq) ? ', about ' + (isLow(b.lead) ? '~' : '') + fmtSnow(bq) + ' in' + (state.win ? ' by first chair' : '') + '. ' : '. ',
      h('button', { type: 'button', class: 'linkish', text: 'See ' + cap(dayName(b, false)), on: { click: function () { select(b.lead, true); } } })));
    fill('answer', [
      h('p', { class: 'kicker' }, h('span', { class: 'kicker-a', text: !state.win ? 'Next ski day' : d.nightDone ? 'This morning' : 'Next first chair' }),
        [fmtDay(d.date, { weekday: 'short', month: 'short', day: 'numeric' }), d.nightLabel ? 'snow from ' + d.nightLabel : null].filter(Boolean).join(' \u00b7 ')),
      h('p', { class: 'big' }, big), h('dl', { class: 'facts' }, list), also
    ]);
  }

  /* ---------- hero: right now (live stake photo and four tiles; or, with no stake camera, the mountain's own instruments) ---------- */
  function tile(ic, lbl, num, unit, sub, mark, old) {
    return h('div', { class: 'tile' + (old ? ' is-old' : '') },
      h('dt', null, icon(ic), h('span', null, lbl)),
      h('dd', null, h('b', { text: num }), h('span', { class: 'unit', text: unit }), mark ? [' ', mark] : null),
      sub ? h('dd', { class: 'tile-s', text: sub }) : null);
  }
  function stationList(obs) {        // "snotel" is Sun Valley's key; "stations" is the same list under a neutral name
    return obs && Array.isArray(obs.snotel) ? obs.snotel : obs && Array.isArray(obs.stations) ? obs.stations : [];
  }
  function renderNow() {
    var box = $('now'), obs = state.obs;
    box.textContent = '';
    var st = obs && obs.stake;
    if (!st) {
      if (obs && !M.builtin) nowPlot(box, obs);
      else box.appendChild(na(M.builtin ? 'Snow stake reading not available yet.' : 'No live measurements from the mountain right now.'));
      return;
    }
    var img = safeUrl(st.snapshot_url), photoClock = fmtClock(st.snapshot_time_utc);
    var frame = h('div', { class: 'photo' });
    if (img) {
      var im = h('img', { src: img, alt: 'Latest picture of the snow stake on ' + M.mountain + (photoClock ? ', ' + photoClock : ''), decoding: 'async', referrerpolicy: 'no-referrer' });
      im.addEventListener('error', function () { frame.textContent = ''; frame.appendChild(na('Camera picture not available right now.')); });
      frame.appendChild(im);
    } else frame.appendChild(na('Camera picture not available yet.'));

    // No thermometer on the mountain: the gauge closest in height to the stake, named.
    var ref = isNum(st.elev_ft) ? st.elev_ft : 8900, g = null;
    stationList(obs).forEach(function (r) {
      if (r && isNum(r.temp_f) && isNum(r.elev_ft) && (!g || Math.abs(r.elev_ft - ref) < Math.abs(g.elev_ft - ref))) g = r;
    });
    /* Four different numbers, picked by where the board is in its day:
       during a night  -> so far tonight | the last finished first chair | last 24 h | temperature
       after first chair -> since first chair (stake total since 4 pm minus the first-chair total) | this morning's first chair | ...
       A reading flagged current: false (camera down) is greyed and dated, never shown as today's. */
    var s4 = st.since_4pm, ln = st.last_night, readClock = fmtClock(st.time_utc);
    var today = boiseDate(nowMs()), t1 = null, t2 = null;
    var s4ok = s4 && s4.usable !== false && isNum(s4.snow_in), lnok = ln && ln.usable !== false && isNum(ln.snow_in);
    var asOf = s4 ? fmtClock(s4.as_of_utc) : null, asAge = s4 && ms(s4.as_of_utc) !== null ? (nowMs() - ms(s4.as_of_utc)) / 36e5 : null;
    var asWords = !asOf ? null : asAge !== null && asAge > 2 ? 'last readable picture ' + asOf + (ago(s4.as_of_utc) ? ', ' + ago(s4.as_of_utc) : '') : 'as of ' + asOf;
    var sameNight = s4 && ln && ms(s4.since_utc) !== null && ms(s4.since_utc) === ms(ln.start_utc);
    if (s4 && s4.current === false) {
      t1 = tile('stake', 'Old reading', s4ok ? fmtSnow(s4.snow_in) : '\u2013', ' in', [s4.label, asOf ? 'read ' + asOf : null, 'camera not read since'].filter(Boolean).join(', '), null, true);
    } else if (s4 && sameNight && s4ok && lnok && ms(s4.as_of_utc) > ms(ln.end_utc)) {
      t1 = tile('lifts', 'Since ' + (fmtHour(ln.end_utc) || 'first chair'), fmtSnow(Math.max(0, s4.snow_in - ln.snow_in)), ' in', asWords || 'on the stake',
        est('The stake\u2019s total since the afternoon clearing minus its first-chair total. Daytime readings run low as the night\u2019s snow settles.', 'ski'));
    } else if (s4) {
      t1 = tile('stake', 'So far tonight', s4ok ? fmtSnow(s4.snow_in) : '\u2013', ' in',
        !s4ok ? 'not readable ' + (s4.label || '') : [s4.label || 'since the last clearing', asWords].filter(Boolean).join(', '));
    }
    if (ln) {
      var old = ln.current === false, lbl = 'First chair ' + (ln.ski_date === today ? 'today' : fmtDay(ln.ski_date, { weekday: 'short' }));
      t2 = tile('moon', lbl, lnok ? fmtSnow(ln.snow_in) : '\u2013', ' in', !lnok ? 'not readable' : (old ? 'old measurement, ' + fmtDay(ln.ski_date, { month: 'short', day: 'numeric' }) + ': ' : '') + (ln.window || ''), null, old);
    }
    var tiles = h('dl', { class: 'tiles' }, t1, t2,
      isNum(st.snow_24h_in) ? tile('ruler', 'Last 24 h', fmtSnow(st.snow_24h_in), ' in', 'on the stake' + (readClock ? ', to ' + readClock : ''))
        : tile('ruler', 'Latest read', fmtSnow(st.latest_read_in), ' in', readClock),
      g ? tile('temp', 'Temperature', String(Math.round(g.temp_f)), '\u00b0F',
        g.name + ' gauge, ' + fmtFt(g.elev_ft) + ', not on ' + M.short + (fmtClock(g.time_utc) ? ', ' + fmtClock(g.time_utc) : ''),
        est('There is no thermometer on ' + M.short + '. This is the snow gauge closest in height to the stake.', 'temp')) : null);
    add(box, [
      h('figcaption', { class: 'kicker' }, h('span', { class: 'kicker-a', text: 'Right now' }),
        ['snow stake' + (isNum(st.elev_ft) ? ', ' + fmtFt(st.elev_ft) : ''), photoClock ? 'photo ' + photoClock : null].filter(Boolean).join(' \u00b7 ')),
      h('div', { class: 'now-body' }, frame, tiles)]);
  }

  /* A mountain with no snow-stake camera (CONTRACT.md "MAMMOTH PAGE CONTRACT"). obs.json carries the mountain's own
     instruments, every one of which may be null:
       sesame  the patrol's snow study plot: new snow on the board since it was last cleared, depth, temperature
       summit  wind and temperature at the top
       patrol  the newest entry of the ski patrol's storm log (24 h new snow, density)
       cues    a research site's depth and 24 h change; shown with its age, left out when older than 24 h
     In place of the stake photo: a live camera that loads from YouTube only when it is clicked (no request before
     that, not even for a thumbnail), plus plain links to the resort's own webcam page and snow report. */
  function nowPlot(box, obs) {
    function obj(v) { return v && typeof v === 'object' ? v : null; }
    function ageH(t) { var x = ms(t); return x === null ? null : (nowMs() - x) / 36e5; }
    function when(t) { var c = fmtClock(t), a = ageH(t); return !c ? null : a !== null && a > 2 && ago(t) ? c + ', ' + ago(t) : c; }
    /* How long a reading may sit here at full weight: the air moves on within hours, the snow on the ground does not.
       Past that it is greyed (its age is printed from 2 h on). */
    var AIR_H = 3, SNOW_H = 12;
    function stale(t, lim) { var a = ageH(t); return a !== null && a > lim; }
    function words(a) { return a.filter(Boolean).join(', '); }
    var ses = obj(obs.sesame), sm = obj(obs.summit), pat = obj(obs.patrol), cu = obj(obs.cues);
    if (cu && (ageH(cu.time_utc) === null || ageH(cu.time_utc) > 24)) cu = null;      // a research site that stopped reporting is left out
    var used = [], cand = [];
    function put(src, t) { cand.push({ src: src, t: t }); }
    /* The board's running number starts at its last zeroing (about 5:15 am), so during a storm it also holds the snow of
       the lift hours before this night. When the file can split it (measured.since_4pm of the same reading, zeroed
       before that 4 pm), the tile says how much of it came since 4 pm: the trusted total, else the board's own gain
       (board_in, a rough floor: older snow settling under it hides some). */
    var s4 = obj(obj(obs.measured) && obs.measured.since_4pm), part = null;
    if (ses && s4 && ms(s4.since_utc) !== null && ms(ses.new_snow_since_utc) !== null && ms(ses.new_snow_since_utc) < ms(s4.since_utc) &&
        ms(s4.as_of_utc) === ms(ses.time_utc) && fmtHour(s4.since_utc)) {
      var v4 = s4.usable !== false && isNum(s4.snow_in) ? s4.snow_in : isNum(s4.board_in) ? s4.board_in : null;
      if (v4 !== null && v4 <= ses.new_snow_in) part = 'about ' + fmtSnow(v4) + ' in since ' + fmtHour(s4.since_utc);
    }
    if (ses && isNum(ses.new_snow_in)) put(ses, tile('stake', 'On the board', fmtSnow(ses.new_snow_in), ' in',
      words(['new snow since ' + (fmtClock(ses.new_snow_since_utc) ? 'cleared ' + fmtClock(ses.new_snow_since_utc) : 'the board was last cleared'), part, when(ses.time_utc) ? 'at ' + when(ses.time_utc) : null]), null, stale(ses.time_utc, SNOW_H)));
    if (ses && isNum(ses.depth_in)) put(ses, tile('ruler', 'Snow depth', String(Math.round(ses.depth_in)), ' in',
      words([ses.short || ses.name || 'study plot', isNum(ses.elev_ft) ? fmtFt(ses.elev_ft) : null, ageH(ses.time_utc) > 2 ? ago(ses.time_utc) : null]), null, stale(ses.time_utc, SNOW_H)));
    var w = sm && obj(sm.wind_mph);
    if (w && isNum(w.speed)) put(sm, tile('wind', 'Summit wind', String(Math.round(w.speed)), ' mph',
      words([w.dir ? 'from ' + w.dir : null, isNum(w.gust) ? 'gusts ' + Math.round(w.gust) : null, isNum(sm.elev_ft) ? fmtFt(sm.elev_ft) : null, when(sm.time_utc)]), null, stale(sm.time_utc, AIR_H)));
    if (ses && isNum(ses.temp_f)) put(ses, tile('temp', 'Temperature', String(Math.round(ses.temp_f)), '\u00b0F',
      words([isNum(ses.elev_ft) ? fmtFt(ses.elev_ft) : null, sm && isNum(sm.temp_f) && !stale(sm.time_utc, AIR_H) ? 'summit ' + Math.round(sm.temp_f) + '\u00b0F' : null, when(ses.time_utc)]), null, stale(ses.time_utc, AIR_H)));
    else if (sm && isNum(sm.temp_f)) put(sm, tile('temp', 'Summit temperature', String(Math.round(sm.temp_f)), '\u00b0F', words([isNum(sm.elev_ft) ? fmtFt(sm.elev_ft) : null, when(sm.time_utc)]), null, stale(sm.time_utc, AIR_H)));
    var patLine = pat && isNum(pat.snow_24h_in), cuLine = cu && (isNum(cu.depth_in) || isNum(cu.depth_change_24h_in));
    if (cand.length < 4 && patLine) { put(pat, tile('fresh', 'Patrol log, 24 h', fmtSnow(pat.snow_24h_in), ' in',
      words([pat.date ? fmtDay(pat.date, { weekday: 'short', month: 'short', day: 'numeric' }) : null, isNum(pat.density_pct) ? Math.round(pat.density_pct) + '% water' : null]))); patLine = false; }
    if (cand.length < 4 && cuLine && isNum(cu.depth_in)) { put(cu, tile('ruler', 'Depth, research site', String(Math.round(cu.depth_in)), ' in',
      words([isNum(cu.elev_ft) ? fmtFt(cu.elev_ft) : null, isNum(cu.depth_change_24h_in) ? (cu.depth_change_24h_in > 0 ? '+' : '') + Math.round(cu.depth_change_24h_in) + ' in 24 h' : null, when(cu.time_utc)]), null, stale(cu.time_utc, SNOW_H))); cuLine = false; }
    cand = cand.slice(0, 4);
    cand.forEach(function (c) { if (used.indexOf(c.src) < 0) used.push(c.src); });

    var more = [];
    if (patLine) { used.push(pat); more.push(h('p', null, h('b', { text: (pat.short || 'Patrol log') + (pat.date ? ', ' + fmtDay(pat.date, { weekday: 'short', month: 'short', day: 'numeric' }) : '') + ': ' }),
      fmtSnow(pat.snow_24h_in) + ' in of new snow in 24 h' + (isNum(pat.density_pct) ? ', ' + Math.round(pat.density_pct) + '% water' : '') + '.')); }
    if (cuLine) { used.push(cu); more.push(h('p', null, h('b', { text: (cu.short || 'Research site') + (isNum(cu.elev_ft) ? ', ' + fmtFt(cu.elev_ft) : '') + ': ' }),
      words([isNum(cu.depth_in) ? Math.round(cu.depth_in) + ' in deep' : null,
        isNum(cu.depth_change_24h_in) ? (cu.depth_change_24h_in > 0 ? '+' : '') + Math.round(cu.depth_change_24h_in) + ' in over 24 h' : null]) + (ago(cu.time_utc) ? ' (' + ago(cu.time_utc) + ')' : '') + '.')); }

    // credits: every source on show, small, with its link
    var seen = {}, credits = [];
    used.forEach(function (x) { var c = str(x.credit); if (c && !seen[c]) { seen[c] = 1; credits.push({ text: c, url: safeUrl(x.link) }); } });
    var links = obj(obs.links) || {}, outs = [];
    ['webcams', 'snow_report'].forEach(function (k) { var l = obj(links[k]), u = l && safeUrl(l.url); if (u) outs.push(h('a', { class: 'out', href: u, rel: 'noopener', text: str(l.text) || (k === 'webcams' ? 'Resort webcams' : 'Resort snow report') })); });
    var cams = (Array.isArray(obs.webcams) ? obs.webcams : []).filter(function (c) { return c && c.provider === 'youtube' && typeof c.video_id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(c.video_id); });
    var first = cand.length ? cand[0].src : null;
    var kick = [first && (first.short || first.name) ? (first.short || first.name) + (isNum(first.elev_ft) ? ', ' + fmtFt(first.elev_ft) : '') : null,
      first && fmtClock(first.time_utc) ? 'read ' + fmtClock(first.time_utc) : null].filter(Boolean).join(' \u00b7 ');
    if (!cand.length && !more.length) more.push(na('No live measurements from the mountain right now.'));
    // "Right now" only while the newest timed reading on show is under 2 h old; otherwise the heading says so
    var newest = null;
    cand.forEach(function (c) { var a = ageH(c.src.time_utc); if (a !== null && (newest === null || a < newest)) newest = a; });
    var fresh = !cand.length || (newest !== null && newest <= 2);
    add(box, [
      h('figcaption', { class: 'kicker' }, h('span', { class: 'kicker-a', text: fresh ? 'Right now' : 'Last reading' }), kick || 'on the mountain'),
      cams.length || cand.length ? h('div', { class: 'now-body has-cam' + (cand.length ? '' : ' no-tiles') + (cams.length ? '' : ' no-cam') },
        cams.length ? camFrame(cams) : null, cand.length ? h('dl', { class: 'tiles' }, cand.map(function (c) { return c.t; })) : null) : null,
      h('div', { class: 'now-more' }, more,
        credits.length ? h('p', { class: 'now-credit' }, 'Measured by ', credits.map(function (c, i) { return [i ? ' \u00b7 ' : '', c.url ? h('a', { href: c.url, rel: 'noopener', text: c.text }) : c.text]; }), '.') : null,
        outs.length ? h('p', { class: 'now-links' }, outs) : null)]);
  }
  /* The live camera. Until the button is pressed the frame is a drawn poster: nothing is asked of YouTube. */
  function camFrame(cams) {
    var frame = h('div', { class: 'photo cam' }), cur = 0;
    function name(c) { return (str(c.name) || 'Live camera') + (isNum(c.elev_ft) ? ', ' + fmtFt(c.elev_ft) : ''); }
    function poster() {
      var c = cams[cur];
      frame.textContent = '';
      add(frame, [
        h('button', { type: 'button', class: 'cam-play', 'aria-label': 'Play the live camera, ' + name(c) + '. This loads the YouTube player.', on: { click: play } },
          s('svg', { class: 'cam-ic', viewBox: '0 0 48 48', width: 48, height: 48, 'aria-hidden': 'true', focusable: 'false' }, s('circle', { cx: 24, cy: 24, r: 22 }), s('path', { d: 'M19 15l15 9-15 9z' })),
          h('span', { class: 'cam-name', text: name(c) }),
          h('span', { class: 'cam-sub', text: 'Live camera, from YouTube' })),
        cams.length > 1 ? h('div', { class: 'cam-pick', role: 'group', 'aria-label': 'Choose a camera' }, cams.map(function (x, i) {
          return h('button', { type: 'button', 'aria-pressed': String(i === cur), text: str(x.name) || 'Camera ' + (i + 1), on: { click: function () { cur = i; poster(); var b = frame.querySelector('.cam-pick [aria-pressed="true"]'); if (b) b.focus(); } } });
        })) : null]);
    }
    /* Pressed: YouTube's player in the frame, and under it a bar that stays: the other cameras and a Close button
       that brings the poster back (and ends every request to YouTube). Focus goes to the bar, never to <body>. */
    function play() {
      var c = cams[cur];
      frame.textContent = '';
      add(frame, [
        h('div', { class: 'cam-view' }, h('iframe', { src: 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(c.video_id) + '?autoplay=1&mute=1&playsinline=1', title: 'Live camera, ' + name(c),
          allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen', referrerpolicy: 'strict-origin-when-cross-origin' })),
        h('div', { class: 'cam-pick', role: 'group', 'aria-label': 'Live camera' },
          cams.length > 1 ? cams.map(function (x, i) {
            return h('button', { type: 'button', 'aria-pressed': String(i === cur), text: str(x.name) || 'Camera ' + (i + 1), on: { click: function () { if (i !== cur) { cur = i; play(); var b = frame.querySelector('.cam-pick [aria-pressed="true"]'); if (b) b.focus(); } } } });
          }) : h('span', { class: 'cam-now', text: name(c) }),
          h('button', { type: 'button', class: 'cam-close', text: 'Close', 'aria-label': 'Close the live camera', on: { click: function () { frame.classList.remove('is-playing'); poster(); var b = frame.querySelector('.cam-play'); if (b) b.focus(); } } }))]);
      frame.classList.add('is-playing');
      var cl = frame.querySelector('.cam-close');
      if (cl) cl.focus();
    }
    poster();
    return frame;
  }

  /* ---------- the week: snow piling on a stake board, one shared inch scale ---------- */
  function slab(x0, x1, yTop, yBot, rMax) {
    var r = Math.max(0, Math.min(rMax, yBot - yTop));
    return 'M' + x0 + ' ' + yBot + 'V' + (yTop + r) + 'Q' + x0 + ' ' + yTop + ' ' + (x0 + r) + ' ' + yTop + 'H' + (x1 - r) + 'Q' + x1 + ' ' + yTop + ' ' + x1 + ' ' + (yTop + r) + 'V' + yBot + 'Z';
  }
  function slabTop(x0, x1, yTop, yBot, rMax) {
    var r = Math.max(0, Math.min(rMax, yBot - yTop));
    return 'M' + x0 + ' ' + (yTop + r) + 'Q' + x0 + ' ' + yTop + ' ' + (x0 + r) + ' ' + yTop + 'H' + (x1 - r) + 'Q' + x1 + ' ' + yTop + ' ' + x1 + ' ' + (yTop + r);
  }
  /* The wide pile is the night (by first chair): solid = at least, line = most likely, soft top = could reach.
     The narrow pale pile beside it is the day (while you ski). The ink tick is the NWS amount for the same night. */
  function boardSvg(nq, dq, low, nws, seed, measured) {
    var axis = state.axis, W = 150, H = 112, G = 100, T = 7, id = 'g' + (++uid);
    var nx0 = dq === null ? 36 : 24, nx1 = dq === null ? 124 : 96, dx0 = 106, dx1 = 134;
    function y(v) { return G - (G - T) * Math.max(0, Math.min(axis.top, v)) / axis.top; }
    var svg = s('svg', { class: 'board' + (low ? ' low' : ''), viewBox: '0 0 ' + W + ' ' + H, 'aria-hidden': 'true', focusable: 'false' });
    var defs = s('defs');
    svg.appendChild(defs);
    for (var v = axis.step; v <= axis.top; v += axis.step) {
      svg.appendChild(s('line', { class: 'grid', x1: 16, x2: W, y1: y(v), y2: y(v) }));
      svg.appendChild(s('text', { class: 'grid-t', x: 12, y: y(v) + 3.5, 'text-anchor': 'end', text: String(v) }));
    }
    var g = s('g', { class: 'rise' });
    if (nq && isNum(nq.p50)) {
      var p10 = isNum(nq.p10) ? nq.p10 : nq.p50, p90 = isNum(nq.p90) ? nq.p90 : nq.p50;
      var y90 = y(p90), y50 = y(nq.p50), y10 = y(p10);
      if (y50 - y90 > 0.8) {
        defs.appendChild(s('linearGradient', { id: id, gradientUnits: 'userSpaceOnUse', x1: 0, x2: 0, y1: y90, y2: y50 },
          s('stop', { offset: 0, class: 'haze-a' }), s('stop', { offset: 1, class: 'haze-b' })));
        g.appendChild(s('path', { d: slab(nx0, nx1, y90, G, 12), fill: 'url(#' + id + ')' }));
        g.appendChild(s('path', { class: 'haze-edge', d: slabTop(nx0, nx1, y90, G, 12) }));
        var r = rand(seed + 3), n = Math.round((y50 - y90) / 4);
        for (var i = 0; i < n; i++) g.appendChild(s('circle', { class: 'fl', cx: (nx0 + 8 + r() * (nx1 - nx0 - 16)).toFixed(1), cy: (y90 + 5 + r() * Math.max(1, y50 - y90 - 8)).toFixed(1), r: (0.9 + r() * 0.9).toFixed(1) }));
      }
      if (G - y50 > 0.8) {
        if (low) hatch(defs, id + 'h');
        g.appendChild(s('path', { class: 'mid', d: slab(nx0, nx1, y50, G, 10), fill: low ? 'url(#' + id + 'h)' : null }));
        if (!low && G - y10 > 0.8) g.appendChild(s('path', { class: 'core', d: slab(nx0, nx1, y10, G, 8) }));
        g.appendChild(s('path', { class: 'line', d: slabTop(nx0, nx1, y50, G, 10) }));
      }
    }
    if (dq && isNum(dq.p50)) {
      var d90 = y(isNum(dq.p90) ? dq.p90 : dq.p50), d50 = y(dq.p50);
      if (G - d90 > 1.5) g.appendChild(s('path', { class: 'd-haze', d: slab(dx0, dx1, d90, G, 7) }));
      if (G - d50 > 0.8) g.appendChild(s('path', { class: 'd-mid', d: slab(dx0, dx1, d50, G, 6) }));
    }
    svg.appendChild(g);
    svg.appendChild(s('rect', { class: 'post', x: (nx0 + nx1) / 2 - 4, y: G, width: 8, height: H - G }));
    svg.appendChild(s('line', { class: 'plank', x1: nx0 - 6, x2: nx1 + 6, y1: G + 1, y2: G + 1 }));
    if (dq !== null) svg.appendChild(s('line', { class: 'plank thin', x1: dx0 - 3, x2: dx1 + 3, y1: G + 1, y2: G + 1 }));
    if (isNum(measured)) {          // what the stake measured for a finished night: an ink diamond on the post line
      var my = y(measured), mx = (nx0 + nx1) / 2;
      svg.appendChild(s('path', { class: 'meas', d: 'M' + (mx - 5) + ' ' + my + 'l5 -5l5 5l-5 5z' }));
    }
    if (nws !== null) {
      var ny = y(nws);
      svg.appendChild(s('path', { class: 'nws-tick', d: 'M' + (nx0 - 5) + ' ' + ny + 'H' + (nx1 + 5) + 'M' + (nx0 - 5) + ' ' + (ny - 3) + 'v6M' + (nx1 + 5) + ' ' + (ny - 3) + 'v6' }));
    }
    return svg;
  }
  function legendSwatch(kind) {
    var g = s('svg', { class: 'sw', viewBox: '0 0 26 18', width: 26, height: 18, 'aria-hidden': 'true', focusable: 'false' });
    if (kind === 'night') {
      g.appendChild(s('path', { class: 'lg-haze', d: 'M3 17V5q0-3 3-3h14q3 0 3 3v12z' }));
      g.appendChild(s('path', { class: 'mid', d: 'M3 17v-6q0-3 3-3h14q3 0 3 3v6z' }));
      g.appendChild(s('path', { class: 'core', d: 'M3 17v-1q0-3 3-3h14q3 0 3 3v1z' }));
      g.appendChild(s('path', { class: 'line', d: 'M3 11q0-3 3-3h14q3 0 3 3' }));
    } else if (kind === 'day') {
      g.appendChild(s('path', { class: 'd-haze', d: 'M7 17V7q0-3 3-3h6q3 0 3 3v10z' }));
      g.appendChild(s('path', { class: 'd-mid', d: 'M7 17v-4q0-3 3-3h6q3 0 3 3v4z' }));
    } else {
      g.appendChild(s('path', { class: 'nws-tick', d: 'M3 9h20M3 6v6M23 6v6' }));
    }
    return g;
  }
  function renderWeek() {
    var fc = state.fc, summit = state.pts[0];
    if (!summit || !state.days.length) { fill('week-strip', na('Mountain forecast not available yet.')); return; }
    var w = fc.windows || {}, np = nwsPoint(summit), anyNws = state.days.some(function (d) { return nwsNight(summit, d.lead) !== null; });
    fill('week-note', state.win ? [
      h('span', { class: 'lg' }, legendSwatch('night'), h('span', null, h('b', { text: 'By first chair' }), ' at the summit: ' + (get(w, 'night.local') || 'the night before') + '. Soft top = could reach.')),
      h('span', { class: 'lg' }, legendSwatch('day'), h('span', null, h('b', { text: 'While you ski' }), get(w, 'day.local') ? ': ' + w.day.local : '')),
      anyNws ? h('span', { class: 'lg' }, legendSwatch('nws'), h('span', null, 'NWS, same night' + (np && isNum(np.cell_elev_ft) ? ', at ' + fmtFt(np.cell_elev_ft) : ''))) : null
    ] : 'Inches of new snow at the summit, ' + (get(fc, 'days.0.kind') || '24 h totals') + '.');
    var strip = $('week-strip');
    strip.textContent = '';
    state.days.forEach(function (d, i) {
      var x = rec(summit, d.lead) || {}, n = x.night || {}, q = n.snow_in, dq = x.day ? x.day.snow_in || {} : null;
      var low = isLow(d.lead), best = d.lead === state.bestLead, rain = baseRain(d.lead);
      var flag = d.over ? ['Over', 'Over'] : best ? ['Best day', 'Best'] : d.today ? ['Today', 'Today'] : low ? ['Rough outlook', 'Rough'] : ['', ''];
      var rng = fmtRange(q), nws = nwsNight(summit, d.lead), dp = dayPlus(dq, low);
      var m = d.nightDone ? stakeNight(d) : null, f50 = q && isNum(q.p50) ? fmtSnow(q.p50) : null;       // a finished night shows what the stake measured
      var wd = fmtDay(d.date, { weekday: 'short' }), dt = fmtDay(d.date, { month: 'short', day: 'numeric' });
      var said = wd + ' ' + dt + ': ' + (m ? fmtSnow(m.snow_in) + ' inches measured ' + onStake() + ' at first chair' + (f50 !== null ? ', forecast was ' + f50 : '')
        : f50 !== null ? (low ? 'roughly ' : '') + f50 + ' inches ' + (state.win ? 'by first chair' : '') + (rng ? ', likely ' + rng : '') : 'no amount') +
        (dp ? ', while you ski ' + dp : '') + (nws !== null ? ', National Weather Service ' + fmtSnow(nws) : '') +
        (best ? ', best day ahead' : '') + (low ? ', rough outlook' : '') + (d.over ? ', over' : '');
      strip.appendChild(h('button', { type: 'button', class: 'd' + (best ? ' is-best' : '') + (low ? ' is-low' : '') + (d.over ? ' is-over' : '') + (m ? ' is-measured' : ''), 'data-lead': d.lead, 'aria-pressed': 'false', 'aria-label': said,
        on: { click: function () { select(d.lead, true); } } },
        h('span', { class: 'd-top' },
          h('span', { class: 'd-when' }, h('b', { text: wd }), h('span', { text: ' ' + dt })),
          dayIcon(q && q.p50, rain.when !== null)),
        h('span', { class: 'd-flag' }, h('span', { class: 'f-long', text: flag[0] || '\u00a0' }), h('span', { class: 'f-short', 'aria-hidden': 'true', text: flag[1] || '\u00a0' })),
        h('span', { class: 'd-num' }, h('b', { text: m ? fmtSnow(m.snow_in) : f50 !== null ? (low ? '~' : '') + f50 : '\u2013' }), h('span', { class: 'unit', text: ' in' })),
        m ? h('span', { class: 'd-range' },
              h('span', { class: 'r-long', text: 'measured' + (f50 !== null ? ' \u00b7 forecast ' + f50 : '') }),
              h('span', { class: 'r-short', 'aria-hidden': 'true', text: f50 !== null ? 'fcst ' + f50 : 'meas.' }))
          : h('span', { class: 'd-range' },
              h('span', { class: 'r-long', text: rng ? 'likely ' + rng : '\u00a0' }),
              h('span', { class: 'r-short', 'aria-hidden': 'true', text: rng ? rng.replace(' to ', '\u2013') : '\u00a0' })),
        boardSvg(q, dq, low, nws, i, m ? m.snow_in : null),
        h('span', { class: 'd-day' }, dp ? [h('b', { class: 'p-long', text: dp }), h('b', { class: 'p-short', 'aria-hidden': 'true', text: dp.replace('up to ', '\u2264') }), h('span', { class: 'd-day-l', text: ' while you ski' })] : '\u00a0'),
        anyNws ? h('span', { class: 'd-nws' }, nws !== null ? [h('i', { 'aria-hidden': 'true' }), 'NWS ', h('b', { text: fmtSnow(nws) }), h('span', { class: 'unit', text: ' in' })] : '\u00a0') : null));
    });
  }

  /* ---------- one day: the drawn mountain ---------- */
  function profile(nx) {           // a drawn shape, not surveyed: 0..1 height of a bald ridge
    return Math.exp(-Math.pow((nx - 0.42) / 0.27, 2)) + 0.2 * Math.exp(-Math.pow((nx - 0.12) / 0.09, 2)) + 0.07 * Math.exp(-Math.pow((nx - 0.72) / 0.07, 2));
  }
  /* Inches at a height: straight lines between the three forecast points, held above the top one and below the bottom
     one. The side profile and the map from above both use these two, so the two drawings agree at every height. */
  function amtPts(pts, ds, key) {
    return pts.map(function (p, j) { return { e: p.elev_ft, v: get(ds[j], 'snow_in.' + key), pid: p.pid }; }).filter(function (o) { return isNum(o.v); });
  }
  function amtOn(a, e) {
    if (!a.length) return 0;
    if (e >= a[0].e) return a[0].v;
    for (var j = 1; j < a.length; j++) if (e >= a[j].e) return a[j].v + (a[j - 1].v - a[j].v) * (e - a[j].e) / (a[j - 1].e - a[j].e);
    return a[a.length - 1].v;
  }
  function mountainSvg(lead, compact) {
    var pts = state.pts, low = isLow(lead), id = 'm' + (++uid);
    var W = compact ? 350 : 540, H = compact ? 340 : 400;
    var mx0 = compact ? 0 : 4, mx1 = compact ? 206 : 332, lx = compact ? 218 : 350;
    var yTop = compact ? 112 : 126, yFloor = H - (compact ? 22 : 16);
    var K = state.maxAll > 0 ? Math.min(9, (compact ? 50 : 70) / state.maxAll) : 5;   // px of blanket per inch: far thicker than life
    var xs0 = pts.map(function (p) { return rec(p, lead) || {}; });
    var ds = xs0.map(function (x) { return x.night || {}; });
    var eTop = pts[0].elev_ft, eBase = pts[pts.length - 1].elev_ft, eFloor = eBase - 310;
    var N = 120, peak = 0, i, xs = [], es = [];
    for (i = 0; i <= N; i++) peak = Math.max(peak, profile(i / N));
    var edge = profile(1) / peak;
    for (i = 0; i <= N; i++) {
      xs.push(mx0 + (mx1 - mx0) * i / N);
      es.push(eFloor + (eTop - eFloor) * Math.max(0, profile(i / N) / peak - edge) / (1 - edge));
    }
    function y(e) { return yFloor - (yFloor - yTop) * (e - eFloor) / (eTop - eFloor); }
    function amt(e, key) { return amtOn(amtPts(pts, ds, key), e); }
    function line(key) {
      var out = [];
      for (var j = 0; j <= N; j++) out.push(xs[j].toFixed(1) + ' ' + (y(es[j]) - (key ? K * amt(es[j], key) : 0)).toFixed(1));
      return out;
    }
    var ground = line(null);
    function blanket(key) { return 'M' + line(key).join('L') + 'L' + ground.slice().reverse().join('L') + 'Z'; }
    var body = 'M' + mx0 + ' ' + yFloor + 'L' + ground.join('L') + 'L' + mx1 + ' ' + yFloor + 'Z';

    var svg = s('svg', { class: 'mtn' + (low ? ' low' : '') + (compact ? ' compact' : ''), viewBox: '0 0 ' + W + ' ' + H, role: 'img' });
    var defs = s('defs');
    svg.appendChild(defs);
    hatch(defs, id + 'r', true);
    if (low) hatch(defs, id + 'h');
    defs.appendChild(s('clipPath', { id: id + 'c' }, s('path', { d: body })));

    var jPeak = es.indexOf(Math.max.apply(null, es)), px = xs[jPeak], u = compact ? 0.5 : 0.78;
    // rain and snow: the forecast's own rain/snow line for the night, and the base point's snow share
    var rain = baseRain(lead), sl = null;
    ds.forEach(function (d) { if (isNum(d.snow_level_ft)) sl = sl === null ? d.snow_level_ft : Math.max(sl, d.snow_level_ft); });
    var slShown = sl !== null && sl > eFloor + 40 && sl < eTop;
    var nearBase = sl === null || sl <= eBase + 300;
    var mixTop = rain.when !== null && nearBase ? eBase + 170 : (slShown ? sl : null);     // top of the hatched "rain may mix in" band
    svg.appendChild(s('line', { class: 'floor', x1: 0, x2: lx - 14, y1: yFloor, y2: yFloor }));
    svg.appendChild(s('path', { class: 'body', d: body }));
    svg.appendChild(s('path', { class: 'shade', d: 'M' + px + ' ' + y(eTop) + 'l' + (22 * u) + ' ' + (58 * u) + 'l' + (-14 * u) + ' ' + (46 * u) + 'L' + (px + 46 * u) + ' ' + yFloor + 'H' + mx1 + 'L' + ground.slice(jPeak).reverse().join('L') + 'Z' }));
    svg.appendChild(s('path', { class: 'crease', d: 'M' + (px - 60 * u) + ' ' + (y(eTop) + 70 * u) + 'l' + (-16 * u) + ' ' + (50 * u) + 'l' + (10 * u) + ' ' + (38 * u) + 'M' + (px + 96 * u) + ' ' + (y(eTop) + 112 * u) + 'l' + (12 * u) + ' ' + (40 * u), 'clip-path': 'url(#' + id + 'c)' }));
    if (mixTop !== null) svg.appendChild(s('rect', { class: 'rainzone', x: mx0, y: y(mixTop), width: mx1 - mx0, height: yFloor - y(mixTop), fill: 'url(#' + id + 'r)', 'clip-path': 'url(#' + id + 'c)' }));
    svg.appendChild(s('path', { class: 'b90', d: blanket('p90') }));
    svg.appendChild(s('path', { class: 'b50', d: blanket('p50'), fill: low ? 'url(#' + id + 'h)' : null }));
    if (!low) svg.appendChild(s('path', { class: 'b10', d: blanket('p10') }));
    svg.appendChild(s('path', { class: 'b90-edge', d: 'M' + line('p90').join('L') }));
    svg.appendChild(s('path', { class: 'b50-edge', d: 'M' + line('p50').join('L') }));
    svg.appendChild(s('path', { class: 'outline', d: 'M' + ground.join('L') }));
    [0.045, 0.085, 0.2, 0.235, 0.66, 0.7, 0.79, 0.9, 0.94].forEach(function (nx) {      // a few trees low on the flanks, for scale
      var j = Math.round(nx * N), tx = xs[j], ty = y(es[j]) + 1, hgt = compact ? 9 : 12;
      svg.appendChild(s('path', { class: 'tree', d: 'M' + tx + ' ' + (ty - hgt) + 'l' + (hgt * 0.36) + ' ' + hgt + 'h-' + (hgt * 0.72) + 'z' }));
    });
    if (slShown) {
      svg.appendChild(s('line', { class: 'snowline', x1: 0, x2: lx - 10, y1: y(sl), y2: y(sl) }));
      svg.appendChild(s('text', { class: 't-note halo', x: 4, y: y(sl) - 6 }, 'Rain/snow line ~' + fmtFt(sl) + ' ', s('tspan', { class: 't-est', text: 'est.' })));
    }

    // wind over the summit while the lifts run: lines run the way the air moves (west is left), more of them as it strengthens
    var wrec = (state.win ? xs0[0].day : xs0[0].night) || {}, rw = wrec.ridge_wind_mph || {}, spd = rw.speed, gust = wrec.summit_gust_est_mph;
    if (isNum(spd)) {
      var toEast = isNum(rw.dir_deg) ? Math.sin(rw.dir_deg * Math.PI / 180) < 0 : true;
      var len = Math.min(compact ? 120 : 210, (compact ? 50 : 76) + spd * (compact ? 2.4 : 4)), nL = spd >= 25 ? 3 : spd >= 12 ? 2 : 1, g = s('g', { class: 'windlines' });
      var wTop = Math.max(12 + (nL - 1) * 11, y(eTop) - K * amt(eTop, 'p90') - 14);
      for (i = 0; i < nL; i++) {
        var wy = wTop - i * 11, off = (i % 2 ? 16 : 0) * (toEast ? 1 : -1), a = Math.max(6, px - len / 2 + off), b = Math.min(lx - 24, px + len / 2 + off), q4 = (b - a) / 4;
        var hx = toEast ? b : a, sg = toEast ? -1 : 1;
        g.appendChild(s('path', { d: 'M' + a.toFixed(1) + ' ' + wy + 'q' + (q4 / 2).toFixed(1) + ' -6 ' + q4.toFixed(1) + ' 0t' + q4.toFixed(1) + ' 0t' + q4.toFixed(1) + ' 0t' + q4.toFixed(1) + ' 0' }));
        g.appendChild(s('path', { d: 'M' + (hx + sg * 7).toFixed(1) + ' ' + (wy - 5) + 'L' + hx.toFixed(1) + ' ' + wy + 'L' + (hx + sg * 7).toFixed(1) + ' ' + (wy + 5) }));
      }
      svg.appendChild(g);
      svg.appendChild(s('text', { class: 't-cap', x: lx, y: 13, text: state.win ? (compact ? 'WIND, LIFT HOURS' : 'RIDGE WIND, LIFT HOURS') : 'RIDGE WIND' }));
      svg.appendChild(s('text', { class: 't-wind', x: lx, y: 32 }, Math.round(spd) + ' mph' + (rw.dir ? (compact ? ' ' : ' from ') + rw.dir : '') + ' ', s('tspan', { class: 't-est', text: 'est.' })));
      if (isNum(gust)) svg.appendChild(s('text', { class: 't-sub', x: lx, y: 49, text: (compact ? 'gusts maybe ' : 'summit gusts maybe ') + Math.round(gust) + ' mph' }));
    }
    // the compass words are true of Baldy's lift side only; another mountain's drawing carries none
    if (!compact && M.builtin) { svg.appendChild(s('text', { class: 't-dir', x: mx0, y: H - 2, text: 'WEST' })); svg.appendChild(s('text', { class: 't-dir', x: mx1, y: H - 2, 'text-anchor': 'end', text: 'EAST' })); }

    // the three forecast points, on the east flank
    var said = [], lastY = 0, tys = [];
    pts.forEach(function (p, j) {      // where each label sits: beside its point, at least 72 px under the one above, inside the drawing
      var ty0 = Math.min(Math.max(y(p.elev_ft), j === 0 ? 92 : lastY + 72), H - 56);
      tys.push(ty0); lastY = ty0;
    });
    for (var jj = tys.length - 2; jj >= 1; jj--) tys[jj] = Math.min(tys[jj], tys[jj + 1] - 72);   // points close in height: make room upward
    pts.forEach(function (p, j) {
      var k = jPeak;
      if (j > 0) { for (k = jPeak; k < N && es[k] > p.elev_ft; k++) { /* walk down the flank */ } }
      var sx = xs[k], sy = y(p.elev_ft), q = ds[j].snow_in, dq = get(xs0[j], 'day.snow_in'), name = label(p);
      var ty = tys[j];
      svg.appendChild(s('path', { class: 'leader', d: 'M' + sx + ' ' + sy + 'H' + (lx - 30) + (Math.abs(ty - sy) > 1 ? 'L' + (lx - 14) + ' ' + ty : '') + 'H' + (lx - 8) }));
      svg.appendChild(s('circle', { class: 'dot', cx: sx, cy: sy, r: 4 }));
      svg.appendChild(s('text', { class: 't-cap', x: lx, y: ty - 11, text: name.toUpperCase() + ' \u00b7 ' + fmtFt(p.elev_ft) }));
      var rng = fmtRange(q), amount = q && isNum(q.p50) ? (low ? '~' : '') + fmtSnow(q.p50) : '\u2013';
      var big = s('text', { class: 't-big', x: lx, y: ty + 15 }, amount, s('tspan', { class: 't-unit', text: ' in' }));
      if (rng) big.appendChild(s('tspan', { class: 't-sub', dx: 8, text: (compact ? '' : 'likely ') + rng }));
      svg.appendChild(big);
      var guess = j === pts.length - 1 && isNum(ds[j].pct_snow) && ds[j].pct_snow < 0.95;
      var dpl = dayPlus(dq, low), hasDay = !!dpl;
      if (hasDay) svg.appendChild(s('text', { class: 't-sub', x: lx, y: ty + 33, text: (compact ? dpl.replace('up to ', '\u2264') : dpl) + ' while you ski' }));
      if (guess) svg.appendChild(s('text', { class: 't-sub t-blue', x: lx, y: ty + (hasDay ? 50 : 33) }, (ds[j].pct_snow < 0.25 ? 'mostly rain' : 'rain and snow') + (compact ? ' ' : ' overnight '), s('tspan', { class: 't-est', text: 'est.' })));
      said.push(name + ' ' + (q && isNum(q.p50) ? amount + ' inches' + (rng ? ', likely ' + rng : '') : 'no amount') + (dpl ? ', while you ski ' + dpl : ''));
    });
    svg.setAttribute('aria-label', 'Drawing of the mountain with new snow by elevation' + (state.win ? ' by first chair' : '') + '. ' + said.join('. ') + '.' + (isNum(spd) ? ' Ridge wind about ' + Math.round(spd) + ' mph, an estimate.' : ''));
    svg.rainNote = rain.when === null ? null
      : nearBase ? (rain.when === 'day' ? 'Snow to the base overnight; rain may mix in there while the lifts run (hatched).' : 'Rain may mix in at the base ' + rain.words + ' (hatched).')
      : 'Below the dashed line (hatched), some of it falls as rain.';
    return svg;
  }

  /* ---------- one day in detail ---------- */
  function meter(lbl, p, mark) {
    if (!isNum(p)) return null;
    return h('div', { class: 'meter' }, h('span', { class: 'meter-l' }, lbl, mark ? [' ', mark] : null),
      h('span', { class: 'meter-b', 'aria-hidden': 'true' }, h('i', { style: 'width:' + Math.round(Math.max(0, Math.min(1, p)) * 100) + '%' })),
      h('b', { text: fmtPct(p) }));
  }
  /* The odds bars: 3 and 6 in always; every larger threshold the forecast carries (12, and 18 / 24 where the JSON has
     them) once its chance reaches 5%. At most four bars: the smallest go first when there are more. Thresholds from
     windows.odds_untested_from_in up (12 unless the JSON says otherwise) carry the est. mark. */
  function oddsMeters(n) {
    var p = n && n.p_snow_ge;
    var keys = oddsKeys(p).filter(function (k) { var v = Number(k); return v === 3 || v === 6 || (v >= 12 && isNum(p[k]) && p[k] >= 0.05); });
    if (keys.length > 4) keys = keys.slice(keys.length - 4);
    return keys.map(function (k) { return meter(k + ' in or more', p[k], oddsUntested(k) ? est(txt('big_odds_est'), 'odds') : null); });
  }
  function fact(ico, lbl, value, sub, mark) {
    return h('div', { class: 'fact' }, ico,
      h('div', null, h('p', { class: 'fact-l' }, lbl, mark ? [' ', mark] : null), h('p', { class: 'fact-v' }, value), sub ? h('p', { class: 'fact-s' }, sub) : null));
  }
  function notes(d, r) {
    var out = [], reasons = Array.isArray(r.reasons) ? r.reasons : [], rain = baseRain(d.lead);
    var gust = get(rec(state.pts[0], d.lead) || {}, (state.win ? 'day' : 'night') + '.summit_gust_est_mph');
    if (d.nightDone && state.win && !stakeNight(d)) out.push({ ico: 'clock', text: 'This night is over: the amount is the forecast made before it, not a measurement' });
    if (reasons.some(function (x) { return /from the day before should still be fresh/i.test(x); })) out.push({ ico: 'fresh', text: 'Snow from the day before should still be fresh' });
    if (rain.when) out.push({ ico: 'rain', text: 'Rain may mix in at the base ' + rain.words, est: txt('rain_est') });
    reasons.forEach(function (x) {
      var w = /^(Breezy on the ridge|Strong ridge-top wind)/i.exec(x);
      if (w) out.push({ ico: 'wind', text: w[1] + (isNum(gust) ? ', gusts maybe ' + Math.round(gust) + ' mph' : ''), est: txt('wind_est') });
      if (/^Warm:/i.test(x)) out.push({ ico: 'sun', text: 'Warm at mid-mountain: the snow will soften' });
    });
    var ch = get(r, 'run_to_run.change');
    if (ch === 'up') out.push({ ico: 'up', text: 'Up since yesterday\u2019s forecast' });
    if (ch === 'down') out.push({ ico: 'down', text: 'Down since yesterday\u2019s forecast' });
    return out.slice(0, 4).map(function (n) { return h('li', null, icon(n.ico), h('span', null, n.est ? withEst(n.text, n.est, 'wind') : n.text)); });
  }
  function nwsBlock(lead) {
    var fc = state.fc, n = fc.nws, rows = [], gaps = [];
    state.pts.forEach(function (p) {
      var np = nwsPoint(p);
      if (!np) return;
      var a = nwsWin(p, lead, 'night'), b = nwsWin(p, lead, 'day');
      if (!a && !b) return;
      function cell(x, plus) {
        if (!x || !isNum(x.snow_in)) return '\u2013';
        if (x.complete !== true) { if (isNum(x.covered_h) && isNum(x.hours)) gaps.push(Math.round(x.covered_h) + ' of the ' + Math.round(x.hours) + ' ' + (plus ? 'ski' : 'night') + ' hours'); return '\u2013'; }
        return (plus ? '+' : '') + fmtSnow(x.snow_in) + ' in';
      }
      var ours = get(rec(p, lead) || {}, 'night.snow_in.p50');
      rows.push(h('tr', null, h('th', { scope: 'row' }, label(p), h('span', { class: 'nws-e', text: isNum(np.cell_elev_ft) ? ' their cell ' + fmtFt(np.cell_elev_ft) : '' })),
        h('td', { class: 'nws-o', text: isNum(ours) ? fmtSnow(ours) + ' in' : '\u2013' }), h('td', null, h('b', { text: cell(a, false) })), h('td', { text: cell(b, true) })));
    });
    if (!rows.length) return null;
    var url = safeUrl(n.link);
    var uniq = gaps.filter(function (g, i) { return gaps.indexOf(g) === i; });
    return h('div', { class: 'nws' },
      h('p', { class: 'col-h', text: 'NWS forecast, same hours' }),
      h('table', { class: 'nws-t' },
        h('thead', null, h('tr', null, h('th', null, h('span', { class: 'vh', text: 'Height' })), h('th', { scope: 'col', text: 'Ours' }), h('th', { scope: 'col', text: 'NWS' }), h('th', { scope: 'col', text: 'NWS, ski hours' }))),
        h('tbody', null, rows)),
      h('p', { class: 'fact-s' }, (uniq.length ? 'NWS covers only ' + uniq.join(' / ') + ' here, so no NWS number is shown for it. ' : '') +
        'Shared out from its 6 h periods; its grid cells are not at our heights. Not in our forecast. ',
        url ? h('a', { href: url, rel: 'noopener', text: 'National Weather Service forecast' }) : 'Source: National Weather Service.'));
  }
  function renderDay(lead, animate) {
    var fc = state.fc, pts = state.pts, summit = pts[0], d = state.byLead[lead];
    var box = $('day');
    if (!d || !summit) { box.textContent = ''; return; }
    var r = state.rank[lead] || {}, x = rec(summit, lead) || {}, n = x.night || {}, dy = x.day, low = isLow(lead);
    var q = n.snow_in, dq = dy && dy.snow_in, tq = get(x, 'total.snow_in'), w = fc.windows || {};
    var title = fmtDay(d.date, { weekday: 'long', month: 'short', day: 'numeric' });
    var kind = typeof r.headline === 'string' ? r.headline.split(':')[0].replace(/^Already past$/i, '') : '';
    var rng = fmtRange(q), drng = fmtRange(dq), trng = fmtRange(tq);
    var dayIn = get(w, 'reliability.day.range80.inside');
    var narrow = !isNum(dayIn) ? txt('day_range_untested')
      : dayIn < 0.75 ? 'In testing this range was too narrow: it held about ' + Math.round(dayIn * 10) + ' times in 10.'
      : 'In testing this range held about ' + Math.round(dayIn * 10) + ' times in 10.';
    var m = d.nightDone ? stakeNight(d) : null, f50 = q && isNum(q.p50) ? (low ? '~' : '') + fmtSnow(q.p50) : null, dp = dayPlus(dq, low);

    var left = h('div', { class: 'day-a' },
      h('p', { class: 'kicker' }, lead === state.bestLead ? h('span', { class: 'kicker-a', text: 'Best day ahead' }) : null,
        [d.over ? 'Over' : d.today ? 'Today' : null, low ? 'Rough outlook' : null, 'Day ' + (state.days.indexOf(d) + 1) + ' of ' + state.days.length].filter(Boolean).join(' \u00b7 ')),
      h('h3', { text: title }),
      kind ? h('p', { class: 'day-head', text: kind }) : null,
      h('div', { class: 'pair' },
        h('div', { class: 'pair-n' },
          h('p', { class: 'col-h' }, state.win ? 'By first chair' : 'New snow', d.nightLabel ? h('span', { text: d.nightLabel }) : null),
          h('p', { class: 'pair-v' }, h('b', { text: m ? fmtSnow(m.snow_in) : f50 !== null ? f50 : '\u2013' }), h('span', { class: 'unit', text: ' in' }),
            m ? h('span', { class: 'pair-r', text: 'measured ' + onStake() + (f50 !== null ? '. Forecast was ' + f50 + ' in' + (rng ? ', likely ' + rng : '') : '') + '.' })
              : rng ? h('span', { class: 'pair-r', text: 'likely ' + rng }) : null)),
        dy ? h('div', { class: 'pair-d' },
          h('p', { class: 'col-h' }, 'While you ski', d.dayLabel ? h('span', { text: d.dayLabel }) : null),
          h('p', { class: 'pair-v' + (dp && /^[a-z]/.test(dp) ? ' is-words' : '') }, h('b', { text: dp || '\u2013' }), dp === 'none' ? null : h('span', { class: 'unit', text: ' in' }),
            drng ? h('span', { class: 'pair-r' }, withEst('range ' + drng, narrow, 'ski')) : null)) : null),
      tq && isNum(tq.p50) ? h('p', { class: 'fact-s', text: 'Whole ski day' + (get(w, 'total.local') ? ', ' + w.total.local : '') + ': ' + (low ? 'roughly ' : 'about ') + fmtSnow(tq.p50) + ' in' + (trng ? ', likely ' + trng : '') + '.' }) : null,
      h('dl', { class: 'facts' },
        isNum(r.score) ? h('div', null, h('dt', { text: 'Ski score' }), h('dd', null, h('b', { text: Math.round(r.score) }), h('span', { class: 'unit', text: ' / 100' }))) : null,
        r.confidence ? h('div', null, h('dt', { text: 'Confidence' }), h('dd', null, pips(r.confidence), h('b', { class: 'word', text: cap(r.confidence) }))) : null),
      h('div', { class: 'meters' }, h('p', { class: 'col-h', text: 'Chance of, ' + (state.win ? 'by first chair' : 'in 24 h') }),
        oddsMeters(n)),
      (function () { var ns = notes(d, r); return ns.length ? h('ul', { class: 'notes' }, ns) : null; })());

    var mtn = mountainSvg(lead, state.compact);
    var midCol = h('div', { class: 'day-b' },
      h('p', { class: 'col-h', text: (m ? 'The forecast for first chair' : state.win ? 'New snow by first chair' : 'New snow') + ', by height' }), mtn,
      mtn.rainNote ? h('p', { class: 'mtn-note' }, h('span', { class: 'sw-hatch', 'aria-hidden': 'true' }), withEst(mtn.rainNote, txt('rain_est'), 'wind')) : null,
      h('p', { class: 'fact-s', text: 'The blanket is drawn far thicker than life. Pale layer: how much it could reach.' }));

    var mid = pts.length > 2 ? pts[1] : null, mrec = mid && rec(mid, lead), thi = get(mrec || {}, (state.win ? 'day' : 'night') + '.temp_f.max'), tlo = get(n, 'temp_f.min');
    var dw = fc.density_words || {}, dp = n.density_pct, qWord = null, p50 = q && q.p50;
    if (isNum(dp) && isNum(dw.light_at_or_below_pct) && isNum(dw.heavy_above_pct)) qWord = dp <= dw.light_at_or_below_pct ? 'Lighter than usual' : dp > dw.heavy_above_pct ? 'Heavier than usual' : 'About average';
    else if (typeof n.density_word === 'string') qWord = cap(n.density_word.replace(/\s+here$/i, ''));
    var rated = isNum(p50) && p50 >= 2 && qWord;        // under about 2 in there is too little to call light or heavy
    var rain = baseRain(lead);
    var rainWord = rain.min === null ? '\u2013' : rain.min < 0.5 ? 'Likely' : rain.min < 0.85 ? 'Possible' : 'Unlikely';
    var rainSub = rain.min === null ? null : rain.min >= 0.995 ? 'All snow at the base'
      : 'Snow share at the base: ' + [rain.night !== null ? fmtPct(rain.night) + ' overnight' : null, rain.day !== null ? fmtPct(rain.day) + ' in lift hours' : null].filter(Boolean).join(', ');

    var right = h('div', { class: 'day-c' },
      nwsBlock(lead),
      fact(icon('temp'), 'Temperature',
        isNum(thi) ? [h('b', { text: Math.round(thi) + '\u00b0' }), 'F high at mid-mountain'] : '\u2013',
        isNum(tlo) ? 'Low ' + Math.round(tlo) + '\u00b0F at the summit overnight' : null,
        est(txt('temp_est'), 'temp')),
      fact(icon('flake'), 'Snow quality',
        h('b', { class: 'word', text: rated ? qWord : 'Too little to rate' }),
        rated ? (qWord === 'About average' ? 'Typical for ' + M.short : qWord === 'Lighter than usual' ? 'Light, dry snow' : 'Dense, wet snow') + (isNum(dp) ? ', about ' + Math.round(dp) + '% water' : '')
              : (isNum(p50) && p50 < 0.05 ? 'No new snow expected overnight' : 'Under about 2 in of new snow')),
      fact(icon('rain'), 'Rain at the base', h('b', { class: 'word', text: rainWord }), rainSub,
        est(txt('rain_est') + ' Treat it as a guess.', 'wind')));

    box.textContent = '';
    box.className = 'day' + (low ? ' is-low' : '');
    add(box, [left, midCol, right]);
    if (animate) { void box.offsetWidth; box.classList.add('swap'); }
  }
  function select(lead, byUser) {
    state.sel = lead;
    Array.prototype.forEach.call(document.querySelectorAll('#week-strip .d'), function (b) {
      b.setAttribute('aria-pressed', String(Number(b.getAttribute('data-lead')) === lead));
    });
    renderDay(lead, byUser && document.visibilityState === 'visible');
    if (byUser && window.matchMedia('(max-width: 760px)').matches) {
      var calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      $('day').scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
    }
    if (MAP) mapTry(mapUpdate);      // the map from above follows the chosen day
  }

  /* ---------- "how accurate has this been": one line ---------- */
  function renderScore(live, sb) {
    var link = h('a', { class: 'go', href: DETAILS + QS + '#scoreboard', text: 'Full scoreboard' });
    function ten(f) {            // ten squares: how many forecasts in ten had the real amount inside the likely range
      var box = h('span', { class: 'ten', 'aria-hidden': 'true' });
      for (var i = 0; i < 10; i++) box.appendChild(h('i', { style: 'background-size:' + Math.round(Math.max(0, Math.min(1, f * 10 - i)) * 100) + '% 100%' }));
      return box;
    }
    // First choice: first-chair nights checked on the snow stake, counting only nights when snow fell or was forecast.
    var rows = get(live || {}, 'night.stake_rows');
    rows = (Array.isArray(rows) ? rows : []).filter(function (r) {
      var o = r && r.ours_snow_in;
      return r && isNum(r.obs_snow_in) && o && isNum(o.p10) && isNum(o.p50) && isNum(o.p90) && (r.obs_snow_in >= 1 || o.p50 >= 1);
    });
    if (rows.length >= 10) {
      var hit = rows.filter(function (r) { return r.obs_snow_in >= r.ours_snow_in.p10 && r.obs_snow_in <= r.ours_snow_in.p90; }).length;
      var nights = {}, issued = 0;
      rows.forEach(function (r) { nights[r.ski_date] = 1; if (r.kind === 'issued') issued++; });
      var nN = Object.keys(nights).length;
      var atStake = rows.every(function (r) { return typeof r.point === 'string' && /stake/i.test(r.point); });
      fill('score-body', [
        h('p', { class: 'score-num' }, h('b', { text: hit }), h('span', { class: 'unit', text: ' of ' + rows.length })),
        h('div', { class: 'score-mid' }, ten(hit / rows.length),
          h('p', { class: 'score-text', text: 'first-chair forecasts' + (atStake ? ' at the stake\u2019s height' : '') + ' for the last ' + nN + ' snowy nights (1 in or more fell or was forecast) had ' + (str(get(live, 'night.truth_words')) || 'the stake reading') + ' inside the likely range. ' +
            (hit / rows.length > 0.85 ? 'The aim is 8 in 10: more means the ranges were wider than needed. ' : 'The aim is 8 in 10. ') +
            (issued === rows.length ? '' : issued === 0 ? 'Test forecasts on nights the model never saw; a small sample.' : issued + ' issued, the rest test forecasts on nights the model never saw; a small sample.') })),
        link]);
      return;
    }
    var items = get(sb || {}, 'coverage80.items'), ours = null, target = get(sb || {}, 'coverage80.nominal');
    (Array.isArray(items) ? items : []).forEach(function (x) { if (x && x.is_ours && isNum(x.value)) ours = x.value; });
    if (!isNum(ours)) { fill('score-body', [h('p', { class: 'score-text', text: txt('score_none') }), link]); return; }
    fill('score-body', [
      h('p', { class: 'score-num' }, h('b', { text: Math.round(ours * 100) }), h('span', { class: 'unit', text: '%' })),
      h('div', { class: 'score-mid' }, ten(ours),
        h('p', { class: 'score-text', text: 'of past forecasts landed in the likely range' + (isNum(target) ? ' (aim ' + Math.round(target * 100) + '%)' : '') + '. ' + txt('score_24h') })),
      link]);
  }
  function loadScore(files, gen) {
    files.scoreboard_live().then(function (live) {
      if (gen !== GEN) return;
      var rows = get(live || {}, 'night.stake_rows');
      if (Array.isArray(rows) && rows.length) { guard('score-body', function () { renderScore(live, null); }); return; }
      files.scoreboard().then(function (sb) { if (gen === GEN) guard('score-body', function () { renderScore(live, sb); }); });
    });
  }

  /* ---------- how much to trust this: the one place the caveats live ---------- */
  function trustFromData(list) {     // forecast.json trust[]: a mountain's own caveats, written by its pipeline from its own hindcast
    return list.filter(function (x) { return x && typeof x === 'object' && str(x.title) && str(x.text); }).map(function (x, i) {
      var l = x.link && typeof x.link === 'object' ? x.link : null, u = l && safeUrl(l.url);
      return [str(x.key) && /^[a-z0-9_-]{1,24}$/.test(x.key) ? x.key : 'n' + i, ICON[x.icon] ? x.icon : 'warn', x.title, [x.text, u ? [' ', h('a', { href: u, rel: 'noopener', text: str(l.text) || 'More' }), '.'] : null]];
    });
  }
  function renderTrust(fc) {
    fc = fc || {};
    var wide0 = !window.matchMedia('(max-width: 760px)').matches;
    function put(items) {
      fill('trust-body', items.map(function (x) {
        return h('details', { class: 'trust-item', id: 'trust-' + x[0], open: wide0 }, h('summary', null, icon(x[1]), h('h3', { text: x[2] })), h('p', null, x[3]));
      }));
    }
    if (Array.isArray(fc.trust) && fc.trust.length) { put(trustFromData(fc.trust)); return; }
    if (!M.builtin) {                // never Sun Valley's findings under another mountain's name
      put([['range', 'warn', 'Not yet graded here', ['This mountain\u2019s forecast file carries no tested caveats. Read every number as untested. The limits are listed on the Details page.']]]);
      return;
    }
    var avName = str(get(fc, 'backcountry.avalanche_center')) || SV.avalanche;
    var av = safeUrl(get(fc, 'backcountry.avalanche_center_url'));
    var nws = fc.nws && fc.nws.ok === true && state.win, cells = [];
    if (nws) state.pts.forEach(function (p) { var np = nwsPoint(p); if (np && isNum(np.cell_elev_ft)) cells.push(fmtFt(np.cell_elev_ft).replace(' ft', '')); });
    var w = fc.windows || {}, rel = get(w, 'reliability.ok') === true ? w.reliability : null, rn = rel && rel.night, rd = rel && rel.day;
    var stakeFt = isNum(get(state.obs || {}, 'stake.elev_ft')) ? fmtFt(state.obs.stake.elev_ft) : null;     // (from here on: Sun Valley's own sentences)
    function held(r) {               // "about 8 times in 10; the misses were mostly more snow", from windows.reliability
      var g = r && r.range80;
      if (!g || !isNum(g.inside)) return null;
      return 'about ' + Math.round(g.inside * 10) + ' times in 10' + (isNum(g.above) && isNum(g.below) && g.above !== g.below ? ', missing mostly on the ' + (g.above > g.below ? 'high side (more snow)' : 'low side (less snow)') : '');
    }
    function said(r, k) {            // odds of at least k in: what we said against what happened, over the bins the JSON carries
      var bins = get(r || {}, 'odds.' + k), n = 0, f = 0, o = 0;
      (Array.isArray(bins) ? bins : []).forEach(function (x) { if (x && isNum(x.n) && isNum(x.mean_forecast) && isNum(x.observed)) { n += x.n; f += x.n * x.mean_forecast; o += x.n * x.observed; } });
      return n >= 50 ? { f: f / n, o: o / n } : null;
    }
    var likely, odds = null, ski = null, edges = null;
    if (state.win) {
      var hn = held(rn), big = rn && rn.observed_ge_6in, o3 = said(rn, '3');
      likely = [hn ? 'In tests on past winters, when at least 1 in was forecast, the stake landed inside the range ' + hn + '.'
                   : 'The range is meant to hold 8 times in 10. This run carries no test result for it.',
        big && isNum(big.mean_forecast_median_cm) && isNum(big.mean_observed_cm) ? ' Big nights run low: on nights of 6 in or more the middle number averaged ' + fmtSnow(big.mean_forecast_median_cm / 2.54) + ' in when ' + fmtSnow(big.mean_observed_cm / 2.54) + ' in fell.' : '',
        typeof w.lead1_note === 'string' ? ' A number for a night already under way has read about 10% low.' : ''];
      odds = [o3 && Math.abs(o3.f - o3.o) >= 0.05 ? 'The chance of 3 in or more ran ' + (o3.o > o3.f ? 'low' : 'high') + ' in testing: we said ' + fmtPct(o3.f) + ' on average, it happened ' + fmtPct(o3.o) + ' of the time. '
                 : o3 ? 'The chance of 3 in or more was about right in testing. ' : '',
        'The chance of 12 in or more is a guess: very few nights that big exist to check it against.'];
      var hd = held(rd), sc = get(w, 'day.baldy_snow_scale');
      ski = [hd ? 'Its range is too narrow: it held ' + hd + '.' : 'Its range is too narrow in testing.',
        isNum(sc) && sc !== 1 && get(w, 'day.baldy_snow_scale_words') ? ' The amount is the model\u2019s times ' + sc + ', a factor fitted on the one stake board: the least certain number here.' : '',
        ' Daytime stake readings run low as the night\u2019s snow settles.'];
      edges = ['The weather model works in 3 hour steps that do not line up with the start and end of the night, so snow near either end can land on the wrong side of first chair.'];
    } else {
      likely = ['Today\u2019s numbers are the older ' + (get(w, 'legacy_24h.label') || '24 h') + ' totals, because the first-chair step failed in this run. Their range was tested on water at nearby snow gauges, not on snow on Baldy: see the scoreboard.'];
    }
    var items = [
      ['stake', 'stake', 'No instruments on Baldy', ['No snow gauge, thermometer or wind sensor on the mountain. One snow stake' + (stakeFt ? ' at ' + stakeFt : '') + ', read from a camera picture to about half an inch, is the only check.']],
      ['range', 'range', 'What \u201clikely\u201d means', likely],
      odds ? ['odds', 'ruler', 'The chances', odds] : null,
      ski ? ['ski', 'lifts', '\u201cWhile you ski\u201d is shakier', ski] : null,
      ['temp', 'temp', 'Temperatures are model values', ['Typically off by 4 to 5 \u00b0F on 24 h highs and lows, and not checked for these hours. The \u201cright now\u201d temperature is the snow gauge closest in height to the stake, not on Baldy.']],
      ['wind', 'wind', 'Wind and rain are estimates', ['Ridge wind and gusts have never been checked against a sensor here, and the lift-hours wind blends an early-morning and a late-afternoon model snapshot; lift holds are not predicted. The rain/snow line and the rain/snow split at the base are untested.']],
      edges ? ['hours', 'clock', 'The hours are approximate', edges] : null,
      ['nws', 'nws', nws ? 'The NWS numbers are theirs' : 'Against the NWS', [
        nws ? 'Shown for comparison, not used in this forecast and not tested here. They come in 6 h blocks' + (cells.length ? ' for grid cells at ' + cells.join(' / ') + ' ft' : '') + ', so hours and heights differ from ours. ' : '',
        'On the older 24 h totals this forecast tested level with the NWS blend of models' + (state.win ? '; the first-chair numbers have no such test.' : '.')]],
      ['rough', 'slide', 'Rough outlooks and avalanches', ['Rough outlook days have little skill beyond the seasonal average: read them as \u201csomething may be coming\u201d. Confidence labels and the \u201csince yesterday\u201d note were tested on 24 h totals' + (state.win ? ', not these hours' : '') + '. This is weather only: before leaving the resort, read the ',
        av ? h('a', { href: av, rel: 'noopener', text: avName }) : avName, '.']]
    ].filter(Boolean);
    var mt = MAP && MAP.id === M.id && MAP.st.meta.trust;      // the map's own caveat, from map.json (another mountain carries it in trust[])
    if (mt && typeof mt === 'object') items = items.concat(trustFromData([mt]));
    // Each item is a <details>: all open on a wide screen (the summary is then plain text), closed on a phone until tapped.
    put(items);
  }

  /* ---------- the mountain from above ----------
     CONTRACT.md "MOUNTAIN MAP". Static terrain per mountain (map.json, relief.webp, grid.png / grid.bin: built by hand,
     committed) + two layers: NEW SNOW = this page's own amount by height (amtPts / amtOn, as the side profile) on each
     30 m cell, with wind marks from forecast.json ski_days[].wind_load; ON THE GROUND = snowdepth.json squares as they
     come, with measured points from obs.json as dots. Lifts are drawn neutral: each path carries data-lift="<id>" and
     nothing else. "What's open?" is one outbound link (sites.json status_link); no lift status is read anywhere.
     No map block in sites.json = nothing is requested and the section stays hidden. A failure in here hides the
     section and touches no other panel.
     THE PICTURE IS TURNED: map.json meta.up_bearing_deg is the compass bearing that points up the screen (0 = north
     up; the definition's map.up_bearing_deg, so the summit sits at the top as on a trail map). Every x, y of map.json,
     the relief and the grid are already in the picture's frame; only three things here know about the turn: lon/lat
     <-> picture (mapXY, mapLL: the depth squares), the north arrow, and the wind (arrow and streaks). The grid's
     aspect is a TRUE compass bearing, so "faces NE" and the wind rule need nothing. */
  var MAPS = {};                     // static terrain per mountain id (a promise), kept for the life of the page
  var MAP = null;                    // the map on screen: { id, st, link, mode, depth, depthDone, cross, calc, ui }
  var RAMP_NEW = [0.5, 1, 3, 6, 12, 18, 24], RAMP_MIX = [0.10, 0.22, 0.36, 0.52, 0.70, 1];
  var OCT = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  var MAP_INK = null;                // colours read once from the brand kit's tokens
  function hexRgb(v, d) { var m = /^\s*#([0-9a-f]{6})\s*$/i.exec(v || ''); var n = m ? parseInt(m[1], 16) : d; return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  function rgb(c, a) { return a === undefined ? 'rgb(' + c.join(',') + ')' : 'rgba(' + c.join(',') + ',' + a + ')'; }
  function mapInk() {
    if (MAP_INK) return MAP_INK;
    var cs = window.getComputedStyle(document.querySelector('.jd-root') || document.documentElement);
    var link = hexRgb(cs.getPropertyValue('--link'), 0x1f4fa8), paper = hexRgb(cs.getPropertyValue('--paper'), 0xffffff);
    var ramp = RAMP_MIX.map(function (p) { return link.map(function (v, i) { return Math.round(v * p + paper[i] * (1 - p)); }); });
    ramp.push(hexRgb(cs.getPropertyValue('--link-hover'), 0x123570));
    MAP_INK = { link: link, paper: paper, ink: hexRgb(cs.getPropertyValue('--ink'), 0x1a1a1a), graphite: hexRgb(cs.getPropertyValue('--graphite'), 0x555555), ramp: ramp,
      font: cs.getPropertyValue('font-family') || 'sans-serif' };
    return MAP_INK;
  }
  /* The depth classes of one mountain on one date: up to six even steps over the depths that are in the file, so the
     map shows where the snow is deeper ON THIS MOUNTAIN. The legend prints the real edges; a tint is not the same
     depth on another mountain or another date. idx = which of the ramp's colours each class takes (the darkest is
     left out, so lifts and relief stay readable). */
  function depthScale(a) {
    var lo = Infinity, hi = -Infinity;
    a.forEach(function (v) { if (isNum(v) && v > 0) { if (v < lo) lo = v; if (v > hi) hi = v; } });
    if (lo > hi) return { edges: [], idx: [] };
    var steps = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 24, 30, 40, 50, 60, 100, 200], st = 200, s0 = 0, n = 1;
    for (var i = 0; i < steps.length; i++) { st = steps[i]; s0 = Math.floor(lo / st) * st; n = Math.floor((hi - s0) / st) + 1; if (n <= 6) break; }
    n = Math.min(6, n);
    var edges = [], idx = [];
    for (var k = 0; k < n; k++) { edges.push(s0 + k * st); idx.push(n === 1 ? 3 : Math.round(k * 5 / (n - 1))); }
    return { edges: edges, idx: idx };
  }
  function classOf(v, edges) { var c = -1; if (!isNum(v)) return c; for (var i = 0; i < edges.length; i++) if (v >= edges[i]) c = i; return c; }
  function mapTry(fn) {
    try { return fn(); } catch (e) {
      if (window.console) console.error('Panel map failed:', e);
      MAP = null;
      var sec = $('map'); if (sec) { sec.textContent = ''; sec.hidden = true; }
      return null;
    }
  }
  function mapSection() {
    var sec = $('map');
    if (!sec) {                      // an older copy of the page: make the place for it, after the week
      var wk = $('week');
      if (!wk || !wk.parentNode) return null;
      sec = h('section', { id: 'map', class: 'map', hidden: true });
      wk.parentNode.insertBefore(sec, wk.nextSibling);
    }
    return sec;
  }
  function mapClear() {
    if (MAP && MAP.ui && MAP.ui.ro) MAP.ui.ro.disconnect();
    MAP = null;
    var sec = $('map'); if (sec) { sec.textContent = ''; sec.hidden = true; }
  }
  function loadImg(url) {
    return new Promise(function (res) { var im = new Image(); im.onload = function () { res(im); }; im.onerror = function () { res(null); }; im.src = url; });
  }
  /* The static files of one mountain. The grid is read from grid.png through a canvas and checked against the three
     byte sums in map.json; a browser that alters canvas reads gets grid.bin (the same bytes). The static files are
     asked for with ?v=<build stamp of map.json>, so a rebuilt terrain is never mixed with an older cached picture. */
  function mapStatic(site) {
    var e = site && site.entry && site.entry.map, id = site && site.id;
    if (!e || typeof e !== 'object') return Promise.resolve(null);
    if (SAMPLE && Array.isArray(e.sample_sets) && e.sample_sets.indexOf(SAMPLE) < 0) return Promise.resolve(null);
    var meta = okPath(e.meta), relief = okPath(e.relief), grid = okPath(e.grid), bin = okPath(e.grid_bin);
    if (!meta || !grid) return Promise.resolve(null);
    if (MAPS[id]) return MAPS[id];
    var p = getJSON(meta).then(function (j) {
      var m = j && j.meta, g = m && m.grid, box = m && m.box;
      if (!g || !box || !isNum(g.w) || !isNum(g.h) || g.w < 2 || g.h < 2 || g.w * g.h > 4e5 || !isNum(g.elev0_m) || !isNum(g.elev_step_m) || !isNum(m.width_m) || !isNum(m.height_m) ||
          !(m.width_m > 0) || !(m.height_m > 0) || !isNum(m.m_per_deg_lon) || !isNum(m.m_per_deg_lat) || !isNum(box.west) || !isNum(box.north)) return null;
      var n = g.w * g.h, v = '?v=' + (String(m.built_utc || m.version || '').replace(/[^0-9A-Za-z]/g, '') || '1');
      function good(a) {
        if (!a || a.length !== n * 3) return false;
        if (!Array.isArray(g.sum)) return true;
        var s0 = 0, s1 = 0, s2 = 0;
        for (var i = 0; i < a.length; i += 3) { s0 += a[i]; s1 += a[i + 1]; s2 += a[i + 2]; }
        return s0 === g.sum[0] && s1 === g.sum[1] && s2 === g.sum[2];
      }
      return loadImg(grid + v).then(function (im) {
        if (!im || im.naturalWidth !== g.w || im.naturalHeight !== g.h) return null;
        try {
          var c = document.createElement('canvas'); c.width = g.w; c.height = g.h;
          var x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0);
          var d = x.getImageData(0, 0, g.w, g.h).data, a = new Uint8Array(n * 3);
          for (var i = 0; i < n; i++) { a[i * 3] = d[i * 4]; a[i * 3 + 1] = d[i * 4 + 1]; a[i * 3 + 2] = d[i * 4 + 2]; }
          return good(a) ? { a: a, how: 'png' } : null;
        } catch (err) { return null; }
      }).then(function (r) {
        if (r || !bin) return r;
        return fetch(bin + v).then(function (q) { return q.ok ? q.arrayBuffer() : null; }).then(function (b) {
          var a = b ? new Uint8Array(b) : null;
          return good(a) ? { a: a, how: 'bin' } : null;
        }).catch(function () { return null; });
      }).then(function (r) {
        if (!r) return null;
        var elev = new Float32Array(n);
        for (var i = 0; i < n; i++) elev[i] = (g.elev0_m + r.a[i * 3] * g.elev_step_m) / 0.3048;
        // the turn of the picture, and the cells without elevation (the corners of a turned frame can reach past the terrain file)
        var up = isNum(m.up_bearing_deg) ? ((m.up_bearing_deg % 360) + 360) % 360 : 0, o = m.origin && isNum(m.origin.lon) && isNum(m.origin.lat) ? m.origin : { lon: box.west, lat: box.north };
        var geo = { up: up, c: Math.cos(up * Math.PI / 180), s: Math.sin(up * Math.PI / 180), lon0: o.lon, lat0: o.lat };
        var ndb = isNum(g.nodata_b) && isNum(g.nodata_cells) && g.nodata_cells > 0 ? g.nodata_b : -1, nd = null;
        if (ndb >= 0) { nd = new Uint8Array(n); for (var k = 0; k < n; k++) if (r.a[k * 3 + 2] === ndb) nd[k] = 1; }
        var valid = Array.isArray(m.valid) && m.valid.length >= 6 && m.valid.length % 2 === 0 && m.valid.every(isNum) ? m.valid : null;
        return (relief ? loadImg(relief + v) : Promise.resolve(null)).then(function (im) {
          return { j: j, meta: m, grid: r.a, how: r.how, elev: elev, relief: im, geo: geo, nd: nd, valid: valid };
        });
      });
    }).then(function (st) { if (!st) delete MAPS[id]; return st; });
    MAPS[id] = p;
    return p;
  }
  function mapLoad(site, gen) {
    var e = site ? site.entry : null, sl = e && e.status_link, u = sl && typeof sl === 'object' ? safeUrl(sl.url) : null;
    var link = u && /^https:\/\//.test(u) ? { url: u, text: str(sl.text) || 'Lift and trail status' } : null;
    mapStatic(site).then(function (st) {
      if (gen !== GEN) return;
      var sec = mapSection();
      if (!sec) return;
      if (!st) {                     // no map: the status link alone, or nothing
        if (link) { sec.textContent = ''; add(sec, [h('div', { class: 'map-only' }, mapStatus(link, 'h2'))]); sec.hidden = false; }
        return;
      }
      MAP = { id: site.id, st: st, link: link, mode: 'new', depth: null, depthDone: false, cross: null, calc: null, ui: null };
      mapTry(mapBuild);
      mapTry(mapUpdate);
      if (MAP && M.builtin && state.fc) guard('trust-body', function () { renderTrust(state.fc); });
      var dp = okPath(e.map.depth);
      if (dp && SAMPLE && SAMPLE !== '1') dp = dp.replace(/[^/]*$/, '') + SAMPLE + '/snowdepth.json';
      getJSON(dp).then(function (dj) {
        if (gen !== GEN || !MAP) return;
        MAP.depthDone = true;
        MAP.depth = mapTry(function () { return depthRead(dj); });
        if (MAP) mapTry(mapUpdate);
      });
    });
  }
  /* snowdepth.json as the page may draw it, or null (missing, broken, or older than missing_after_days).
     Age counts from valid_utc, the hour the analysis describes. */
  function depthRead(j) {
    var c = j && j.cells, a = c && c.depth_in, t = j ? ms(j.valid_utc) : null;
    if (!j || j.ok === false || !c || !Array.isArray(a) || !isNum(c.nx) || !isNum(c.ny) || c.nx < 1 || c.ny < 1 || a.length !== c.nx * c.ny ||
        !isNum(c.west) || !isNum(c.north) || !isNum(c.dlon) || !isNum(c.dlat) || !(c.dlon > 0) || !(c.dlat > 0) || !isNum(t)) return null;
    var ageH = (nowMs() - t) / 36e5, miss = isNum(j.missing_after_days) ? j.missing_after_days : 7, stale = isNum(j.stale_after_h) ? j.stale_after_h : 54;
    if (ageH > miss * 24) return null;
    var date = str(j.valid_date) || String(j.valid_utc).slice(0, 10);
    return { j: j, c: c, a: a, old: ageH > stale, ageH: ageH, date: date, scale: depthScale(a) };
  }
  function mapStatus(link, tag) {
    return [h(tag || 'h3', { class: 'map-open-h', text: 'What\u2019s open?' }),
      h('p', { class: 'map-open' }, h('a', { href: link.url, target: '_blank', rel: 'noopener noreferrer', text: link.text })),
      h('p', { class: 'map-fine', text: 'The resort\u2019s own page. Lift status is not shown here.' })];
  }
  function dOf(pts, close) {
    if (!Array.isArray(pts) || pts.length < 4) return '';
    var out = '';
    for (var i = 0; i + 1 < pts.length; i += 2) { if (!isNum(pts[i]) || !isNum(pts[i + 1])) return ''; out += (i ? 'L' : 'M') + pts[i] + ' ' + pts[i + 1]; }
    return out + (close ? 'Z' : '');
  }
  function liftName(l) { return str(l.name) || (l.type === 'magic_carpet' ? 'Carpet' : 'Lift'); }
  function mapBuild() {
    var sec = mapSection(), st = MAP.st, m = st.meta, j = st.j, W = m.width_m, H = m.height_m, u = MAP.ui = {};
    function btn(mode, text) {
      return h('button', { type: 'button', class: 'map-tg', 'aria-pressed': 'false', on: { click: function () {
        if (MAP && MAP.mode !== mode) { MAP.mode = mode; mapTry(mapUpdate); }
      } } }, text);
    }
    function step(dir, lbl, ch) {
      return h('button', { type: 'button', class: 'map-step', 'aria-label': lbl, on: { click: function () {
        var i = -1; state.days.forEach(function (d, k) { if (d.lead === state.sel) i = k; });
        var t = state.days[i + dir]; if (i >= 0 && t) select(t.lead, false);
      } } }, ch);
    }
    u.bNew = btn('new', 'New snow'); u.bGround = btn('ground', 'On the ground');
    u.prev = step(-1, 'Day before', '\u2039'); u.next = step(1, 'Day after', '\u203a');
    u.dayLbl = h('span', { class: 'map-day' });
    u.note = h('span', { class: 'map-tg-note' });
    // one short cue so nobody takes the top of the picture for north
    var up = st.geo.up, northAt = str(m.north_words) || ['at the top', 'to the upper right', 'to the right', 'to the lower right', 'at the bottom', 'to the lower left', 'to the left', 'to the upper left'][Math.floor(((360 - up) % 360 + 22.5) / 45) % 8];
    // the cue on the page is one short sentence; where north lies is said by the arrow, its tooltip and the screen-reader text
    u.cue = up ? 'Summit at the top, as on the trail map.' : ''; u.cueNorth = up ? 'North is ' + northAt + '.' : '';
    u.cueWords = up ? u.cue + ' ' + u.cueNorth : '';
    var head = h('header', { class: 'sec-head map-head' },
      h('div', { class: 'map-title' }, h('h2', { id: 'map-h', text: 'The mountain from above' }), u.cue ? h('p', { class: 'map-cue', text: u.cue }) : null),
      h('div', { class: 'map-ctl' },
        h('div', { class: 'map-toggle', role: 'group', 'aria-label': 'Snow layer' }, u.bNew, u.bGround), u.note,
        h('div', { class: 'map-stepper', role: 'group', 'aria-label': 'Day shown on the map' }, u.prev, u.dayLbl, u.next)));
    u.line = h('p', { class: 'map-line' });
    u.canvas = h('canvas', { class: 'map-cv', 'aria-hidden': 'true' });

    // lines, in the map's own metres: runs faint, the ski-area outline dashed, lifts in ink over a paper casing
    var svg = s('svg', { class: 'map-svg', viewBox: '0 0 ' + W + ' ' + H, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    var runs = (Array.isArray(j.runs) ? j.runs : []).map(function (r) { return r ? dOf(r.pts) : ''; }).join('');
    if (runs) svg.appendChild(s('path', { class: 'map-run', d: runs }));
    u.bound = (Array.isArray(j.boundary) ? j.boundary : []).map(function (b) { return b && dOf(b.pts) ? b.pts : null; }).filter(Boolean);
    u.bound.forEach(function (pts) { svg.appendChild(s('path', { class: 'map-bound', d: dOf(pts, true) })); });
    u.lifts = (Array.isArray(j.lifts) ? j.lifts : []).filter(function (l) { return l && dOf(l.pts); });
    u.lifts.forEach(function (l) { svg.appendChild(s('path', { class: 'map-lift-c', d: dOf(l.pts) })); });
    u.liftEl = u.lifts.map(function (l) {
      var p = l.pts, n = p.length, small = l.type === 'magic_carpet' || l.type === 'platter' || l.type === 'rope_tow' || (isNum(l.length_m) && l.length_m < 200);
      var el = s('path', { class: 'map-lift' + (small ? ' is-small' : ''), d: dOf(p), 'data-lift': str(l.id) });
      svg.appendChild(el);
      if (!small) svg.appendChild(s('path', { class: 'map-lift-e', d: 'M' + p[0] + ' ' + p[1] + 'h0.01M' + p[n - 2] + ' ' + p[n - 1] + 'h0.01' }));
      return el;
    });
    u.marks = h('div', { class: 'map-marks', 'aria-hidden': 'true' });
    u.fixed = h('div', { class: 'map-marks', 'aria-hidden': 'true' });
    u.tip = h('span', { class: 'map-tip', hidden: true });
    u.cross = h('div', { class: 'map-cross', 'aria-hidden': 'true' }, u.tip);

    function at(ev) {
      // against the drawn area: the canvas and the lines start inside the stage's border
      var r = u.stage.getBoundingClientRect(), iw = u.stage.clientWidth, ih = u.stage.clientHeight;
      if (!iw || !ih) return;
      MAP.cross = { fx: Math.min(0.9999, Math.max(0, (ev.clientX - r.left - u.stage.clientLeft) / iw)), fy: Math.min(0.9999, Math.max(0, (ev.clientY - r.top - u.stage.clientTop) / ih)), ptr: true };
      mapReadout();
    }
    u.stage = h('div', { class: 'map-stage', tabindex: '0', role: 'group', 'aria-label': 'Map of ' + M.mountain + ' from above. ' + (u.cueWords ? u.cueWords + ' ' : '') + 'Arrow keys move the crosshair; Home goes back to the summit.',
      style: 'aspect-ratio:' + W + '/' + H, on: {
        pointermove: function (ev) { if (MAP && MAP.ui === u && ev.pointerType !== 'touch') mapTry(function () { at(ev); }); },
        pointerdown: function (ev) { if (MAP && MAP.ui === u) mapTry(function () { at(ev); }); },
        pointerleave: function (ev) { if (MAP && MAP.ui === u && ev.pointerType !== 'touch') { MAP.cross = null; mapTry(mapReadout); } },
        keydown: function (ev) {
          if (!MAP || MAP.ui !== u) return;
          var g = m.grid, k = ev.key, n = ev.shiftKey ? 1 : 8, c = MAP.cross || mapHome();
          var dx = k === 'ArrowLeft' ? -n : k === 'ArrowRight' ? n : 0, dy = k === 'ArrowUp' ? -n : k === 'ArrowDown' ? n : 0;
          if (k === 'Home') MAP.cross = null;
          else if (dx || dy) MAP.cross = { fx: Math.min(0.9999, Math.max(0, c.fx + dx / g.w)), fy: Math.min(0.9999, Math.max(0, c.fy + dy / g.h)), ptr: true };
          else return;
          ev.preventDefault();
          mapTry(mapReadout);
        } } }, u.canvas, svg, u.marks, u.fixed, u.cross);
    u.sum = h('figcaption', { class: 'vh' });
    u.fig = h('figure', { class: 'map-fig', style: '--ar:' + (W / H).toFixed(4) }, u.stage, u.sum);

    u.read = h('div', { class: 'map-read', 'aria-live': 'polite' });
    var chips = h('div', { class: 'map-chips', role: 'group', 'aria-label': 'Jump to a forecast point' },
      (Array.isArray(j.points) ? j.points : []).filter(function (p) { return p && Array.isArray(p.cell); }).map(function (p) {
        return h('button', { type: 'button', class: 'map-chip', text: ROLE_LABEL[p.role] || str(p.name) || 'Point', on: { click: function () {
          if (!MAP || MAP.ui !== u) return;
          MAP.cross = mapAtCell(p.cell); mapTry(mapReadout);
        } } });
      }));
    u.legend = h('div', { class: 'map-legend' });
    var credits = (Array.isArray(m.credits) ? m.credits : []).filter(function (c) { return c && str(c.short); });
    u.credits = h('p', { class: 'map-credits' });
    u.creditsStatic = credits.map(function (c) { var cu = safeUrl(c.url); return cu ? h('a', { href: cu, rel: 'noopener', text: c.short }) : h('span', { text: c.short }); });
    u.trust = h('p', { class: 'map-trust' });
    sec.textContent = '';
    add(sec, [head, u.line,
      h('div', { class: 'map-grid' }, u.fig,
        h('div', { class: 'map-rail' }, h('div', { class: 'map-box' }, u.read, chips), u.legend,
          MAP.link ? h('div', { class: 'map-box map-status' }, mapStatus(MAP.link)) : null)),
      u.trust, u.credits]);
    sec.removeAttribute('aria-label'); sec.setAttribute('aria-labelledby', 'map-h');
    sec.hidden = false;

    // marks that never change: north (an arrow turned to TRUE north, its N kept upright at the arrow's head), scale
    var mile = 1609.344, bar = W > 4 * mile ? mile : mile / 2, nth = -up * Math.PI / 180;
    // the scale bar goes in the bottom corner that has no lodge or point under it (left unless only the right one is free)
    var near = function (left) { return [].concat(j.marks || [], j.points || []).some(function (q) { return q && isNum(q.x) && isNum(q.y) && q.y / H > 0.8 && (left ? q.x / W < 0.32 : q.x / W > 0.68); }); };
    var scaleRight = near(true) && !near(false);
    add(u.fixed, [h('div', { class: 'map-north' + (up ? ' is-turned' : ''), title: up ? u.cueNorth.replace(/\.$/, '') : 'North' },
      s('svg', { viewBox: '-26 -26 52 52', width: 52, height: 52, style: 'transform:rotate(' + (-up).toFixed(1) + 'deg)' },
        s('path', { d: 'M0 19V-3', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.4, 'stroke-linecap': 'round' }), s('path', { d: 'M0 -11L6.500 1H-6.500Z', fill: 'currentColor' })),
      h('b', { text: 'N', style: 'left:' + (26 + 18 * Math.sin(nth)).toFixed(1) + 'px;top:' + (26 - 18 * Math.cos(nth)).toFixed(1) + 'px' })),
      h('div', { class: 'map-scale' + (scaleRight ? ' is-right' : ''), style: 'width:' + (bar / W * 100).toFixed(2) + '%' }, h('span', { text: bar === mile ? '1 mile' : '\u00bd mile' }))]);
    var raf = 0;
    if (window.ResizeObserver) {
      u.ro = new ResizeObserver(function () {
        if (raf) return;
        raf = window.requestAnimationFrame(function () { raf = 0; if (MAP && MAP.ui === u) mapTry(function () { mapPaint(); mapPlace(); }); });
      });
      u.ro.observe(u.stage);
    }
  }
  function mapAtCell(cell) { var g = MAP.st.meta.grid; return { fx: (cell[0] + 0.5) / g.w, fy: (cell[1] + 0.5) / g.h, ptr: false }; }
  function mapHome() {
    var pts = MAP.st.j.points, p = Array.isArray(pts) ? pts.filter(function (x) { return x && x.role === 'summit' && Array.isArray(x.cell); })[0] : null;
    return p ? mapAtCell(p.cell) : { fx: 0.5, fy: 0.5, ptr: false };
  }
  /* Everything the drawing and the readout need for the chosen day: the three amounts by height, the wind side of
     every cell (+level loaded, -level stripped, 0 none) and the height below which rain may mix in (as the profile). */
  function mapCalc() {
    var st = MAP.st, m = st.meta, g = m.grid, n = g.w * g.h, a = st.grid, lead = state.sel, d = lead !== null ? state.byLead[lead] : null;
    var c = MAP.calc = { lead: lead, d: d || null, ok: !!(d && state.pts.length), low: false, a50: [], a10: [], a90: [], wl: undefined, mark: new Int8Array(n), mixTop: null, loaded: [], stripped: [] };
    if (!c.ok) return c;
    var pts = state.pts, ds = pts.map(function (p) { var x = rec(p, lead) || {}; return x.night || {}; });
    c.low = isLow(lead);
    /* On the map each forecast point sits at the height of ITS OWN grid cell (a 30 m mean, up to 23 ft under the
       point's surveyed height), so the cell under a plate is always painted with the plate's number. */
    var cellE = {};
    (Array.isArray(st.j.points) ? st.j.points : []).forEach(function (p) {
      if (p && Array.isArray(p.cell) && p.cell[0] >= 0 && p.cell[0] < g.w && p.cell[1] >= 0 && p.cell[1] < g.h) cellE[p.pid] = st.elev[p.cell[1] * g.w + p.cell[0]];
    });
    function onGrid(a0) {
      var b = a0.map(function (o) { return { e: isNum(cellE[o.pid]) ? cellE[o.pid] : o.e, v: o.v, pid: o.pid }; });
      for (var q = 1; q < b.length; q++) if (!(b[q].e < b[q - 1].e)) return a0;
      return b;
    }
    c.a50 = onGrid(amtPts(pts, ds, 'p50')); c.a10 = onGrid(amtPts(pts, ds, 'p10')); c.a90 = onGrid(amtPts(pts, ds, 'p90'));
    c.ok = c.a50.length > 0;
    c.flat = c.a50.length > 1 && c.a50.every(function (o) { return classOf(o.v, RAMP_NEW) === classOf(c.a50[0].v, RAMP_NEW); }) && classOf(c.a50[0].v, RAMP_NEW) >= 0;
    c.bare = c.a50.every(function (o) { return classOf(o.v, RAMP_NEW) < 0; });
    // rain: the same rule as the side profile (mountainSvg)
    var eTop = pts[0].elev_ft, eBase = pts[pts.length - 1].elev_ft, rain = baseRain(lead), sl = null;
    ds.forEach(function (x) { if (isNum(x.snow_level_ft)) sl = sl === null ? x.snow_level_ft : Math.max(sl, x.snow_level_ft); });
    // the map reaches below the base point (Mammoth's lower lodges): there the hatch follows the snow level down to the lowest ski-area cell
    var slLow = Math.min(eBase - 270, isNum(m.ski_min_ft) ? m.ski_min_ft : Infinity);
    var slShown = sl !== null && sl > slLow && sl < eTop, nearBase = sl === null || sl <= eBase + 300;
    c.mixTop = rain.when !== null && nearBase ? eBase + 170 : (slShown ? sl : null);
    // wind sides
    var wl = state.win && d.meta ? d.meta.wind_load : undefined;
    c.wl = wl && typeof wl === 'object' ? wl : null;
    if (c.wl && isNum(c.wl.level) && c.wl.level > 0) {
      var L = c.wl.loading_by_aspect || {}, S = c.wl.stripped_by_aspect || {}, floor = isNum(m.wind_floor_ft) ? m.wind_floor_ft : -1e9, smin = isNum(m.slope_min_deg) ? m.slope_min_deg : 10;
      var lo = OCT.map(function (k) { return isNum(L[k]) && L[k] > 0 ? Math.min(3, Math.round(L[k])) : 0; }), sp = OCT.map(function (k) { return isNum(S[k]) && S[k] > 0 ? Math.min(3, Math.round(S[k])) : 0; });
      c.loaded = OCT.filter(function (k, i) { return lo[i] > 0 && !sp[i]; }); c.stripped = OCT.filter(function (k, i) { return sp[i] > 0 && !lo[i]; });
      for (var i = 0; i < n; i++) {
        if ((st.nd && st.nd[i]) || a[i * 3 + 2] / 3 < smin || st.elev[i] < floor) continue;
        var o = Math.floor((a[i * 3 + 1] * 360 / 256 + 22.5) / 45) % 8;
        if (lo[o] && !sp[o]) c.mark[i] = lo[o]; else if (sp[o] && !lo[o]) c.mark[i] = -sp[o];
      }
    }
    return c;
  }
  /* lon/lat -> the picture's metres (x right, y down) and back. e, n = ground metres east and north of the picture's
     top-left corner; the picture is turned so that compass bearing geo.up points up (map.json meta.projection). */
  function mapXY(st, lon, lat) {
    var m = st.meta, q = st.geo, e = (lon - q.lon0) * m.m_per_deg_lon, n = (lat - q.lat0) * m.m_per_deg_lat;
    return [e * q.c - n * q.s, -(e * q.s + n * q.c)];
  }
  function mapLL(st, xm, ym) {
    var m = st.meta, q = st.geo;
    return [q.lon0 + (xm * q.c - ym * q.s) / m.m_per_deg_lon, q.lat0 - (xm * q.s + ym * q.c) / m.m_per_deg_lat];
  }
  function depthAt(dp, st, xm, ym) {       // the analysis square under a point of the map; undefined = outside the squares
    var c = dp.c, ll = mapLL(st, xm, ym), lon = ll[0], lat = ll[1];
    var i = Math.floor((lon - c.west) / c.dlon), k = Math.floor((c.north - lat) / c.dlat);
    if (i < 0 || k < 0 || i >= c.nx || k >= c.ny) return undefined;
    var v = dp.a[k * c.nx + i];
    return isNum(v) ? v : null;
  }
  function mapPaint() {
    var u = MAP.ui, st = MAP.st, m = st.meta, g = m.grid, c = MAP.calc, ink = mapInk(), cv = u.canvas;
    var cw = u.stage.clientWidth, ch = u.stage.clientHeight;
    if (!cw || !ch || !c) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1), W = Math.round(cw * dpr), H = Math.round(ch * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    var x = cv.getContext('2d'), kx = W / m.width_m, ky = H / m.height_m, ground = MAP.mode === 'ground' && MAP.depth;
    x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1;
    x.fillStyle = rgb(ink.paper); x.fillRect(0, 0, W, H);
    // a turned picture can have corners without elevation: nothing is painted there (paper)
    if (st.valid && window.Path2D) {
      var vp = new Path2D();
      for (var vi = 0; vi + 1 < st.valid.length; vi += 2) { if (vi) vp.lineTo(st.valid[vi] * kx, st.valid[vi + 1] * ky); else vp.moveTo(st.valid[vi] * kx, st.valid[vi + 1] * ky); }
      vp.closePath();
      x.save(); x.clip(vp);
      try { body(); } finally { x.restore(); }
    } else body();
    function body() {
    if (st.relief) { x.globalAlpha = 0.62; x.imageSmoothingEnabled = true; x.drawImage(st.relief, 0, 0, W, H); x.globalAlpha = 1; }
    // the ski area: full strength inside its outline, faint outside (no outline = full everywhere)
    var inside = null, outside = null;
    if (u.bound.length && window.Path2D) {
      inside = new Path2D(); outside = new Path2D(); outside.rect(0, 0, W, H);
      u.bound.forEach(function (p) {
        for (var i = 0; i + 1 < p.length; i += 2) { var px = p[i] * kx, py = p[i + 1] * ky; if (i) { inside.lineTo(px, py); outside.lineTo(px, py); } else { inside.moveTo(px, py); outside.moveTo(px, py); } }
        inside.closePath(); outside.closePath();
      });
    }
    function zones(fn, faint) {
      if (!inside) { fn(); return; }
      x.save(); x.clip(inside); fn(); x.restore();
      x.save(); x.clip(outside, 'evenodd'); x.globalAlpha = faint; fn(); x.restore();
      x.globalAlpha = 1;
    }
    if (ground) {
      // each analysis square is a lon/lat rectangle: on a turned picture it is a tilted square, drawn through its four corners
      var dp = MAP.depth, q = dp.c, rects = [], sc = dp.scale;
      for (var k = 0; k < q.ny; k++) for (var i = 0; i < q.nx; i++) {
        var quad = [[i, k], [i + 1, k], [i + 1, k + 1], [i, k + 1]].map(function (cn) { var pq = mapXY(st, q.west + cn[0] * q.dlon, q.north - cn[1] * q.dlat); return [pq[0] * kx, pq[1] * ky]; });
        rects.push({ v: dp.a[k * q.nx + i], p: quad });
      }
      var trace = function (r) { x.beginPath(); r.p.forEach(function (pq, pi) { if (pi) x.lineTo(pq[0], pq[1]); else x.moveTo(pq[0], pq[1]); }); x.closePath(); };
      if (st.relief) { x.fillStyle = rgb(ink.paper, 0.3); x.fillRect(0, 0, W, H); }      // the relief a little lighter, so shade does not read as depth
      x.globalCompositeOperation = 'multiply';
      x.globalAlpha = dp.old ? 0.5 : 0.85;   // a little of the relief stays readable under the deepest classes
      rects.forEach(function (r) { var cl = isNum(r.v) && r.v > 0 ? classOf(r.v, sc.edges) : -1; if (cl < 0) return; x.fillStyle = rgb(ink.ramp[sc.idx[cl]]); trace(r); x.fill(); });
      x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1;
      x.strokeStyle = rgb(ink.paper, 0.9); x.lineWidth = dpr; x.lineJoin = 'miter';
      rects.forEach(function (r) { trace(r); x.stroke(); });
      return;
    }
    if (!c.ok) return;
    // inside the ski area the relief is lightened, so a slope in shade does not read as a deeper class
    if (inside && st.relief) { x.save(); x.clip(inside); x.fillStyle = rgb(ink.paper, 0.38); x.fillRect(0, 0, W, H); x.restore(); }
    var n = g.w * g.h, off = u.off || (u.off = document.createElement('canvas'));
    off.width = g.w; off.height = g.h;
    var ox = off.getContext('2d'), im = ox.createImageData(g.w, g.h), d = im.data, cls = new Int8Array(n), lut = {};
    for (var e = 0; e < n; e++) {
      var key = st.grid[e * 3], cl = lut[key];
      if (cl === undefined) cl = lut[key] = classOf(amtOn(c.a50, st.elev[e]), RAMP_NEW);
      if (st.nd && st.nd[e]) cl = -1;       // no elevation here: no amount by height
      cls[e] = cl;
      if (cl >= 0) { var col = ink.ramp[cl]; d[e * 4] = col[0]; d[e * 4 + 1] = col[1]; d[e * 4 + 2] = col[2]; d[e * 4 + 3] = 255; }
    }
    ox.putImageData(im, 0, 0);
    x.globalCompositeOperation = 'multiply'; x.imageSmoothingEnabled = true;
    zones(function () { x.drawImage(off, 0, 0, W, H); }, 0.4);
    x.globalCompositeOperation = 'source-over';
    // marks on a square lattice: dots = wind-loaded, streaks along the wind = wind-stripped, soft diagonals = rain may mix in
    var sp = 5 * dpr, cols = Math.ceil(W / sp), rows = Math.ceil(H / sp), wl = c.wl;
    // the streaks lie along the wind AS THE PICTURE IS TURNED (compass bearing minus the bearing that points up)
    var to = wl && isNum(wl.wind_from_deg) ? (wl.wind_from_deg + 180 - st.geo.up) * Math.PI / 180 : 0, sx = Math.sin(to) * 2.6 * dpr, sy = -Math.cos(to) * 2.6 * dpr;
    var any = wl && isNum(wl.level) && wl.level > 0, mix = c.mixTop;
    if (any || mix !== null) zones(function () {
      x.lineWidth = 1.15 * dpr; x.lineCap = 'round';
      for (var r = 0; r < rows; r++) for (var q2 = 0; q2 < cols; q2++) {
        var px = (q2 + 0.5) * sp, py = (r + 0.5) * sp, ix = Math.min(g.w - 1, Math.floor(px / W * g.w)), iy = Math.min(g.h - 1, Math.floor(py / H * g.h)), k2 = iy * g.w + ix;
        if (st.nd && st.nd[k2]) continue;
        var mk = any ? c.mark[k2] : 0, lv = Math.abs(mk);
        if (mk && (lv >= 3 || (lv === 2 && (r + q2) % 2 === 0) || (lv === 1 && r % 2 === 0 && q2 % 2 === 0))) {
          var tone = cls[k2] >= 4 ? rgb(ink.paper) : rgb(ink.ink, 0.86);
          if (mk > 0) { x.fillStyle = tone; x.beginPath(); x.arc(px, py, 1.25 * dpr, 0, 6.2832); x.fill(); }
          else { x.strokeStyle = tone; x.beginPath(); x.moveTo(px - sx, py - sy); x.lineTo(px + sx, py + sy); x.stroke(); }
        } else if (!mk && mix !== null && st.elev[k2] < mix && (r + q2) % 3 === 0) {
          x.strokeStyle = cls[k2] >= 4 ? rgb(ink.paper, 0.7) : rgb(ink.link, 0.5);
          x.beginPath(); x.moveTo(px - 2.4 * dpr, py + 2.4 * dpr); x.lineTo(px + 2.4 * dpr, py - 2.4 * dpr); x.stroke();
        }
      }
    }, 0.35);
    }
  }
  function instReading(ins) {        // the measured depth at one instrument, from obs.json
    var o = state.obs || {}, k = String(ins.obs || ''), r = null, i = k.indexOf(':');
    if (i > 0) {
      var list = o[k.slice(0, i)], pid = k.slice(i + 1);
      (Array.isArray(list) ? list : []).forEach(function (row) { if (row && String(row.pid) === pid) r = row; });
    } else if (/^[a-z_]{1,24}$/.test(k) && o[k] && typeof o[k] === 'object' && !Array.isArray(o[k])) r = o[k];
    var t = r ? ms(r.time_utc) : null, v = r && isNum(r.depth_in) ? r.depth_in : null;
    return { v: v, t: isNum(t) ? t : null, fresh: v !== null && isNum(t) && nowMs() - t <= 24 * 36e5, when: r && str(r.time_utc) };
  }
  function miles(km) { var n = Math.max(1, Math.round(km / 1.609344)); return n + (n === 1 ? ' mile' : ' miles'); }
  function instWords(ins, rd) {
    if (rd.v === null) return 'no reading';
    return fmtSnow(rd.v) + ' in' + (rd.fresh ? ' measured' : rd.when ? ', ' + fmtWhen(rd.when, { month: 'short', day: 'numeric' }) : ', old');
  }
  function sw(kind, ink) {           // legend swatches for the marks (shape, not colour)
    var g = s('svg', { class: 'map-sw', viewBox: '0 0 30 12', width: 30, height: 12, 'aria-hidden': 'true' }), i;
    if (kind === 'dots') for (i = 0; i < 8; i++) g.appendChild(s('circle', { cx: 3 + (i % 4) * 8 + (i > 3 ? 4 : 0), cy: i > 3 ? 9 : 3, r: 1.3, fill: 'currentColor' }));
    else if (kind === 'streaks') for (i = 0; i < 8; i++) g.appendChild(s('path', { d: 'M' + (1 + (i % 4) * 8 + (i > 3 ? 4 : 0)) + ' ' + (i > 3 ? 9 : 3) + 'h5', stroke: 'currentColor', 'stroke-width': 1.2, 'stroke-linecap': 'round' }));
    else if (kind === 'rain') for (i = 0; i < 5; i++) g.appendChild(s('path', { d: 'M' + (2 + i * 6) + ' 10l5-8', stroke: rgb(ink.link, 0.6), 'stroke-width': 1.2, 'stroke-linecap': 'round' }));
    else if (kind === 'lift') { g.appendChild(s('path', { d: 'M3 6h24', stroke: 'currentColor', 'stroke-width': 1.8 })); g.appendChild(s('circle', { cx: 3, cy: 6, r: 2.2, fill: 'currentColor' })); g.appendChild(s('circle', { cx: 27, cy: 6, r: 2.2, fill: 'currentColor' })); }
    else if (kind === 'run') g.appendChild(s('path', { d: 'M2 9c6-8 10 4 26-6', stroke: 'currentColor', 'stroke-width': 1, fill: 'none', opacity: 0.55 }));
    else if (kind === 'bound') g.appendChild(s('path', { d: 'M2 6h26', stroke: 'currentColor', 'stroke-width': 1, 'stroke-dasharray': '4 3', opacity: 0.7 }));
    else if (kind === 'square') g.appendChild(s('rect', { x: 9.5, y: 0.5, width: 11, height: 11, fill: rgb(ink.ramp[3]), stroke: 'currentColor', 'stroke-width': 0.6 }));
    else if (kind === 'dot' || kind === 'ring') g.appendChild(s('circle', { cx: 15, cy: 6, r: 4, fill: kind === 'dot' ? rgb(ink.ink) : rgb(ink.paper), stroke: rgb(ink.ink), 'stroke-width': 1.5 }));
    return g;
  }
  function mapUpdate() {
    var u = MAP.ui; if (!u) return;
    var st = MAP.st, m = st.meta, j = st.j, W = m.width_m, H = m.height_m, ink = mapInk(), dp = MAP.depth;
    if (MAP.mode === 'ground' && !dp) MAP.mode = 'new';
    var ground = MAP.mode === 'ground', c = mapCalc(), d = c.d;
    var sec = $('map'); if (sec) sec.className = 'map' + (ground ? ' is-ground' : ' is-new') + (ground && dp.old ? ' is-old' : '');

    // the controls
    u.bNew.setAttribute('aria-pressed', String(!ground)); u.bGround.setAttribute('aria-pressed', String(ground));
    u.bGround.disabled = !dp;
    u.note.textContent = MAP.depthDone && !dp ? 'No depth map today' : '';
    var idx = -1; state.days.forEach(function (x, k) { if (x.lead === state.sel) idx = k; });
    u.prev.disabled = ground || idx <= 0; u.next.disabled = ground || idx < 0 || idx >= state.days.length - 1;
    u.dayLbl.textContent = d ? fmtDay(d.date, { weekday: 'short', month: 'short', day: 'numeric' }) : '\u2013';
    u.dayLbl.className = 'map-day' + (ground ? ' is-off' : '');

    // the line that says what is drawn
    var dDate = dp ? fmtDay(dp.date, { weekday: 'short', month: 'short', day: 'numeric' }) : null, days = dp ? Math.round(dp.ageH / 24) : 0;
    var mk = function () { return est(str(get(m, 'trust.text')) || 'A sketch of the forecast, not a measurement.', 'map'); };
    if (ground) {
      fill2(u.line, [h('b', { text: dp.old ? 'Depth from ' + dDate + ' (' + days + ' days old)' : 'Snow depth, ' + dDate }), ' ', mk(),
        h('span', { class: 'map-line-x', text: 'The latest analysis. It does not follow the day picked.' })]);
    } else if (!c.ok) {
      fill2(u.line, [h('span', { class: 'map-line-x', text: 'Forecast not available yet.' })]);
    } else {
      fill2(u.line, [h('b', { text: state.win ? 'New snow by first chair' : 'New snow' }),
        d.nightLabel || get(d, 'meta.kind') ? h('span', { class: 'map-line-x', text: state.win ? d.nightLabel : (get(d, 'meta.kind') || d.nightLabel) }) : null, ' ', mk(),
        c.low ? h('span', { class: 'map-line-x', text: 'Rough outlook' }) : null]);
    }

    // marks over the map
    var marks = [], pts = (Array.isArray(j.points) ? j.points : []).filter(function (p) { return p && isNum(p.x) && isNum(p.y); });
    var mlist = (Array.isArray(j.marks) ? j.marks : []).filter(function (k) { return k && isNum(k.x) && isNum(k.y); }), used = {};
    var lab = [], lnames = [];
    function pos(x, y, cls, kids, title) {
      var el = h('div', { class: 'map-m ' + cls, style: 'left:' + (x / W * 100).toFixed(2) + '%;top:' + (y / H * 100).toFixed(2) + '%', title: title || null }, kids);
      lab.push({ el: el, cls: 'map-m ' + cls, fx: x / W, fy: y / H });
      return el;
    }
    if (ground || c.ok) pts.forEach(function (p) {
      var best = -1, bd = 300;       // a lodge or the summit mark within 300 m gives the point its name and symbol
      mlist.forEach(function (k, i) { var dist = Math.hypot(k.x - p.x, k.y - p.y); if (dist < bd && !used[i]) { bd = dist; best = i; } });
      if (best >= 0) used[best] = 1;
      var k = best >= 0 ? mlist[best] : null, sp = null;
      state.pts.forEach(function (q) { if (q.pid === p.pid) sp = q; });
      var x = sp ? rec(sp, c.lead) : null, v = get(x || {}, 'night.snow_in.p50'), role = ROLE_LABEL[p.role] || '', amount;
      if (ground) {                  // the analysis square under the point (snowdepth.json at[] holds the same number)
        v = depthAt(dp, st, p.x, p.y);
        amount = isNum(v) ? Math.round(v) + ' in' : '\u2013';
      } else amount = (c.low && isNum(v) ? '~' : '') + fmtSnow(v) + ' in';
      var nm = k && str(k.name) ? k.name : role;
      marks.push(pos(p.x, p.y, 'map-pt', [h('i', { class: 'map-sym sym-' + (k ? k.kind : 'pt') }),
        h('span', { class: 'map-plate' }, h('b', { text: amount }),
          h('span', { class: 'map-pl-l', text: nm + ' ' + fmtFt(p.elev_ft) }), h('span', { class: 'map-pl-s', text: role.charAt(0) }))]));
      lab[lab.length - 1].top = p.role === 'summit';     // the summit is the highest thing on the picture: its plate goes beside or below
    });
    mlist.forEach(function (k, i) {
      if (used[i]) return;
      marks.push(pos(k.x, k.y, 'map-lodge k-' + (k.kind === 'base' ? 'base' : 'up'), [h('i', { class: 'map-sym sym-' + k.kind }), str(k.name) ? h('span', { class: 'map-name', text: k.name }) : null]));
      lab[lab.length - 1].top = k.kind === 'summit';
    });
    var offMap = [], nIns = 0, nOld = 0, insRows = [];
    if (ground) (Array.isArray(j.instruments) ? j.instruments : []).forEach(function (ins) {
      if (!ins) return;
      var rd = instReading(ins);
      if (ins.on_map === false || !isNum(ins.x) || !isNum(ins.y)) {
        if (rd.v !== null) offMap.push('Nearest measured depth: ' + (str(ins.name) || 'station') + (isNum(ins.elev_ft) ? ', ' + fmtFt(ins.elev_ft) : '') + (isNum(ins.distance_km) ? ', ' + miles(ins.distance_km) + ' ' + (str(ins.direction) || 'away') : '') + ': ' + instWords(ins, rd) + '.');
        return;
      }
      nIns++; if (!rd.fresh) nOld++;
      insRows.push([rd.fresh ? 'dot' : 'ring', (str(ins.name) || 'Sensor') + ': ' + instWords(ins, rd) + (ins.approx ? ' (position approximate)' : '')]);
      marks.push(pos(ins.x, ins.y, 'map-ins' + (rd.fresh ? '' : ' is-old') + (ins.approx ? ' is-approx' : ''), [h('i', { class: 'map-sym sym-ins' }),
        h('span', { class: 'map-plate' }, h('b', { text: instWords(ins, rd) }), h('span', { class: 'map-pl-l', text: (str(ins.name) || 'Sensor') + (ins.approx ? ', about here' : '') }))], str(ins.note)));
    });
    // the main lifts by name: gondolas and the long chairs (every lift answers to the pointer)
    var seen = {};
    var want = (Array.isArray(m.label_lifts) ? m.label_lifts : []).filter(function (x) { return typeof x === 'string' && x; });
    u.lifts.map(function (l, i) { return { l: l, i: i, nm: (str(l.name) || '').replace(/\s+(Lower|Upper)$/i, '') }; })
      .filter(function (o) { return o.nm && (want.length ? want.indexOf(o.nm) >= 0 : (o.l.type === 'gondola' || (isNum(o.l.length_m) && o.l.length_m >= 1500))); })
      .sort(function (a, b) { return (want.length ? want.indexOf(a.nm) - want.indexOf(b.nm) : 0) || (b.l.length_m || 0) - (a.l.length_m || 0); })
      .forEach(function (o) {
        if (seen[o.nm]) return; seen[o.nm] = 1;
        var p = o.l.pts, n = p.length, ax = p[0], ay = p[1], bx = p[n - 2], by = p[n - 1], ang = Math.atan2(by - ay, bx - ax) * 180 / Math.PI;
        if (ang > 90) ang -= 180; else if (ang < -90) ang += 180;
        var el = h('div', { class: 'map-m map-lname', style: 'left:' + ((ax + bx) / 2 / W * 100).toFixed(2) + '%;top:' + ((ay + by) / 2 / H * 100).toFixed(2) + '%' }, o.nm);
        lnames.push({ el: el, ax: ax / W, ay: ay / H, bx: bx / W, by: by / H, ang: ang, nm: o.nm, brief: / Express$/.test(o.nm) ? o.nm.replace(/ Express$/, '') : null });
        marks.push(el);
      });
    // plates first, then instrument plates, then lodge names: the placer gives the first ones the best spots
    function rank(o) { return /map-pt/.test(o.cls) ? 0 : /map-ins/.test(o.cls) ? 1 : 2; }
    u.lab = lab.sort(function (a, b) { return rank(a) - rank(b); }); u.lnames = lnames;
    // the wind of the night, as an arrow that points the way the air moves
    var wl = c.wl;
    if (!ground && wl && isNum(wl.wind_from_deg)) {
      marks.push(h('div', { class: 'map-wind' }, s('svg', { viewBox: '0 0 24 24', width: 26, height: 26, style: 'transform:rotate(' + Math.round(wl.wind_from_deg + 180 - st.geo.up) + 'deg)' }, s('path', { d: 'M12 21V4M6.5 9.500L12 3.500l5.500 6', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })),
        h('span', null, h('b', { text: (isNum(wl.speed_mph) ? Math.round(wl.speed_mph) + ' mph ' : 'Wind ') + 'from ' + (str(wl.wind_from) || Math.round(wl.wind_from_deg) + '\u00b0') }), ' ridge wind')));
    }
    fill2(u.marks, marks);

    // the legend (the hidden summary below uses the same strings)
    var mixWords = !ground && c.ok && c.mixTop !== null ? 'Rain may mix in below about ' + fmtFt(Math.round(c.mixTop / 100) * 100) : null;
    var windNone = !wl ? null : wl.rain_to_ridge ? 'No wind marks: rain up to the ridge.'
      : isNum(wl.snow_48h_in) && wl.snow_48h_in < 0.4 ? 'No wind marks: no new snow to move.'
      : 'No wind marks: not enough wind to move the snow.';
    var edges = ground ? dp.scale.edges : RAMP_NEW, rows = [];
    var ramp = h('div', { class: 'map-ramp', style: ground ? 'max-width:' + Math.max(80, edges.length * 40) + 'px' : null }, edges.map(function (e, i) {
      return h('span', { class: 'map-rc' }, h('i', { style: 'background:' + rgb(ink.ramp[ground ? dp.scale.idx[i] : i]) }), h('span', { text: (e < 1 && e > 0 ? String(e).replace(/^0/, '') : e) + (i === edges.length - 1 ? '+' : '') }));
    }), h('span', { class: 'map-ru', text: 'in' }));
    function row(kind, text) { rows.push(h('li', null, sw(kind, ink), h('span', { text: text }))); }
    if (ground) {
      row('square', 'One square of the analysis, ' + (str(get(dp.j, 'source.cell_words')) || 'about half a mile across').replace(/^squares /, ''));
      rows.unshift(h('li', { class: 'is-note', text: 'Shades fit this mountain\u2019s own range on this date.' }));
      insRows.forEach(function (r) { row(r[0], r[1]); });
    } else if (c.ok) {
      if (wl === undefined || wl === null) rows.push(h('li', { class: 'is-note', text: state.win ? 'Wind sides not available for this day.' : 'No wind marks with the 24 h totals.' }));
      else if (!c.loaded.length && !c.stripped.length) rows.push(h('li', { class: 'is-note', text: windNone }));
      else {
        if (c.loaded.length) row('dots', 'Wind-loaded, likely deeper: faces ' + c.loaded.join(', '));
        if (c.stripped.length) row('streaks', 'Wind-stripped, likely thinner: faces ' + c.stripped.join(', '));
        if (c.bare) rows.push(h('li', { class: 'is-note', text: 'No new snow this night: the wind moves the snow of the day before.' }));
      }
      if (c.flat) rows.push(h('li', { class: 'is-note', text: 'One shade: every height falls in the same class.' }));
      if (mixWords) row('rain', mixWords);
    }
    row('lift', 'Lift'); row('run', 'Run'); if (u.bound.length) row('bound', 'Ski area');
    fill2(u.legend, [h('h3', { class: 'map-lg-h' }, ground ? 'Snow on the ground' : 'New snow'), ramp, h('ul', { class: 'map-rows' }, rows),
      ground && offMap.length ? h('p', { class: 'map-fine', text: offMap.join(' ') }) : null]);

    // one sentence on what the map cannot see, and the credits of what is drawn
    var src = dp && dp.j.source && typeof dp.j.source === 'object' ? dp.j.source : null;
    // a ski area that reaches well below the lowest forecast point (Mammoth's lower lodges): say that the map only repeats that point there
    var basePt = pts.filter(function (p) { return p.role === 'base'; })[0], baseNm = '';
    if (basePt) { mlist.forEach(function (k) { if (str(k.name) && Math.hypot(k.x - basePt.x, k.y - basePt.y) < 300) baseNm = k.name; }); baseNm = baseNm || 'the base point'; }
    var belowBase = basePt && isNum(m.below_base_frac) && m.below_base_frac >= 0.05 ? ' Below ' + baseNm + ' (' + fmtFt(basePt.elev_ft) + ') it repeats ' + baseNm + '\u2019s number.' : '';
    fill2(u.trust, ground
      ? [mk(), ' ', str(dp.j.trust_words) || 'Depth is a national snow analysis in squares, not a survey of this mountain.']
      : [mk(), ' A sketch: the forecast at three points spread by height, plus a wind rule by the way a slope faces. It is not a measurement of any one slope.' + belowBase]);
    var su = src && safeUrl(src.url), cr = u.creditsStatic.slice();
    if (src && str(src.short)) cr.push(su ? h('a', { href: su, rel: 'noopener', text: src.short }) : h('span', { text: src.short }));
    var line = []; cr.forEach(function (n, i) { if (i) line.push(' \u00b7 '); line.push(n); });
    fill2(u.credits, line);

    // the same in words, for a screen reader
    var words = u.cueWords ? ['Map drawn with the summit at the top. ' + u.cueNorth] : [];
    var ttl = state.win ? 'New snow by first chair' : 'New snow' + (d && (get(d, 'meta.kind') || d.nightLabel) ? ', ' + (get(d, 'meta.kind') || d.nightLabel) : '');
    if (c.ok) words.push(ttl + ', ' + u.dayLbl.textContent + ': ' + state.pts.map(function (p) {
      var q = get(rec(p, c.lead) || {}, 'night.snow_in'), r = fmtRange(q);
      return label(p) + ' ' + fmtFt(p.elev_ft) + ' ' + (q && isNum(q.p50) ? fmtSnow(q.p50) + ' in' + (r ? ', likely ' + r : '') : 'no number');
    }).join('; ') + '.');
    if (c.loaded.length) words.push('Wind-loaded faces: ' + c.loaded.join(', ') + '. Wind-stripped faces: ' + c.stripped.join(', ') + '.');
    else if (c.ok && windNone && wl) words.push(windNone);
    if (mixWords) words.push(mixWords + '.');
    if (dp) words.push('Snow depth analysis of ' + dDate + (Array.isArray(dp.j.range_in) && isNum(dp.j.range_in[0]) && isNum(dp.j.range_in[1]) ? ': ' + dp.j.range_in[0] + ' to ' + dp.j.range_in[1] + ' in across the map' : '') + ', an estimate.');
    if (MAP.link) words.push('Lift and trail status is not shown here; see the resort\u2019s own page.');
    u.sum.textContent = words.join(' ');

    mapPaint();
    mapPlace();
    mapReadout();
  }
  /* Where each label goes. A plate or lodge name takes the spot, of eight around its mark, that covers the least of
     what is already there (other labels, other marks, lift ends and lines, the wind box, the map's edge). A lift name
     goes beside its own lift where it covers no label and no mark: first clear of the other lifts' lines, full name
     then the name without "Express"; then over another lift's line if it must; else it is left out (the pointer still
     gives it). If a name is left out, each plate is tried in its other nearly-as-good spots and a move is kept when
     it lets more names show. Run again when the map changes size. */
  function mapPlace() {
    var u = MAP.ui, cw = u.stage.clientWidth, ch = u.stage.clientHeight;
    if (!cw || !ch || !u.lab) return;
    var m = MAP.st.meta, fixed = [], syms = [], ends = [], lines = [], s0 = u.stage.getBoundingClientRect();
    function ov(a, b) { var w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), hh = Math.min(a[3], b[3]) - Math.max(a[1], b[1]); return w > 0 && hh > 0 ? w * hh : 0; }
    Array.prototype.forEach.call(u.stage.querySelectorAll('.map-wind, .map-north, .map-scale'), function (n) {
      var r = n.getBoundingClientRect();
      if (r.width) fixed.push([r.left - s0.left - 4, r.top - s0.top - 16, r.right - s0.left + 4, r.bottom - s0.top + 4]);
    });
    u.lab.forEach(function (o) { syms.push([o.fx * cw - 7, o.fy * ch - 7, o.fx * cw + 7, o.fy * ch + 7]); });
    u.lifts.forEach(function (l) {
      var p = l.pts, n = p.length, key = (str(l.name) || '').replace(/\s+(Lower|Upper)$/i, '');
      [[p[0], p[1]], [p[n - 2], p[n - 1]]].forEach(function (q) { var x = q[0] / m.width_m * cw, y = q[1] / m.height_m * ch; ends.push([x - 4, y - 4, x + 4, y + 4]); });
      // the lift's line, as small boxes every 7 px: a plate prefers the spot that hides the least of the lifts
      for (var i = 0; i + 3 < n; i += 2) {
        var x0 = p[i] / m.width_m * cw, y0 = p[i + 1] / m.height_m * ch, x1 = p[i + 2] / m.width_m * cw, y1 = p[i + 3] / m.height_m * ch, k = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 7));
        for (var q2 = 0; q2 <= k; q2++) { var lx = x0 + (x1 - x0) * q2 / k, ly = y0 + (y1 - y0) * q2 / k; lines.push([lx - 3, ly - 3, lx + 3, ly + 3, key]); }
      }
    });
    // plates and lodge names: every spot with what it costs against the things that do not move (hard: marks, fixed boxes, the edge; soft: lifts)
    var labs = u.lab.map(function (o, i) {
      var lb = o.el.querySelector('.map-plate, .map-name'), w = lb ? lb.offsetWidth : 0, hh = lb ? lb.offsetHeight : 0;
      if (!w || !hh) return null;
      var ax = o.fx * cw, ay = o.fy * ch;
      var cs = [['p-r', ax + 10, ay - hh / 2], ['p-l', ax - 10 - w, ay - hh / 2], ['p-tr', ax + 6, ay - 8 - hh], ['p-br', ax + 6, ay + 8], ['p-tl', ax - 6 - w, ay - 8 - hh], ['p-bl', ax - 6 - w, ay + 8],
        ['p-t', ax - w / 2, ay - 10 - hh], ['p-b', ax - w / 2, ay + 10]].map(function (c) {
        // nothing stands above the summit mark: its label hangs from the mark's top edge (p-rd, p-ld) or goes below, never beside-and-above
        return !o.top ? c : c[0] === 'p-r' ? ['p-rd', c[1], ay - 6] : c[0] === 'p-l' ? ['p-ld', c[1], ay - 6] : c;
      }).map(function (c, k) {
        var b = [c[1], c[2], c[1] + w, c[2] + hh], hard = 0, soft = k * 6;
        if (o.top && /^p-t/.test(c[0])) hard += 1e7;
        fixed.forEach(function (q) { hard += ov(b, q) * 4; });
        syms.forEach(function (q, si) { if (si !== i) hard += ov(b, q) * 4; });
        ends.forEach(function (q) { soft += ov(b, q) * 1.5; });
        lines.forEach(function (q) { soft += ov(b, q) * 0.5; });
        hard += (w * hh - ov(b, [2, 2, cw - 2, ch - 2])) * 30;
        return { cls: c[0], b: b, hard: hard, soft: soft };
      });
      return { o: o, cs: cs, pick: null };
    }).filter(Boolean);
    function others(L, c) { var x = 0; labs.forEach(function (M) { if (M !== L && M.pick) x += ov(c.b, M.pick.b) * 4; }); return x; }
    labs.forEach(function (L) {        // in order: plates, instrument plates, lodge names; each against the ones before it
      var bc = Infinity, best = null;
      L.cs.forEach(function (c) { var x = c.hard + c.soft + others(L, c); if (x < bc) { bc = x; best = c; } });
      L.pick = best;
    });

    // lift names: sizes once, then a placement that touches nothing on the page until the end
    var nms = (u.lnames || []).map(function (o) {
      var el = o.el; el.style.display = '';
      var sizes = [o.nm, o.brief].map(function (t) {
        if (!t) return null;
        el.textContent = t;
        var w = el.offsetWidth, hh = el.offsetHeight;
        return w && hh ? { text: t, w: w, hh: hh } : null;
      });
      var x0 = Math.min(o.ax, o.bx) * cw - 40, x1 = Math.max(o.ax, o.bx) * cw + 40, y0 = Math.min(o.ay, o.by) * ch - 40, y1 = Math.max(o.ay, o.by) * ch + 40;
      return { o: o, sizes: sizes, near: lines.filter(function (q) { return q[4] !== o.nm && q[2] > x0 && q[0] < x1 && q[3] > y0 && q[1] < y1; }) };
    });
    var SPOTS = [];
    [0.5, 0.36, 0.64, 0.24, 0.76, 0.14, 0.86, 0.96, 0.04, 0.43, 0.57, 0.3, 0.7, 0.19, 0.81, 0.09, 0.91].forEach(function (t) { SPOTS.push([t, -9], [t, 10]); });
    function names() {
      var placed = fixed.concat(labs.map(function (L) { return L.pick.b; })), out = [], shown = 0;
      nms.forEach(function (N) {
        var o = N.o, a = o.ang * Math.PI / 180, got = null;
        [0, 1].forEach(function (tier) {
          N.sizes.forEach(function (z) {
            if (got || !z) return;
            for (var si = 0; si < SPOTS.length && !got; si++) {
              var tr = SPOTS[si], off = tr[1], fx = o.ax + (o.bx - o.ax) * tr[0], fy = o.ay + (o.by - o.ay) * tr[0];
              var cx = fx * cw - off * Math.sin(a), cy = fy * ch + off * Math.cos(a), n = Math.max(2, Math.ceil(z.w / z.hh)), boxes = [], hit = 0;
              for (var i = 0; i < n && !hit; i++) {
                var t = (i + 0.5) / n - 0.5, px = cx + t * z.w * Math.cos(a), py = cy + t * z.w * Math.sin(a), b = [px - z.hh / 2, py - z.hh / 2, px + z.hh / 2, py + z.hh / 2], q;
                boxes.push(b);
                for (q = 0; q < placed.length && !hit; q++) hit += ov(b, placed[q]);
                for (q = 0; q < syms.length && !hit; q++) hit += ov(b, syms[q]);
                hit += z.hh * z.hh - ov(b, [0, 0, cw, ch]);
                if (!tier) for (q = 0; q < N.near.length && !hit; q++) hit += ov(b, N.near[q]);
              }
              if (hit > 0) continue;
              got = { text: z.text, fx: fx, fy: fy, off: off, boxes: boxes };
            }
          });
        });
        if (got) { shown++; got.boxes.forEach(function (b) { placed.push(b); }); }
        out.push(got);
      });
      return { shown: shown, out: out };
    }
    var res = names(), want = nms.filter(function (N) { return N.sizes[0]; }).length;
    if (res.shown < want) labs.forEach(function (L) {
      L.cs.forEach(function (c) {
        var keep = L.pick;
        if (c === keep || res.shown >= want) return;
        // nearly as good: it touches no mark, label or edge more than the spot it has, and hides little more of the lifts
        if (c.hard + others(L, c) > keep.hard + others(L, keep) || c.soft > keep.soft + 200) return;
        L.pick = c;
        var r = names();
        if (r.shown > res.shown) res = r; else L.pick = keep;
      });
    });
    labs.forEach(function (L) { L.o.el.className = L.o.cls + ' ' + L.pick.cls; });
    nms.forEach(function (N, i) {
      var el = N.o.el, g = res.out[i];
      if (!g) { el.textContent = N.o.nm; el.style.display = 'none'; return; }
      el.textContent = g.text; el.style.display = '';
      el.style.left = (g.fx * 100).toFixed(2) + '%'; el.style.top = (g.fy * 100).toFixed(2) + '%';
      el.style.transform = 'translate(-50%,-50%) rotate(' + N.o.ang.toFixed(1) + 'deg) translateY(' + g.off + 'px)';
    });
  }
  function fill2(node, kids) { node.textContent = ''; add(node, [kids]); }
  function mapReadout() {
    var u = MAP.ui, st = MAP.st, m = st.meta, g = m.grid, c = MAP.calc, j = st.j; if (!u || !c) return;
    var cr = MAP.cross || mapHome(), ix = Math.min(g.w - 1, Math.floor(cr.fx * g.w)), iy = Math.min(g.h - 1, Math.floor(cr.fy * g.h)), k = iy * g.w + ix;
    var xm = cr.fx * m.width_m, ym = cr.fy * m.height_m, ground = MAP.mode === 'ground' && MAP.depth;
    var pt = null; (Array.isArray(j.points) ? j.points : []).forEach(function (p) { if (p && Array.isArray(p.cell) && p.cell[0] === ix && p.cell[1] === iy) pt = p; });
    // the lift under the pointer, within 7 px
    var lift = -1;
    if (cr.ptr) {
      var tol = 7 * m.width_m / Math.max(1, u.stage.clientWidth), bd = tol;
      u.lifts.forEach(function (l, li) {
        var p = l.pts;
        for (var i = 0; i + 3 < p.length; i += 2) {
          var ax = p[i], ay = p[i + 1], bx = p[i + 2], by = p[i + 3], vx = bx - ax, vy = by - ay, len = vx * vx + vy * vy;
          var t = len ? Math.max(0, Math.min(1, ((xm - ax) * vx + (ym - ay) * vy) / len)) : 0, dist = Math.hypot(xm - ax - t * vx, ym - ay - t * vy);
          if (dist < bd) { bd = dist; lift = li; }
        }
      });
    }
    u.liftEl.forEach(function (el, i) { el.classList.toggle('is-on', i === lift); });
    u.cross.style.left = (cr.fx * 100).toFixed(2) + '%'; u.cross.style.top = (cr.fy * 100).toFixed(2) + '%';
    u.cross.className = 'map-cross' + (cr.fx > 0.7 ? ' is-left' : '') + (MAP.cross ? '' : ' is-home');
    u.tip.hidden = lift < 0; u.tip.textContent = lift >= 0 ? liftName(u.lifts[lift]) : '';

    if (st.nd && st.nd[k]) {           // a blank corner: nothing is painted there in either layer, so no number either
      fill2(u.read, [h('p', { class: 'map-r-where', text: 'Outside the terrain file' }), h('p', { class: 'map-r-sub', text: 'This corner of the picture has no elevation, so nothing is drawn here.' })]);
      return;
    }
    var e = st.elev[k], eWords = pt && isNum(pt.elev_ft) ? fmtFt(pt.elev_ft) : 'about ' + fmtFt(Math.round(e / 50) * 50), slope = st.grid[k * 3 + 2] / 3, face = OCT[Math.floor((st.grid[k * 3 + 1] * 360 / 256 + 22.5) / 45) % 8];
    var kids = [h('p', { class: 'map-r-where' }, lift >= 0 ? h('b', { text: liftName(u.lifts[lift]) }) : pt ? h('b', { text: ROLE_LABEL[pt.role] || str(pt.name) || 'Point' }) : null,
      (lift >= 0 || pt ? ' \u00b7 ' : '') + eWords + ' \u00b7 ' + (slope < 3 ? 'flat' : 'faces ' + face))];
    if (ground) {
      var v = depthAt(MAP.depth, st, xm, ym);
      if (isNum(v)) kids.push(h('p', { class: 'map-r-num' }, h('b', { text: String(Math.round(v)) }), h('span', { class: 'unit', text: ' in' })),
        h('p', { class: 'map-r-sub', text: 'on the ground in this square, by the analysis' }));
      else kids.push(h('p', { class: 'map-r-sub', text: 'No depth for this square.' }));
    } else if (c.ok) {
      var v50 = amtOn(c.a50, e), rng = c.a10.length && c.a90.length ? fmtRange({ p10: amtOn(c.a10, e), p90: amtOn(c.a90, e) }) : null, mk = c.mark[k];
      kids.push(h('p', { class: 'map-r-num' }, h('b', { text: (c.low ? '~' : '') + fmtSnow(v50) }), h('span', { class: 'unit', text: ' in' })),
        h('p', { class: 'map-r-sub', text: (rng ? 'likely ' + rng + ' in, ' : '') + (state.win ? 'by first chair' : 'new snow') }));
      if (mk > 0) kids.push(h('p', { class: 'map-r-x' }, sw('dots', mapInk()), 'Wind-loaded side: likely deeper than this'));
      else if (mk < 0) kids.push(h('p', { class: 'map-r-x' }, sw('streaks', mapInk()), 'Wind-stripped side: likely thinner than this'));
      if (c.mixTop !== null && st.elev[k] < c.mixTop) kids.push(h('p', { class: 'map-r-x' }, sw('rain', mapInk()), 'Rain may mix in'));
    } else kids.push(h('p', { class: 'map-r-sub', text: 'No forecast for this day.' }));
    fill2(u.read, kids);
  }

  /* ---------- boot ---------- */
  function guard(id, fn) {
    try { return fn(); } catch (e) {
      if (window.console) console.error('Panel ' + id + ' failed:', e);
      fill(id, na());
      return null;
    }
  }
  /* ---------- mountains: the list, the tabs, and loading one ---------- */
  var SITES = [], SITE = null, SAMPLE = null, GEN = 0, CACHE = {}, CACHE_MS = 5 * 60 * 1000;
  var FILES = { forecast: 'forecast.json', obs: 'obs.json', scoreboard: 'scoreboard.json', scoreboard_live: 'scoreboard_live.json' };
  function okPath(p) {               // a relative path inside the site, nothing else
    return typeof p === 'string' && /^[A-Za-z0-9_\-./]{1,120}$/.test(p) && p.indexOf('..') < 0 && p.charAt(0) !== '/' ? p : null;
  }
  /* sites.json -> the mountains this page may show: ready ones only, each id once. In a sample set, a mountain that
     lists its sets (sample_sets) is offered only in those. Exactly one is the default (no ?m in its address). */
  function readSites(j) {
    var seen = {}, list = (j && Array.isArray(j.sites) ? j.sites : []).filter(function (x) {
      if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !/^[a-z0-9_]{1,32}$/.test(x.id) || seen[x.id]) return false;
      if (x.ready !== true || !x.files || !okPath(x.files.forecast)) return false;
      if (SAMPLE && Array.isArray(x.sample_sets) && x.sample_sets.indexOf(SAMPLE) < 0) return false;
      seen[x.id] = 1;
      return true;
    });
    var d = list.filter(function (x) { return x.default === true; })[0] || list.filter(function (x) { return j && x.id === j.default; })[0] || list[0];
    return list.map(function (x) { return { id: x.id, entry: x, isDefault: x === d }; });
  }
  function legacyDir() { return !SAMPLE ? LOC.dataDir : SAMPLE === '1' ? LOC.sampleDir : LOC.sampleDir + '/' + SAMPLE; }
  /* Where one mountain's files are. Its own paths come from sites.json; a named sample set is a folder beside them.
     Only the built-in mountain (Sun Valley) falls back to the un-prefixed files (the layout before sites.json) when its
     own are missing: those files are Sun Valley's, so they are never drawn under another mountain's name, default or not. */
  function pathsOf(site) {
    var out = {};
    Object.keys(FILES).forEach(function (k) {
      var own = site ? okPath(site.entry.files[k]) : null;
      if (own && SAMPLE && SAMPLE !== '1') own = own.replace(/[^/]*$/, '') + SAMPLE + '/' + FILES[k];
      var legacy = !site || site.id === SV.id ? legacyDir() + '/' + FILES[k] : null;
      out[k] = own ? [own, legacy !== own ? legacy : null] : [legacy, null];
    });
    out.clock = [SAMPLE && out.forecast[0] ? out.forecast[0].replace(/[^/]*$/, '') + 'clock.json' : null, null];
    return out;
  }
  /* One mountain's files, each fetched when first asked for and kept for five minutes, so flipping between the tabs
     does not download everything again while a page left open still picks up the next run. */
  function filesOf(site) {
    var key = site ? site.id : '_', c = CACHE[key];
    if (!c || Date.now() - c.t > CACHE_MS) c = CACHE[key] = { t: Date.now(), p: {} };
    var paths = pathsOf(site), out = {};
    Object.keys(paths).forEach(function (k) {
      out[k] = function () {
        if (!c.p[k]) c.p[k] = getJSON(paths[k][0]).then(function (x) { return x !== null || !paths[k][1] ? x : getJSON(paths[k][1]); });
        return c.p[k];
      };
    });
    return out;
  }
  function query(site) {
    var q = [];
    if (SAMPLE) q.push('sample=' + SAMPLE);
    if (site && !site.isDefault) q.push('m=' + site.id);
    return q.length ? '?' + q.join('&') : '';
  }
  function renderHead() {
    var hd = document.querySelector('.mast-name');
    if (hd) { hd.textContent = ''; add(hd, [M.mountain + ' snow forecast ', h('span', { text: M.place })]); }
    document.title = M.mountain + ' snow forecast, Eric Jadallah';
    // The description and share tags follow the mountain too (for share sheets that read the page; a crawler that
    // does not run scripts still sees the static Sun Valley text). Sun Valley's are left exactly as written in the page.
    if (!HEAD0) { HEAD0 = {}; Object.keys(HEADSEL).forEach(function (k) { var n = document.querySelector(HEADSEL[k]); HEAD0[k] = n ? n.getAttribute('content') : null; }); }
    var base = String(HEAD0.url || '').split('?')[0];
    var want = M.builtin ? HEAD0 : {
      desc: 'A personal snow forecast for ' + M.mountain + (M.place ? ', ' + M.place : '') + ': how much new snow is waiting at first chair each day this week, and what the mountain\u2019s instruments show right now.',
      title: M.mountain + ' snow forecast', url: base ? base + '?m=' + M.id : null };
    Object.keys(HEADSEL).forEach(function (k) { var n = document.querySelector(HEADSEL[k]); if (n && typeof want[k] === 'string') n.setAttribute('content', want[k]); });
  }
  var HEAD0 = null, HEADSEL = { desc: 'meta[name="description"]', title: 'meta[property="og:title"]', url: 'meta[property="og:url"]' };
  /* The mountain switch: plain links (so they open in a new tab, can be copied and work from the keyboard), taken
     over on a normal click to swap the mountain in place. Hidden when there is only one mountain to show. */
  function renderTabs() {
    var nav = $('mtn-tabs');
    if (!nav) {                      // an older copy of the page: make the place for it
      var mast = document.querySelector('.mast');
      if (!mast || !mast.parentNode) return;
      nav = h('nav', { id: 'mtn-tabs', class: 'mtn-tabs', 'aria-label': 'Mountain' });
      mast.parentNode.insertBefore(nav, mast);
    }
    nav.textContent = '';
    nav.hidden = SITES.length < 2;
    if (nav.hidden) return;
    if (!$('mtn-say') && nav.parentNode) {      // a quiet place to tell a screen reader which mountain a switch brought up
      nav.parentNode.insertBefore(h('p', { id: 'mtn-say', class: 'mtn-say', role: 'status', 'aria-live': 'polite' }), nav.nextSibling);
    }
    SITES.forEach(function (x) {
      var cur = x === SITE, e = x.entry;
      nav.appendChild(h('a', { class: 'mtn-tab', href: (window.location.pathname.split('/').pop() || 'index.html') + query(x), 'aria-current': cur ? 'page' : null,
        on: { click: function (ev) {
          if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
          ev.preventDefault();
          if (x !== SITE) { show(x, true); var a = document.querySelector('.mtn-tab[aria-current="page"]'); if (a) a.focus(); }
        }, keydown: function (ev) {
          var i = SITES.indexOf(x), j = ev.key === 'ArrowRight' ? i + 1 : ev.key === 'ArrowLeft' ? i - 1 : ev.key === 'Home' ? 0 : ev.key === 'End' ? SITES.length - 1 : -1;
          var tabs = nav.querySelectorAll('.mtn-tab');
          if (j >= 0 && j < tabs.length && j !== i) { ev.preventDefault(); tabs[j].focus(); }
        } } },
        h('b', { text: str(e.name) || x.id }), str(e.region) ? h('span', { text: e.region }) : null));
    });
  }
  function drawForecast() {
    var fc = state.fc;
    guard('issued', function () { renderIssued(fc); });
    guard('alerts', function () { renderAlerts(fc); });
    guard('answer', renderAnswer);
    guard('week-strip', renderWeek);
    guard('day', function () {
      if (!state.pts.length || !state.days.length) return;
      var keep = state.sel !== null && state.byLead[state.sel] ? state.sel : null;
      var first = state.days.filter(function (d) { return !d.over; })[0] || state.days[0];
      select(keep !== null ? keep : state.heroLead !== null ? state.heroLead : first.lead, false);
    });
  }
  /* Put one mountain on the page. Every answer that arrives after the reader has moved on to another mountain is dropped. */
  function show(site, push) {
    var gen = ++GEN, again = gen > 1;
    SITE = site;
    M = mtnProfile(site ? site.entry : null, null);
    LOC.timeZone = M.timeZone;
    CLOCK = null;
    state = freshState(state.compact);
    QS = query(site);
    if (push && window.history && window.history.pushState) window.history.pushState({ m: site ? site.id : null }, '', window.location.pathname + QS);
    Array.prototype.forEach.call(document.querySelectorAll('a[href^="details.html"]'), function (a) { a.setAttribute('href', DETAILS + QS); });
    renderTabs();
    renderHead();
    mapClear();
    if (again) {                     // a switch: clear the other mountain's panels at once
      var say = $('mtn-say');
      if (say) say.textContent = 'Now showing ' + M.mountain + (M.place ? ', ' + M.place : '') + '.';
      $('issued').textContent = 'Loading the forecast\u2026';
      ['missing', 'banner', 'alerts'].forEach(function (id) { var n = $(id); if (n) { n.textContent = ''; n.hidden = true; } });
      fill('answer', na('Loading\u2026'));
      ['now', 'week-note', 'week-strip', 'day', 'score-body', 'trust-body'].forEach(function (id) { var n = $(id); if (n) n.textContent = ''; });
    }
    var files = filesOf(site);
    // A sample set carries its own clock (clock.json), so it always reads as it was written: fresh, stale, mid-storm.
    files.clock().then(function (ck) {
      if (gen !== GEN) return;
      var t = ck && ms(ck.now_utc);
      if (t !== null && t !== undefined) CLOCK = t;
      // Each file draws its own part as soon as it arrives. Nothing is hidden while waiting.
      files.forecast().then(function (fc) {
        if (gen !== GEN) return;
        var renamed = false;
        if (fc && typeof fc === 'object') {
          var was = JSON.stringify(M);
          M = mtnProfile(site ? site.entry : null, fc);
          LOC.timeZone = M.timeZone;
          renamed = JSON.stringify(M) !== was;
          if (renamed) renderHead();
          guard('week-strip', function () { build(fc); });
          drawForecast();
        } else {
          $('issued').textContent = 'No forecast has been published yet.';
          fill('answer', na('No forecast has been published yet.'));
          fill('week-strip', na());
        }
        guard('trust-body', function () { renderTrust(fc); });
        if (!HASH_DONE && /^#trust(-[a-z]+)?$/.test(window.location.hash || '')) {
          HASH_DONE = true;
          var tgt = $(window.location.hash.slice(1));
          if (tgt) { if (tgt.tagName === 'DETAILS') tgt.open = true; tgt.scrollIntoView({ block: 'start' }); }
        }
        if (renamed && state.obs !== null) guard('now', renderNow);      // the observations came first: draw them again with the forecast's names
      });
      files.obs().then(function (obs) {
        if (gen !== GEN) return;
        state.obs = obs;
        guard('now', renderNow);
        if (MAP) mapTry(mapUpdate);  // measured depth dots
        // the stake's measured night can replace the forecast in the answer and the day notes
        if (state.fc && obs) {
          guard('answer', renderAnswer); guard('week-strip', renderWeek);
          if (state.sel !== null) guard('day', function () { select(state.sel, false); });
          guard('trust-body', function () { renderTrust(state.fc); });
        }
      });
      loadScore(files, gen);
      mapLoad(site, gen);
    });
  }
  function boot() {
    var q = new URLSearchParams(window.location.search), sm = q.get('sample'), sample = typeof sm === 'string' && /^[a-z0-9-]{1,24}$/.test(sm);
    SAMPLE = sample ? sm : null;
    if (sample) {
      $('ribbon').hidden = false;
      document.body.classList.add('is-sample');
    }
    var mq = window.matchMedia('(max-width: 760px)');
    state.compact = mq.matches;
    function onMq() {
      state.compact = mq.matches;
      if (state.fc && state.sel !== null) guard('day', function () { renderDay(state.sel, false); });
      Array.prototype.forEach.call(document.querySelectorAll('details.trust-item'), function (el) { el.open = !mq.matches; });
    }
    if (mq.addEventListener) mq.addEventListener('change', onMq); else if (mq.addListener) mq.addListener(onMq);

    function wanted() {              // the mountain the address asks for, else the default; null = no list (the page as it always was)
      var id = new URLSearchParams(window.location.search).get('m');
      return SITES.filter(function (x) { return x.id === id; })[0] || SITES.filter(function (x) { return x.isDefault; })[0] || null;
    }
    getJSON((sample ? LOC.sampleDir : LOC.dataDir) + '/sites.json').then(function (j) {
      SITES = readSites(j);
      var site = wanted(), asked = q.get('m');
      show(site, false);
      // an address that names a mountain this page cannot show (not ready, unknown, no list) is put right, quietly
      if (asked !== null && (!site || site.id !== asked || site.isDefault) && window.history && window.history.replaceState) {
        window.history.replaceState(null, '', window.location.pathname + QS + window.location.hash);
      }
      window.addEventListener('popstate', function () { var x = wanted(); if (x !== SITE) show(x, false); });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
