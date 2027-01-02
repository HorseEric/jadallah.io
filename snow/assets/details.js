/* Snow forecast, DETAILS page (details.html): everything that left the main page. Vanilla JS, no dependencies.
   This is the previous single-page script, moved here as it was: the section logic is unchanged. The best-day
   section now lives on the main page (assets/app.js); a first-chair night check was added to the scoreboard.
   The day-by-day numbers on this page are the older 24 h product (days[].kind says which hours).
   Reads JSON from data/ (falls back to sample/). MOUNTAINS: data/sites.json lists them (CONTRACT.md "MAMMOTH PAGE
   CONTRACT"); the one on show is ?m=<id> (none = the default), and two or more are offered as tabs. Without
   sites.json this page reads the un-prefixed files as it always did. Names, time zone, points, station words,
   credits and the truth instrument come from the mountain's JSON; BUILTIN below is only the fallback for files
   written before the second mountain existed.
   Styling is the Jadallah brand kit plus assets/style.css; this file only sets class names, no colours.
   Everything from JSON is written with textContent, never innerHTML. */
(function () {
  'use strict';

  /* ---------- the built-in mountain: used when neither sites.json nor forecast.json "mountain" says otherwise ---------- */
  var BUILTIN = {
    id: 'sun_valley',
    name: 'Bald Mountain',
    place: 'Sun Valley, Idaho',
    short: 'Baldy',
    group: 'baldy',            // forecast.json points[].group for the ski-mountain points
    dataDir: 'data',
    sampleDir: 'sample',
    timeZone: 'America/Boise',
    stationWord: 'SNOTEL',     // what the gauged stations are called
    nbmStation: 'Lost-Wood Divide',
    avalanche: 'Sawtooth Avalanche Center',
    defaultDays: 5,            // days shown before "more"
    staleHours: 30
  };
  function str(v) { return typeof v === 'string' && v ? v : null; }
  /* One mountain as this page uses it: `site` = its sites.json entry (or null), `fc` = its forecast.json (or null). */
  function mtnProfile(site, fc) {
    var m = fc && fc.mountain && typeof fc.mountain === 'object' ? fc.mountain : {};
    site = site || {};
    var id = str(m.id) || str(site.id) || BUILTIN.id, b = id === BUILTIN.id;
    function pick(k) { return str(m[k]) || str(site[k]); }
    var loc = { id: id, builtin: b, dataDir: BUILTIN.dataDir, sampleDir: BUILTIN.sampleDir, defaultDays: BUILTIN.defaultDays, staleHours: BUILTIN.staleHours };
    loc.name = pick('mountain') || (b ? BUILTIN.name : pick('name') || id);
    loc.short = pick('short') || (b ? BUILTIN.short : loc.name);
    loc.place = pick('place') || [pick('name'), pick('region')].filter(Boolean).join(', ') || (b ? BUILTIN.place : '');
    loc.timeZone = pick('timezone') || (b ? BUILTIN.timeZone : 'UTC');
    loc.roles = m.roles && typeof m.roles === 'object' ? m.roles : null;
    loc.group = pick('point_group') || (b ? BUILTIN.group : 'mountain');
    loc.stationWord = pick('station_label') || (b ? BUILTIN.stationWord : 'station');
    loc.avalanche = str(get(fc || {}, 'backcountry.avalanche_center')) || (b ? BUILTIN.avalanche : 'Avalanche center');
    loc.text = fc && fc.page_text && typeof fc.page_text === 'object' ? fc.page_text : {};
    return loc;
  }

  var SVGNS = 'http://www.w3.org/2000/svg';
  var CLOCK = null;                // a sample set's own clock (sample/clock.json); null = the real clock
  function nowMs() { return CLOCK !== null ? CLOCK : Date.now(); }
  var NA = 'Not available yet.';
  var ASPECTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  var DIR16 = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  var LEVEL_WORD = ['none', 'light', 'moderate', 'heavy'];
  var TRANSPORT = ['none', 'light', 'moderate', 'strong'];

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
    if (!attrs) return;
    Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') node.setAttribute('class', v);
      else if (k === 'text') node.textContent = v;
      else if (k === 'on') Object.keys(v).forEach(function (e) { node.addEventListener(e, v[e]); });
      else node.setAttribute(k, v === true ? '' : v);
    });
  }
  function h(tag, attrs) {
    var n = document.createElement(tag);
    setAttrs(n, attrs);
    return add(n, Array.prototype.slice.call(arguments, 2));
  }
  function s(tag, attrs) {
    var n = document.createElementNS(SVGNS, tag);
    setAttrs(n, attrs);
    return add(n, Array.prototype.slice.call(arguments, 2));
  }
  function $(id) { return document.getElementById(id); }
  function fill(id, kids) {
    var n = $(id);
    if (!n) return;
    n.textContent = '';
    add(n, Array.isArray(kids) ? kids : [kids]);
  }
  function na(msg) { return h('p', { class: 'na', text: msg || NA }); }

  /* ---------- value helpers ---------- */
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function get(o, path) {
    var parts = path.split('.');
    for (var i = 0; i < parts.length; i++) {
      if (o === null || o === undefined) return undefined;
      o = o[parts[i]];
    }
    return o;
  }
  function dash(v) { return (v === null || v === undefined || v === '') ? '\u2013' : v; }
  function fmtSnow(v) {           // inches of snow, the way a skier says it
    if (!isNum(v)) return '\u2013';
    if (v < 0.05) return '0';
    if (v < 2) return String(Math.round(v * 10) / 10);
    return String(Math.round(v));
  }
  function fmtLiq(v) { return isNum(v) ? v.toFixed(2) : '\u2013'; }
  function fmtNum(v, d) { return isNum(v) ? v.toFixed(d === undefined ? 0 : d) : '\u2013'; }
  function fmtFt(v) { return isNum(v) ? Math.round(v).toLocaleString('en-US') + ' ft' : '\u2013'; }
  function fmtPct(p) { return isNum(p) ? Math.round(p * 100) + '%' : '\u2013'; }
  function fmtRange(lo, hi, f) {
    if (!isNum(lo) || !isNum(hi)) return '\u2013';
    var a = f(lo), b = f(hi);
    return a === b ? a : a + ' to ' + b;
  }
  function fmtWind(w) {
    if (!w || !isNum(w.speed)) return '\u2013';
    return (w.dir ? w.dir + ' ' : '') + Math.round(w.speed) + (isNum(w.gust) ? ', gusts ' + Math.round(w.gust) : '') + ' mph';
  }
  function parseDate(str) {
    if (typeof str !== 'string') return null;
    var d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(str) ? str + 'T00:00:00Z' : str);
    return isNaN(d.getTime()) ? null : d;
  }
  function fmtDay(str, opts) {     // calendar date (no time-zone shift)
    var d = parseDate(str);
    if (!d) return dash(str);
    var o = { timeZone: 'UTC' };
    Object.keys(opts).forEach(function (k) { o[k] = opts[k]; });
    return d.toLocaleDateString('en-US', o);
  }
  function fmtWhen(str, tz) {      // instant, shown in the mountain's time zone
    var d = parseDate(str);
    if (!d) return null;
    try {
      return d.toLocaleString('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric',
        hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
    } catch (e) { return d.toUTCString(); }
  }
  // The 24 h snow day ends at 12:00 UTC on valid_date. Say that in the mountain's clock, whatever the season:
  // "Thu 5 am to Fri 5 am MST" in winter, "... 6 am MDT" under daylight time.
  function zoneParts(d, tz) {
    try {
      var o = {};
      new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short' })
        .formatToParts(d).forEach(function (x) { o[x.type] = x.value; });
      var clock = o.hour + (o.minute && o.minute !== '00' ? ':' + o.minute : '') + ' ' + String(o.dayPeriod || '').toLowerCase();
      return { day: o.weekday, clock: clock.trim(), zone: o.timeZoneName || '' };
    } catch (e) { return null; }
  }
  function snowDayEnd(validDate) {
    return typeof validDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(validDate) ? parseDate(validDate + 'T12:00:00Z') : null;
  }
  function snowWindow(validDate, tz) {
    var end = snowDayEnd(validDate);
    if (!end) return null;
    var a = zoneParts(new Date(end.getTime() - 864e5), tz), b = zoneParts(end, tz);
    if (!a || !b) return null;
    return a.day + ' ' + a.clock + (a.zone !== b.zone ? ' ' + a.zone : '') + ' to ' + b.day + ' ' + b.clock + ' ' + b.zone;
  }
  function snowDayClock(validDate, tz) {       // "5 am MST"
    var end = snowDayEnd(validDate), b = end && zoneParts(end, tz);
    return b ? b.clock + ' ' + b.zone : null;
  }
  function windowOf(meta, loc) { return (meta && snowWindow(meta.valid_date, loc.timeZone)) || (meta && meta.window) || null; }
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
  // A snow or freezing level below the lowest ground we forecast for is an extrapolation: say so, not a number.
  function fmtLevel(v, floorFt, floorWord) {
    if (!isNum(v)) return '\u2013';
    if (isNum(floorFt) && v < floorFt - 300) return floorWord || 'below the base';   // within 300 ft the number still means something
    return fmtFt(v);
  }
  // A null level with a note ("at or below the valley floor ...") is a real answer, not missing data.
  function levelCell(d, floorFt) {
    if (d && !isNum(d.snow_level_ft) && typeof d.snow_level_note === 'string' && d.snow_level_note) return 'valley floor';
    return fmtLevel(d ? d.snow_level_ft : null, floorFt);
  }
  function densityWord(d) {          // "lighter than usual here" -> "lighter than usual"
    return d && typeof d.density_word === 'string' && d.density_word ? d.density_word.replace(/\s+here$/i, '') : null;
  }
  function bandWords(t) {            // "below_7000" in a note -> "below 7,000 ft"
    function ft(x) { return parseInt(x, 10).toLocaleString('en-US'); }
    return String(t).replace(/\b(below|above)_(\d{3,5})\b/g, function (m, w, n) { return w + ' ' + ft(n) + ' ft'; })
      .replace(/\b(\d{4,5})_(\d{4,5})\b/g, function (m, a, b) { return ft(a) + ' to ' + ft(b) + ' ft'; });
  }
  function dirDeg(w) {
    if (!w) return null;
    if (isNum(w.dir_deg)) return w.dir_deg;
    var i = DIR16.indexOf(String(w.dir || '').toUpperCase());
    return i < 0 ? null : i * 22.5;
  }
  function niceAxis(maxV, minTop) {
    var m = Math.max(maxV || 0, minTop);
    var step = m <= 1 ? 0.25 : m <= 2 ? 0.5 : m <= 4 ? 1 : m <= 8 ? 2 : m <= 12 ? 3 : m <= 24 ? 6 : m <= 48 ? 12 : 24;
    var top = Math.ceil(m / step - 1e-9) * step;
    var ticks = [];
    for (var t = 0; t <= top + 1e-9; t += step) ticks.push(Math.round(t * 100) / 100);
    return { top: top, ticks: ticks };
  }
  function xp(v, top) { return (3 + 94 * Math.max(0, Math.min(1, v / top))).toFixed(2) + '%'; }

  /* ---------- shared pictures ---------- */
  // One horizontal range bar. q = {p10,p25,p50,p75,p90} (p25/p75 optional).
  function rangeSvg(q, axis, cls) {
    var g = s('svg', { class: 'rb ' + (cls || ''), height: 26, 'aria-hidden': 'true', focusable: 'false' });
    axis.ticks.forEach(function (t) {
      g.appendChild(s('line', { class: 'grid', x1: xp(t, axis.top), x2: xp(t, axis.top), y1: 0, y2: 26 }));
    });
    if (!q || !isNum(q.p50)) return g;
    if (isNum(q.p10) && isNum(q.p90)) {
      var lo = parseFloat(xp(q.p10, axis.top)), hi = parseFloat(xp(q.p90, axis.top));
      g.appendChild(s('rect', { class: 'rb-band', x: lo + '%', width: Math.max(0.6, hi - lo) + '%', y: 8, height: 10 }));
    }
    if (isNum(q.p25) && isNum(q.p75)) {
      var a = parseFloat(xp(q.p25, axis.top)), b = parseFloat(xp(q.p75, axis.top));
      g.appendChild(s('rect', { class: 'rb-box', x: a + '%', width: Math.max(0.6, b - a) + '%', y: 8, height: 10 }));
    }
    g.appendChild(s('circle', { class: 'rb-dot', cx: xp(q.p50, axis.top), cy: 13, r: 5 }));
    return g;
  }
  function rangeRow(label, sub, q, axis, cls, fmt, unit) {
    fmt = fmt || fmtSnow;
    var val = (q && isNum(q.p50))
      ? [h('strong', { text: fmt(q.p50) }), ' ' + unit,
         h('span', { class: 'rr-range', text: fmtRange(q.p10, q.p90, fmt) })]
      : h('span', { class: 'na', text: 'n/a' });
    return h('div', { class: 'rr ' + (cls || '') },
      h('div', { class: 'rr-label' }, h('span', { text: label }), sub ? h('span', { class: 'rr-sub', text: sub }) : null),
      h('div', { class: 'rr-plot' }, rangeSvg(q, axis, cls)),
      h('div', { class: 'rr-val' }, val));
  }
  function axisRow(axis, unit) {
    var g = s('svg', { class: 'rb axis', height: 16, 'aria-hidden': 'true', focusable: 'false' });
    axis.ticks.forEach(function (t, i) {
      g.appendChild(s('text', { x: xp(t, axis.top), y: 12, 'text-anchor': 'middle',
        text: String(t) + (i === axis.ticks.length - 1 ? ' ' + unit : '') }));
    });
    return h('div', { class: 'rr rr-axis' }, h('div', { class: 'rr-label' }), h('div', { class: 'rr-plot' }, g), h('div', { class: 'rr-val' }));
  }
  // Three pips for none/light/moderate/strong style scales. level 0..n
  function pips(level, n, label) {
    var g = s('svg', label ? { class: 'pips', width: n * 12, height: 10, role: 'img', 'aria-label': label }
      : { class: 'pips', width: n * 12, height: 10, 'aria-hidden': 'true' });
    for (var i = 0; i < n; i++) g.appendChild(s('rect', { class: i < level ? 'pip on' : 'pip', x: i * 12, y: 1, width: 9, height: 8 }));
    return g;
  }
  // 8-aspect loading rose. loading = {N:0-3,...}. windFromDeg optional.
  function rose(loading, size, windFromDeg, withLabels) {
    var desc = ASPECTS.map(function (a) {
      var v = loading ? loading[a] : null;
      return a + ' ' + (isNum(v) ? LEVEL_WORD[Math.max(0, Math.min(3, Math.round(v)))] : 'unknown');
    }).join(', ');
    var svg = s('svg', { class: 'rose', viewBox: '0 0 100 100', width: size, height: size, role: 'img',
      'aria-label': 'Wind loading by aspect: ' + desc + '.' });
    if (withLabels) svg.appendChild(s('title', { text: 'Wind loading by aspect: ' + desc + '.' }));
    var R = withLabels ? 29 : 44, c = 50;
    [1, 2, 3].forEach(function (k) { svg.appendChild(s('circle', { class: 'rose-ring', cx: c, cy: c, r: R * k / 3 })); });
    function pt(deg, r) {
      var a = (deg - 90) * Math.PI / 180;
      return (c + r * Math.cos(a)).toFixed(2) + ' ' + (c + r * Math.sin(a)).toFixed(2);
    }
    ASPECTS.forEach(function (a, i) {
      var v = loading && isNum(loading[a]) ? Math.max(0, Math.min(3, Math.round(loading[a]))) : 0;
      svg.appendChild(s('line', { class: 'rose-ring', x1: c, y1: c, x2: pt(i * 45 + 22.5, R).split(' ')[0], y2: pt(i * 45 + 22.5, R).split(' ')[1] }));
      if (!v) return;
      var r = R * v / 3, a0 = i * 45 - 22.5, a1 = i * 45 + 22.5;
      svg.appendChild(s('path', { class: 'rose-w l' + v,
        d: 'M' + c + ' ' + c + ' L' + pt(a0, r) + ' A' + r + ' ' + r + ' 0 0 1 ' + pt(a1, r) + ' Z' }));
    });
    if (withLabels) {
      [['N', 0], ['E', 90], ['S', 180], ['W', 270]].forEach(function (p) {
        var xy = pt(p[1], R + 6).split(' ');
        svg.appendChild(s('text', { class: 'rose-t', x: xy[0], y: parseFloat(xy[1]) + 3.5, 'text-anchor': 'middle', text: p[0] }));
      });
      if (isNum(windFromDeg)) {   // small arrow just outside the rim, pointing the way the wind blows
        var tip = pt(windFromDeg, R + 13), l = pt(windFromDeg - 6, R + 21), r2 = pt(windFromDeg + 6, R + 21);
        svg.appendChild(s('path', { class: 'rose-wind', d: 'M' + tip + ' L' + l + ' L' + r2 + ' Z' }));
      }
    }
    return svg;
  }
  // A wide table scrolls sideways inside its own box. Its caption is moved under the box (and tied back to the
  // table with aria-describedby) so the words wrap to the page width and never scroll out of view with the table.
  var capN = 0;
  function checkTables() { Array.prototype.forEach.call(document.querySelectorAll('.tscroll'), function (b) { if (b._check) b._check(); }); }
  window.addEventListener('resize', checkTables);
  document.addEventListener('toggle', checkTables, true);   // a table inside a closed <details> has no width until it opens
  document.addEventListener('click', function () { setTimeout(checkTables, 0); });
  function scrollTable(label, table) {
    var cap = table.querySelector('caption'), note = null;
    if (cap) {
      note = h('p', { class: 'fine tcap', id: 'tcap-' + (++capN), text: cap.textContent });
      cap.parentNode.removeChild(cap);
      table.setAttribute('aria-describedby', note.id);
    }
    var box = h('div', { class: 'tscroll', role: 'region', 'aria-label': label, tabindex: 0 }, table);
    // Say so when the table is wider than its box (phones), so columns off the right edge are not missed.
    var hint = h('p', { class: 'fine scroll-hint', text: 'Swipe the table sideways to see every column.' });
    hint.hidden = true;
    function check() { hint.hidden = !(box.clientWidth > 0 && box.scrollWidth > box.clientWidth + 1); }
    box._check = check;
    if (typeof ResizeObserver === 'function') new ResizeObserver(check).observe(box);
    setTimeout(check, 0);
    return [hint, box, note];
  }
  function table(head, rows, caption) {
    var t = h('table', null, caption ? h('caption', { text: caption }) : null,
      h('thead', null, h('tr', null, head.map(function (c, i) { return h('th', { scope: 'col', class: i ? 'num' : '' }, c); }))));
    var tb = h('tbody');
    rows.forEach(function (r) {
      tb.appendChild(h('tr', { class: r.cls || '' }, r.cells.map(function (c, i) {
        var cell = h(i ? 'td' : 'th', i ? { class: 'num' } : { scope: 'row' });
        return add(cell, [c]);
      })));
    });
    t.appendChild(tb);
    return t;
  }
  function numbers(summary, tbl) {
    return h('details', { class: 'numbers' }, h('summary', { text: summary }), tbl);
  }

  /* ---------- data access ---------- */
  function getJSON(url) {
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) return null;
      return r.json().catch(function () { return null; });
    }).catch(function () { return null; });
  }
  function dayMeta(fc, lead) {
    var days = Array.isArray(fc.days) ? fc.days : [];
    for (var i = 0; i < days.length; i++) if (days[i].lead_day === lead) return days[i];
    return { lead_day: lead, label: 'Day ' + lead };
  }
  function dayLabel(fc, lead) {
    var m = dayMeta(fc, lead);
    return m.label || (m.valid_date ? fmtDay(m.valid_date, { weekday: 'short', month: 'short', day: 'numeric' }) : 'Day ' + lead);
  }
  function pointDay(pt, lead) {
    var d = pt && Array.isArray(pt.days) ? pt.days : [];
    for (var i = 0; i < d.length; i++) if (d[i].lead_day === lead) return d[i];
    return null;
  }
  function mountainPoints(fc, loc) {   // the pids named in mountain.roles, else every point of the mountain's group; highest first
    var role = {};
    if (loc.roles) ['summit', 'mid', 'base'].forEach(function (k) { if (str(loc.roles[k])) role[loc.roles[k]] = k; });
    var pts = (Array.isArray(fc.points) ? fc.points : [])
      .filter(function (p) { return p && (loc.roles ? !!role[p.pid] : p.group === loc.group); })
      .sort(function (a, b) { return (b.elev_ft || 0) - (a.elev_ft || 0); });
    loc.roleOf = {};
    pts.forEach(function (p, i) { loc.roleOf[p.pid] = role[p.pid] || (i === 0 ? 'summit' : i === pts.length - 1 ? 'base' : 'mid'); });
    return pts;
  }
  var ROLE_LABEL = { summit: 'Summit', mid: 'Mid', base: 'Base' };
  function shortName(p, loc) { return (loc.roleOf && ROLE_LABEL[loc.roleOf[p.pid]]) || p.name || p.pid; }
  function leads(fc) {
    var out = (Array.isArray(fc.days) ? fc.days : []).map(function (d) { return d.lead_day; }).filter(isNum);
    if (!out.length) out = [1, 2, 3, 4, 5, 6, 7];
    return out.sort(function (a, b) { return a - b; });
  }
  function precipTag(d) {
    if (!d || !isNum(d.pct_snow)) return null;
    if (d.pct_snow < 0.25) return 'mostly rain';
    if (d.pct_snow < 0.9) return 'rain and snow';
    return null;
  }

  /* ---------- header ---------- */
  function renderLocation(loc) {
    var box = $('location');
    if (box) box.textContent = loc.place;
    $('page-title').textContent = loc.name + ' snow forecast';
    document.title = loc.name + ' snow forecast: details, Eric Jadallah';
    if (loc.builtin) return;         // Sun Valley's description and share tags stay as written in the page
    var set = function (sel, v) { var n = document.querySelector(sel); if (n && v) n.setAttribute('content', v); };
    var url = document.querySelector('meta[property="og:url"]'), base = url ? String(url.getAttribute('content') || '').split('?')[0] : '';
    set('meta[name="description"]', 'A personal snow forecast for ' + loc.name + (loc.place ? ', ' + loc.place : '') + ': new snow by elevation one to seven days out, with honest ranges, graded against ground truth.');
    set('meta[property="og:title"]', loc.name + ' snow forecast');
    set('meta[property="og:url"]', base ? base + '?m=' + loc.id : null);
  }
  /* The words in the page itself that speak of Sun Valley's instruments. Another mountain gets its own from
     forecast.json page_text{} (or neutral words), and its credits from forecast.json credits[] / attribution[]. */
  function renderStatic(loc, fc) {
    if (loc.builtin) {               // the page's own list stands; the depth map's citation takes its "date accessed" from the run
      var sn = $('credit-snodas'), line = (Array.isArray(fc && fc.attribution) ? fc.attribution : []).filter(function (c) { return typeof c === 'string' && c.indexOf('Map snow depth:') === 0; })[0];
      if (sn && line) sn.textContent = line;
      return;
    }
    function set(sel, text) { var n = document.querySelector(sel); if (!n) return; n.textContent = text || ''; n.hidden = !text; }
    var fine = document.querySelectorAll('#snow .sec-head > p.fine');
    if (fine.length) { var last = fine[fine.length - 1]; last.textContent = str(loc.text.details_snow_truth) || ''; last.hidden = !last.textContent; }
    set('#score .sec-head .lede', str(loc.text.details_score_lede) || 'How this forecast did against the alternatives, on winters it never saw.');
    set('#scoreboard .sec-head .lede', str(loc.text.details_scoreboard_lede) || 'Each check with its numbers, the charts, and how recent days turned out.');
    var ul = document.querySelector('#credit ul.credits');
    if (ul) {
      var nws = $('credit-nws'), items = [];
      (Array.isArray(fc && fc.credits) ? fc.credits : Array.isArray(fc && fc.attribution) ? fc.attribution : []).forEach(function (c) {
        var text = typeof c === 'string' ? c : c && str(c.text), u = c && typeof c === 'object' ? safeUrl(c.url) : null;
        if (text) items.push(h('li', null, u ? h('a', { href: u, rel: 'noopener', text: text }) : text));
      });
      ul.textContent = '';
      add(ul, [items.length ? items : h('li', { text: 'Credits not available yet.' }), nws]);
    }
  }
  function renderIssued(fc, loc) {
    var stamp = fc.generated_utc || fc.init_utc;
    var when = fmtWhen(stamp, loc.timeZone);
    var bits = [];
    if (when) bits.push('Forecast issued ' + when + (ago(stamp) ? ' (' + ago(stamp) + ')' : ''));
    else bits.push('Forecast issue time not available');
    var init = parseDate(fc.init_utc);
    if (init) bits.push('from the ' + ('0' + init.getUTCHours()).slice(-2) + 'Z model runs of ' + fmtDay(fc.init_utc.slice(0, 10), { month: 'short', day: 'numeric' }));
    $('issued').textContent = bits.join(' ') + '.';
    var d1 = dayMeta(fc, leads(fc)[0]), ck = snowDayClock(d1.valid_date, loc.timeZone);
    var kind = get(fc, 'windows.legacy_24h.label') || d1.kind || (ck ? '24 h ending ' + ck : null);
    if (kind && $('snow-def')) $('snow-def').textContent = 'These are the older ' + kind + ' totals (12:00 UTC), one per day. The main page shows the first-chair numbers instead: the snow from the afternoon before to the time the lifts open.';

    var warn = [];
    var d = parseDate(stamp);
    if (d) {
      var hrs = (nowMs() - d.getTime()) / 36e5;
      if (hrs > loc.staleHours) warn.push('This forecast is ' + Math.round(hrs) + ' hours old. The daily update has not arrived; the days below may be out of date.');
    }
    var bad = (Array.isArray(fc.sources) ? fc.sources : []).filter(function (x) { return x && x.ok === false; });
    if (bad.length) warn.push('Missing from this run: ' + bad.map(function (x) { return x.name + (x.note ? ' (' + x.note + ')' : ''); }).join(', ') + '.');
    var b = $('banner');
    b.textContent = '';
    if (warn.length) { warn.forEach(function (w) { b.appendChild(h('p', { class: 'jd-status jd-status-warning', text: w })); }); b.hidden = false; } else b.hidden = true;

    var src = (Array.isArray(fc.sources) ? fc.sources : []).map(function (x) {
      var t = parseDate(x.init_utc);
      return x.name + (t ? ' ' + ('0' + t.getUTCHours()).slice(-2) + 'Z ' + fmtDay(x.init_utc.slice(0, 10), { month: 'short', day: 'numeric' }) : '') + (x.ok === false ? ' (missing)' : '');
    });
    $('sources').textContent = src.length ? 'Inputs to this run: ' + src.join(', ') + '.' + (fc.version ? ' Version ' + fc.version + '.' : '') : '';
  }

  /* ---------- 1. best day ---------- */
  function confidence(c) {
    var i = ['low', 'medium', 'high'].indexOf(c);
    if (i < 0) return null;
    return h('span', { class: 'conf' }, pips(i + 1, 3, 'Confidence ' + c), h('span', { text: ' ' + c + ' confidence' }));
  }
  function renderBest(fc, loc) {
    var rk = get(fc, 'best_day.ranking');
    if (!Array.isArray(rk) || !rk.length) { fill('best-body', na('Best-day ranking not available yet.')); return null; }
    // Days still ahead by score; ski days that are already over go last (the pipeline's own order).
    function over(r) { return r && r.ski_day_over === true ? 1 : 0; }
    rk = rk.slice().sort(function (a, b) { return over(a) - over(b) || (b.score || 0) - (a.score || 0); });
    var top = rk[0];
    function confWhy(r) {            // why confidence is what it is, in a few words
      if (get(r, 'run_to_run.lowers_confidence') === true) return 'forecast dropped since yesterday\u2019s run';
      if (r.lead_day > loc.defaultDays) return 'far out';
      return null;
    }
    var bestDate = h('p', { class: 'best-date', text: top.valid_date ? fmtDay(top.valid_date, { weekday: 'long', month: 'long', day: 'numeric' }) : dayLabel(fc, top.lead_day) });

    var pts = mountainPoints(fc, loc);
    var maxV = 0;
    pts.forEach(function (p) { var d = pointDay(p, top.lead_day); if (d && d.snow_in && isNum(d.snow_in.p90)) maxV = Math.max(maxV, d.snow_in.p90); });
    var axis = niceAxis(maxV, 6);
    var bars = pts.length ? h('div', { class: 'rows' },
      pts.map(function (p) {
        var d = pointDay(p, top.lead_day);
        return rangeRow(shortName(p, loc), fmtFt(p.elev_ft), d && d.snow_in, axis, 'accent', fmtSnow, 'in');
      }), axisRow(axis, 'in')) : null;

    var meta = dayMeta(fc, top.lead_day);
    var left = h('div', { class: 'hero-main' },
      h('p', { class: 'hero-headline', text: dash(top.headline) }),
      h('p', { class: 'hero-meta' },
        isNum(top.score) ? h('span', { class: 'score' }, h('strong', { text: Math.round(top.score) }), ' / 100') : null,
        confidence(top.confidence),
        confWhy(top) ? h('span', { class: 'conf-why', text: confWhy(top) }) : null),
      Array.isArray(top.reasons) && top.reasons.length ? h('ul', { class: 'reasons' }, top.reasons.map(function (r) { return h('li', { text: r }); })) : null,
      /\brain\b/i.test([top.headline].concat(top.reasons || []).join(' ')) ? h('p', { class: 'fine caveat', text: 'The rain/snow line at the base is untested. Treat base rain as a guess.' }) : null);
    var right = h('div', { class: 'hero-bars' },
      h('p', { class: 'fine', text: 'New snow by the time lifts open' + (windowOf(meta, loc) ? ' (' + windowOf(meta, loc) + ')' : '') + '. Median, with the 10th to 90th percentile range.' }),
      bars || na('Snow amounts not available yet.'));

    var others = rk.slice(1);
    var list = others.length ? h('div', { class: 'runners' },
      h('h3', { class: 'h-small', text: 'The other days' }),
      h('ol', { class: 'rank', start: 2 }, others.map(function (r) {
        var low = r.lead_day > loc.defaultDays;
        return h('li', { class: low ? 'extra' : '' },
          h('span', { class: 'rank-day', text: dayLabel(fc, r.lead_day) }),
          h('span', { class: 'rank-bar' }, isNum(r.score) ? scoreBar(r.score) : null),
          h('span', { class: 'rank-score', text: isNum(r.score) ? String(Math.round(r.score)) : '' }),
          h('span', { class: 'rank-text' }, dash(r.headline),
            (low || r.confidence === 'low') ? h('span', { class: 'tag low', text: 'low confidence' }) : null,
            confWhy(r) && confWhy(r) !== 'far out' ? h('span', { class: 'conf-why', text: ' ' + confWhy(r) }) : null,
            Array.isArray(r.reasons) && r.reasons.length ? h('details', { class: 'numbers why' }, h('summary', { text: 'Why' }),
              h('ul', { class: 'reasons' }, r.reasons.map(function (x) { return h('li', { text: x }); }))) : null));
      }))) : null;
    var bd = fc.best_day || {}, note = bd.note;
    var prevRuns = (Array.isArray(bd.previous_runs) ? bd.previous_runs : []).filter(function (x) { return x && x.init; });
    var prevLine = prevRuns.length ? 'Earlier runs used for the comparison: ' + prevRuns.map(function (x) {
      return fmtDay(x.init, { month: 'short', day: 'numeric' }) + (x.source === 'recomputed' ? ' (re-made today with the same code, not issued at the time)' : x.source ? ' (' + x.source + ')' : '');
    }).join(', ') + '.' : null;
    var more = [note, bd.run_to_run_note, prevLine].filter(function (x) { return typeof x === 'string' && x; });
    var ended = typeof fc.ended_note === 'string' && fc.ended_note ? h('p', { class: 'fine caveat', text: fc.ended_note }) : null;
    fill('best-body', [bestDate, ended, h('div', { class: 'hero-grid' }, left, right), list,
      h('p', { class: 'fine rule-note', text: 'The score is a fixed rule, not a fitted model.' + (bd.wind_rule_verified === false ? ' Its wind part is an unverified estimate; lift holds are not predicted.' : '') }),
      more.length ? h('details', { class: 'numbers rule-more' }, h('summary', { text: 'How the score and confidence work' }),
        more.map(function (x) { return h('p', { class: 'fine', text: x }); })) : null]);
    return top.lead_day;
  }
  function scoreBar(score) {
    var w = Math.max(0, Math.min(100, score));
    return s('svg', { class: 'scorebar', height: 8, role: 'img', 'aria-label': 'Score ' + Math.round(score) + ' out of 100' },
      s('rect', { class: 'sb-bg', x: 0, y: 3, width: '100%', height: 2 }),
      s('rect', { class: 'sb-fg', x: 0, y: 1, width: w + '%', height: 6 }));
  }

  /* ---------- 2. snow by elevation ---------- */
  function renderSnow(fc, loc, bestLead) {
    var pts = mountainPoints(fc, loc);
    var runBy = {};
    (get(fc, 'best_day.ranking') || []).forEach(function (r) { if (r && isNum(r.lead_day)) runBy[r.lead_day] = r.run_to_run; });
    if (!pts.length) { fill('snow-body', na('Mountain forecast not available yet.')); return; }
    var ls = leads(fc), maxV = 0;
    pts.forEach(function (p) { ls.forEach(function (l) { var d = pointDay(p, l); if (d && d.snow_in && isNum(d.snow_in.p90)) maxV = Math.max(maxV, d.snow_in.p90); }); });
    var axis = niceAxis(maxV, 6);
    var out = [], hasExtra = false;
    var floorFt = Math.min.apply(null, pts.map(function (p) { return p.elev_ft; }).filter(isNum));
    if (!isFinite(floorFt)) floorFt = null;

    ls.forEach(function (lead) {
      var meta = dayMeta(fc, lead), extra = lead > loc.defaultDays, top = pointDay(pts[0], lead);
      if (extra) hasExtra = true;
      // Two lines: the night the snow falls (this record), then the ski day that follows (the next record,
      // the 24 h starting 5 am), which is what the best-day score uses for wind and temperature.
      var glance = [], ski = [], next = pointDay(pts[0], lead + 1), nm = shortName(pts[0], loc).toLowerCase();
      if (top) {
        if (isNum(top.snow_level_ft)) glance.push('snow level ' + fmtLevel(top.snow_level_ft, floorFt));
        else if (top.snow_level_note) glance.push('snow to the valley floor');
        if (top.temp_f && isNum(top.temp_f.min)) glance.push(nm + ' low ' + Math.round(top.temp_f.min) + '\u00b0F');
        if (densityWord(top) && isNum(get(top, 'snow_in.p50')) && top.snow_in.p50 >= 0.5) glance.push('snow ' + densityWord(top));
      }
      if (next) {
        if (next.temp_f && isNum(next.temp_f.max)) ski.push(nm + ' high ' + Math.round(next.temp_f.max) + '\u00b0F');
        if (next.ridge_wind_mph && isNum(next.ridge_wind_mph.speed)) ski.push('ridge wind ' + fmtWind(next.ridge_wind_mph));
        if (isNum(next.summit_gust_est_mph)) ski.push('summit gusts maybe ' + Math.round(next.summit_gust_est_mph) + ' mph (estimate)');
      }
      var run = runBy[lead], runTag = run && run.change === 'down' ? 'Down since yesterday' : run && run.change === 'up' ? 'Up since yesterday' : null;
      var rows = pts.map(function (p) {
        var d = pointDay(p, lead);
        return rangeRow(shortName(p, loc), precipTag(d) || fmtFt(p.elev_ft), d && d.snow_in, axis,
          (lead === bestLead ? 'accent ' : '') + (extra ? 'faint ' : '') + (precipTag(d) ? 'wet' : ''), fmtSnow, 'in');
      });
      out.push(h('article', { class: 'day' + (extra ? ' extra' : '') + (lead === bestLead ? ' is-best' : '') },
        h('header', { class: 'day-head' },
          h('h3', { text: dayLabel(fc, lead) }),
          lead === bestLead ? h('span', { class: 'tag best', text: 'Best day' }) : null,
          extra ? h('span', { class: 'tag low', text: 'Low skill' }) : null,
          meta.ended === true ? h('span', { class: 'tag low', text: 'Already past' }) : null,
          runTag ? h('span', { class: 'tag low', title: 'Median water, mid and summit: ' + fmtLiq(run.prev_run_liquid_in) + ' in yesterday, ' + fmtLiq(run.liquid_in) + ' in now', text: runTag }) : null,
          windowOf(meta, loc) ? h('span', { class: 'day-window', text: 'Snow: ' + windowOf(meta, loc) }) : null),
        glance.length ? h('p', { class: 'glance' }, h('span', { class: 'glance-k', text: 'Overnight ' }), glance.join(' \u00b7 ')) : null,
        h('p', { class: 'glance' }, h('span', { class: 'glance-k', text: 'Ski day ' }), ski.length ? ski.join(' \u00b7 ') : 'wind and temperature are beyond the forecast range'),
        h('div', { class: 'rows' }, rows, axisRow(axis, 'in')),
        dayDetails(pts, lead, loc, lead === bestLead, floorFt, fc)));
    });
    if (hasExtra) {
      var btn = h('button', { type: 'button', class: 'jd-btn jd-btn-secondary more', 'aria-expanded': 'false', on: { click: function () {
        var on = document.body.classList.toggle('show-more');
        btn.setAttribute('aria-expanded', on ? 'true' : 'false');
        btn.textContent = on ? 'Hide the far-out days' : moreText;
      } } });
      var extraLeads = ls.filter(function (l) { return l > loc.defaultDays; });
      var moreText = 'More: days ' + extraLeads[0] + (extraLeads.length > 1 ? ' to ' + extraLeads[extraLeads.length - 1] : '') + ' (low skill)';
      btn.textContent = moreText;
      out.push(h('p', { class: 'more-wrap' }, btn));
      out.push(h('p', { class: 'fine', text: 'Past day ' + loc.defaultDays + ' the forecast is little better than the seasonal average. Read those days as \u201csomething may be coming\u201d, not as amounts.' }));
    }
    fill('snow-body', out);
  }
  function chanceCell(p) {
    if (!isNum(p)) return '\u2013';
    return h('span', { class: 'chance' }, fmtPct(p),
      s('svg', { class: 'chance-bar', width: 36, height: 5, 'aria-hidden': 'true' },
        s('rect', { class: 'sb-bg', x: 0, y: 2, width: 36, height: 1 }),
        s('rect', { class: 'rb-dot', x: 0, y: 0, width: Math.max(0, Math.min(1, p)) * 36, height: 5 })));
  }
  function dayDetails(pts, lead, loc, open, floorFt, fc) {
    var ds = pts.map(function (p) { return pointDay(p, lead) || {}; });
    function row(label, f) { return { cells: [label].concat(ds.map(function (d) { try { return f(d); } catch (e) { return '\u2013'; } })) }; }
    var th = [];
    ds.forEach(function (d) { Object.keys(d.p_snow_ge || {}).forEach(function (k) { if (th.indexOf(k) < 0) th.push(k); }); });
    th.sort(function (a, b) { return parseFloat(a) - parseFloat(b); });
    function wind(w) { return w && isNum(w.speed) ? (w.dir ? w.dir + ' ' : '') + Math.round(w.speed) + (isNum(w.gust) ? ' / ' + Math.round(w.gust) : '') : '\u2013'; }
    var rows = [
      row('Median', function (d) { return isNum(get(d, 'snow_in.p50')) ? fmtSnow(d.snow_in.p50) + ' in' : '\u2013'; }),
      row('10th to 90th', function (d) { return isNum(get(d, 'snow_in.p10')) && isNum(get(d, 'snow_in.p90')) ? fmtRange(d.snow_in.p10, d.snow_in.p90, fmtSnow).replace(' to ', '\u2013') + ' in' : '\u2013'; })
    ];
    th.forEach(function (k) { rows.push(row('Chance \u2265 ' + k + ' in', function (d) { return chanceCell(get(d, 'p_snow_ge.' + k)); })); });
    rows.push(
      row('Falls as snow', function (d) { return fmtPct(d.pct_snow); }),
      row('Snow level', function (d) { return levelCell(d, floorFt); }),
      row('How heavy', function (d) {
        if (!isNum(d.density_pct)) return '\u2013';
        return densityWord(d) ? h('span', { class: 'chance words' }, densityWord(d), h('span', { class: 'cell-sub', text: fmtNum(d.density_pct, 0) + '% water' })) : fmtNum(d.density_pct, 0) + '% water';
      }),
      row('Snow to water', function (d) {
        if (!isNum(get(d, 'slr.p50'))) return '\u2013';
        var rng = isNum(get(d, 'slr.lo')) && isNum(get(d, 'slr.hi')) ? fmtNum(d.slr.lo, 0) + '\u2013' + fmtNum(d.slr.hi, 0) + ' to 1' : null;
        return rng ? h('span', { class: 'chance' }, fmtNum(d.slr.p50, 0) + ' to 1', h('span', { class: 'cell-sub', text: rng })) : fmtNum(d.slr.p50, 0) + ' to 1';
      }),
      row('Water', function (d) { return isNum(get(d, 'liquid_in.p50')) ? fmtLiq(d.liquid_in.p50) + ' in' : '\u2013'; }));
    if (ds.some(function (d) { return isNum(d.prev_run_liquid_p50_in); }))
      rows.push(row('Water, yesterday\u2019s run', function (d) { return isNum(d.prev_run_liquid_p50_in) ? fmtLiq(d.prev_run_liquid_p50_in) + ' in' : '\u2013'; }));
    rows.push(
      row('Low / high \u00b0F', function (d) { return isNum(get(d, 'temp_f.min')) ? Math.round(d.temp_f.min) + ' / ' + Math.round(d.temp_f.max) : '\u2013'; }),
      row('Ridge wind mph', function (d) { return wind(d.ridge_wind_mph); }));
    var gustNote = null;
    if (ds.some(function (d) { return isNum(d.summit_gust_est_mph); })) {
      rows.push(row('Summit gust, estimate', function (d) { return isNum(d.summit_gust_est_mph) ? '~' + Math.round(d.summit_gust_est_mph) + ' mph' : '\u2013'; }));
      ds.forEach(function (d) { if (!gustNote && typeof d.summit_gust_est_note === 'string' && d.summit_gust_est_note) gustNote = 'Summit gust: ' + d.summit_gust_est_note.split(/\s+The best-day score/)[0].replace(/^Estimate/, 'estimate'); });
    }
    var mixed = ds.some(function (d) { return isNum(d.pct_snow) && d.pct_snow < 0.995; });
    var floorNote = null;
    ds.forEach(function (d) { if (!floorNote && !isNum(d.snow_level_ft) && typeof d.snow_level_note === 'string' && d.snow_level_note) floorNote = d.snow_level_note; });
    var dw = fc && fc.density_words, hasWord = ds.some(densityWord);
    var win = windowOf(dayMeta(fc || {}, lead), loc);
    var foot = [
      'Everything in this table is for the same 24 h as the snow' + (win ? ' (' + win + ')' : '') + ', mostly the night before you ski. Ridge wind is the free-air wind near summit height, the same over the whole mountain.',
      floorNote ? 'Snow level \u201cvalley floor\u201d: ' + floorNote + '.' : null,
      mixed ? 'The rain/snow split is untested. At long leads it can show some rain above the snow level.' : null,
      hasWord && dw && isNum(dw.light_at_or_below_pct) && isNum(dw.heavy_above_pct) ? 'Lighter than usual = ' + dw.light_at_or_below_pct + '% water or less; heavier = above ' + dw.heavy_above_pct + '%. \u201cUsual\u201d is this forecast\u2019s own range for ' + loc.short + ' on wet days, not a measurement.' : null,
      gustNote
    ].filter(Boolean);
    var t = table([''].concat(pts.map(function (p) { return shortName(p, loc); })), rows);
    return h('details', { class: 'numbers day-details', open: open }, h('summary', { text: 'Chances, snow quality, temperature, wind' }),
      scrollTable('Details by elevation', t), h('details', { class: 'numbers foot-more' }, h('summary', { text: 'Notes on this table' }),
        foot.map(function (x) { return h('p', { class: 'fine', text: x }); })));
  }

  /* ---------- 3. backcountry ---------- */
  function bandLabel(key) {
    var n = String(key).match(/\d+/g) || [];
    function ft(x) { return parseInt(x, 10).toLocaleString('en-US'); }
    if (/below/i.test(key) && n[0]) return { label: 'Below ' + ft(n[0]) + ' ft', sort: parseInt(n[0], 10) - 1 };
    if (/above/i.test(key) && n[0]) return { label: 'Above ' + ft(n[0]) + ' ft', sort: parseInt(n[0], 10) + 1 };
    if (n.length >= 2) return { label: ft(n[0]) + ' to ' + ft(n[1]) + ' ft', sort: parseInt(n[0], 10) };
    return { label: String(key).replace(/_/g, ' '), sort: 0 };
  }
  function renderBackcountry(fc, loc) {
    var bc = fc.backcountry, zones = bc && Array.isArray(bc.zones) ? bc.zones : [];
    var url = bc && safeUrl(bc.avalanche_center_url);
    var disc = h('p', { class: 'jd-callout disclaimer' },
      h('strong', { text: 'Not an avalanche forecast.' }), ' ',
      bc && typeof bc.disclaimer === 'string' ? bc.disclaimer.replace(/^\s*Not an avalanche forecast\.?\s*/i, '') + ' ' : '',
      url ? h('a', { href: url, rel: 'noopener', text: loc.avalanche + ' forecast' }) : null);
    var aspectLabel = bc && typeof bc.aspect_label === 'string' && bc.aspect_label ? bc.aspect_label : 'wind loading, not danger';
    aspectLabel = aspectLabel.charAt(0).toUpperCase() + aspectLabel.slice(1);
    if (!zones.length) { fill('bc-body', [disc, na('Backcountry panel not available yet.')]); return; }

    var state = { zone: 0, lead: null };
    var holder = h('div', { class: 'bc-zone' });
    var names = {};
    (Array.isArray(fc.points) ? fc.points : []).forEach(function (p) { names[p.pid] = p.name; });
    Object.keys(fc.stations || {}).forEach(function (k) { if (!names[k]) names[k] = fc.stations[k]; });
    var maxV = 0;
    zones.forEach(function (z) { (z.days || []).forEach(function (d) { Object.keys(d.new_snow_in_by_band || {}).forEach(function (k) { var q = d.new_snow_in_by_band[k]; if (q && isNum(q.p90)) maxV = Math.max(maxV, q.p90); }); }); });
    var axis = niceAxis(maxV, 6);

    function draw() {
      var z = zones[state.zone], days = Array.isArray(z.days) ? z.days : [];
      if (!days.length) { holder.textContent = ''; holder.appendChild(na()); return; }
      if (state.lead === null || !days.some(function (d) { return d.lead_day === state.lead; })) state.lead = days[0].lead_day;
      var d = days.filter(function (x) { return x.lead_day === state.lead; })[0];

      var strip = h('div', { class: 'bc-strip', role: 'group', 'aria-label': 'Choose a day' }, days.map(function (x) {
        var tr = TRANSPORT.indexOf(x.transport);
        return h('button', { type: 'button', class: 'bc-day' + (x.lead_day > loc.defaultDays ? ' extra' : ''),
          'aria-pressed': x.lead_day === state.lead ? 'true' : 'false',
          on: { click: function () { state.lead = x.lead_day; draw(); var b = holder.querySelector('.bc-day[aria-pressed="true"]'); if (b) b.focus(); } } },
          h('span', { class: 'bc-day-label', text: dayLabel(fc, x.lead_day) }),
          rose(x.loading_by_aspect, 52, null, false),
          h('span', { class: 'bc-day-tr', text: (x.transport || '') }),
          tr >= 0 ? pips(tr, 3, '') : null);
      }));

      var bands = Object.keys(d.new_snow_in_by_band || {}).map(function (k) { var b = bandLabel(k); b.q = d.new_snow_in_by_band[k]; return b; })
        .sort(function (a, b) { return b.sort - a.sort; });
      var tr = TRANSPORT.indexOf(d.transport);
      var wdeg = dirDeg(d.ridge_wind_mph);
      var notes = (Array.isArray(d.notes) ? d.notes : []).filter(function (n) { return typeof n === 'string' && n; });
      var floorRe = /^(snow|freezing) level at or below valley floors\.?$/i;
      function level(v, word) {       // null + "at or below valley floors" note = a real answer, not missing data
        if (isNum(v)) return fmtFt(v);
        return notes.some(function (n) { return floorRe.test(n) && n.toLowerCase().indexOf(word) === 0; }) ? 'valley floor or lower' : '\u2013';
      }
      var trr = Array.isArray(d.transport_range) && d.transport_range.length === 2 && d.transport_range[0] !== d.transport_range[1]
        ? ' (' + d.transport_range[0] + ' to ' + d.transport_range[1] + ' possible)' : '';
      var facts = h('dl', { class: 'facts' },
        h('div', null, h('dt', { text: 'Snow level' }), h('dd', { text: level(d.snow_level_ft, 'snow') })),
        h('div', null, h('dt', { text: 'Freezing level' }), h('dd', { text: level(d.freezing_level_ft, 'freezing') })),
        h('div', null, h('dt', { text: 'New snow' }), h('dd', { text: isNum(d.density_pct) ? (densityWord(d) ? densityWord(d) + ', ' : '') + fmtNum(d.density_pct, 0) + '% water' : '\u2013' })),
        h('div', null, h('dt', { text: 'Ridge wind' }), h('dd', { text: d.ridge_wind_mph && isNum(d.ridge_wind_mph.speed)
          ? (d.ridge_wind_mph.dir ? d.ridge_wind_mph.dir + ' ' : '') + Math.round(d.ridge_wind_mph.speed) + ' mph' + (isNum(d.ridge_wind_mph.gust) ? ', gusts maybe ' + Math.round(d.ridge_wind_mph.gust) + ' (estimate)' : '') : '\u2013' })),
        h('div', null, h('dt', { text: 'Snow transport' }), h('dd', null, tr >= 0 ? pips(tr, 3, '') : null, ' ' + dash(d.transport) + trr)));
      notes = notes.filter(function (n) { return !floorRe.test(n); }).map(bandWords);
      var anyLoad = ASPECTS.some(function (a) { return d.loading_by_aspect && d.loading_by_aspect[a] > 0; });
      var zurl = safeUrl(z.link);
      var stations = (z.points || []).map(function (p) { return names[p] || ('station ' + p); });
      var left = (Array.isArray(z.points_excluded) ? z.points_excluded : []).filter(function (x) { return x && x.pid; })
        .map(function (x) { return (names[x.pid] || 'station ' + x.pid) + (x.reason ? ' (' + x.reason + ')' : ''); });
      var confTag = d.confidence === 'low' ? 'Rough outlook only' : d.confidence === 'lower' ? 'Lower confidence' : (!d.confidence && d.lead_day > loc.defaultDays) ? 'Low skill' : null;

      holder.textContent = '';
      add(holder, [
        h('p', { class: 'fine', text: aspectLabel + '. Loading by aspect and snow transport, day by day. Pick a day.' }),
        strip,
        h('h3', { class: 'bc-title' }, dayLabel(fc, d.lead_day), confTag ? [' ', h('span', { class: 'tag low', text: confTag })] : null),
        h('div', { class: 'bc-grid' },
          h('div', { class: 'bc-snow' },
            h('p', { class: 'fine', text: 'New snow by elevation band, 24 h. Median, with the 10th to 90th percentile range.' }),
            bands.length ? h('div', { class: 'rows' }, bands.map(function (b) { return rangeRow(b.label, null, b.q, axis, 'wide', fmtSnow, 'in'); }), axisRow(axis, 'in')) : na(),
            facts),
          h('figure', { class: 'bc-rose', 'aria-label': aspectLabel },
            h('p', { class: 'rose-label', text: aspectLabel }),
            rose(d.loading_by_aspect, 210, wdeg, true),
            h('figcaption', null,
              h('span', { text: anyLoad ? 'Where wind would put new snow, by the direction a slope faces. A geometric rule, not a measurement.'
                : 'No wind loading expected this day: too little wind or too little loose snow.' }),
              h('span', { class: 'legend' },
                h('span', { class: 'sw l1' }), 'light ', h('span', { class: 'sw l2' }), 'moderate ', h('span', { class: 'sw l3' }), 'heavy',
                isNum(wdeg) ? [h('span', { class: 'sw wind' }), 'wind from ' + dash(d.ridge_wind_mph.dir)] : null)))),
        notes.length ? h('ul', { class: 'notes' }, notes.map(function (n) { return h('li', { text: n }); })) : null,
        stations.length ? h('p', { class: 'fine', text: 'Zone forecast built from: ' + stations.join(', ') + '.' +
          (left.length ? ' Left out while silent: ' + left.join(', ') + '. Zone numbers can step when a station drops out or returns.' : '') }) : null,
        bc && typeof bc.gust_note === 'string' && bc.gust_note && isNum(get(d, 'ridge_wind_mph.gust')) ? h('p', { class: 'fine', text: bc.gust_note }) : null,
        zurl ? h('p', { class: 'fine' }, h('a', { href: zurl, rel: 'noopener', text: 'Avalanche forecast for this zone' })) : null
      ]);
    }
    var picker = zones.length > 1 ? h('div', { class: 'seg', role: 'group', 'aria-label': 'Avalanche-center zone' }, zones.map(function (z, i) {
      return h('button', { type: 'button', class: i === 0 ? 'jd-btn' : 'jd-btn jd-btn-secondary', 'aria-pressed': i === 0 ? 'true' : 'false', text: dash(z.zone), on: { click: function (e) {
        state.zone = i;   // pressed = the kit's primary button, the rest its secondary
        Array.prototype.forEach.call(picker.children, function (b, j) { b.setAttribute('aria-pressed', j === i ? 'true' : 'false'); b.className = j === i ? 'jd-btn' : 'jd-btn jd-btn-secondary'; });
        draw();
      } } });
    })) : h('h3', { text: dash(zones[0].zone) });
    draw();
    var none = bc && Array.isArray(bc.zones_without_stations) ? bc.zones_without_stations.filter(function (x) { return typeof x === 'string' && x; }) : [];
    fill('bc-body', [disc, picker, holder,
      none.length ? h('p', { class: 'fine', text: 'No stations, so no numbers, for: ' + none.join(', ') + '.' }) : null]);
  }

  /* ---------- 4. analogs ---------- */
  function renderAnalogs(fc, loc) {
    var an = fc.analogs, dates = an && Array.isArray(an.dates) ? an.dates : [];
    if (!dates.length) { fill('an-body', na('Analog storms not available yet.')); return; }
    var names = {};
    (Array.isArray(fc.points) ? fc.points : []).forEach(function (p) { names[p.pid] = p.name; });
    Object.keys(fc.stations || {}).forEach(function (k) { if (!names[k]) names[k] = fc.stations[k]; });
    var maxV = 0, pids = [];
    dates.forEach(function (d) { Object.keys(d.outcome_in || {}).forEach(function (k) { if (pids.indexOf(k) < 0) pids.push(k); if (isNum(d.outcome_in[k])) maxV = Math.max(maxV, d.outcome_in[k]); }); });
    var axis = niceAxis(maxV, 1);
    var rows = dates.map(function (d) {
      var vals = pids.map(function (k) { return d.outcome_in ? d.outcome_in[k] : null; }).filter(isNum).sort(function (a, b) { return a - b; });
      var g = s('svg', { class: 'rb', height: 26, 'aria-hidden': 'true', focusable: 'false' });
      axis.ticks.forEach(function (t) { g.appendChild(s('line', { class: 'grid', x1: xp(t, axis.top), x2: xp(t, axis.top), y1: 0, y2: 26 })); });
      var med = null;
      if (vals.length) {
        med = vals.length % 2 ? vals[(vals.length - 1) / 2] : (vals[vals.length / 2 - 1] + vals[vals.length / 2]) / 2;
        g.appendChild(s('line', { class: 'rb-whisker', x1: xp(vals[0], axis.top), x2: xp(vals[vals.length - 1], axis.top), y1: 13, y2: 13 }));
        vals.forEach(function (v) { g.appendChild(s('circle', { class: 'an-dot', cx: xp(v, axis.top), cy: 13, r: 3.5 })); });
        g.appendChild(s('line', { class: 'an-med', x1: xp(med, axis.top), x2: xp(med, axis.top), y1: 4, y2: 22 }));
      }
      return h('div', { class: 'rr' },
        h('div', { class: 'rr-label' }, h('span', { text: fmtDay(d.date, { year: 'numeric', month: 'short', day: 'numeric' }) }),
          isNum(d.score) ? h('span', { class: 'rr-sub', text: 'match ' + fmtNum(d.score, 2) }) : null),
        h('div', { class: 'rr-plot' }, g),
        h('div', { class: 'rr-val' }, med === null ? h('span', { class: 'na', text: 'n/a' }) : [h('strong', { text: fmtLiq(med) }), ' in', h('span', { class: 'rr-range', text: fmtRange(vals[0], vals[vals.length - 1], fmtLiq) })]));
    });
    var tbl = table(['Date'].concat(pids.map(function (k) { return names[k] || 'Station ' + k; })), dates.map(function (d) {
      return { cells: [dash(d.date)].concat(pids.map(function (k) { return fmtLiq(d.outcome_in ? d.outcome_in[k] : null); })) };
    }), 'Inches of water in 24 h');
    fill('an-body', [
      isNum(an.lead_day) ? h('h3', { text: 'For ' + dayLabel(fc, an.lead_day) }) : null,
      an.summary ? h('p', { class: 'summary an-summary', text: String(an.summary).replace(/\s*Analogs are context only[^.]*\.\s*$/i, '') }) : null,
      h('p', { class: 'fine', text: 'Each dot is one nearby ' + loc.stationWord + ' station: inches of water (melted) in 24 h. The tick is the middle station. ' +
        (/score/i.test(an.order || '') ? 'Best pattern match first.' : 'In the order the search returned them.') +
        (typeof an.score_meaning === 'string' && an.score_meaning ? ' Match = ' + an.score_meaning + '.' : '') }),
      h('div', { class: 'rows wide-label' }, rows, axisRow(axis, 'in water')),
      numbers('Numbers as a table', scrollTable('Analog outcomes by station', tbl))
    ]);
  }

  /* ---------- 5. model spread ---------- */
  function renderModels(fc, loc) {
    var m = fc.models, list = m && Array.isArray(m.by_model) ? m.by_model.slice() : [];
    if (!list.length) { fill('mo-body', na('Model comparison not available yet.')); return; }
    var ls = leads(fc);
    var pt = (Array.isArray(fc.points) ? fc.points : []).filter(function (p) { return p.pid === m.point; })[0];
    if (pt) {
      var ours = ls.map(function (l) { var d = pointDay(pt, l); return d && d.liquid_in && isNum(d.liquid_in.p50) ? d.liquid_in.p50 : null; });
      if (ours.some(isNum)) list.unshift({ model: 'This forecast (median)', liquid_in_by_day: ours, ours: true });
    }
    var maxV = 0;
    list.forEach(function (x) { (x.liquid_in_by_day || []).forEach(function (v) { if (isNum(v)) maxV = Math.max(maxV, v); }); });
    var top = niceAxis(maxV, 0.5).top, H = 54, n = ls.length, slot = 100 / n;
    var figs = list.map(function (x) {
      var vals = x.liquid_in_by_day || [], cnt = 0;
      var g = s('svg', { class: 'mm' + (x.ours ? ' ours' : ''), height: H + 16, role: 'img',
        'aria-label': dash(x.model) + ': ' + ls.map(function (l, i) { return dayLabel(fc, l) + ' ' + (isNum(vals[i]) ? fmtLiq(vals[i]) + ' in' : 'no data'); }).join(', ') });
      g.appendChild(s('line', { class: 'grid', x1: 0, x2: '100%', y1: H + 0.5, y2: H + 0.5 }));
      g.appendChild(s('line', { class: 'grid dash', x1: 0, x2: '100%', y1: 0.5, y2: 0.5 }));
      ls.forEach(function (l, i) {
        var v = vals[i], x0 = i * slot + slot * 0.14, w = slot * 0.72, low = l > loc.defaultDays;
        if (isNum(v)) {
          cnt++;
          var bh = Math.max(v > 0 ? 1.5 : 0, v / top * (H - 2));
          g.appendChild(s('rect', { class: 'mm-bar' + (low ? ' low' : ''), x: x0 + '%', width: w + '%', y: H - bh, height: bh }));
        } else {
          g.appendChild(s('text', { class: 'mm-na', x: (i * slot + slot / 2) + '%', y: H - 4, 'text-anchor': 'middle', text: '\u00d7' }));
        }
        var lab = String(dayLabel(fc, l)).charAt(0);
        g.appendChild(s('text', { class: 'mm-day' + (low ? ' low' : ''), x: (i * slot + slot / 2) + '%', y: H + 13, 'text-anchor': 'middle', text: lab }));
      });
      return h('figure', { class: 'mm-fig' },
        h('figcaption', null, h('span', { class: 'mm-name', text: dash(x.model) }),
          cnt < n ? h('span', { class: 'mm-total', text: cnt ? (cnt === 1 ? '1 day only' : cnt + ' of ' + n + ' days') : 'no data' }) : null),
        g);
    });
    var tbl = table(['Model'].concat(ls.map(function (l) { return dayLabel(fc, l); })), list.map(function (x) {
      return { cells: [dash(x.model)].concat(ls.map(function (l, i) { return fmtLiq((x.liquid_in_by_day || [])[i]); })) };
    }), 'Inches of water per day');
    fill('mo-body', [
      h('p', { class: 'fine', text: 'Inches of water per day at ' + (pt ? pt.name : dash(m.point)) + '. Every strip shares one scale; the dashed line is ' + fmtLiq(top) + ' in. \u00d7 = model does not reach that day. Paler bars are past day ' + loc.defaultDays + '.' }),
      typeof m.note === 'string' && m.note ? h('p', { class: 'fine', text: m.note }) : null,
      h('div', { class: 'mm-grid' }, figs),
      numbers('Numbers as a table', scrollTable('Model totals by day', tbl))
    ]);
  }

  /* ---------- 6. now ---------- */
  function renderNow(obs, loc) {
    if (!obs) { fill('now-body', na('Observations not available yet.')); return; }
    var out = [];
    var st = obs.stake;
    if (st) {
      var img = safeUrl(st.snapshot_url), src = safeUrl(st.source_url);
      var fig = null, lsd = st.last_snow_day;
      if (img) {
        var holder = h('figure', { class: 'jd-figure stake-img' }), frame = h('div', { class: 'jd-figure-frame' });
        var im = h('img', { src: img, alt: 'Latest picture of the snow stake' + (st.snapshot_time_utc ? ', ' + fmtWhen(st.snapshot_time_utc, loc.timeZone) : ''), loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
        im.addEventListener('error', function () { frame.textContent = ''; frame.appendChild(na('Camera picture not available right now.')); });
        im.className = 'jd-full';
        frame.appendChild(im);
        holder.appendChild(frame);
        stakeFig = 1;
        holder.appendChild(h('figcaption', { class: 'jd-caption', text: 'Fig. 1. Snow stake camera' + (st.snapshot_time_utc ? ', ' + fmtWhen(st.snapshot_time_utc, loc.timeZone) : '') + '.' }));
        fig = holder;
      }
      out.push(h('div', { class: 'stake' },
        h('div', { class: 'stake-text' },
          h('h3', { text: (st.name || 'Snow stake') + (isNum(st.elev_ft) ? ', ' + fmtFt(st.elev_ft) : '') }),
          h('p', { class: 'big' }, h('strong', { text: fmtSnow(st.latest_read_in) }), isNum(st.clearings_24h) && st.clearings_24h > 0 ? ' in on the board since it was last cleared' : ' in on the stake'),
          h('dl', { class: 'facts' },
            h('div', null, h('dt', { text: 'Last 24 h' }), h('dd', { text: isNum(st.snow_24h_in) ? fmtSnow(st.snow_24h_in) + ' in' + (isNum(st.clearings_24h) && st.clearings_24h > 0 ? ' (before and after the clearing)' : '') : '\u2013' })),
            isNum(st.clearings_24h) ? h('div', null, h('dt', { text: 'Board cleared, last 24 h' }), h('dd', { text: st.clearings_24h === 0 ? 'not cleared' : st.clearings_24h === 1 ? 'once' : st.clearings_24h + ' times' })) : null,
            lsd && isNum(lsd.snow_in) ? h('div', null, h('dt', { text: 'Snow day ending ' + (snowDayClock(lsd.valid_date, loc.timeZone) || '12:00 UTC') + ' ' + fmtDay(lsd.valid_date, { weekday: 'short', month: 'short', day: 'numeric' }) }), h('dd', { text: fmtSnow(lsd.snow_in) + ' in' })) : null,
            h('div', null, h('dt', { text: 'Read at' }), h('dd', { text: fmtWhen(st.time_utc, loc.timeZone) || '\u2013' }))),
          st.note ? h('p', { class: 'fine', text: isNum(st.clearings_24h) ? String(st.note).replace(/\s*The board was (not )?cleared[^.]*in the last 24 h\./i, '') : st.note }) : null,
          src ? h('p', { class: 'fine' }, h('a', { href: src, rel: 'noopener', text: 'Camera source' })) : null),
        fig || na('Camera picture not available yet.')));
    } else if (loc.builtin) out.push(na('Snow stake reading not available yet.'));
    else out.push(nowItems(obs, loc));

    // "snotel" is Sun Valley's key; "stations" is the same list under a neutral name, with its own label
    var sn = Array.isArray(obs.snotel) ? obs.snotel : Array.isArray(obs.stations) ? obs.stations : [];
    var stWord = Array.isArray(obs.snotel) ? 'SNOTEL' : str(obs.stations_label) || loc.stationWord;
    if (sn.length) {
      var maxW = 0;
      sn.forEach(function (r) { if (isNum(r.water_72h_in)) maxW = Math.max(maxW, r.water_72h_in); });
      var newest = sn.map(function (r) { return r.time_utc; }).filter(Boolean).sort().pop();
      function chg(v) { return isNum(v) ? (v > 0 ? '+' : '') + Math.round(v) : '\u2013'; }
      function pair(a, b, f) { return f(a) + ' / ' + f(b); }
      var t = table([stWord + ' station', 'Water 24 / 72 h', 'Depth +/\u2212 24 / 72 h', 'Depth', 'Temp'], sn.slice().sort(function (a, b) { return (b.elev_ft || 0) - (a.elev_ft || 0); }).map(function (r) {
        var bar = s('svg', { class: 'obsbar', width: 64, height: 6, 'aria-hidden': 'true' });
        bar.appendChild(s('rect', { class: 'sb-bg', x: 0, y: 2.5, height: 1, width: 64 }));
        if (isNum(r.water_72h_in) && maxW > 0) bar.appendChild(s('rect', { class: 'rb-box', x: 0, y: 0, height: 6, width: 64 * Math.max(0, r.water_72h_in) / maxW }));
        if (isNum(r.water_24h_in) && maxW > 0) bar.appendChild(s('rect', { class: 'rb-dot', x: 0, y: 0, height: 6, width: 64 * Math.max(0, r.water_24h_in) / maxW }));
        return { cells: [
          [h('span', { class: 'st-name', text: dash(r.name || r.pid) }), isNum(r.elev_ft) ? h('span', { class: 'st-elev', text: fmtFt(r.elev_ft) }) : null],
          h('span', { class: 'chance' }, pair(r.water_24h_in, r.water_72h_in, function (v) { return fmtNum(v, 1); }), bar),
          pair(r.depth_change_24h_in, r.depth_change_72h_in, chg),
          fmtNum(r.depth_in, 0), isNum(r.temp_f) ? Math.round(r.temp_f) + '\u00b0' : '\u2013'] };
      }), 'Inches of water and of snow depth; temperature in \u00b0F. Bar: water in the last 24 h (dark) within the last 72 h (pale).' + (newest ? ' Latest reading ' + fmtWhen(newest, loc.timeZone) + '.' : ''));
      out.push(scrollTable(stWord + ' observations', t));
      var stc = (Array.isArray(obs.stations_credits) ? obs.stations_credits : []).filter(function (c) { return c && str(c.text); });
      if (stc.length) out.push(h('p', { class: 'fine' }, 'Stations: ', stc.map(function (c, i) { var u = safeUrl(c.url); return [i ? ' \u00b7 ' : '', u ? h('a', { href: u, rel: 'noopener', text: c.text }) : c.text]; }), '.'));
      var silent = (Array.isArray(obs.silent) ? obs.silent : []).filter(function (x) { return x && (x.name || x.pid); });
      if (silent.length) out.push(h('p', { class: 'fine', text: 'Not reporting: ' + silent.map(function (x) { return (x.name || x.pid) + (x.note ? ' (' + x.note + ')' : ''); }).join(', ') + '.' }));
    } else out.push(na(stWord + ' observations not available yet.'));
    fill('now-body', out);
  }
  /* A mountain with no stake camera: its own instruments from obs.json (sesame, summit, patrol, cues; each may be null),
     every one with its reading time and its credit. The research site is left out when older than 24 h. */
  function nowItems(obs, loc) {
    function obj(v) { return v && typeof v === 'object' ? v : null; }
    function head(x, dflt) { return (str(x.name) || dflt) + (isNum(x.elev_ft) ? ', ' + fmtFt(x.elev_ft) : ''); }
    function item(x, dflt, rows, when) {
      var u = safeUrl(x.link), rs = rows.filter(function (r) { return r[1] !== null; });
      if (!rs.length) return null;
      return h('div', { class: 'stake-text now-item' }, h('h3', { text: head(x, dflt) }),
        h('dl', { class: 'facts' }, rs.map(function (r) { return h('div', null, h('dt', { text: r[0] }), h('dd', { text: r[1] })); }),
          when ? h('div', null, h('dt', { text: 'Read at' }), h('dd', { text: when + (ago(x.time_utc) ? ' (' + ago(x.time_utc) + ')' : '') })) : null),
        str(x.note) ? h('p', { class: 'fine', text: x.note }) : null,
        str(x.credit) ? h('p', { class: 'fine' }, 'Source: ', u ? h('a', { href: u, rel: 'noopener', text: x.credit }) : x.credit, '.') : null);
    }
    function inch(v) { return isNum(v) ? fmtSnow(v) + ' in' : null; }
    var ses = obj(obs.sesame), sm = obj(obs.summit), pat = obj(obs.patrol), cu = obj(obs.cues), out = [];
    var cuT = cu && parseDate(cu.time_utc);
    if (cu && (!cuT || (nowMs() - cuT.getTime()) / 36e5 > 24)) cu = null;
    if (ses) out.push(item(ses, 'Snow study plot', [
      ['New snow on the board', inch(ses.new_snow_in)],
      ['Board last cleared', fmtWhen(ses.new_snow_since_utc, loc.timeZone) || (isNum(ses.new_snow_in) ? 'time not known' : null)],
      ['Snow depth', isNum(ses.depth_in) ? Math.round(ses.depth_in) + ' in' : null],
      ['Temperature', isNum(ses.temp_f) ? Math.round(ses.temp_f) + '\u00b0F' : null]], fmtWhen(ses.time_utc, loc.timeZone)));
    if (sm) out.push(item(sm, 'Summit', [
      ['Wind', sm.wind_mph && isNum(sm.wind_mph.speed) ? fmtWind(sm.wind_mph) : null],
      ['Temperature', isNum(sm.temp_f) ? Math.round(sm.temp_f) + '\u00b0F' : null]], fmtWhen(sm.time_utc, loc.timeZone)));
    if (pat) out.push(item(pat, 'Ski patrol storm log', [
      ['Entry for', pat.date ? fmtDay(pat.date, { weekday: 'short', month: 'short', day: 'numeric' }) : null],
      ['New snow, 24 h', inch(pat.snow_24h_in)],
      ['Density', isNum(pat.density_pct) ? fmtNum(pat.density_pct, 0) + '% water' : null]], null));
    if (cu) out.push(item(cu, 'Research site', [
      ['Snow depth', isNum(cu.depth_in) ? Math.round(cu.depth_in) + ' in' : null],
      ['Depth change, 24 h', isNum(cu.depth_change_24h_in) ? (cu.depth_change_24h_in > 0 ? '+' : '') + Math.round(cu.depth_change_24h_in) + ' in' : null]], fmtWhen(cu.time_utc, loc.timeZone)));
    out = out.filter(Boolean);
    var links = obj(obs.links) || {}, outs = [];
    ['webcams', 'snow_report'].forEach(function (k) { var l = obj(links[k]), u = l && safeUrl(l.url); if (u) outs.push(h('a', { href: u, rel: 'noopener', text: str(l.text) || (k === 'webcams' ? 'Resort webcams' : 'Resort snow report') })); });
    return h('div', { class: 'now-items' }, out.length ? out : na('No live measurements from the mountain right now.'),
      outs.length ? h('p', { class: 'fine now-out' }, outs.map(function (a, i) { return [i ? ' \u00b7 ' : '', a]; })) : null);
  }

  /* ---------- 7. scoreboard ---------- */
  function mark(pass) {
    var g = s('svg', { class: 'mark ' + (pass === true ? 'pass' : pass === false ? 'fail' : 'open'), width: 16, height: 16, viewBox: '0 0 16 16', 'aria-hidden': 'true' });
    if (pass === true) g.appendChild(s('path', { d: 'M3 8.5 L6.5 12 L13 4.5' }));
    else if (pass === false) g.appendChild(s('path', { d: 'M4 4 L12 12 M12 4 L4 12' }));
    else g.appendChild(s('circle', { cx: 8, cy: 8, r: 4.5 }));
    return g;
  }
  function bestIndex(rows, col) {
    var best = -1, bv = null;
    rows.forEach(function (r, i) {
      var v = r[col.key];
      if (!isNum(v)) return;
      var sc = col.better === 'higher' ? -v : col.better === 'target' && isNum(col.target) ? Math.abs(v - col.target) : v;
      if (bv === null || sc < bv - 1e-12) { bv = sc; best = i; }
    });
    return best;
  }
  var figN = 0, stakeFig = 0;   // the stake photo in section 7 is Fig. 1 when it is shown; the charts count on from it
  function figCap(title, rest) {
    figN++;
    return h('figcaption', { class: 'jd-caption' }, h('strong', { text: 'Fig. ' + figN + '. ' + title }), rest ? ' ' + rest : null);
  }
  // Line chart. The scale is fitted to the data (it does not start at zero) so close lines can be told apart;
  // the caption says so and the numbers are in the table under it. series = [{name, cls, pts: [[x, y], ...]}]
  function lineChart(series, o) {
    series = series.filter(function (x) { return x.pts.length; });
    var W = 340, L = 52, R = 330, T = 10, B = 186, maxY = 0, minY = Infinity, xs = [];
    series.forEach(function (x) { x.pts.forEach(function (q) { maxY = Math.max(maxY, q[1]); minY = Math.min(minY, q[1]); if (xs.indexOf(q[0]) < 0) xs.push(q[0]); }); });
    xs.sort(function (a, b) { return a - b; });
    var span = Math.max(maxY - minY, 1e-6);
    var step = span <= 0.012 ? 0.002 : span <= 0.03 ? 0.005 : span <= 0.06 ? 0.01 : span <= 0.12 ? 0.02 : span <= 0.3 ? 0.05 : span <= 0.6 ? 0.1 : Math.pow(10, Math.ceil(Math.log(span) / Math.LN10) - 1) * 2;
    var bot = Math.max(0, Math.floor(minY / step + 1e-9) * step), top = Math.ceil(maxY / step - 1e-9) * step;
    if (top <= bot) top = bot + step;
    var dg = step < 0.01 ? 3 : step < 0.1 ? 2 : 1;
    function X(v) { return xs.length > 1 ? L + 10 + (R - L - 20) * (v - xs[0]) / (xs[xs.length - 1] - xs[0]) : (L + R) / 2; }
    function Y(v) { return B - (B - T) * (v - bot) / (top - bot); }
    var svg = s('svg', { class: 'lc', viewBox: '0 0 ' + W + ' 222', role: 'img', 'aria-label': o.label + ' ' + series.map(function (x) {
      return x.name + ': ' + x.pts[0][1].toFixed(3) + ' at ' + o.xWord + ' ' + x.pts[0][0] + ', ' + x.pts[x.pts.length - 1][1].toFixed(3) + ' at ' + o.xWord + ' ' + x.pts[x.pts.length - 1][0];
    }).join('. ') + '.' });
    for (var t = bot; t <= top + 1e-9; t += step) {
      svg.appendChild(s('line', { class: 'grid', x1: L, x2: R, y1: Y(t), y2: Y(t) }));
      svg.appendChild(s('text', { x: L - 5, y: Y(t) + 3.5, 'text-anchor': 'end', text: t.toFixed(dg) }));
    }
    xs.forEach(function (v) { svg.appendChild(s('text', { x: X(v), y: B + 14, 'text-anchor': 'middle', text: String(v) })); });
    svg.appendChild(s('text', { x: (L + R) / 2, y: 217, 'text-anchor': 'middle', text: o.xLabel }));
    svg.appendChild(s('text', { x: 9, y: (T + B) / 2, 'text-anchor': 'middle', transform: 'rotate(-90 9 ' + (T + B) / 2 + ')', text: o.yLabel }));
    function marker(x, cx, cy) {
      return /ours/.test(x.cls) ? s('circle', { class: 'lc-pt ' + x.cls, cx: cx, cy: cy, r: 3 })
        : s('rect', { class: 'lc-pt ' + x.cls, x: cx - 2.6, y: cy - 2.6, width: 5.2, height: 5.2 });
    }
    series.slice().reverse().forEach(function (x) {      // first series drawn last, on top
      svg.appendChild(s('polyline', { class: 'lc-line ' + x.cls, points: x.pts.map(function (q) { return X(q[0]).toFixed(1) + ',' + Y(q[1]).toFixed(1); }).join(' ') }));
      x.pts.forEach(function (q) { svg.appendChild(marker(x, X(q[0]), Y(q[1]))); });
    });
    var legend = h('p', { class: 'legend' }, series.map(function (x) {
      return [s('svg', { class: 'sw-line', viewBox: '0 0 26 10', 'aria-hidden': 'true' }, s('line', { class: 'lc-line ' + x.cls, x1: 0, x2: 26, y1: 5, y2: 5 }), marker(x, 13, 5)), x.name + ' '];
    }));
    var tbl = table([o.xHead].concat(series.map(function (x) { return x.name; })), xs.map(function (v) {
      return { cells: [String(v)].concat(series.map(function (x) {
        var q = x.pts.filter(function (z) { return z[0] === v; })[0];
        return q ? q[1].toFixed(4) : '\u2013';
      })) };
    }), o.tableCaption);
    return h('figure', { class: 'chart' }, svg, legend, figCap(o.title, o.rest), numbers('Numbers as a table', scrollTable(o.title, tbl)));
  }
  function reliabilityChart(rel) {
    var W = 276, P0 = 50, P1 = 258, T = 10, B = 218;
    function X(p) { return P0 + (P1 - P0) * p; }
    function Y(p) { return B - (B - T) * p; }
    var series = rel.series.filter(function (x) { return Array.isArray(x.points) && x.points.length; });
    var svg = s('svg', { class: 'reliab', viewBox: '0 0 ' + W + ' 250', role: 'img',
      'aria-label': 'Reliability diagram for ' + dash(rel.event) + '. ' + series.map(function (x) {
        var worst = 0; x.points.forEach(function (p) { if (isNum(p.p) && isNum(p.obs)) worst = Math.max(worst, Math.abs(p.obs - p.p)); });
        return x.name + ': furthest from the perfect line by ' + Math.round(worst * 100) + ' points';
      }).join('. ') + '.' });
    svg.appendChild(s('title', { text: 'Reliability diagram' }));
    [0, 0.5, 1].forEach(function (t) {
      svg.appendChild(s('line', { class: 'grid', x1: X(t), x2: X(t), y1: T, y2: B }));
      svg.appendChild(s('line', { class: 'grid', x1: P0, x2: P1, y1: Y(t), y2: Y(t) }));
      svg.appendChild(s('text', { x: X(t), y: B + 13, 'text-anchor': 'middle', text: t * 100 + '%' }));
      svg.appendChild(s('text', { x: P0 - 5, y: Y(t) + 3.5, 'text-anchor': 'end', text: t * 100 + '%' }));
    });
    svg.appendChild(s('line', { class: 'diag', x1: X(0), y1: Y(0), x2: X(1), y2: Y(1) }));
    svg.appendChild(s('text', { x: (P0 + P1) / 2, y: 244, 'text-anchor': 'middle', text: 'Forecast chance' }));
    svg.appendChild(s('text', { x: 9, y: (T + B) / 2, 'text-anchor': 'middle', transform: 'rotate(-90 9 ' + (T + B) / 2 + ')', text: 'How often it happened' }));
    series.forEach(function (x, si) {
      var pts = x.points.filter(function (p) { return isNum(p.p) && isNum(p.obs); }).sort(function (a, b) { return a.p - b.p; });
      var cls = x.is_ours ? 'ours' : 'other o' + (si % 3);
      svg.appendChild(s('polyline', { class: 'rel-line ' + cls, points: pts.map(function (p) { return X(p.p).toFixed(1) + ',' + Y(p.obs).toFixed(1); }).join(' ') }));
      pts.forEach(function (p) {
        svg.appendChild(x.is_ours ? s('circle', { class: 'rel-pt ' + cls, cx: X(p.p), cy: Y(p.obs), r: 3.2 })
          : s('rect', { class: 'rel-pt ' + cls, x: X(p.p) - 2.6, y: Y(p.obs) - 2.6, width: 5.2, height: 5.2 }));
      });
    });
    var legend = h('p', { class: 'legend' }, series.map(function (x) {
      return [h('span', { class: 'sw ' + (x.is_ours ? 'ours' : 'other') }), x.name + ' '];
    }), h('span', { class: 'sw diag' }), 'perfect');
    var tbl = table(['Forecast chance'].concat(series.map(function (x) { return x.name; })), (series[0] ? series[0].points : []).map(function (p, i) {
      return { cells: [fmtPct(p.p)].concat(series.map(function (x) { return fmtPct(get(x.points[i] || {}, 'obs')); })) };
    }), 'How often it happened');
    var ev = typeof rel.event === 'string' ? rel.event.replace(/^at least /, '').replace(/ of water.*$/, '') : '';
    return h('figure', { class: 'chart' }, svg, legend,
      figCap('Do the chances mean what they say' + (ev ? ', for ' + ev + ' or more?' : '?'), 'Event: ' + dash(rel.event) + '. On the diagonal is perfect; below it, the forecast cried wolf.'),
      numbers('Numbers as a table', scrollTable('Reliability numbers', tbl)));
  }
  function coverageChart(cov) {
    var nominal = isNum(cov.nominal) ? cov.nominal : 0.8;
    var items = (Array.isArray(cov.items) ? cov.items : []).slice();
    (Array.isArray(cov.by_lead) ? cov.by_lead : []).forEach(function (b) { items.push({ name: 'Ours, day ' + b.lead_day, value: b.value, sub: true, is_ours: true }); });
    var rows = items.map(function (it) {
      var g = s('svg', { class: 'rb', height: 20, 'aria-hidden': 'true' });
      g.appendChild(s('rect', { class: 'sb-bg', x: 0, y: 9.5, width: '100%', height: 1 }));
      if (isNum(it.value)) g.appendChild(s('rect', { class: it.is_ours ? 'cov-bar ours' : 'cov-bar', x: 0, y: it.sub ? 7 : 5, height: it.sub ? 6 : 10, width: Math.max(0, Math.min(1, it.value)) * 100 + '%' }));
      g.appendChild(s('line', { class: 'target', x1: nominal * 100 + '%', x2: nominal * 100 + '%', y1: 0, y2: 20 }));
      return h('div', { class: 'rr cov' + (it.sub ? ' sub' : '') }, h('div', { class: 'rr-label', text: dash(it.name) }), h('div', { class: 'rr-plot' }, g),
        h('div', { class: 'rr-val' }, h('strong', { text: fmtPct(it.value) })));
    });
    return h('figure', { class: 'chart' },
      h('div', { class: 'rows wide-label' }, rows),
      figCap('Does the range hold what it promises?', 'The low-to-high range should contain the real amount ' + fmtPct(nominal) + ' of the time (the vertical line). Less means overconfident; more means too wide.'));
  }
  function pitBars(bins, cls, who) {
    bins = bins.filter(isNum);
    var n = bins.length, sum = bins.reduce(function (x, y) { return x + y; }, 0) || 1;
    var mx = Math.max.apply(null, bins) / sum, H = 60, flat = 1 / n;
    var top = Math.max(mx, flat * 1.5);
    var g = s('svg', { class: 'mm pit ' + cls, height: H + 4, role: 'img', 'aria-label': who + ': rank histogram, ' + n + ' bins: ' + bins.map(function (v) { return Math.round(v / sum * 100) + '%'; }).join(', ') + '. Flat would be ' + Math.round(flat * 100) + '% each.' });
    bins.forEach(function (v, i) {
      var bh = v / sum / top * H;
      g.appendChild(s('rect', { class: 'mm-bar', x: (i * 100 / n + 0.6) + '%', width: (100 / n - 1.2) + '%', y: H - bh, height: bh }));
    });
    g.appendChild(s('line', { class: 'target', x1: 0, x2: '100%', y1: H - flat / top * H, y2: H - flat / top * H }));
    return [h('p', { class: 'pit-name', text: who }), g, h('p', { class: 'axis-ends' }, h('span', { text: 'below the range' }), h('span', { text: 'above the range' }))];
  }
  function pitChart(pit, rawBins) {
    return h('figure', { class: 'chart small' },
      pitBars(pit.bins, 'ours', 'This forecast'),
      Array.isArray(rawBins) && rawBins.filter(isNum).length ? pitBars(rawBins, 'other', 'Raw GEFS, for comparison') : null,
      figCap('Where the real amount landed inside the forecast range.', 'Flat (the line) is ideal. A U shape means ranges too narrow; a hump means too wide.'));
  }
  // Plain words for the score columns; the technical term stays as a tooltip and in the note under the table.
  function plainCol(c) {
    var k = String(c.key || '') + ' ' + String(c.label || '');
    if (/crps/i.test(k)) return { label: 'Average miss, whole range', term: 'CRPS, continuous ranked probability score', best: 'smallest average miss over the whole range',
      note: 'Whole range: how far the real amount fell from the forecast\u2019s full spread of outcomes (technical name: CRPS).' };
    if (/mae/i.test(k)) return { label: 'Average miss, middle number', term: 'MAE, mean absolute error of the median', best: 'smallest average miss of the middle number',
      note: 'Middle number: how far it fell from the forecast\u2019s median (MAE).' };
    return { label: c.label || c.key, term: null, best: 'best \u201c' + (c.label || c.key) + '\u201d', note: null };
  }
  function byModel(list, name) { return (Array.isArray(list) ? list : []).filter(function (r) { return r && r.model === name; })[0] || null; }
  function verdictWord(v) { return v === 'first better' ? 'this forecast' : v === 'second better' ? 'theirs' : v === 'no clear difference' ? 'level' : null; }
  // NBM and HRRR do not exist on the rows of the main table, so each gets its own line, scored on the rows where it does exist.
  function headToHead(sb, loc) {
    var rows = [], IN = 25.4;
    function n(v) { return isNum(v) ? v.toLocaleString('en-US') + ' forecasts' : null; }
    function leadWords(l) { return Array.isArray(l) && l.length ? (l.length === 1 ? 'lead day ' + l[0] + ' only' : 'lead days ' + l[0] + ' to ' + l[l.length - 1]) : null; }
    var fair = get(sb, 'nbm_text.runs.fair');
    if (fair) {
      // the built-in station name is Sun Valley's: another mountain names its own (nbm_text.station_name) or gets neutral words
      var nbmSt = str(get(sb, 'nbm_text.station_name')) || (loc.builtin ? BUILTIN.nbmStation : null);
      var nb = byModel(fair.table, 'nbm_fair_pctl'), where = [nbmSt ? nbmSt + ' only' : 'one station only', n(fair.n)].filter(Boolean).join('; ');
      [['ours', 'NBM ranges at one station', 'ours_crps_minus_nbm_pctl_crps'],
       ['ours_geo_loso', 'Same, that gauge withheld from our training (the ' + loc.short + ' case)', 'ours_geo_loso_crps_minus_nbm_pctl_crps']].forEach(function (x) {
        var o = byModel(fair.table, x[0]);
        if (o && nb && isNum(o.crps_in) && isNum(nb.crps_in)) rows.push({ name: x[1], where: 'Whole range; ' + where, ours: o.crps_in, theirs: nb.crps_in, v: [get(fair, 'diffs.' + x[2] + '.verdict')] });
      });
    }
    [['nbm', 'Gridded NBM, one number'], ['hrrr', 'HRRR, one number']].forEach(function (x) {
      var m = get(sb, 'open_meteo.models.' + x[0]);
      if (!m || !isNum(m.mae_ours_median) || !isNum(m.abs_err_model)) return;
      var since = typeof m.first === 'string' ? 'since ' + fmtDay(m.first, { month: 'short', year: 'numeric' }) : null;
      rows.push({ name: x[1], where: ['Middle number', n(m.n), leadWords(m.leads), since].filter(Boolean).join('; '),
        ours: m.mae_ours_median / IN, theirs: m.abs_err_model / IN,
        v: [get(m, 'ours_median_abs_err_minus_model_abs_err.verdict'), get(m, 'ours_mean_sq_error_minus_model_sq_error.verdict')] });
    });
    if (!rows.length) return null;
    var t = table(['Compared with', 'This forecast', 'Theirs', 'Smaller miss'], rows.map(function (r) {
      var w = verdictWord(r.v[0]), w2 = r.v.length > 1 ? verdictWord(r.v[1]) : null;
      // Two measures that disagree get equal weight: both are named in the same type, and neither number is marked best.
      var split = !!(w && w2 && w2 !== w);
      function cell(v, win) { return win && !split ? h('strong', { class: 'best-cell', text: fmtNum(v, 4) }) : fmtNum(v, 4); }
      return { cells: [[h('span', { class: 'st-name', text: r.name }), h('span', { class: 'st-elev', text: r.where })], cell(r.ours, w === 'this forecast'), cell(r.theirs, w === 'theirs'),
        h('span', { class: 'chance words' }, split ? [h('span', { text: w + ' on plain miss;' }), h('span', { text: w2 + ' on squared error' })] : (w || '\u2013'))] };
    }), 'Average miss in inches of water in 24 h; lower is better. Each line is scored only on the days and stations where that forecast exists, so read across a line, not down the column or against the table above. \u201cLevel\u201d = no clear difference at the 90% interval. Squared error is a second measure for a single number, where big misses count more.');
    t.setAttribute('class', 'h2h');
    var about = [get(sb, 'nbm_text.station'), get(sb, 'nbm_text.timing'), get(sb, 'open_meteo.note')].filter(function (x) { return typeof x === 'string' && x; });
    return [h('h3', { text: 'Against NBM and HRRR' }),
      scrollTable('Against NBM and HRRR', t),
      about.length ? h('details', { class: 'numbers' }, h('summary', { text: 'How these comparisons were made' }), about.map(function (x) { return h('p', { class: 'fine', text: x }); })) : null];
  }
  function leadCharts(sb, loc) {
    var out = [], imgs = Array.isArray(sb.images) ? sb.images : [];
    function capOf(re) { var m = imgs.filter(function (im) { return im && re.test(String(im.src)); })[0]; return m && typeof m.caption === 'string' ? m.caption : null; }
    var bl = Array.isArray(sb.by_lead) ? sb.by_lead : [];
    function ser(model, name, cls) {
      return { name: name, cls: cls, pts: bl.filter(function (r) { return r && r.model === model && isNum(r.lead_day) && isNum(r.crps_in); })
        .map(function (r) { return [r.lead_day, r.crps_in]; }).sort(function (a, b) { return a[0] - b[0]; }) };
    }
    var s1 = [ser('ours', 'This forecast', 'ours'), ser('ours_geo_loso', 'This forecast, station withheld', 'ours2'), ser('raw', 'Raw GEFS', ''), ser('clim', 'Climatology', 'k3')];
    if (s1[0].pts.length > 1) {
      var nst = get(sb, 'period_detail.stations.length');
      out.push(lineChart(s1, { title: 'How big is the miss, by days ahead?', xLabel: 'Days ahead', xWord: 'day', xHead: 'Days ahead', yLabel: 'Average miss (in of water)',
        label: 'Average miss of the whole range by days ahead.',
        rest: 'Average miss of the whole range (CRPS), inches of water in 24 h' + (isNum(nst) ? ', at ' + nst + ' ' + loc.stationWord + ' stations' : '') + '. Lower is better. The scale does not start at zero.',
        tableCaption: 'Average miss of the whole range (CRPS), inches of water' }));
    }
    var nbl = get(sb, 'nbm_text.runs.fair.by_lead');
    if (Array.isArray(nbl) && nbl.length > 1) {
      var mk = function (key, name, cls) {
        return { name: name, cls: cls, pts: nbl.filter(function (r) { return r && isNum(r.lead_day) && isNum(r[key]); }).map(function (r) { return [r.lead_day, r[key] / 25.4]; }).sort(function (a, b) { return a[0] - b[0]; }) };
      };
      var s2 = [mk('crps_ours', 'This forecast', 'ours'), mk('crps_nbm_pctl', 'NBM ranges (07Z)', 'k1'), mk('abs_err_nbm_q24', 'NBM single number (07Z)', 'k2'), mk('crps_raw', 'Raw GEFS', '')];
      var nf = get(sb, 'nbm_text.runs.fair.n');
      if (s2[0].pts.length > 1) out.push(lineChart(s2, { title: 'Against NBM, by days ahead', xLabel: 'Days ahead', xWord: 'day', xHead: 'Days ahead', yLabel: 'Average miss (in of water)',
        label: 'Average miss by days ahead at the one station where NBM publishes ranges.',
        rest: (capOf(/nbm/i) || (str(get(sb, 'nbm_text.station_name')) || (loc.builtin ? BUILTIN.nbmStation : null) ? 'At ' + (str(get(sb, 'nbm_text.station_name')) || BUILTIN.nbmStation) + ', the one station where NBM publishes ranges.' : 'At the one station used for the NBM range comparison.')) + (isNum(nf) ? ' ' + nf.toLocaleString('en-US') + ' forecasts.' : '') + ' Same measure as the figure before; for a single number it is the plain miss. The scale does not start at zero.',
        tableCaption: 'Average miss (CRPS; plain miss for the single number), inches of water' }));
    }
    return out;
  }
  /* First-chair nights (4 pm to 9 am): the forecast against the snow stake (snow) and the gauges (water). */
  /* How the shipped first-chair numbers did in the hindcast: the sentences forecast.json carries (windows.reliability). */
  var REL = null;
  function relBlock() {
    var r = REL;
    if (!r || r.ok !== true) return [];
    var li = [];
    [['night', 'First-chair night'], ['day', 'Lift hours']].forEach(function (w) {
      var x = r[w[0]];
      if (!x) return;
      [x.range_words, x.odds_words].forEach(function (t) { if (typeof t === 'string' && t) li.push(h('li', null, h('strong', { text: w[1] + ': ' }), t)); });
    });
    if (!li.length) return [];
    return [h('h3', { text: 'First-chair numbers on past winters' }),
      typeof r.basis === 'string' ? h('p', { class: 'fine', text: r.basis.charAt(0).toUpperCase() + r.basis.slice(1) + '.' + (typeof r.range_definition === 'string' ? ' Range = ' + r.range_definition + '.' : '') }) : null,
      h('ul', { class: 'notes live-sum' }, li),
      typeof r.caution === 'string' ? h('p', { class: 'fine', text: r.caution }) : null].filter(Boolean);
  }
  function nightCheck(live) {
    var n = live && live.night;
    if (!n || typeof n !== 'object') return [];
    var out = [h('h3', { id: 'night-check', text: 'First-chair nights: ' + (typeof n.example_label === 'string' ? 'for example ' + n.example_label : 'the afternoon before to first chair') })];
    function inside(o, q) { return isNum(o) && q && isNum(q.p10) && isNum(q.p90) ? (o >= q.p10 - 1e-9 && o <= q.p90 + 1e-9) : null; }
    function isIssued(r) { return !r.kind || r.kind === 'issued'; }
    var stake = (Array.isArray(n.stake_rows) ? n.stake_rows : []).filter(function (r) { return r && isNum(r.obs_snow_in) && r.ours_snow_in && isNum(r.ours_snow_in.p50); });
    var gauge = (Array.isArray(n.rows) ? n.rows : []).filter(function (r) { return r && isNum(r.obs_in) && r.ours && isNum(r.ours.p50); });
    var sentences = [];
    function count(rows, obsKey, qKey, what, wetMin) {
      if (!rows.length) return;
      var hit = rows.filter(function (r) { return inside(r[obsKey], r[qKey]) === true; }).length;
      var wet = rows.filter(function (r) { return r[obsKey] >= wetMin || r[qKey].p50 >= wetMin; });
      var wetHit = wet.filter(function (r) { return inside(r[obsKey], r[qKey]) === true; }).length;
      var iss = rows.filter(isIssued).length;
      sentences.push(what + ': inside our 10th to 90th range on ' + hit.toLocaleString('en-US') + ' of ' + rows.length.toLocaleString('en-US') + ' forecasts (' + fmtPct(hit / rows.length) + ')' +
        (wet.length ? '; on the ' + wet.length.toLocaleString('en-US') + ' with at least ' + wetMin + ' in forecast or measured, ' + wetHit.toLocaleString('en-US') + ' (' + fmtPct(wetHit / wet.length) + ')' : '') + '. ' +
        (iss === rows.length ? 'All issued forecasts.' : iss + ' issued; the rest are hindcast forecasts by a model that never saw this winter.'));
    }
    // what the snow rows were measured with: the stake board unless the file names another instrument (night.truth {board, short, table})
    var tr = n.truth && typeof n.truth === 'object' ? n.truth : {};
    var trBoard = str(tr.board) || 'the stake board', trShort = str(tr.short) || 'Stake', trTable = str(tr.table) || 'First-chair nights on the stake';
    count(stake, 'obs_snow_in', 'ours_snow_in', 'Snow on ' + trBoard, 1);
    count(gauge, 'obs_in', 'ours', 'Water at the gauges', 0.1);
    if (stake.length || gauge.length) sentences.push('A dry night inside a 0-to-x range counts as a hit. Each night appears once per lead day, so the forecasts are not independent. Averages over a few weeks: a guide, not a verdict.');
    if (sentences.length) out.push(h('ul', { class: 'notes live-sum' }, sentences.map(function (x) { return h('li', { text: x }); })));
    if (typeof n.note === 'string' && n.note) out.push(h('p', { class: 'fine', text: n.note }));
    if (!stake.length && !gauge.length) { out.push(na('No first-chair night has been checked yet.')); return out; }
    if (stake.length) {
      var lead0 = Math.min.apply(null, stake.map(function (r) { return r.lead_day; }).filter(isNum));
      var pool = stake.filter(function (r) { return r.lead_day === lead0; }).sort(function (a, b) { return String(b.ski_date).localeCompare(String(a.ski_date)); });
      var shown = pool.slice(0, 15), mixed = shown.some(isIssued) && !shown.every(isIssued);
      // Which forecast is scored: the rows say it themselves ("forecast at the stake's elevation (8,900 ft)"). A raw point id is never printed.
      var pt0 = typeof shown[0].point === 'string' ? shown[0].point : null;
      var stakeWhat = pt0 && shown.every(function (r) { return r.point === pt0; }) ? 'our ' + pt0 : 'our forecast for the mountain';
      var head = ['First chair on'].concat(mixed ? ['Kind'] : [], [trShort, 'Ours', 'Our range']);
      var t = table(head, shown.map(function (r) {
        var ok = inside(r.obs_snow_in, r.ours_snow_in), q = r.ours_snow_in;
        return { cells: [fmtDay(r.ski_date, { weekday: 'short', month: 'short', day: 'numeric' })].concat(mixed ? [isIssued(r) ? 'issued' : 'hindcast'] : [], [
          h('strong', { text: fmtSnow(r.obs_snow_in) }), fmtSnow(q.p50),
          h('span', { class: ok === null ? '' : ok ? 'in' : 'out' }, fmtRange(q.p10, q.p90, fmtSnow).replace(' to ', '\u2013') + ' ',
            ok === null ? null : [mark(ok), h('span', { class: 'vh', text: ok ? 'held' : 'missed' })])]) };
      }), 'Inches of new snow on ' + trBoard + ' over the night, against ' + stakeWhat + ', forecast ' + lead0 + ' day' + (lead0 > 1 ? 's' : '') + ' ahead' +
        (mixed ? '' : shown.every(isIssued) ? '' : ' (all rows hindcast)') + '. Check = inside our range; cross = outside. Newest first' + (pool.length > shown.length ? '; latest ' + shown.length + ' of ' + pool.length + ' shown.' : '.'));
      out.push(scrollTable(trTable, t));
    }
    return out;
  }
  function renderScoreboard(sb, live, loc) {
    var out = [], top = [];
    figN = stakeFig;
    if (sb) {
      var v = sb.verdict;
      top.push(h('h3', { text: 'Test on past winters' }));
      /* The lead of this section is one sentence. verdict.headline (optional) is that sentence and the long summary
         folds away under it; a mountain other than Sun Valley whose summary runs long shows its first sentence the
         same way. Sun Valley's own summary is printed whole, as before. */
      if (v && str(v.summary)) {
        var lead = str(v.headline), full = v.summary, cut = full.search(/[.!?](\s|$)/);
        if (!lead && !loc.builtin && full.length > 280 && cut > 0 && cut < full.length - 2) lead = full.slice(0, cut + 1);
        if (lead && lead !== full) top.push(h('p', { class: 'summary', text: lead }), h('details', { class: 'numbers' }, h('summary', { text: 'The full verdict' }), h('p', { class: 'fine', text: full })));
        else top.push(h('p', { class: 'summary', text: full }));
      } else if (v && str(v.headline)) top.push(h('p', { class: 'summary', text: v.headline }));
      var nRows = isNum(sb.n) ? sb.n : sb.n_rows, per = typeof sb.period === 'string' ? sb.period : '';
      var bits = [per,
        isNum(nRows) && per.indexOf(nRows.toLocaleString('en-US')) < 0 ? nRows.toLocaleString('en-US') + ' ' + (typeof sb.n_meaning === 'string' && sb.n_meaning ? sb.n_meaning : 'forecasts') : null,
        Array.isArray(sb.leads) && sb.leads.length && !/lead/i.test(per) ? 'lead days ' + sb.leads[0] + ' to ' + sb.leads[sb.leads.length - 1] : null].filter(Boolean);
      if (bits.length) top.push(h('p', { class: 'fine', text: bits.join('; ').replace(/\.$/, '') + '.' }));

      var tb = sb.table;
      if (tb && Array.isArray(tb.rows) && tb.rows.length && Array.isArray(tb.columns)) {
        var bests = tb.columns.map(function (c) { return bestIndex(tb.rows, c); }), plain = tb.columns.map(plainCol);
        var t = table(['Forecast'].concat(plain.map(function (pc) { return pc.term ? h('abbr', { title: pc.term + '. Lower is better.', text: pc.label }) : pc.label; })), tb.rows.map(function (r, ri) {
          return { cls: r.is_ours ? 'ours' : '', cells: [dash(r.name)].concat(tb.columns.map(function (c, ci) {
            var txt = c.better === 'target' ? fmtPct(r[c.key]) : fmtNum(r[c.key], isNum(c.digits) ? c.digits : 2);
            return bests[ci] === ri ? h('strong', { class: 'best-cell', text: txt, title: 'Best in column' }) : txt;
          })) };
        }), tb.caption);
        top.push(scrollTable('Hindcast scores', t));
        var w = tb.rows[bests[0]];
        if (w) top.push(h('p', { class: 'honest', text: w.is_ours
          ? 'This forecast has the ' + plain[0].best + ' in the table.'
          : dash(w.name) + ' has the ' + plain[0].best + ' in the table, ahead of this forecast.' }));
        top.push(h('p', { class: 'fine', text: ['Bold and underlined = best in column. An average miss is in inches of water in 24 h: lower is better.']
          .concat(plain.map(function (pc) { return pc.note; }).filter(Boolean)).join(' ') }));
      } else top.push(na('Score table not available yet.'));
      var h2h = headToHead(sb, loc);
      if (h2h) top.push(h2h);
      top.push(h('p', { class: 'jump' }, h('a', { href: '#scoreboard', text: 'Every check with its numbers, the charts and recent days' }), ' are further down, under \u201cScoreboard in detail\u201d.'));

      out.push(h('h3', { text: 'The checks, one by one' }));
      if (v && Array.isArray(v.criteria) && v.criteria.length) {
        out.push(h('ul', { class: 'criteria' }, v.criteria.map(function (c) {
          var word = c.pass === true ? 'Pass' : c.pass === false ? 'Fail' : 'Not judged';
          return h('li', { class: c.pass === true ? 'pass' : c.pass === false ? 'fail' : 'open' }, mark(c.pass),
            h('span', { class: 'crit-word', text: word }),
            h('span', { class: 'crit-text' }, h('strong', { text: dash(c.name) }),
              c.sentence ? h('details', { class: 'numbers crit-more' }, h('summary', { text: 'The numbers' }), h('p', { text: c.sentence })) : null));
        })));
        out.push(h('p', { class: 'fine', text: 'In the numbers: CRPS = average miss over the whole range of the forecast, MAE = average miss of the middle number, RMSE = a miss measure where big misses count more. Lower is better for all three. These sentences are in millimetres of water: 1 mm = 0.039 in.' }));
      } else out.push(na('Checks not available yet.'));

      var charts = [];
      if (sb.reliability && Array.isArray(sb.reliability.series) && sb.reliability.series.length) charts.push(reliabilityChart(sb.reliability));
      var side = [];
      if (sb.coverage80 && (Array.isArray(sb.coverage80.items) || Array.isArray(sb.coverage80.by_lead))) side.push(coverageChart(sb.coverage80));
      if (sb.pit && Array.isArray(sb.pit.bins) && sb.pit.bins.length) side.push(pitChart(sb.pit, get(sb, 'pit_hist_10_bins.raw')));
      if (side.length) charts.push(h('div', { class: 'chart-col' }, side));
      var lc = leadCharts(sb, loc);
      if (charts.length || lc.length) out.push(h('h3', { text: 'Charts' }));
      if (charts.length) out.push(h('div', { class: 'charts' }, charts));
      else out.push(na('Reliability and coverage charts not available yet.'));
      if (lc.length) out.push(h('div', { class: 'charts' }, lc));
      var relMore = (Array.isArray(sb.reliability_more) ? sb.reliability_more : []).filter(function (x) { return x && Array.isArray(x.series) && x.series.length; });
      if (relMore.length) out.push(h('details', { class: 'numbers' },
        h('summary', { text: 'Same check for bigger days: ' + relMore.map(function (x) { return String(x.event || '').replace(/^at least /, '').replace(/ of water.*$/, ''); }).join(' and ') + ' of water' }),
        h('div', { class: 'charts' }, relMore.map(reliabilityChart)),
        h('p', { class: 'fine', text: 'Big days are rare, so the high-chance points rest on few cases and wobble.' })));

      // Pictures made by the hindcast: skip the ones the inline charts above already draw from the same numbers.
      var hasRel = charts.length && sb.reliability && Array.isArray(sb.reliability.series) && sb.reliability.series.length;
      var hasPit = sb.pit && Array.isArray(sb.pit.bins) && sb.pit.bins.length;
      var figs = (Array.isArray(sb.images) ? sb.images : []).map(function (im) {
        var u = safeUrl(im && im.src);
        if (!u) return null;
        var file = String(im.src).split('/').pop().toLowerCase();
        if ((hasRel && /reliab/.test(file)) || (hasPit && /\bpit\b|^pit/.test(file))) return null;
        if (lc.length && /^crps_by_lead/.test(file)) return null;
        if (lc.length > 1 && /^crps_vs_nbm/.test(file)) return null;
        var fig = h('figure', { class: 'chart shot' });
        var el = h('img', { src: u, alt: im.alt || im.caption || 'Scoreboard chart', loading: 'lazy', decoding: 'async' });
        el.addEventListener('error', function () { fig.hidden = true; });
        return add(fig, [im.caption ? figCap(im.caption) : null, el]);
      }).filter(Boolean);
      if (figs.length) out.push(h('div', { class: 'charts shots' }, figs));
      var cant = (Array.isArray(sb.cant_see) ? sb.cant_see : []).filter(function (x) { return typeof x === 'string' && x; });
      if (cant.length) {
        var lead3 = cant.slice(0, 3), rest = cant.slice(3);
        function lis(a) { return h('ul', { class: 'notes' }, a.map(function (x) { return h('li', { text: x }); })); }
        out.push(h('div', { class: 'cant' }, h('h3', { text: 'What these scores can\u2019t see' }), lis(lead3),
          rest.length ? h('details', { class: 'numbers' }, h('summary', { text: rest.length + ' more' }), lis(rest)) : null));
      }
    } else {
      top.push(na('Hindcast scoreboard not available yet.'));
      out.push(h('h3', { text: 'The checks, one by one' }), na('Hindcast scoreboard not available yet.'));
    }
    fill('score-body', top);

    var rows = live && Array.isArray(live.rows) ? live.rows.filter(function (r) { return r && typeof r === 'object'; }) : [];
    // A row with no "kind" is an issued forecast (the original shape). Anything else is said out loud.
    function isIssued(r) { return !r.kind || r.kind === 'issued'; }
    var issued = rows.filter(isIssued), other = rows.filter(function (r) { return !isIssued(r); });
    var rk = typeof live === 'object' && live && typeof live.rows_kind === 'string' ? live.rows_kind : '24 h totals';
    out.push(h('h3', { text: (issued.length || !other.length ? 'Live, day by day: ' : 'Recent days, hindcast, not live yet: ') + rk }));
    if (rows.length) {
      rows.sort(function (a, b) { return String(b.valid_date).localeCompare(String(a.valid_date)) || (a.lead_day || 0) - (b.lead_day || 0) || String(a.name).localeCompare(String(b.name)); });
      function summarise(set, who) {
        var scored = set.filter(function (r) { return isNum(r.obs_in) && r.ours && isNum(r.ours.p50); });
        if (!scored.length) return [];
        var inside = scored.filter(function (r) { return isNum(r.ours.p10) && isNum(r.ours.p90) && r.obs_in >= r.ours.p10 - 1e-9 && r.obs_in <= r.ours.p90 + 1e-9; }).length;
        function duel(key, label) {
          var c = scored.filter(function (r) { return isNum(r[key]); });
          if (!c.length) return null;
          var a = 0, b = 0;
          c.forEach(function (r) { a += Math.abs(r.ours.p50 - r.obs_in); b += Math.abs(r[key] - r.obs_in); });
          a /= c.length; b /= c.length;
          var st = {};
          c.forEach(function (r) { st[r.name || r.pid] = 1; });
          st = Object.keys(st);
          var d = Math.round(a * 1000) - Math.round(b * 1000);
          return who + ' against ' + label + ': average miss ' + a.toFixed(3) + ' in (ours) and ' + b.toFixed(3) + ' in (' + label + '), ' +
            (d === 0 ? 'level' : d < 0 ? 'ours smaller' : label + ' smaller') + '. ' + c.length.toLocaleString('en-US') + ' forecast' + (c.length === 1 ? '' : 's') + (st.length === 1 ? ' at ' + st[0] : ' at ' + st.length + ' stations') + '.';
        }
        var o = [duel('nbm_in', 'NBM'), duel('gefs_in', 'raw GEFS')].filter(Boolean);
        o.push(who + ': the gauge landed inside our 10th to 90th range on ' + inside.toLocaleString('en-US') + ' of ' + scored.length.toLocaleString('en-US') + ' forecasts (' + fmtPct(inside / scored.length) + '). A dry day inside a 0-to-x range counts as a hit, so a well-tuned range scores above 80% here.');
        if (scored.length < 30) o.push(who + ': fewer than 30 forecasts, too few to mean much yet.');
        return o;
      }
      var sentences = [];
      if (other.length) {
        var kinds = {};
        other.forEach(function (r) { kinds[r.kind] = 1; });
        sentences.push((issued.length ? issued.length.toLocaleString('en-US') + ' rows are forecasts this page issued. ' : 'No forecast issued by this page has been checked against a gauge yet. ') +
          other.length.toLocaleString('en-US') + ' rows are ' + Object.keys(kinds).join(', ') + ': made afterwards by a model that never saw this winter, shown until issued forecasts verify.');
      }
      sentences = sentences.concat(summarise(issued, 'Issued'), summarise(other, 'Hindcast'));
      sentences.push('Averages over a few weeks, no error bars: a guide, not a verdict.');
      out.push(h('ul', { class: 'notes live-sum' }, sentences.map(function (x) { return h('li', { text: x }); })));
      // Table: the shortest lead only, so each morning appears once per station.
      var lead0 = Math.min.apply(null, rows.map(function (r) { return r.lead_day; }).filter(isNum));
      var pool = isFinite(lead0) ? rows.filter(function (r) { return r.lead_day === lead0; }) : rows;
      var maxRows = 15, shown = pool.slice(0, maxRows);
      function same(key) { return shown.every(function (r) { return r[key] === shown[0][key]; }); }
      var oneStation = same('pid') && same('name'), mixed = issued.length && other.length;
      var head = ['Morning of'];
      if (!oneStation) head.push('Station');
      if (mixed) head.push('Kind');
      head = head.concat(['Actual', 'Ours', 'Our range', 'NBM', 'Raw GEFS']);
      var t2 = table(head, shown.map(function (r) {
        var ok = (isNum(r.obs_in) && r.ours && isNum(r.ours.p10) && isNum(r.ours.p90)) ? (r.obs_in >= r.ours.p10 - 1e-9 && r.obs_in <= r.ours.p90 + 1e-9) : null;
        var cells = [fmtDay(r.valid_date, { month: 'short', day: 'numeric' })];
        if (!oneStation) cells.push(dash(r.name || r.pid));
        if (mixed) cells.push(isIssued(r) ? 'issued' : 'hindcast');
        return { cells: cells.concat([
          h('strong', { text: fmtLiq(r.obs_in) }), fmtLiq(get(r, 'ours.p50')),
          h('span', { class: ok === null ? '' : ok ? 'in' : 'out' }, fmtRange(get(r, 'ours.p10'), get(r, 'ours.p90'), fmtLiq).replace(' to ', '\u2013') + ' ',
            ok === null ? null : [mark(ok), h('span', { class: 'vh', text: ok ? 'held' : 'missed' })]),
          fmtLiq(r.nbm_in), fmtLiq(r.gefs_in)]) };
      }), 'Inches of water in 24 h' + (oneStation ? ' at ' + dash(shown[0].name || shown[0].pid) : '') + (isFinite(lead0) ? ', forecast ' + lead0 + ' day' + (lead0 > 1 ? 's' : '') + ' ahead' : '') +
        (mixed ? '' : other.length ? ' (all rows hindcast)' : '') +
        '. Actual = measured at the gauge, which reads in 0.1 in steps. Check = inside our range; cross = outside. Ours = our median. A dash = no NBM text at that station. Newest first' + (pool.length > maxRows ? '; latest ' + shown.length + ' of ' + pool.length.toLocaleString('en-US') + ' shown.' : '.'));
      if (!oneStation) t2.setAttribute('class', 'col2-text');
      out.push(scrollTable('Live scoreboard', t2));
      var sk = live.skipped, skItems = sk && Array.isArray(sk.items) ? sk.items.filter(function (x) { return x && x.valid_date; }) : [];
      if (skItems.length) {
        var groups = {}, order = [];
        skItems.forEach(function (x) {
          var why = String(x.reason || 'left out').split(';')[0].replace(/\s*\(.*\)\s*$/, '');
          if (!groups[why]) { groups[why] = []; order.push(why); }
          groups[why].push(x);
        });
        out.push(h('details', { class: 'numbers' },
          h('summary', { text: skItems.length + ' station-morning' + (skItems.length === 1 ? '' : 's') + ' left out' + (isNum(sk.window_days) ? ' in the last ' + sk.window_days + ' days' : '') }),
          h('ul', { class: 'notes' }, order.map(function (why) {
            var byDay = {}, days = [];
            groups[why].forEach(function (x) { if (!byDay[x.valid_date]) { byDay[x.valid_date] = []; days.push(x.valid_date); } byDay[x.valid_date].push(x.name || x.pid); });
            days.sort();
            return h('li', { text: why.charAt(0).toUpperCase() + why.slice(1) + ': ' + days.map(function (dd) { return fmtDay(dd, { month: 'short', day: 'numeric' }) + ' (' + byDay[dd].join(', ') + ')'; }).join('; ') + '.' });
          })),
          typeof sk.note === 'string' && sk.note ? h('p', { class: 'fine', text: sk.note }) : null));
      }
    } else out.push(na('No verified forecast days yet. This table fills in one day at a time.'));
    out = out.concat(relBlock());
    out = out.concat(nightCheck(live));
    fill('sc-body', out);
  }

  /* ---------- 8. limits ---------- */
  function renderLimits(fc) {
    var l = Array.isArray(fc.limits) ? fc.limits.filter(function (x) { return typeof x === 'string' && x; }) : [];
    fill('li-body', l.length ? h('ul', { class: 'limits' }, l.map(function (x) { return h('li', { text: x }); })) : na());
  }

  /* ---------- boot ---------- */
  function guard(id, fn) {
    try { return fn(); } catch (e) {
      if (window.console) console.error('Panel ' + id + ' failed:', e);
      fill(id, na());
      return null;
    }
  }
  /* ---------- mountains ---------- */
  var FILES = { forecast: 'forecast.json', obs: 'obs.json', scoreboard: 'scoreboard.json', scoreboard_live: 'scoreboard_live.json' };
  function okPath(p) {               // a relative path inside the site, nothing else
    return typeof p === 'string' && /^[A-Za-z0-9_\-./]{1,120}$/.test(p) && p.indexOf('..') < 0 && p.charAt(0) !== '/' ? p : null;
  }
  function readSites(j, sample) {    // ready mountains, each id once; in a sample set only those that list it; one default
    var seen = {}, list = (j && Array.isArray(j.sites) ? j.sites : []).filter(function (x) {
      if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !/^[a-z0-9_]{1,32}$/.test(x.id) || seen[x.id]) return false;
      if (x.ready !== true || !x.files || !okPath(x.files.forecast)) return false;
      if (sample && Array.isArray(x.sample_sets) && x.sample_sets.indexOf(sample) < 0) return false;
      seen[x.id] = 1;
      return true;
    });
    var d = list.filter(function (x) { return x.default === true; })[0] || list.filter(function (x) { return j && x.id === j.default; })[0] || list[0];
    return list.map(function (x) { return { id: x.id, entry: x, isDefault: x === d }; });
  }
  function renderTabs(sites, site, sample) {      // plain links: this page loads again for the other mountain
    var nav = $('mtn-tabs');
    if (!nav) {
      var hd = document.querySelector('.jd-header');
      if (!hd || !hd.parentNode) return;
      nav = h('nav', { id: 'mtn-tabs', class: 'mtn-tabs', 'aria-label': 'Mountain' });
      hd.parentNode.insertBefore(nav, hd);
    }
    nav.textContent = '';
    nav.hidden = sites.length < 2;
    if (nav.hidden) return;
    sites.forEach(function (x) {
      nav.appendChild(h('a', { class: 'mtn-tab', href: 'details.html' + query(x, sample), 'aria-current': x === site ? 'page' : null,
        on: { keydown: function (ev) {
          var i = sites.indexOf(x), j = ev.key === 'ArrowRight' ? i + 1 : ev.key === 'ArrowLeft' ? i - 1 : ev.key === 'Home' ? 0 : ev.key === 'End' ? sites.length - 1 : -1;
          var tabs = nav.querySelectorAll('.mtn-tab');
          if (j >= 0 && j < tabs.length && j !== i) { ev.preventDefault(); tabs[j].focus(); }
        } } },
        h('b', { text: str(x.entry.name) || x.id }), str(x.entry.region) ? h('span', { text: x.entry.region }) : null));
    });
  }
  function query(site, sample) {
    var q = [];
    if (sample) q.push('sample=' + sample);
    if (site && !site.isDefault) q.push('m=' + site.id);
    return q.length ? '?' + q.join('&') : '';
  }
  function boot() {
    var q = new URLSearchParams(window.location.search);
    // ?sample=1 reads sample/, ?sample=<name> reads sample/<name>/ (the sets tools/make_sample.py writes)
    var sm = q.get('sample'), forceSample = typeof sm === 'string' && /^[a-z0-9-]{1,24}$/.test(sm), sample = forceSample ? sm : null;
    getJSON((forceSample ? BUILTIN.sampleDir : BUILTIN.dataDir) + '/sites.json').then(function (j) {
      var sites = readSites(j, sample), asked = q.get('m');
      var site = sites.filter(function (x) { return x.id === asked; })[0] || sites.filter(function (x) { return x.isDefault; })[0] || null;
      var QS = query(site, sample);
      if (asked !== null && (!site || site.id !== asked || site.isDefault) && window.history && window.history.replaceState) window.history.replaceState(null, '', window.location.pathname + QS + window.location.hash);
      Array.prototype.forEach.call(document.querySelectorAll('a[href^="index.html"]'), function (a) { a.setAttribute('href', 'index.html' + QS); });
      renderTabs(sites, site, sample);
      var loc = mtnProfile(site ? site.entry : null, null);
      renderLocation(loc);
      run(site, loc, sample);
    });
  }
  /* Where the mountain's files are: its own paths from sites.json (a named sample set is a folder beside them); only
     the built-in mountain (Sun Valley) falls back to the un-prefixed files, and a page with no data at all falls back to the sample. */
  function run(site, loc, sample) {
    function pathsIn(live) {
      var out = {}, legacyDir = live ? loc.dataDir : (sample && sample !== '1' ? loc.sampleDir + '/' + sample : loc.sampleDir);
      Object.keys(FILES).forEach(function (k) {
        var own = site && (live === !sample) ? okPath(site.entry.files[k]) : null;
        if (own && sample && sample !== '1') own = own.replace(/[^/]*$/, '') + sample + '/' + FILES[k];
        var legacy = !site || site.id === BUILTIN.id ? legacyDir + '/' + FILES[k] : null;   // the un-prefixed files are Sun Valley's: never another mountain's fallback
        out[k] = own ? [own, legacy !== own ? legacy : null] : [legacy, null];
      });
      out.clock = [!live && out.forecast[0] ? out.forecast[0].replace(/[^/]*$/, '') + 'clock.json' : null, null];
      return out;
    }
    function get2(pair) {
      if (!pair[0]) return Promise.resolve(null);
      return getJSON(pair[0]).then(function (x) { return x !== null || !pair[1] ? x : getJSON(pair[1]); });
    }
    var liveP = pathsIn(true), sampP = pathsIn(false);
    (sample ? Promise.resolve(null) : get2(liveP.forecast)).then(function (fc) {
      if (fc) return { p: liveP, fc: fc, sample: false };
      return get2(sampP.forecast).then(function (sfc) { return { p: sampP, fc: sfc, sample: !!sfc }; });
    }).then(function (r) {
      return Promise.all([get2(r.p.obs), get2(r.p.scoreboard), get2(r.p.scoreboard_live), r.sample ? get2(r.p.clock) : null]).then(function (x) {
        r.obs = x[0]; r.sb = x[1]; r.live = x[2];
        var t = x[3] && parseDate(x[3].now_utc);
        if (t) CLOCK = t.getTime();
        return r;
      });
    }).then(function (r) {
      $('ribbon').hidden = !r.sample;
      document.body.classList.toggle('is-sample', r.sample);
      var fc = r.fc;
      if (fc && typeof fc === 'object') {
        loc = mtnProfile(site ? site.entry : null, fc);
        renderLocation(loc);
        guard('credit', function () { renderStatic(loc, fc); });
        guard('issued', function () { renderIssued(fc, loc); });
        // The best-day ranking moved to the main page, and its lead days now count ski days, so no day is
        // marked "best" in the 24 h table here.
        guard('snow-body', function () { renderSnow(fc, loc, null); });
        guard('bc-body', function () { renderBackcountry(fc, loc); });
        guard('an-body', function () { renderAnalogs(fc, loc); });
        guard('mo-body', function () { renderModels(fc, loc); });
        guard('li-body', function () { renderLimits(fc); });
        guard('credit-nws', function () {
          var n = fc.nws, el = $('credit-nws');
          if (el && n && typeof n.credit === 'string' && n.credit) { el.textContent = n.credit + ' Shown beside this forecast, not used in it.'; el.hidden = false; }
        });
      } else {
        $('issued').textContent = 'No forecast has been published yet.';
        ['snow-body', 'bc-body', 'an-body', 'mo-body', 'li-body'].forEach(function (id) { fill(id, na()); });
        guard('credit', function () { renderStatic(loc, null); });
      }
      REL = r.fc && r.fc.windows && r.fc.windows.reliability ? r.fc.windows.reliability : null;
      guard('now-body', function () { renderNow(r.obs, loc); });
      if (guard('sc-body', function () { renderScoreboard(r.sb, r.live, loc); return true; }) !== true) fill('score-body', na());
      if (window.location.hash) { var tgt = document.getElementById(window.location.hash.slice(1)); if (tgt) tgt.scrollIntoView(); }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
