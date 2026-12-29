// Next departures from the published RTS timetable (data/bus.json, made by tools/add_buses.py).
// These are scheduled times, not live positions. All clock work is in Gainesville time, so it
// is right even when the person using the sim is somewhere else.
const FMT = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

export function gainesvilleNow(date = new Date()) {
  const p = Object.fromEntries(FMT.formatToParts(date).map((x) => [x.type, x.value]));
  return { ymd: p.year + p.month + p.day, dow: new Date(Date.UTC(+p.year, +p.month - 1, +p.day)).getUTCDay(), min: +p.hour * 60 + +p.minute };
}
export function addDays(now, n) {
  const d = new Date(Date.UTC(+now.ymd.slice(0, 4), +now.ymd.slice(4, 6) - 1, +now.ymd.slice(6) + n));
  return { ymd: d.toISOString().slice(0, 10).replace(/-/g, ''), dow: d.getUTCDay(), min: 0 };
}
export function clock(min) {
  const m = ((Math.round(min) % 1440) + 1440) % 1440, h = Math.floor(m / 60);
  return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

export class BusTimes {
  constructor(data) { this.d = data; }

  runs(service, day) {
    const c = this.d.calendar[service];
    if (!c) return false;
    if (c.plus.includes(day.ymd)) return true;
    return !c.minus.includes(day.ymd) && day.ymd >= c.from && day.ymd <= c.to && !!c.days[day.dow];
  }
  get expired() { return gainesvilleNow().ymd > this.d.feed.end; }

  // every trip on a day as { route, dir, pattern: [stop, minutes, …], start }
  trips(day) {
    if (this._k === day.ymd) return this._t;
    const out = [];
    for (const route of this.d.routes) for (const dir of route.dirs) for (const [svc, list] of Object.entries(dir.trips)) {
      if (!this.runs(svc, day)) continue;
      for (const [pi, start] of list) out.push({ route, dir, pattern: this.d.patterns[pi], start });
    }
    this._k = day.ymd;
    return (this._t = out);
  }

  // next departures from a stop: [{ r, col, to, min }] sorted by time
  departures(stop, now, n = 6, horizon = 180) {
    const out = [];
    for (const { route, dir, pattern, start } of this.trips(now)) {
      for (let i = 0; i < pattern.length; i += 2) {
        if (pattern[i] !== stop || (i === pattern.length - 2 && dir.end)) continue;
        const t = start + pattern[i + 1];
        if (t >= now.min && t <= now.min + horizon) out.push({ r: route.r, col: route.color, to: dir.h, min: t });
      }
    }
    out.sort((a, b) => a.min - b.min);
    // the same bus can call twice at a loop end; keep one line per route, direction and minute
    const seen = new Set();
    return out.filter((d) => { const k = d.r + d.to + d.min; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, n);
  }

  // Campus Connector lines at a stop, with the published frequency for this time of day
  connector(stop, now) {
    const open = this.runs('Weekday', now) || (now.dow > 0 && now.dow < 6 && !this.runs('Weekday', now) ? null : false);
    return this.d.connector.filter((c) => c.stops.includes(stop)).map((c) => {
      const f = c.freq.find(([a, b]) => now.min >= a && now.min < b);
      return { ...c, now: open === true ? (f ? `Every ${f[2]} min`.replace('Every about', 'About every') : 'Not running now') : open === null ? 'Check with RTS: UF break or holiday' : 'Weekdays only' };
    });
  }

  // Best single ride between two places. stopsNear(x, z) gives [{ i, walk (minutes) }]
  plan(from, to, now) {
    const A = new Map(from.map((s) => [s.i, s.walk])), Z = new Map(to.map((s) => [s.i, s.walk]));
    let best = null;
    for (const { route, dir, pattern, start } of this.trips(now)) {
      if (start > now.min + 120) continue;
      for (let i = 0; i < pattern.length - 2; i += 2) {
        if (!A.has(pattern[i])) continue;
        const dep = start + pattern[i + 1];
        if (dep < now.min + A.get(pattern[i]) || dep > now.min + 90) continue;
        for (let j = i + 2; j < pattern.length; j += 2) {
          if (!Z.has(pattern[j])) continue;
          const arr = start + pattern[j + 1], end = arr + Z.get(pattern[j]);
          if (!best || end < best.end || (end === best.end && A.get(pattern[i]) < best.walkOn)) best = { r: route.r, col: route.color, to: dir.h, on: pattern[i], off: pattern[j], dep, arr, end, walkOn: A.get(pattern[i]), walkOff: Z.get(pattern[j]) };
        }
      }
    }
    return best;
  }
}
