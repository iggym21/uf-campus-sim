// "My schedule": students add their classes by building code and room (LIT 0109) or import an
// .ics calendar. The sim walks them there and checks every back-to-back pair against the time
// between classes. Everything stays in this browser (localStorage); nothing is uploaded.
import { clock } from './bus-times.js';

const KEY = 'ufCampusSim.schedule.v1';
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const PACE = 80; // metres a minute, about 3 mph

// UF class periods in fall and spring: 50 minutes, with 15 minutes between them
const P0 = [445, 510, 575, 640, 705, 770, 835, 900, 965, 1030, 1095, 1160, 1220, 1280];
export const PERIODS = P0.map((s, i) => ({ id: i < 11 ? String(i + 1) : 'E' + (i - 10), start: s, end: s + 50 }));

export function loadClasses() {
  try { const l = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(l) ? l.filter((c) => c && Array.isArray(c.days) && c.start >= 0) : []; } catch { return []; }
}
function save(list) { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* private mode */ } }

// "LIT 0109", "LIT0109", "Little Hall 109" or "MALA" → { code, room, place }
export function parseLocation(data, text) {
  const t = (text || '').replace(/\\,/g, ',').trim();
  if (!t || !data) return null;
  const codes = data.codes || {};
  const at = (code, room) => {
    const [name, , si] = codes[code];
    const s = data.spawns[si];
    return s ? { code, room: room || '', n: s.n || name, x: s.x, z: s.z } : null;
  };
  // a code followed by a room, with or without a space; a bare word only counts when it was
  // typed on its own, so ordinary words in a longer location are not taken for codes
  const U = t.toUpperCase();
  for (const m of U.matchAll(/(?<![A-Z0-9])([A-Z][A-Z0-9]{1,4})[\s-]+([A-Z]?\d{1,4}[A-Z]?)(?![A-Z0-9])/g)) { const r = codes[m[1]] && at(m[1], m[2]); if (r) return r; }
  if (codes[U]) { const r = at(U, ''); if (r) return r; }
  for (const w of U.match(/[A-Z0-9]+/g) || []) for (let n = Math.min(5, w.length - 1); n >= 2; n--) {
    if (codes[w.slice(0, n)] && /^[A-Z]?\d{1,4}[A-Z]?$/.test(w.slice(n))) { const r = at(w.slice(0, n), w.slice(n)); if (r) return r; }
  }
  const room = (t.match(/\b(?:room|rm)\.?\s*([A-Z]?\d{1,4}[A-Z]?)\b/i) || t.match(/\b(\d{1,4}[A-Z]?)\s*$/i) || [])[1] || '';
  const q = t.toLowerCase().replace(/\b(room|rm)\b\.?\s*([a-z]?\d{1,4}[a-z]?\b)?/g, ' ').replace(/\b\d{1,4}[a-z]?\s*$/, ' ').replace(/[^a-z0-9&' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (q.length < 3) return null;
  const list = data.spawns.filter((s) => s.t !== 'stop');
  const hit = list.find((s) => s.n.toLowerCase() === q) || list.find((s) => s.n.toLowerCase().startsWith(q)) || list.find((s) => s.n.toLowerCase().includes(q) || (s.on || '').toLowerCase().includes(q));
  return hit ? { code: hit.ab || '', room, n: hit.n, x: hit.x, z: hit.z } : null;
}

// Minimal iCalendar reader: one entry per weekly class, with weekly repeats (RRULE) understood
export function parseICS(text) {
  const out = [];
  let ev = null;
  for (const line of text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (line === 'BEGIN:VEVENT') { ev = {}; continue; }
    if (line === 'END:VEVENT') { if (ev && ev.start) push(ev); ev = null; continue; }
    if (!ev) continue;
    const i = line.indexOf(':');
    if (i < 0) continue;
    const name = line.slice(0, i).split(';')[0].toUpperCase(), val = line.slice(i + 1);
    if (name === 'SUMMARY') ev.summary = val; else if (name === 'LOCATION') ev.location = val;
    else if (name === 'DTSTART') ev.start = icsDate(val); else if (name === 'DTEND') ev.end = icsDate(val);
    else if (name === 'RRULE') ev.rule = val;
  }
  function push(e) {
    if (e.start.allDay) return;
    const by = /BYDAY=([^;]+)/.exec(e.rule || ''), map = { MO: 0, TU: 1, WE: 2, TH: 3, FR: 4, SA: 5, SU: 6 };
    const days = by ? by[1].split(',').map((d) => map[d.slice(-2)]).filter((d) => d !== undefined) : [e.start.day];
    const subject = (e.summary || 'Class').replace(/\\([,;])/g, '$1').slice(0, 80), where = (e.location || '').replace(/\\([,;])/g, '$1').replace(/\\n/gi, ' ').slice(0, 120);
    const end = e.end && e.end.min > e.start.min ? e.end.min : e.start.min + 50;
    const same = out.find((c) => c.subject === subject && c.start === e.start.min && c.end === end && c.where === where);
    if (same) { for (const d of days) if (!same.days.includes(d)) same.days.push(d); same.days.sort(); } else out.push({ subject, days, start: e.start.min, end, where });
  }
  return out;
}
function icsDate(v) {
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(?:\d{2})?(Z)?)?/);
  if (!m) return null;
  let d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)));
  if (m[6]) { // UTC times are turned into Gainesville time
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(d).map((x) => [x.type, x.value]));
    d = new Date(Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute));
  }
  return { day: (d.getUTCDay() + 6) % 7, min: d.getUTCHours() * 60 + d.getUTCMinutes(), allDay: !m[4] };
}

