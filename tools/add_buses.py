"""Buses: RTS stops, routes and timetable from the official GTFS feed (go-rts.com), and the
free UF Campus Connector, traced from the TAPS route maps onto the road network.

Usage: python tools/add_buses.py <gtfs_dir> data
Writes data/bus.json (loaded only when the bus panel or a stop is opened) and adds stop
start points plus route lines to data/uf.json.

bus.json: calendar {service: {days, from, to, minus[], plus[]}}, stops [{id, n, d}],
routes [{r, name, color, dirs: [{h, trips: {service: [[pattern, first departure], ...]}}]}],
patterns [[stop index, minutes after first], ...]. Times are minutes after midnight.
"""
import csv, heapq, json, math, os, sys, collections
from shapely.geometry import LineString, Point, box
from shapely.strtree import STRtree

G, OUT = sys.argv[1], sys.argv[2]
d = json.load(open(f'{OUT}/uf.json'))
lon0, lat0 = d['origin']
kx, kz = math.cos(math.radians(lat0)) * 111320.0, 110574.0
bx0, bz0, bx1, bz1 = d['bounds']
r1 = lambda v: round(v, 1)


def rd(n):
    with open(os.path.join(G, n), encoding='utf-8-sig') as f:
        return [{(k or '').strip(): (v or '').strip() for k, v in r.items() if k} for r in csv.DictReader(f)]


mins = lambda t: int(t.split(':')[0]) * 60 + int(t.split(':')[1])
trips = {t['trip_id']: t for t in rd('trips.txt')}
by = collections.defaultdict(list)
for x in rd('stop_times.txt'):
    by[x['trip_id']].append((int(x['stop_sequence']), x['stop_id'], mins(x['departure_time'] or x['arrival_time'])))
S = {}
for s in rd('stops.txt'):
    x, z = (float(s['stop_lon']) - lon0) * kx, -(float(s['stop_lat']) - lat0) * kz
    if bx0 + 15 < x < bx1 - 15 and bz0 + 15 < z < bz1 - 15:
        S[s['stop_id']] = (s['stop_name'], s['stop_desc'], x, z)
used = {sid for t, v in by.items() if t in trips for _, sid, _ in v if sid in S}
stops = sorted(used, key=lambda i: (S[i][0], i))
si = {s: i for i, s in enumerate(stops)}
stop_routes = collections.defaultdict(set)

patterns, pidx, routes = [], {}, []
shapes = collections.defaultdict(list)
for p in rd('shapes.txt'):
    shapes[p['shape_id']].append((int(p['shape_pt_sequence']), (float(p['shape_pt_lon']) - lon0) * kx, -(float(p['shape_pt_lat']) - lat0) * kz))
clip = box(bx0, bz0, bx1, bz1)
lines = []
for r in sorted(rd('routes.txt'), key=lambda r: int(r['route_short_name'])):
    dirs, geo, seen = {}, [], set()
    for tid, v in by.items():
        t = trips.get(tid)
        if not t or t['route_id'] != r['route_id']:
            continue
        v = sorted(v)
        near = [(si[s], m) for _, s, m in v if s in si]
        if not near:
            continue
        pat = tuple((s, m - near[0][1]) for s, m in near)
        if pat not in pidx:
            pidx[pat] = len(patterns)
            patterns.append([n for q in pat for n in q])
        end = 1 if v[-1][1] in si else 0   # does the trip finish inside the map?
        D = dirs.setdefault(t['direction_id'], dict(h=t['trip_headsign'], end=end, trips=collections.defaultdict(list)))
        D['trips'][t['service_id']].append([pidx[pat], near[0][1]])
        for s, _ in near:
            stop_routes[s].add(r['route_short_name'])
        if t['shape_id'] not in seen and len([1 for q in seen if q.startswith(t['route_id'] + '-')]) < 2:
            seen.add(t['shape_id'])
            pts = [(x, z) for _, x, z in sorted(shapes[t['shape_id']])]
            if len(pts) > 1:
                g = LineString(pts).intersection(clip)
                for l in ([g] if g.geom_type == 'LineString' else getattr(g, 'geoms', [])):
                    if l.geom_type == 'LineString' and l.length > 60:
                        geo.append([r1(q) for c in l.simplify(1).coords for q in c])
    if not dirs:
        continue
    for D in dirs.values():
        for k in D['trips']:
            D['trips'][k].sort(key=lambda q: q[1])
    routes.append(dict(r=r['route_short_name'], name=r['route_long_name'].replace(' To ', ' to '), color='#' + r['route_color'], dirs=[dirs[k] for k in sorted(dirs)]))
    lines.append(dict(id=r['route_short_name'], n=r['route_long_name'].replace(' To ', ' to '), col='#' + r['route_color'], p=geo))

