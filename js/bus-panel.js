// The Buses drawer: next scheduled departures at the stops around you, a one-ride suggestion
// to your destination, and the list of routes to show on the map.
import { BusTimes, clock } from './bus-times.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const wait = (m) => (m <= 0 ? 'now' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`);

export function initBuses(ctx) {
  const { $, state } = ctx;
  let T = null, loading = null, picked = null;
  const load = () => (loading ||= fetch('data/bus.json').then((r) => { if (!r.ok) throw new Error('bus.json'); return r.json(); }).then((d) => { T = new BusTimes(d); }).catch((e) => { loading = null; throw e; }));

  const stopsOf = () => state.data.spawns.filter((s) => s.t === 'stop');
  const near = (x, z, max) => stopsOf().map((s) => ({ i: s.st, s, walk: Math.ceil((Math.hypot(s.tx - x, s.tz - z) * 1.25) / 80) })).filter((o) => o.walk <= max);

  // one line for the place card
  function summary(stop) {
    if (!T) { load().catch(() => {}); return 'Bus stop'; }
    const now = ctx.now(), d = T.departures(stop.st, now, 3), c = T.connector(stop.st, now).filter((x) => /Every|every/.test(x.now));
    return [...d.map((x) => `${x.r} in ${wait(x.min - now.min)}`), ...c.map((x) => `${ctx.lineName(x.id)} ${x.now.toLowerCase()}`)].join(' · ') || 'No buses in the next 3 hours';
  }

  function stopBlock(s, now, n) {
    const box = el('div', 'stop');
    const h = el('button', 'stop-h');
    const d = Math.hypot(s.tx - state.pos.x, s.tz - state.pos.z);
    const l = el('div'); l.append(el('b', '', s.n), el('small', '', s.ds || ''));
    h.append(l, el('em', '', ctx.fmtDist(d)));
    h.title = 'Walk to this stop';
    h.onclick = () => { ctx.setWaypoint({ n: 'Bus stop: ' + s.n, x: s.tx, z: s.tz }); ctx.toast('Destination set: ' + s.n); if (ctx.touch) ctx.closePanels(); };
    box.append(h);
    for (const c of T.connector(s.st, now)) box.append(dep(ctx.lineName(c.id), c.col, c.ends.split(', ').filter((x, i, a) => !i || i === a.length - 1).join(' to '), c.now));
    const list = T.departures(s.st, now, n);
    for (const x of list) box.append(dep(x.r, x.col, x.to, x.min - now.min < 60 ? wait(x.min - now.min) : clock(x.min)));
    if (!list.length && (s.rt || []).some((r) => ctx.lineName(r) === r)) box.append(el('div', 'dep none', 'No city buses here in the next 3 hours.'));
    return box;
  }
  function dep(r, col, to, when) {
    const row = el('div', 'dep'), i = el('i', '', r); i.style.background = col;
    row.append(i, el('span', '', to), el('b', '', when));
    return row;
  }

  function trip(now) {
    const box = $('#busTrip'), wp = state.waypoint;
    box.hidden = !wp;
    if (!wp) return;
    const walk = Math.max(1, Math.round(ctx.walkMetres(state.pos, wp) / 80));
    const p = T.plan(near(state.pos.x, state.pos.z, 12), near(wp.x, wp.z, 12), now);
    const name = (i) => (stopsOf().find((s) => s.st === i) || {}).n;
    box.innerHTML = '';
    box.append(el('small', '', 'To ' + wp.n), el('b', '', `Walk: ${walk} min, there at ${clock(now.min + walk)}`));
    if (p && p.end < now.min + walk + 15) {
      box.append(el('b', '', `Route ${p.r}: there at ${clock(p.end)}`), el('span', '', `Walk ${p.walkOn} min to ${name(p.on)}, leaves ${clock(p.dep)}. Get off at ${name(p.off)} at ${clock(p.arr)}, then walk ${p.walkOff} min.`));
      const b = el('button', '', 'Walk me to the stop');
      b.onclick = () => { const s = stopsOf().find((q) => q.st === p.on); ctx.setWaypoint({ n: 'Bus stop: ' + s.n, x: s.tx, z: s.tz }); if (ctx.touch) ctx.closePanels(); };
      box.append(b);
    } else {
      const A = near(state.pos.x, state.pos.z, 8), Z = near(wp.x, wp.z, 8);
      const cc = T.d.connector.find((c) => A.some((a) => c.stops.includes(a.i)) && Z.some((z) => c.stops.includes(z.i)));
      const live = cc && T.connector(A.find((a) => cc.stops.includes(a.i)).i, now).find((c) => c.id === cc.id);
      box.append(el('span', '', cc && walk > 12 ? `The ${ctx.lineName(cc.id)} Campus Connector serves both ends. ${live.now}.` : 'No single bus ride beats walking right now.'));
    }
  }

  function render() {
    if (!T || !state.data) return;
    const now = ctx.now(), q = $('#busSearch').value.trim().toLowerCase(), body = $('#busBody');
    trip(now);
    body.innerHTML = '';
    const byDist = (a, b) => Math.hypot(a.tx - state.pos.x, a.tz - state.pos.z) - Math.hypot(b.tx - state.pos.x, b.tz - state.pos.z);
    const stops = stopsOf().sort(byDist).filter((s) => !q || s.n.toLowerCase().includes(q) || (s.ds || '').toLowerCase().includes(q) || (s.rt || []).some((r) => r.toLowerCase() === q || ctx.lineName(r).toLowerCase() === q));
    body.append(el('p', 'sub', q ? 'Matching stops' : 'Stops near you'));
    for (const s of stops.slice(0, q ? 8 : 4)) body.append(stopBlock(s, now, q ? 6 : 4));
    if (!stops.length) body.append(el('div', 'dep none', 'No stop matches that.'));
    body.append(el('p', 'sub', 'Routes: tap to show on the map'));
    for (const l of state.data.lines.slice().sort((a, b) => (b.cc || 0) - (a.cc || 0))) {
      if (q && !l.n.toLowerCase().includes(q) && l.id.toLowerCase() !== q) continue;
      const b = el('button', 'line'), i = el('i', '', l.cc ? ctx.lineName(l.id) : l.id), t = el('span', '', l.cc ? 'Campus Connector' : l.n);
      i.style.background = l.col;
      const c = l.cc && T.d.connector.find((x) => x.id === l.id);
      if (c) t.append(el('small', '', c.ends));
      b.append(i, t);
      b.setAttribute('aria-pressed', String(state.layers.bus.has(l.id)));
      b.onclick = () => { state.layers.bus.clear(); state.layers.bus.add(l.id); state.layers.park = false; ctx.showMap(); };
      body.append(b);
    }
    const f = T.d.feed, date = (s) => new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6))).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
    $('#busNote').textContent = (T.expired ? 'This timetable has expired, so times may be wrong. ' : '') + `Scheduled times, not live. RTS timetable for ${date(f.start)} to ${date(f.end)}. Students ride free with a Gator 1 ID. ${ctx.now().ymd < '20270201' ? 'Construction on Stadium Rd and Buckman Dr is due to last into January 2027 and moves some stops. ' : ''}Detours and holidays change things, so check the RTS app before you rely on a bus.`;
  }
  $('#busSearch').addEventListener('input', render);
  setInterval(() => { if (!$('#buses').hidden && document.activeElement !== $('#busSearch')) render(); }, 20000);

  return {
    summary,
    get times() { return T; },
    open: () => { $('#busBody').textContent = T ? '' : 'Loading the timetable…'; load().then(render).catch(() => { $('#busBody').textContent = 'Could not load the timetable. Check your connection and try again.'; }); },
  };
}