// Next class from now, wrapping round to next week. now = { dow (0 = Sunday), min }
export function nextClass(list, now) {
  const t = ((now.dow + 6) % 7) * 1440 + now.min;
  let best = null;
  for (const c of list) for (const day of c.days) {
    let d = day * 1440 + c.start - t;
    if (d < -(c.end - c.start)) d += 7 * 1440;
    if (!best || d < best.inMin) best = { c, day, inMin: d };
  }
  return best;
}

// Walking verdict for two classes in a row: { walk, gap, level: 'ok' | 'tight' | 'late' }
export function verdict(walk, gap) {
  return { walk, gap, level: walk > gap ? 'late' : walk + 3 > gap ? 'tight' : 'ok' };
}

const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const until = (m) => (m < 60 ? `in ${m} min` : m < 1440 ? `in ${Math.floor(m / 60)} h ${m % 60} min` : `in ${Math.round(m / 1440)} day${m >= 2160 ? 's' : ''}`);
const EXAMPLE = [
  { subject: 'Calculus lecture', days: [0, 2, 4], start: 575, end: 625, where: 'CAR 0100' },
  { subject: 'Chemistry', days: [0, 2, 4], start: 640, end: 690, where: 'CLB 0130' },
  { subject: 'Writing seminar', days: [1, 3], start: 705, end: 755, where: 'TUR 2322' },
  { subject: 'Engineering design', days: [1, 3], start: 770, end: 820, where: 'NEB 0100' },
];

