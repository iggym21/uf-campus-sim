"""UF's own map layers: dining, libraries, gyms, printers, restrooms, bike racks, fix-it
stands, blue light phones, AEDs, accessible entrances, classrooms and parking zones.

Usage: python tools/add_campus.py <uf_dir> <raw_dir> data/uf.json
uf_dir holds the GeoJSON files served from https://campusmap.ufl.edu/assets/.
Run after add_parks.py and before refine_pois.py. Re-running is safe.
"""
import json, math, re, sys, collections, random
import pyarrow.parquet as pq
from shapely import wkb
from shapely.geometry import Point, Polygon, LineString, shape
from shapely.ops import transform, unary_union
from shapely.strtree import STRtree

UF, RAW, OUT = sys.argv[1:4]
d = json.load(open(OUT))
lon0, lat0 = d['origin']
kx, kz = math.cos(math.radians(lat0)) * 111320.0, 110574.0
P = lambda lon, lat, z=None: ((lon - lon0) * kx, -(lat - lat0) * kz)
bx0, bz0, bx1, bz1 = d['bounds']
in_map = lambda x, z: bx0 < x < bx1 and bz0 < z < bz1
r1 = lambda v: round(v, 1)
ring = lambda p: Polygon(list(zip(p[0::2], p[1::2]))).buffer(0)
polys = [ring(b['p']) for b in d['buildings']]
tree = STRtree(polys)
name_by_num = {}
for b in d['buildings']:
    if b.get('d') and b.get('n'):
        name_by_num.setdefault(b['d'], b['n'])


def layer(name):
    out = []
    for f in json.load(open(f'{UF}/{name}.json'))['features']:
        if not f.get('geometry') or f['geometry']['type'] != 'Point':
            continue
        x, z = P(*f['geometry']['coordinates'][:2])
        if in_map(x, z):
            out.append((f['properties'], x, z))
    return out


def inside_building(x, z):
    q = Point(x, z)
    return next((int(i) for i in tree.query(q) if polys[int(i)].contains(q) and not d['buildings'][int(i)].get('cp')), None)


# ---- places: on campus, UF's list replaces the general places data ----
DROP_ON_CAMPUS = {'cafe', 'food', 'fastfood', 'convenience', 'library', 'gym', 'books', 'atm', 'health', 'post', 'supermarket', 'pharmacy', 'bar'}
NOT_SHOPS = re.compile(r'^(target copy|columbia care|layne performance|peach gainesville|orange?theory.*office|uf health dermatology.*|kava.*|closed|map and imagery library|library east)$', re.I)
uni = [polys[i] for i, b in enumerate(d['buildings']) if b.get('d')]
utree = STRtree(uni)


def on_campus(x, z):
    q = Point(x, z)
    if len([i for i in utree.query(q.buffer(12)) if uni[int(i)].distance(q) < 12]):
        return True
    # between the main roads around campus
    return -2650 < x < 330 and -340 < z < 760


keep = []
for p in d['pois']:
    if p.get('uf') or NOT_SHOPS.match(p['n']):
        continue
    if p['c'] in DROP_ON_CAMPUS and on_campus(p['x'], p['z']) and not (p['c'] == 'pharmacy' and 'Uf Health Pharmacy' in p['n'].title()):
        continue
    p['n'] = re.sub(r'\bUf\b', 'UF', p['n'])
    p['n'] = re.sub(r'\bCvs\b', 'CVS', p['n'])
    keep.append(p)
pois = keep


def add(n, c, x, z, a=None, **kw):
    r = dict(n=n, c=c, x=r1(x), z=r1(z), uf=1, **kw)
    if a:
        r['a'] = a
    pois.append(r)


