/* Snow forecast, main page. Vanilla JS, no dependencies.
   Reads data/forecast.json, data/obs.json and data/scoreboard_live.json (data/scoreboard.json as a fallback).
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

  var LOC = {
    group: 'baldy', dataDir: 'data', sampleDir: 'sample', timeZone: 'America/Boise', staleHours: 30,
    labels: { baldy_summit: 'Summit', baldy_mid: 'Mid', baldy_base: 'Base' }
  };
  var DETAILS = 'details.html';
  var SVGNS = 'http://www.w3.org/2000/svg';
  var uid = 0, CLOCK = null, QS = '';
  function nowMs() { return CLOCK !== null ? CLOCK : Date.now(); }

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
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) return null;
      return r.json().catch(function () { return null; });
    }).catch(function () { return null; });
  }

  /* ---------- the forecast, as this page uses it ---------- */
  var state = { fc: null, obs: null, pts: [], win: false, days: [], byLead: {}, rank: {}, bestLead: null, heroLead: null, sel: null, axis: null, maxAll: 0, quiet: false, compact: false };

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
    state.pts = (Array.isArray(fc.points) ? fc.points : []).filter(function (p) { return p && p.group === LOC.group; })
      .sort(function (a, b) { return (b.elev_ft || 0) - (a.elev_ft || 0); });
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
    var step = maxV <= 9 ? 3 : maxV <= 24 ? 6 : 12;
    state.axis = { step: step, top: Math.max(step * 2, Math.ceil(maxV / step - 1e-9) * step) };
    state.maxAll = maxAll;
    state.quiet = maxMid < 0.5;          // no real snow on any morning this week
    if (state.quiet) state.bestLead = null;   // nothing to rank on snow: no day is flagged best
  }
  function label(p) { return LOC.labels[p.pid] || p.name || p.pid; }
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
        url ? h('a', { class: 'alert-a', href: url, rel: 'noopener', text: 'National Weather Service' }) : h('span', { class: 'alert-a', text: 'National Weather Service' })));
    });
    box.hidden = !list.length;
  }

  /* ---------- hero: the answer ---------- */
  function oddsFor(n) {              // the odds worth quoting for a night: the first threshold near its middle amount
    var p = n && n.p_snow_ge, m = get(n || {}, 'snow_in.p50');
    if (!p || !isNum(m)) return null;
    var k = m >= 4 ? '6' : m >= 1.5 ? '3' : '1';
    return isNum(p[k]) ? { k: k, p: p[k] } : null;
  }
  function stakeNight(d) {           // the stake's measured total for that ski day's night, when it has one
    var ln = get(state.obs || {}, 'stake.last_night');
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
    var s4 = get(state.obs || {}, 'stake.since_4pm');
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
    if (measured) big.push(h('em', { class: 'nowrap', text: fmtSnow(measured.snow_in) + ' in' }), ' of new snow on the stake.');
    else if (amt === null) big.push('no amount yet.');
    else if (amt === '0') big.push('no new snow' + (q && isNum(q.p90) && q.p90 >= 1 ? ' likely.' : '.'));
    else big.push('about ', h('em', { class: 'nowrap', text: amt + ' in' }), ' of new snow' + (d.nightDone ? ' was forecast.' : state.win ? '.' : ' in 24 hours.'));

    var o = oddsFor(n), rng = fmtRange(q), nws = nwsNight(state.pts[0], lead), np = nwsPoint(state.pts[0]), dp = dayPlus(dq, low);
    function item(dt, b, unit, mark) { return h('div', null, h('dt', { text: dt }), h('dd', null, h('b', { text: b }), unit ? h('span', { class: 'unit', text: unit }) : null, mark ? [' ', mark] : null)); }
    var list = [
      measured && amt !== null ? item('Forecast was', amt, ' in' + (rng ? ', ' + rng : '')) : null,
      !measured && rng ? item('Likely range, summit', rng, ' in') : null,
      soFar ? item('On the stake so far', fmtSnow(soFar.snow_in), ' in' + (fmtClock(soFar.as_of_utc) ? ' at ' + fmtClock(soFar.as_of_utc) : '')) : null,
      !measured && o ? item('Chance of ' + o.k + ' in or more', fmtPct(o.p)) : null,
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

  /* ---------- hero: right now (live stake photo and four tiles) ---------- */
  function renderNow() {
    var box = $('now'), obs = state.obs;
    box.textContent = '';
    var st = obs && obs.stake;
    if (!st) { box.appendChild(na('Snow stake reading not available yet.')); return; }
    var img = safeUrl(st.snapshot_url), photoClock = fmtClock(st.snapshot_time_utc);
    var frame = h('div', { class: 'photo' });
    if (img) {
      var im = h('img', { src: img, alt: 'Latest picture of the snow stake on Bald Mountain' + (photoClock ? ', ' + photoClock : ''), decoding: 'async', referrerpolicy: 'no-referrer' });
      im.addEventListener('error', function () { frame.textContent = ''; frame.appendChild(na('Camera picture not available right now.')); });
      frame.appendChild(im);
    } else frame.appendChild(na('Camera picture not available yet.'));

    // No thermometer on Baldy: the gauge closest in height to the stake, named.
    var ref = isNum(st.elev_ft) ? st.elev_ft : 8900, g = null;
    (Array.isArray(obs.snotel) ? obs.snotel : []).forEach(function (r) {
      if (r && isNum(r.temp_f) && isNum(r.elev_ft) && (!g || Math.abs(r.elev_ft - ref) < Math.abs(g.elev_ft - ref))) g = r;
    });
    function tile(ic, lbl, num, unit, sub, mark, old) {
      return h('div', { class: 'tile' + (old ? ' is-old' : '') },
        h('dt', null, icon(ic), h('span', null, lbl)),
        h('dd', null, h('b', { text: num }), h('span', { class: 'unit', text: unit }), mark ? [' ', mark] : null),
        sub ? h('dd', { class: 'tile-s', text: sub }) : null);
    }
    /* Four different numbers, picked by where the board is in its day:
       during a night  -> so far tonight | the last finished first chair | last 24 h | temperature
       after 9 am      -> since first chair (stake total since 4 pm minus the first-chair total) | this morning's first chair | ...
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
      t1 = tile('lifts', 'Since ' + (fmtWhen(ln.end_utc, { hour: 'numeric' }) || 'first chair'), fmtSnow(Math.max(0, s4.snow_in - ln.snow_in)), ' in', asWords || 'on the stake',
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
        g.name + ' gauge, ' + fmtFt(g.elev_ft) + ', not on Baldy' + (fmtClock(g.time_utc) ? ', ' + fmtClock(g.time_utc) : ''),
        est('There is no thermometer on Baldy. This is the snow gauge closest in height to the stake.', 'temp')) : null);
    add(box, [
      h('figcaption', { class: 'kicker' }, h('span', { class: 'kicker-a', text: 'Right now' }),
        ['snow stake' + (isNum(st.elev_ft) ? ', ' + fmtFt(st.elev_ft) : ''), photoClock ? 'photo ' + photoClock : null].filter(Boolean).join(' \u00b7 ')),
      h('div', { class: 'now-body' }, frame, tiles)]);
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
      var said = wd + ' ' + dt + ': ' + (m ? fmtSnow(m.snow_in) + ' inches measured on the stake at first chair' + (f50 !== null ? ', forecast was ' + f50 : '')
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
              h('span', { class: 'r-short', 'aria-hidden': 'true', text: f50 !== null ? 'fcst ' + f50 : 'stake' }))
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
    function amt(e, key) {           // inches at a height: straight lines between the three forecast points
      var a = pts.map(function (p, j) { return { e: p.elev_ft, v: get(ds[j], 'snow_in.' + key) }; }).filter(function (o) { return isNum(o.v); });
      if (!a.length) return 0;
      if (e >= a[0].e) return a[0].v;
      for (var j = 1; j < a.length; j++) if (e >= a[j].e) return a[j].v + (a[j - 1].v - a[j].v) * (e - a[j].e) / (a[j - 1].e - a[j].e);
      return a[a.length - 1].v;
    }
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
    if (!compact) { svg.appendChild(s('text', { class: 't-dir', x: mx0, y: H - 2, text: 'WEST' })); svg.appendChild(s('text', { class: 't-dir', x: mx1, y: H - 2, 'text-anchor': 'end', text: 'EAST' })); }

    // the three forecast points, on the east flank
    var said = [], lastY = 0;
    pts.forEach(function (p, j) {
      var k = jPeak;
      if (j > 0) { for (k = jPeak; k < N && es[k] > p.elev_ft; k++) { /* walk down the flank */ } }
      var sx = xs[k], sy = y(p.elev_ft), q = ds[j].snow_in, dq = get(xs0[j], 'day.snow_in'), name = label(p);
      var ty = Math.max(sy, j === 0 ? 92 : lastY + 72);
      ty = Math.min(ty, H - 56);
      lastY = ty;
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
  function fact(ico, lbl, value, sub, mark) {
    return h('div', { class: 'fact' }, ico,
      h('div', null, h('p', { class: 'fact-l' }, lbl, mark ? [' ', mark] : null), h('p', { class: 'fact-v' }, value), sub ? h('p', { class: 'fact-s' }, sub) : null));
  }
  function notes(d, r) {
    var out = [], reasons = Array.isArray(r.reasons) ? r.reasons : [], rain = baseRain(d.lead);
    var gust = get(rec(state.pts[0], d.lead) || {}, (state.win ? 'day' : 'night') + '.summit_gust_est_mph');
    if (d.nightDone && state.win && !stakeNight(d)) out.push({ ico: 'clock', text: 'This night is over: the amount is the forecast made before it, not a measurement' });
    if (reasons.some(function (x) { return /from the day before should still be fresh/i.test(x); })) out.push({ ico: 'fresh', text: 'Snow from the day before should still be fresh' });
    if (rain.when) out.push({ ico: 'rain', text: 'Rain may mix in at the base ' + rain.words, est: 'The rain/snow split at the base has never been checked.' });
    reasons.forEach(function (x) {
      var w = /^(Breezy on the ridge|Strong ridge-top wind)/i.exec(x);
      if (w) out.push({ ico: 'wind', text: w[1] + (isNum(gust) ? ', gusts maybe ' + Math.round(gust) + ' mph' : ''), est: 'Wind is a model estimate, never checked on Baldy.' });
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
    var narrow = 'In testing this range was too narrow' + (isNum(dayIn) ? ': it held about ' + Math.round(dayIn * 10) + ' times in 10.' : '.');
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
            m ? h('span', { class: 'pair-r', text: 'measured on the stake' + (f50 !== null ? '. Forecast was ' + f50 + ' in' + (rng ? ', likely ' + rng : '') : '') + '.' })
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
        meter('3 in or more', get(n, 'p_snow_ge.3')), meter('6 in or more', get(n, 'p_snow_ge.6')),
        isNum(get(n, 'p_snow_ge.12')) && n.p_snow_ge['12'] >= 0.05 ? meter('12 in or more', n.p_snow_ge['12'], est('Very few nights this big exist to check it against.', 'odds')) : null),
      (function () { var ns = notes(d, r); return ns.length ? h('ul', { class: 'notes' }, ns) : null; })());

    var mtn = mountainSvg(lead, state.compact);
    var midCol = h('div', { class: 'day-b' },
      h('p', { class: 'col-h', text: (m ? 'The forecast for first chair' : state.win ? 'New snow by first chair' : 'New snow') + ', by height' }), mtn,
      mtn.rainNote ? h('p', { class: 'mtn-note' }, h('span', { class: 'sw-hatch', 'aria-hidden': 'true' }), withEst(mtn.rainNote, 'The rain/snow split at the base has never been checked.', 'wind')) : null,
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
        est('Model temperatures, typically off by 4 to 5 \u00b0F. There is no thermometer on Baldy.', 'temp')),
      fact(icon('flake'), 'Snow quality',
        h('b', { class: 'word', text: rated ? qWord : 'Too little to rate' }),
        rated ? (qWord === 'About average' ? 'Typical for Baldy' : qWord === 'Lighter than usual' ? 'Light, dry snow' : 'Dense, wet snow') + (isNum(dp) ? ', about ' + Math.round(dp) + '% water' : '')
              : (isNum(p50) && p50 < 0.05 ? 'No new snow expected overnight' : 'Under about 2 in of new snow')),
      fact(icon('rain'), 'Rain at the base', h('b', { class: 'word', text: rainWord }), rainSub,
        est('The rain/snow split at the base has never been checked. Treat it as a guess.', 'wind')));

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
          h('p', { class: 'score-text', text: 'first-chair forecasts' + (atStake ? ' at the stake\u2019s height' : '') + ' for the last ' + nN + ' snowy nights (1 in or more fell or was forecast) had the stake reading inside the likely range. ' +
            (hit / rows.length > 0.85 ? 'The aim is 8 in 10: more means the ranges were wider than needed. ' : 'The aim is 8 in 10. ') +
            (issued === rows.length ? '' : issued === 0 ? 'Test forecasts on nights the model never saw; a small sample.' : issued + ' issued, the rest test forecasts on nights the model never saw; a small sample.') })),
        link]);
      return;
    }
    var items = get(sb || {}, 'coverage80.items'), ours = null, target = get(sb || {}, 'coverage80.nominal');
    (Array.isArray(items) ? items : []).forEach(function (x) { if (x && x.is_ours && isNum(x.value)) ours = x.value; });
    if (!isNum(ours)) { fill('score-body', [h('p', { class: 'score-text', text: 'Tested on past winters at nearby snow gauges, not on Baldy.' }), link]); return; }
    fill('score-body', [
      h('p', { class: 'score-num' }, h('b', { text: Math.round(ours * 100) }), h('span', { class: 'unit', text: '%' })),
      h('div', { class: 'score-mid' }, ten(ours),
        h('p', { class: 'score-text', text: 'of past forecasts landed in the likely range' + (isNum(target) ? ' (aim ' + Math.round(target * 100) + '%)' : '') + '. That test is on 24 h water totals at nearby gauges, not on first-chair snow on Baldy.' })),
      link]);
  }
  function loadScore(dir) {
    getJSON(dir + '/scoreboard_live.json').then(function (live) {
      var rows = get(live || {}, 'night.stake_rows');
      if (Array.isArray(rows) && rows.length) { guard('score-body', function () { renderScore(live, null); }); return; }
      getJSON(dir + '/scoreboard.json').then(function (sb) { guard('score-body', function () { renderScore(live, sb); }); });
    });
  }

  /* ---------- how much to trust this: the one place the caveats live ---------- */
  function renderTrust(fc) {
    fc = fc || {};
    var av = safeUrl(get(fc, 'backcountry.avalanche_center_url'));
    var nws = fc.nws && fc.nws.ok === true && state.win, cells = [];
    if (nws) state.pts.forEach(function (p) { var np = nwsPoint(p); if (np && isNum(np.cell_elev_ft)) cells.push(fmtFt(np.cell_elev_ft).replace(' ft', '')); });
    var w = fc.windows || {}, rel = get(w, 'reliability.ok') === true ? w.reliability : null, rn = rel && rel.night, rd = rel && rel.day;
    var stakeFt = isNum(get(state.obs || {}, 'stake.elev_ft')) ? fmtFt(state.obs.stake.elev_ft) : null;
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
        av ? h('a', { href: av, rel: 'noopener', text: 'Sawtooth Avalanche Center' }) : 'Sawtooth Avalanche Center', '.']]
    ].filter(Boolean);
    // Each item is a <details>: all open on a wide screen (the summary is then plain text), closed on a phone until tapped.
    var wide = !window.matchMedia('(max-width: 760px)').matches;
    fill('trust-body', items.map(function (x) {
      return h('details', { class: 'trust-item', id: 'trust-' + x[0], open: wide }, h('summary', null, icon(x[1]), h('h3', { text: x[2] })), h('p', null, x[3]));
    }));
  }

  /* ---------- boot ---------- */
  function guard(id, fn) {
    try { return fn(); } catch (e) {
      if (window.console) console.error('Panel ' + id + ' failed:', e);
      fill(id, na());
      return null;
    }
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
  function boot() {
    var q = new URLSearchParams(window.location.search), sm = q.get('sample'), sample = typeof sm === 'string' && /^[a-z0-9-]{1,24}$/.test(sm);
    var dir = !sample ? LOC.dataDir : sm === '1' ? LOC.sampleDir : LOC.sampleDir + '/' + sm;
    if (sample) {
      QS = '?sample=' + sm;
      $('ribbon').hidden = false;
      document.body.classList.add('is-sample');
      Array.prototype.forEach.call(document.querySelectorAll('a[href="details.html"]'), function (a) { a.setAttribute('href', DETAILS + QS); });
    }
    var mq = window.matchMedia('(max-width: 760px)');
    state.compact = mq.matches;
    function onMq() {
      state.compact = mq.matches;
      if (state.fc && state.sel !== null) guard('day', function () { renderDay(state.sel, false); });
      Array.prototype.forEach.call(document.querySelectorAll('details.trust-item'), function (el) { el.open = !mq.matches; });
    }
    if (mq.addEventListener) mq.addEventListener('change', onMq); else if (mq.addListener) mq.addListener(onMq);

    // A sample set carries its own clock (clock.json), so it always reads as it was written: fresh, stale, mid-storm.
    (sample ? getJSON(dir + '/clock.json') : Promise.resolve(null)).then(function (ck) {
      var t = ck && ms(ck.now_utc);
      if (t !== null && t !== undefined) CLOCK = t;
      // Each file draws its own part as soon as it arrives. Nothing is hidden while waiting.
      getJSON(dir + '/forecast.json').then(function (fc) {
        if (fc && typeof fc === 'object') {
          guard('week-strip', function () { build(fc); });
          drawForecast();
        } else {
          $('issued').textContent = 'No forecast has been published yet.';
          fill('answer', na('No forecast has been published yet.'));
          fill('week-strip', na());
        }
        guard('trust-body', function () { renderTrust(fc); });
      });
      getJSON(dir + '/obs.json').then(function (obs) {
        state.obs = obs;
        guard('now', renderNow);
        // the stake's measured night can replace the forecast in the answer and the day notes
        if (state.fc && obs) {
          guard('answer', renderAnswer); guard('week-strip', renderWeek);
          if (state.sel !== null) guard('day', function () { select(state.sel, false); });
          guard('trust-body', function () { renderTrust(state.fc); });
        }
      });
      loadScore(dir);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