// Wire up the panel. ctx: { $, state, setWaypoint, toast, closePanels, touch, now, walkMetres }
export function initSchedule(ctx) {
  const { $ } = ctx;
  const list = $('#ttList'), form = $('#ttForm');
  let classes = loadClasses();

  const from = form.elements.p1, to = form.elements.p2;
  for (const sel of [from, to]) for (const p of PERIODS) sel.append(new Option(`${p.id} · ${clock(sel === from ? p.start : p.end)}`, p.id));
  from.append(new Option('Other time', 'x'));
  from.value = to.value = '4';
  from.onchange = () => { const x = from.value === 'x'; $('#ttCustom').hidden = !x; to.hidden = x; if (!x) to.value = from.value; };

  const place = (c) => parseLocation(ctx.state.data, c.where);
  const go = (c) => {
    const b = place(c);
    if (!b) return ctx.toast(`Couldn't find "${c.where}". Use the building code and room, like LIT 0109.`);
    ctx.setWaypoint({ n: `${c.subject} · ${b.n}${b.room ? ', room ' + b.room : ''}`, x: b.x, z: b.z });
    ctx.toast(`Heading to ${b.n}. Follow the blue line.`);
    if (ctx.touch) ctx.closePanels();
  };
  const walkCache = new Map();
  const walk = (a, b) => {
    if (a.x === b.x && a.z === b.z) return 0;
    const k = `${a.x},${a.z},${b.x},${b.z}`;
    if (!walkCache.has(k)) walkCache.set(k, Math.max(1, Math.round(ctx.walkMetres(a, b) / PACE)));
    return walkCache.get(k);
  };

  const render = () => {
    const nx = nextClass(classes, ctx.now());
    const box = $('#ttNext');
    if (nx) {
      const b = place(nx.c), pos = ctx.state.playing ? ctx.state.pos : null;
      const mins = b && pos ? walk({ x: Math.round(pos.x / 15) * 15, z: Math.round(pos.z / 15) * 15 }, b) : null;
      const leave = mins === null || nx.inMin <= 0 ? '' : nx.inMin - mins <= 0 ? `${mins} min walk from here: leave now` : `${mins} min walk from here, leave by ${clock(nx.c.start - mins)}`;
      box.innerHTML = `<small>${nx.inMin <= 0 ? 'Class on now' : 'Next class ' + until(nx.inMin)}</small><b>${esc(nx.c.subject)}</b><span>${DAYS[nx.day]} ${clock(nx.c.start)} · ${esc(b ? `${b.n}${b.room ? ', room ' + b.room : ''}` : nx.c.where || 'no room yet')}</span>${leave ? `<span>${leave}</span>` : ''}<button id="ttGoNext">Take me there</button>`;
      $('#ttGoNext').onclick = () => go(nx.c);
    } else {
      box.innerHTML = '<small>No classes yet</small><span>Add a class below, import a calendar file, or look at an example first.</span><button id="ttExample">Try an example</button>';
      $('#ttExample').onclick = () => { classes = EXAMPLE.map((c) => ({ ...c, days: [...c.days] })); save(classes); render(); };
    }
    list.innerHTML = '';
    for (let d = 0; d < 7; d++) {
      const today = classes.filter((c) => c.days.includes(d)).sort((a, b) => a.start - b.start);
      if (!today.length) continue;
      const h = document.createElement('li'); h.className = 'tt-day'; h.textContent = DAYS[d]; list.append(h);
      today.forEach((c, i) => {
        const prev = today[i - 1];
        if (prev) {
          const a = place(prev), b = place(c), gap = c.start - prev.end;
          if (a && b && gap >= 0 && gap <= 90) {
            const v = verdict(walk(a, b), gap);
            const li = document.createElement('li'); li.className = 'tt-walk ' + v.level;
            li.textContent = a.x === b.x && a.z === b.z ? `Same building, ${gap} min between classes`
              : v.level === 'late' ? `${v.walk} min walk, only ${gap} min between classes: late by ${v.walk - gap} min`
                : `${v.walk} min walk, ${gap} min between classes: ${v.level === 'tight' ? 'tight' : `${gap - v.walk} min to spare`}`;
            list.append(li);
          }
        }
        const b = place(c), li = document.createElement('li');
        li.innerHTML = `<button class="tt-go" title="Take me there"><b>${clock(c.start)}</b> ${esc(c.subject)}<small>${esc(c.where || 'no room yet')}${b ? ' · ' + esc(b.n) : c.where ? ' · not found, check the code' : ''}</small></button><button class="tt-del" aria-label="Remove ${esc(c.subject)}">×</button>`;
        li.querySelector('.tt-go').onclick = () => go(c);
        li.querySelector('.tt-del').onclick = () => { classes = classes.filter((o) => o !== c); save(classes); render(); };
        list.append(li);
      });
    }
  };

  form.onsubmit = (e) => {
    e.preventDefault();
    const f = new FormData(form), days = f.getAll('day').map(Number);
    if (!days.length) return ctx.toast('Pick at least one day');
    let start, end;
    if (from.value === 'x') {
      const t = (v) => { const [h, m] = String(v).split(':').map(Number); return h * 60 + m; };
      start = t(f.get('t1')); end = t(f.get('t2'));
      if (!(end > start)) return ctx.toast('The end time has to be after the start time');
    } else {
      const a = PERIODS.findIndex((p) => p.id === from.value), b = Math.max(a, PERIODS.findIndex((p) => p.id === to.value));
      start = PERIODS[a].start; end = PERIODS[b].end;
    }
    const c = { subject: String(f.get('subject')).trim().slice(0, 80), days, start, end, where: String(f.get('where')).trim().slice(0, 120) };
    if (!c.subject) return;
    classes.push(c); save(classes);
    form.elements.subject.value = form.elements.where.value = '';
    render();
    ctx.toast(!c.where || place(c) ? 'Class added' : `Class added, but "${c.where}" isn't a building I know`);
  };
  $('#ttImport').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    let added = 0;
    for (const c of parseICS(await file.text())) if (!classes.some((o) => o.subject === c.subject && o.start === c.start && String(o.days) === String(c.days))) { classes.push(c); added++; }
    save(classes); render(); e.target.value = '';
    ctx.toast(added ? `Imported ${added} class${added > 1 ? 'es' : ''}` : 'No new classes found in that file');
  };
  const wipe = $('#ttClear');
  wipe.onclick = () => { // a second tap confirms
    if (wipe.dataset.sure) { classes = []; save(classes); render(); }
    const ask = !wipe.dataset.sure && classes.length;
    if (ask) wipe.dataset.sure = 1; else delete wipe.dataset.sure;
    wipe.textContent = ask ? 'Tap again to remove them all' : 'Remove all';
  };

  const fill = () => { // building suggestions for the location box
    const dl = $('#ttBuildings');
    if (dl.childElementCount || !ctx.state.data) return;
    for (const [code, [name]] of Object.entries(ctx.state.data.codes || {}).sort()) dl.append(new Option(name, code + ' '));
  };
  return { open: () => { fill(); render(); $('#schedule').hidden = false; }, render };
}