HALLS = {'The Eatery', 'The Food Hall'}
COFFEE = re.compile(r'starbucks|coffee|cafe|café|blenz|einstein|beans|boba|paper bag|gelati|shake smart', re.I)
FAST = re.compile(r'subway|panda|chick|sonic|firehouse|true burger|baba|mac shack|melt lab', re.I)
for pr, x, z in layer('campus_dining'):
    place = re.sub(r'\s+', ' ', pr['NAME']).strip()
    place = {'Hub': 'The Hub', 'DSIT': 'Malachowsky Hall', 'Reitz Student Union': 'Reitz Union', 'R. C. Beaty Commons': 'Beaty Commons'}.get(place, place)
    for o in [t.strip() for t in pr['Locations'].split(',') if t.strip()]:
        o = {'Cameillia Court Café': 'Camellia Court Café', 'Chick-Fil-A': 'Chick-fil-A'}.get(o, o)
        c = 'dining' if o in HALLS else 'convenience' if 'Market' in o else 'fastfood' if FAST.search(o) else 'cafe' if COFFEE.search(o) else 'food'
        if place == 'Shands Teaching Hospital':
            place = 'UF Health Shands Hospital'
        nm = f'{o}, {place}' if o in ('The Market',) else {'The Eatery': 'The Eatery at Broward Hall', 'The Food Hall': 'The Food Hall at Gator Corner'}.get(o, o)
        add(nm, c, x, z, place, off=1)
for pr, x, z in layer('libraries'):
    add(pr['name'].replace('(East)', '').strip(), 'library', x, z, off=1)
add('Health Science Center Library', 'library', *next((s['tx'], s['tz']) for s in d['spawns'] if s.get('ab') == 'COMM'), a='Communicore Building', off=1)
for pr, x, z in layer('rec_fitness'):
    add(pr['NAME'].replace('Recreational', 'Rec'), 'gym', x, z, 'UF RecSports')
for pr, x, z in layer('health_wellness'):
    n = pr['NAME'].replace(' Health Promotion Services', '')
    add(n, 'health', x, z, {'GatorWell': 'Health promotion services'}.get(n))
for pr, x, z in layer('atm_locations'):
    add(f"{(pr.get('Provider') or 'ATM').strip()} ATM", 'atm', x, z, (pr['Name'] or '').strip())
for pr, x, z in layer('printers'):
    add('Printing: ' + re.sub(r'\s+', ' ', pr['NAME']).strip(), 'print', x, z, (pr.get('DESCRIPTIO') or '').strip() or None)
for f, n, c in (('ss_bookstore', None, 'books'), ('ss_ufpd', None, 'police'), ('ss_hub', 'The Hub student services', 'service'),
                ('ss_registrar', None, 'service'), ('ss_disability', None, 'service'), ('ss_dso', None, 'service'),
                ('ss_taps', 'TAPS (Transportation and Parking Services)', 'service'), ('ss_field_fork', None, 'service')):
    for pr, x, z in layer(f):
        add(n or pr['NAME'], c, x, z)
for pr, x, z in layer('fix_it_stations'):
    add(pr['RackID'].replace('Fix-It', 'bike fix-it stand').strip(), 'bike', x, z)
rooms = collections.defaultdict(list)
for lay, kind in (('restrooms_unisex', 'unisex'), ('restrooms_family', 'family')):
    for pr, x, z in layer(lay):
        rooms[pr['bldg']].append((pr['room'], x, z, kind))
for num, rs in rooms.items():
    x, z = sum(r[1] for r in rs) / len(rs), sum(r[2] for r in rs) / len(rs)
    names = sorted({r[0] for r in rs if r[0]})
    fam = any(r[3] == 'family' for r in rs)
    b = name_by_num.get(num)
    if not b:
        continue
    add(f'Single-stall restrooms, {b}', 'toilets', x, z, ('Room ' if len(names) == 1 else 'Rooms ') + ', '.join(names[:8]) + (' and more' if len(names) > 8 else '') + ('; family restroom' if fam else ''), off=1)
d['pois'] = pois

# ---- furniture: bike racks from UF, blue light phones ----
furn = [f for f in d['furn'] if f[0] != 'E']
racks = [(x, z) for pr, x, z in layer('bike_racks')]
rt = STRtree([Point(*r) for r in racks])
furn = [f for f in furn if not (f[0] == 'k' and (len(f) > 4 or len(rt.query(Point(f[1], f[2]).buffer(25)))))]
walk = [LineString(list(zip(r['p'][0::2], r['p'][1::2]))) for r in d['roads']]
wtree = STRtree(walk)