cal = {}
DAY = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
for c in rd('calendar.txt'):
    cal[c['service_id']] = {'days': [int(c[x]) for x in DAY], 'from': c['start_date'], 'to': c['end_date'], 'minus': [], 'plus': []}
for c in rd('calendar_dates.txt'):
    e = cal.setdefault(c['service_id'], {'days': [0] * 7, 'from': '0', 'to': '0', 'minus': [], 'plus': []})
    e['plus' if c['exception_type'] == '1' else 'minus'].append(c['date'])

# ---------------- UF Campus Connector ----------------
# Waypoints were read off the TAPS route maps (pixels). Two road junctions found on both the
# picture and the road network fix the scale; the maps are north-up web Mercator.
VEH = {'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'service', 'trunk', 'pedestrian'}
adj, node_names = collections.defaultdict(dict), collections.defaultdict(set)
for r in d['roads']:
    if r['c'] not in VEH:
        continue
    p = [(r['p'][i], r['p'][i + 1]) for i in range(0, len(r['p']), 2)]
    pen = 2.2 if r['c'] in ('service', 'pedestrian') else 1
    for a, b in zip(p, p[1:]):
        a, b = (r1(a[0]), r1(a[1])), (r1(b[0]), r1(b[1]))
        w = math.dist(a, b) * pen
        adj[a][b] = adj[b][a] = min(w, adj[a].get(b, 1e9))
    if r.get('n'):
        for a in p:
            node_names[(r1(a[0]), r1(a[1]))].add(r['n'])
# keep the main connected network, so a waypoint never snaps to an isolated driveway
comp, best = set(), []
for n0 in adj:
    if n0 in comp:
        continue
    stack, group = [n0], {n0}
    while stack:
        for m in adj[stack.pop()]:
            if m not in group:
                group.add(m); stack.append(m)
    comp |= group
    if len(group) > len(best):
        best = group
nodes = list(best)
ntree = STRtree([Point(n) for n in nodes])


def junction(a, b, near=None):
    A = [n for n, s in node_names.items() if a in s]
    B = [n for n, s in node_names.items() if b in s]
    best = min(((math.dist(p, q), p) for p in A for q in B if near is None or math.dist(p, near) < 400), key=lambda t: t[0])
    if best[0] > 15:
        raise SystemExit(f'no junction {a} / {b}: {best}')
    return best[1]


def fit(c1, w1, c2, w2):
    k = math.dist(w1, w2) / math.dist(c1, c2)
    mx, mz = (w1[0] + w2[0]) / 2 - k * (c1[0] + c2[0]) / 2, (w1[1] + w2[1]) / 2 - k * (c1[1] + c2[1]) / 2
    err = math.dist((k * c1[0] + mx, k * c1[1] + mz), w1)
    return (lambda p: (k * p[0] + mx, k * p[1] + mz)), k, err


def path(a, b):
    dist, prev, q = {a: 0}, {}, [(0, a)]
    while q:
        c, n = heapq.heappop(q)
        if n == b:
            out = [b]
            while out[-1] != a:
                out.append(prev[out[-1]])
            return out[::-1]
        if c > dist[n]:
            continue
        for m, w in adj[n].items():
            if c + w < dist.get(m, 1e18):
                dist[m] = c + w; prev[m] = n
                heapq.heappush(q, (c + w, m))
    return [a, b]


J = junction
hull_bled = J('Hull Road', 'Bledsoe Drive')
mus_new = J('Museum Road', 'Newell Drive')
CONN = [
    dict(id='EW', n='Campus Connector East-West', col='#fa4616', freq=[[420, 540, '15 to 20'], [540, 1050, '10 to 15'], [1050, 1230, '15 to 25']],
         ends='SW Rec, Fraternity Row, The Hub, Sorority Row', cal=((122, 735), hull_bled, (1325, 347), mus_new),
         way=[(1900, 418), (1682, 464), (1682, 342), (1518, 340), (1325, 347), (1325, 83), (1269, 83), (1262, 135), (1022, 138), (984, 161), (798, 162),
              (690, 147), (650, 170), (645, 260), (684, 341), (550, 340), (383, 435), (357, 487), (122, 487), (122, 735), (128, 822), (184, 822), (168, 730), (357, 732), (357, 487)],
         stops=[(1777, 432), (1688, 388), (1610, 337), (1610, 346), (1470, 340), (1453, 355), (1343, 353), (1328, 284), (1315, 250), (1317, 155), (1327, 134),
                (1244, 135), (1244, 150), (1142, 131), (1142, 149), (983, 157), (976, 168), (883, 154), (881, 167), (798, 165), (724, 141), (721, 152),
                (665, 161), (643, 184), (648, 260), (518, 339), (515, 352), (351, 539), (265, 490), (140, 492), (126, 552), (126, 703), (186, 725), (308, 725), (178, 783)]),
    dict(id='C', n='Campus Connector Central', col='#e8a200', freq=[[420, 1230, '20 to 25']],
         ends='SW Rec, UF Health Shands, Reitz Union', cal=((147, 500), hull_bled, (1111, 192), mus_new),
         way=[(147, 500), (147, 300), (337, 300), (342, 374), (490, 374), (490, 437), (586, 447), (605, 476), (818, 448), (890, 412), (985, 421), (1015, 415),
              (1018, 366), (985, 260), (985, 190), (1111, 192), (1111, 118), (990, 155), (985, 190)],
         back=[(605, 476), (545, 478), (538, 500), (147, 500)],
         stops=[(167, 307), (269, 307), (154, 358), (154, 480), (205, 494), (304, 494), (451, 496), (438, 376), (605, 469), (614, 479), (815, 444), (817, 451),
                (890, 412), (965, 412), (985, 421), (1004, 394), (1018, 368), (979, 223), (986, 211), (990, 155), (1115, 138)]),
    dict(id='NS', n='Campus Connector North-South', col='#2f86d6', freq=[[420, 1230, 'about 30']],
         ends='The Hub, Garage 14, UF Health Shands, Vet Med', cal=((329, 342), J('Museum Road', 'Gale Lemerand Drive'), (735, 40), J('West University Avenue', 'Southwest 13th Street')),
         way=[(355, 178), (535, 178), (537, 40), (358, 40), (338, 122), (355, 178), (355, 262), (330, 300), (330, 575), (340, 708), (298, 728), (302, 880)],
         back=[(330, 575), (365, 561), (480, 565), (484, 478), (436, 475)],
         stops=[(351, 82), (541, 101), (515, 187), (437, 187), (360, 198), (349, 221), (337, 299), (333, 402), (325, 416), (333, 428), (321, 449), (322, 554), (331, 554),
                (364, 561), (445, 560), (454, 565), (480, 534), (490, 507), (344, 707), (337, 711), (302, 737), (298, 733), (305, 796), (298, 796), (291, 891)]),
]
known = [(sid, S[sid][2], S[sid][3]) for sid in S]
conn, extra = [], {}
for c in CONN:
    f, k, err = fit(*c['cal'])
    near_node = lambda p: nodes[int(ntree.nearest(Point(f(p))))]
    geo, worst = [], 0
    for w in [c['way']] + ([c['back']] if c.get('back') else []):
        pts = [near_node(p) for p in w]
        out = [pts[0]]
        for a, b in zip(pts, pts[1:]):
            if a != b:
                leg = path(a, b)
                L = sum(math.dist(p, q) for p, q in zip(leg, leg[1:]))
                worst = max(worst, L / max(40, math.dist(a, b)))
                out += leg[1:]
        geo.append([v for p in LineString(out).simplify(0.8).coords for v in (r1(p[0]), r1(p[1]))])
    ids, new = [], 0
    for p in c['stops']:
        x, z = f(p)
        if not (bx0 < x < bx1 and bz0 < z < bz1):
            continue
        best = min(known, key=lambda q: math.hypot(q[1] - x, q[2] - z))
        dd = math.hypot(best[1] - x, best[2] - z)
        if dd < 45:
            sid = best[0]
        else:   # a stop only the Connector uses
            new += 1
            sid = next((e for e, v in extra.items() if math.hypot(v[0] - x, v[1] - z) < 30), None)
            if sid is None:
                sid = f'UF{len(extra) + 1}'
                extra[sid] = (x, z)
        if sid not in ids:
            ids.append(sid)
    print(c['id'], f'scale {k:.3f} m/px, fit error {err:.0f} m, worst detour {worst:.1f}x, stops {len(ids)}, not in RTS feed {new}')
    conn.append(dict(id=c['id'], n=c['n'], col=c['col'], ends=c['ends'], freq=c['freq'], stops=ids))
    lines.append(dict(id=c['id'], n=c['n'], col=c['col'], p=geo, cc=1))

roadgeo = [(LineString(list(zip(r['p'][0::2], r['p'][1::2]))), r) for r in d['roads'] if r['c'] in VEH]
rtree = STRtree([g for g, _ in roadgeo])
for sid, (x, z) in extra.items():
    near = sorted((roadgeo[int(i)] for i in rtree.query(Point(x, z).buffer(80)) if roadgeo[int(i)][1].get('n')), key=lambda t: t[0].distance(Point(x, z)))
    S[sid] = ('Campus Connector stop, ' + (near[0][1]['n'] if near else 'campus'), '', x, z)
    stops.append(sid); si[sid] = len(stops) - 1
for c in conn:
    for s in c['stops']:
        if s not in si:
            stops.append(s); si[s] = len(stops) - 1
        stop_routes[si[s]].add(c['id'])
    c['stops'] = [si[s] for s in c['stops']]

# ---------------- start points at stops ----------------
walk = STRtree([g for g, _ in roadgeo])
polys = None
d['spawns'] = [s for s in d['spawns'] if s['t'] != 'stop']
d['stops'] = []
cc_first = lambda rs: sorted(rs, key=lambda r: (r not in ('EW', 'C', 'NS'), int(r) if r.isdigit() else 0))
for i, sid in enumerate(stops):
    n, desc, x, z = S[sid]
    q = Point(x, z)
    i0 = min((int(j) for j in rtree.query(q.buffer(60))), key=lambda j: roadgeo[j][0].distance(q), default=None)
    px, pz, yaw = x, z, 0
    if i0 is not None:
        g, r = roadgeo[i0]
        o = g.interpolate(g.project(q))
        dx, dz = x - o.x, z - o.y
        l = math.hypot(dx, dz)
        if l < 0.3:
            a, b = g.interpolate(max(0, g.project(q) - 1)), g.interpolate(g.project(q) + 1)
            dx, dz = -(b.y - a.y), b.x - a.x
            l = math.hypot(dx, dz) or 1
        off = r['w'] / 2 + 1.6          # the pole stands just behind the curb
        px, pz = o.x + dx / l * off, o.y + dz / l * off
        yaw = math.atan2(-dx, -dz)       # faces the road
    rs = cc_first(stop_routes[i])
    d['stops'].append([r1(px), r1(pz), round(yaw, 2), i])
    # stand a few steps back from the pole, looking at it and the road
    sx, sz = px - math.sin(yaw) * 2.2, pz - math.cos(yaw) * 2.2
    d['spawns'].append(dict(n=n, t='stop', x=r1(sx), z=r1(sz), yaw=round(math.atan2(-(px - sx), -(pz - sz)), 3), tx=r1(px), tz=r1(pz), st=i, rt=rs, **({'ds': desc} if desc else {})))
d['lines'] = lines
json.dump(d, open(f'{OUT}/uf.json', 'w'), separators=(',', ':'), ensure_ascii=False)
info = {k: v for k, v in rd('feed_info.txt')[0].items()}
bus = dict(feed=dict(start=info.get('feed_start_date'), end=info.get('feed_end_date')), calendar=cal, patterns=patterns, routes=routes, connector=conn,
           stops=[dict(id=s, n=S[s][0], d=S[s][1], r=cc_first(stop_routes[i])) for i, s in enumerate(stops)])
json.dump(bus, open(f'{OUT}/bus.json', 'w'), separators=(',', ':'), ensure_ascii=False)
print('stops', len(stops), 'routes', len(routes), 'patterns', len(patterns), 'bus.json', os.path.getsize(f'{OUT}/bus.json') // 1024, 'KB, uf.json', os.path.getsize(f'{OUT}/uf.json') // 1024, 'KB')
