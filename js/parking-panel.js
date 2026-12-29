// The Parking drawer: pick the permit you hold, see where it lets you park and how far that is.
import { ZONES, PERMITS } from './parking.js';

const KEY = 'ufCampusSim.permit.v1';

export function initParking(ctx) {
  const { $, state } = ctx;
  const sel = $('#permit');
  for (const p of PERMITS) sel.append(new Option(p.n, p.id));
  try { const k = localStorage.getItem(KEY); if (PERMITS.some((p) => p.id === k)) sel.value = k; } catch { /* private mode */ }
  const permit = () => PERMITS.find((p) => p.id === sel.value) || PERMITS[0];
  const all = () => (state.data.parking || []).map((l) => (l.col ? l : Object.assign(l, { col: ZONES[l.z].c })));
  const lots = () => { const z = permit().zones; return z ? all().filter((l) => z.includes(l.z)) : all(); };

  function render() {
    if (!state.data) return;
    const p = permit(), wp = state.waypoint, ref = wp && !wp.lot ? wp : state.pos;
    $('#permitWho').textContent = p.who + (wp && !wp.lot ? ` Sorted by the walk to ${wp.n}.` : '');
    const list = lots().map((l) => ({ l, d: Math.hypot(l.x - ref.x, l.y - ref.z) })).sort((a, b) => a.d - b.d);
    $('#parkList').replaceChildren(...list.slice(0, 25).map(({ l, d }) => {
      const li = document.createElement('li'), i = document.createElement('i'), div = document.createElement('div');
      i.style.background = l.col;
      const a = document.createElement('span'); a.textContent = (l.n || 'Unnamed lot') + (l.g && !/garage/i.test(l.n || '') ? ' garage' : '');
      const b = document.createElement('small'); b.textContent = ZONES[l.z].n;
      const em = document.createElement('em'); em.textContent = ctx.fmtDist(d * 1.25);
      div.append(a, b); li.append(i, div, em);
      li.onclick = () => { ctx.setWaypoint({ n: `${a.textContent} (${ZONES[l.z].n})`, x: l.x, z: l.y, lot: true }); ctx.toast('Destination set: ' + a.textContent); if (ctx.touch) ctx.closePanels(); };
      return li;
    }));
  }
  sel.onchange = () => { try { localStorage.setItem(KEY, sel.value); } catch { /* private mode */ } render(); };
  $('#parkMap').onclick = () => { state.layers.park = true; state.layers.bus.clear(); ctx.showMap(); };

  const inside = (p, x, z) => { let r = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > z) !== (p[j + 1] > z) && x < ((p[j] - p[i]) * (z - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) r = !r; return r; };
  return {
    open: render, lots,
    at: (x, z) => (state.data.parking || []).find((l) => inside(l.p, x, z)),
    legend: () => [...new Set(lots().map((l) => l.z))].map((z) => [ZONES[z].c, ZONES[z].n]),
  };
}