def yaw_to_path(x, z):
    q = Point(x, z)
    near = wtree.query(q.buffer(20))
    if not len(near):
        return 0.0
    ln = min((walk[int(i)] for i in near), key=lambda l: l.distance(q))
    o = ln.interpolate(ln.project(q))
    return round(math.atan2(o.x - x, o.y - z), 2)


for x, z in racks:
    if inside_building(x, z) is None:
        furn.append(['k', r1(x), r1(z), yaw_to_path(x, z), 1])
phones = []
for pr, x, z in layer('blue_phones'):
    if inside_building(x, z) is None and not any(math.hypot(x - a, z - b) < 8 for a, b in phones):
        phones.append((x, z))
        furn.append(['E', r1(x), r1(z), yaw_to_path(x, z)])
d['furn'] = furn
d['phones'] = [v for p in phones for v in (r1(p[0]), r1(p[1]))]

# ---- accessible entrances: UF's ADA entrance points that sit on their building's wall ----
by_num = collections.defaultdict(list)
for i, b in enumerate(d['buildings']):
    if b.get('d'):
        by_num[b['d']].append(polys[i])
doors = collections.defaultdict(list)
for pr, x, z in layer('ada_entrances'):
    num, q = pr.get('BLDGNO'), Point(x, z)
    if num in by_num and min(g.exterior.distance(q) if g.geom_type == 'Polygon' else g.boundary.distance(q) for g in by_num[num]) < 4:
        if not any(math.hypot(x - a, z - b) < 5 for a, b in doors[num]):
            doors[num].append((r1(x), r1(z)))
d['doors'] = {k: [v for p in ps for v in p] for k, ps in doors.items() if ps}
print('accessible entrances', sum(map(len, doors.values())), 'in', len(d['doors']), 'buildings')

# ---- parking zones ----
ZONES = {'Orange': 'orange', 'Blue': 'blue', 'Orange/Blue': 'orangeblue', 'Green': 'green', 'Park and Ride/Student Green': 'green',
         'Red One': 'red1', 'Red': 'red', 'Gold/Silver': 'gold', 'Staff Commuter': 'staff', 'Any Permit': 'any', 'Any Permit*': 'anyx',
         'APXR': 'anyx', 'Brown 2': 'brown2', 'Brown 3': 'brown3', 'Brown 3 XOB': 'brown3', 'Green/Brown': 'greenbrown', 'Visitor': 'visitor',
         'Reserved': 'reserved', 'Service': 'service', 'Service XOB': 'service', 'Med Res': 'medres', 'Shands South': 'reserved', 'Carpool': 'carpool', 'Brown': 'brown2'}
ROMAN = {'I': 1, 'II': 2, 'III': 3, 'IV': 4, 'V': 5, 'VI': 6, 'VII': 7, 'VIII': 8, 'IX': 9, 'X': 10, 'XI': 11, 'XII': 12, 'XIII': 13}
parking, lots = [], []
for f in json.load(open(f'{UF}/parking.json'))['features']:
    g = transform(P, shape(f['geometry'])).buffer(0)
    pr = f['properties']
    z = ZONES.get((pr.get('ZONE_DES') or '').strip())
    if not z:
        print('  unknown zone', pr.get('ZONE_DES'))
        continue
    for pg in getattr(g, 'geoms', [g]):
        if pg.geom_type != 'Polygon' or pg.area < 25:
            continue
        c = pg.representative_point()
        if not in_map(c.x, c.y):
            continue
        pg = pg.simplify(0.6)
        n = re.sub(r'\s+', ' ', pr.get('FAC_NAME') or '').strip()
        n = re.sub(r'\s*-\s*(OR|BL|GR|GS|RD|RS|AD|AP|VS|R1|ADX|ADXR|BR|BW|OBX|GBR|ORB|Red 1.*|Green)\d*(_\d)?$', '', n)
        m = re.match(r'^Garage (\w+)', n)
        gar = bool(m) or 'Garage' in n
        if m:
            n = 'Garage %s' % ROMAN.get(m.group(1), m.group(1))
        n = n.replace('Parking', '').strip() or 'Lot'
        rec = dict(z=z, n=n, x=r1(c.x), y=r1(c.y), p=[r1(v) for xy in list(pg.exterior.coords)[:-1] for v in xy])
        if gar:
            rec['g'] = 1
        parking.append(rec)
        if not gar:
            lots.append(pg)
d['parking'] = parking
print('parking', collections.Counter(p['z'] for p in parking))

# ---- surface lots as asphalt, with marked stalls along the aisles ----
t = pq.read_table(f'{RAW}/infrastructure.parquet', columns=['class', 'geometry']).to_pylist()
for r in t:
    if r['class'] == 'parking':
        g = transform(P, wkb.loads(r['geometry']))
        for pg in getattr(g, 'geoms', [g]):
            if pg.geom_type == 'Polygon' and in_map(pg.centroid.x, pg.centroid.y) and pg.area > 60:
                lots.append(pg.buffer(0))
footprints = unary_union([p for p, b in zip(polys, d['buildings']) if not b.get('cp')])
lot = unary_union([l.buffer(0.4) for l in lots]).buffer(-0.4).difference(footprints.buffer(0.5))
d['areas'] = [a for a in d['areas'] if a['c'] != 'lot']
for pg in getattr(lot, 'geoms', [lot]):
    if pg.geom_type != 'Polygon' or pg.area < 60:
        continue
    pg = pg.simplify(0.4)
    a = dict(c='lot', p=[r1(v) for xy in list(pg.exterior.coords)[:-1] for v in xy])
    holes = [[r1(v) for xy in list(h.coords)[:-1] for v in xy] for h in pg.interiors if Polygon(h).area > 12]
    if holes:
        a['o'] = holes
    d['areas'].append(a)
rnd = random.Random(7)
stalls, taken = [], collections.defaultdict(list)
plot = [p for p in getattr(lot, 'geoms', [lot]) if p.area > 250]
ltree = STRtree(plot)
roads_by_lot = [r for r in d['roads'] if r['c'] in ('service', 'residential', 'unclassified', 'tertiary')]
road_u = STRtree([LineString(list(zip(r['p'][0::2], r['p'][1::2]))) for r in roads_by_lot])
for r in roads_by_lot:
    if r['c'] != 'service':
        continue
    ln = LineString(list(zip(r['p'][0::2], r['p'][1::2])))
    s = 1.5
    while s < ln.length - 1:
        a, b = ln.interpolate(max(0, s - .5)), ln.interpolate(min(ln.length, s + .5))
        ux, uz = b.x - a.x, b.y - a.y
        l = math.hypot(ux, uz) or 1
        ux, uz = ux / l, uz / l
        c = ln.interpolate(s)
        for side in (1, -1):
            nx, nz = -uz * side, ux * side
            cx, cz = c.x + nx * 5.8, c.y + nz * 5.8
            box = Polygon([(cx + ux * i * 1.3 + nx * j * 2.5, cz + uz * i * 1.3 + nz * j * 2.5) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
            if not any(plot[int(i)].contains(box) for i in ltree.query(box)):
                continue
            if any(road_u.geometries[int(i)].distance(box) < 1.6 for i in road_u.query(box.buffer(1.6))):
                continue
            key = (int(cx // 6), int(cz // 6))
            if any(math.hypot(cx - q[0], cz - q[1]) < 2.5 for i in (-1, 0, 1) for j in (-1, 0, 1) for q in taken[(key[0] + i, key[1] + j)]):
                continue
            taken[key].append((cx, cz))
            stalls += [r1(cx), r1(cz), round(math.atan2(nx, nz), 2), 1 if rnd.random() < 0.55 else 0]
        s += 2.7
d['stalls'] = stalls
print('lot areas', sum(a['c'] == 'lot' for a in d['areas']), 'stalls', len(stalls) // 4, 'blue phones', len(phones), 'bike racks', len(racks))
print('places', collections.Counter(p['c'] for p in d['pois']))
# trees never stand in a car park
pl = unary_union(plot).buffer(0)
from shapely.prepared import prep
pp = prep(pl.buffer(-1))
tr = d['trees']
d['trees'] = [v for i in range(0, len(tr), 2) if not pp.contains(Point(tr[i], tr[i + 1])) for v in tr[i:i + 2]]
json.dump(d, open(OUT, 'w'), separators=(',', ':'), ensure_ascii=False)
