"""Turn raw Overture Maps parquet files into the compact JSON worlds the sim loads.

Usage: python tools/build_data.py <raw_dir> <uf_dir> <out_dir>

raw_dir must hold building.parquet, segment.parquet, land_use.parquet,
water.parquet, land.parquet, infrastructure.parquet and place.parquet,
as written by tools/fetch_overture.py. uf_dir holds buildings.json, the building
index from campusmap.ufl.edu (see tools/README.md), which supplies official building
numbers, names and the abbreviations used on class schedules.

Coordinates in the output are metres from each campus origin:
x = east, z = south (so -z is north, matching three.js conventions).
"""
import json, math, re, sys, os
import pyarrow.parquet as pq
from shapely import wkb
from shapely.geometry import Polygon, MultiPolygon, LineString, Point, box
from shapely.geometry.polygon import orient
from shapely.strtree import STRtree

RAW, UF, OUT = sys.argv[1], sys.argv[2], sys.argv[3]

CAMPUSES = {
    'uf': dict(
        title='Gainesville',
        origin=(-82.34325, 29.64880),          # Century Tower
        bounds=(-82.3740, 29.6330, -82.3310, 29.6570),
        default_spawn='Century Tower',
    ),
}

# Heights in metres for buildings whose automatic height estimate is clearly wrong.
HEIGHTS = [
    (r'^Exactech Arena', 25), (r'Shands Cancer Hospital', 38), (r'Heart & Vascular', 38),
    (r"^UF Health Shands Hospital", 34), (r'^Marston Science', 22), (r'^Library West$', 21),
    (r'Garage', 13), (r'^Baughman Center$', 15), (r'^Malachowsky', 32), (r'^Smathers Library', 17),
    (r'^University Auditorium', 19), (r'^Dental Science', 45), (r'^Bat House', 7),
    (r'^The Hub$', 9), (r"^Roberts' Stadium Club", 32),
]
UNLIST = re.compile(r'^usda|trailer|substation|clarifier|chlorine|nutrient|sludge|kennel|barn\b|modular|bridge|walkways|covered|annex building|energy plant|concession|batting|bullpen|pot washing|soil bin|temporary|heliport|agricultural department|reclaimed|electrical shop|kiln|greenhouse|shade ?house|polyhouse|chiller|chilled|generator|storage|lift station|lab annex|'
                    r'equipment|drying|waste|pump|cooling|transmitter|workshop|^GE?H?T?\d+$|field lab|warehouse|shed\b|'
                    r'garage|locker|bus shelter|restroom|housing service|mechanics|cart |digester|linen|scoreboard|press ?box|bleacher|bat house$', re.I)

ROAD_W = dict(motorway=14, trunk=13, primary=12, secondary=10, tertiary=8,
              residential=7, unclassified=6, living_street=5, service=4,
              pedestrian=5, footway=2.4, path=2.2, cycleway=2.4, steps=2.4,
              track=3, unknown=4)

GREEN = {'grass', 'garden', 'park', 'recreation_ground', 'village_green', 'meadow',
         'cemetery', 'grave_yard', 'golf_course', 'playground', 'dog_park', 'flowerbed',
         'nature_reserve', 'forest', 'wood', 'scrub', 'heath', 'fairway', 'green', 'tee',
         'shrubbery', 'grassland', 'wetland', 'species_management_area'}
WOODS = {'forest', 'wood', 'nature_reserve', 'wetland'}
PITCH = {'pitch'}
PAVED = {'pedestrian', 'plaza', 'parking', 'square'}


def load(name):
    return pq.read_table(os.path.join(RAW, name + '.parquet')).to_pylist()


def projector(origin):
    lon0, lat0 = origin
    kx = math.cos(math.radians(lat0)) * 111320.0
    kz = 110574.0
    return (lambda lon, lat: ((lon - lon0) * kx, -(lat - lat0) * kz)), kx, kz


def proj_geom(g, P):
    import shapely
    import numpy as np
    return shapely.transform(g, lambda a: np.column_stack(P(a[:, 0], a[:, 1])))


def r1(v):
    return round(v, 1)


def ring(coords):
    pts = list(coords)[:-1]
    out = []
    for x, z in pts:
        out += [r1(x), r1(z)]
    return out


GREEK = dict(zip('ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ', 'Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lambda Mu Nu Xi Omicron Pi Rho Sigma Tau Upsilon Phi Chi Psi Omega'.split()))
RENAME = {'Building #%d' % i: 'Honors Village Building %d' % i for i in range(1, 6)}
RENAME.update({'Antevy Hall': 'Antevy Hall (Architecture)', 'Swiming & Diving Complex': "O'Connell Center Pool", 'Exactech Arena': "Exactech Arena (O'Connell Center)",
               '1329 Building UF Health': '1329 Building (UF Health)', 'HPNP Building': 'HPNP Building (Health Professions, Nursing, Pharmacy)',
               'Beaty Tower A': 'Beaty Towers West', 'Beaty Tower B': 'Beaty Towers East', 'Beaty Storage Bulding': 'Beaty Storage Building',
               'Beaty Towers': 'Bus Shelter at Beaty Towers', 'Honors Village Building 5': 'Honors Village Learning Commons'})


def map_name(x):
    """Map name, with Greek-letter houses spelled out so they can be searched on any keyboard."""
    n = name_of(x)
    if not n:
        return None
    first = n.split(' ')[0]
    if len(first) >= 2 and all(c in GREEK for c in first):
        return ' '.join([' '.join(GREEK[c] for c in first)] + n.split(' ')[1:])
    return RENAME.get(n, n)


def name_of(x):
    n = x.get('names')
    return (n or {}).get('primary') if n else None


def building_kind(cls, name, is_uni):
    if is_uni:
        return 'uni'
    if cls in ('apartments', 'residential', 'dormitory', 'house', 'detached', 'terrace',
               'semidetached_house', 'college', 'hotel'):
        return 'res'
    if cls in ('commercial', 'retail', 'office', 'supermarket', 'kiosk'):
        return 'com'
    if cls in ('church', 'chapel', 'cathedral', 'hospital', 'school', 'library', 'civic',
               'government', 'public', 'train_station', 'transportation', 'museum', 'religious', 'stadium', 'grandstand'):
        return 'civic'
    if cls in ('industrial', 'warehouse', 'service', 'shed', 'garage', 'garages', 'roof',
               'parking', 'shelter', 'hut', 'carport', 'greenhouse', 'barn', 'farm_auxiliary'):
        return 'util'
    return 'gen'


def guess_height(x, kind):
    h = x.get('height')
    f = x.get('num_floors')
    if h and h > 1:
        if f and h < f * 2.6:
            return f * 3.5 + 1  # height tag clearly too low for the floor count
        return min(h, 320)
    if f:
        return f * 3.5 + 1
    return dict(uni=13, res=10, com=12, civic=12, util=5, gen=9)[kind]


POI_RULES = [
    # (category id, test function on (basic, primary, hierarchy, name))
    ('convenience', lambda b, p, h, n: b == 'convenience_store' or '7-eleven' in n or 'circle k' in n),
    ('supermarket', lambda b, p, h, n: p in ('supermarket', 'grocery_store', 'asian_grocery_store')
     or any(k in n for k in ('publix', 'aldi', 'trader joe', 'target'))),
    ('pharmacy', lambda b, p, h, n: b == 'pharmacy_and_drug_store' or n.startswith(('cvs', 'walgreens'))),
    ('atm', lambda b, p, h, n: b in ('atm', 'bank_or_credit_union')),
    ('post', lambda b, p, h, n: p == 'post_office' or 'ups store' in n or 'usps' in n),
    ('cafe', lambda b, p, h, n: b in ('cafe', 'coffee_shop')),
    ('fastfood', lambda b, p, h, n: b in ('fast_food_restaurant',)),
    ('food', lambda b, p, h, n: b in ('restaurant', 'casual_eatery')),
    ('library', lambda b, p, h, n: b == 'library' and p == 'library'),
    ('books', lambda b, p, h, n: b == 'books_music_and_video_store'),
    ('gym', lambda b, p, h, n: b in ('gym', 'fitness_studio', 'swimming_pool')),
    ('health', lambda b, p, h, n: p in ('emergency_room', 'urgent_care_clinic')),
    ('bar', lambda b, p, h, n: b in ('bar', 'pub')),
    ('police', lambda b, p, h, n: b == 'police_station'),
]
POI_MIN_CONF = dict(convenience=0.7, supermarket=0.9, pharmacy=0.8, atm=0.85, post=0.75,
                    cafe=0.9, fastfood=0.9, food=0.92, library=0.8, books=0.85, gym=0.85,
                    health=0.85, bar=0.93, police=0.6)
POI_CAP = dict(food=170, cafe=110, bar=50, fastfood=60)
BAD_NAME = re.compile(r'^(\d+ \w+ +street|gator dining.*|uf .*dining.*|university of florida.*)$', re.I)



def build(key, cfg, data):
    P, kx, kz = projector(cfg['origin'])
    x0, y0, x1, y1 = cfg['bounds']
    bb = box(x0, y0, x1, y1)
    (bx0, bz1), (bx1, bz0) = P(x0, y0), P(x1, y1)
    clip = box(bx0, bz0, bx1, bz1)

    def inside(b):
        return b['xmax'] > x0 and b['xmin'] < x1 and b['ymax'] > y0 and b['ymin'] < y1

    # ---------------- UF building index ----------------
    index = json.load(open(os.path.join(UF, 'buildings.json')))
    uf_rows, seen_num = [], set()
    for r in index:
        if r['BLDG'] in seen_num or not r.get('LAT') or not (y0 < r['LAT'] < y1 and x0 < r['LON'] < x1):
            continue
        seen_num.add(r['BLDG'])
        nm = re.sub(r'\(\d{4}\)\s*', '', r['BLDG_NAME'] or r['NAME'] or '')
        nm = re.sub(r'\s+', ' ', nm).strip()
        nm = re.sub(r'^(Sorority|Fraternity) ?- ?', '', nm)
        uf_rows.append(dict(num=r['BLDG'], ab=(r['ABBREV'] or '').strip(), name=nm, lon=r['LON'], lat=r['LAT'],
                            res=bool(re.match(r'^(Sorority|Fraternity)', r['NAME'] or ''))))
    # Match every official record to one footprint: the one it falls in, else the nearest within 18 m.
    # A shared footprint goes to the record whose name matches the map's name best.
    fps = [x for x in data['building'] if inside(x['bbox']) and not x.get('is_underground')
           and x.get('class') not in ('roof', 'shelter')]
    fgeo = [proj_geom(wkb.loads(x['geometry']), P) for x in fps]
    ftree = STRtree(fgeo)
    words = lambda s: set(re.sub(r'[^a-z0-9 ]', ' ', (s or '').lower()).split()) - {'hall', 'building', 'the', 'of', 'uf', 'and'}
    pairs = []
    for ri, r in enumerate(uf_rows):
        pt = Point(*P(r['lon'], r['lat']))
        for i in ftree.query(pt.buffer(60)):
            dd = fgeo[i].distance(pt)
            a, b = words(r['name']) | {r['ab'].lower()}, words(map_name(fps[i]))
            sim = len(a & b) / max(1, min(len(a) - 1, len(b))) if b else 0
            if (dd > 18 and sim < 0.6) or (b and not sim and dd > 0.5):
                continue
            pairs.append((sim * 3 + (1 if dd < 0.5 else 0) - dd / 60, i, ri))
    claim, used = {}, set()
    for sc, i, ri in sorted(pairs, key=lambda t: -t[0]):
        if i not in claim and ri not in used:
            claim[i] = (sc, uf_rows[ri])
            used.add(ri)
    by_id = {fps[i]['id']: r for i, (s, r) in claim.items()}
    matched = {r['num'] for r in by_id.values()}
    print('UF index:', len(uf_rows), 'in area,', len(matched), 'matched to footprints; unmatched with an abbreviation:',
          [r['ab'] + ' ' + r['name'] for r in uf_rows if r['ab'] and r['num'] not in matched and not UNLIST.search(r['name'])])

    # ---------------- buildings ----------------
    buildings, bpolys, bnames = [], [], []
    for x in data['building']:
        if not inside(x['bbox']) or x.get('is_underground'):
            continue
        g = wkb.loads(x['geometry'])
        polys = [g] if isinstance(g, Polygon) else list(getattr(g, 'geoms', []))
        name = map_name(x)
        cls = x.get('class')
        off = by_id.get(x['id'])
        is_uni = cls == 'university' or bool(off)
        kind = building_kind(cls, name, is_uni)
        if cls in ('dormitory', 'apartments') or (off and off.get('res')):
            kind = 'res'
        elif cls in ('greenhouse', 'parking', 'shed', 'roof', 'shelter') :
            kind = 'util'
        if off and not name:
            name = off['name']
        h = guess_height(x, kind)
        for pat, hv in HEIGHTS:
            if name and re.search(pat, name):
                h = hv
                break
        if g.area * kx * kz > 30000 and off and off['ab'] in ('SEZ', 'STA', 'NEZ', 'HER', 'YON'):
            name, h, off = 'Ben Hill Griffin Stadium', 30, dict(num='0157', ab='STA', name='Ben Hill Griffin Stadium')
        mh = x.get('min_height') or 0
        for pg in polys:
            pg = proj_geom(pg, P)
            if not pg.is_valid:
                pg = pg.buffer(0)
                if not isinstance(pg, Polygon):
                    continue
            if pg.area < 6:
                continue
            pg = orient(pg.simplify(0.35, preserve_topology=True), 1.0)
            if not isinstance(pg, Polygon) or pg.is_empty:
                continue
            rec = dict(p=ring(pg.exterior.coords), h=r1(h), k=kind)
            holes = [ring(i.coords) for i in pg.interiors if Polygon(i).area > 20]
            if holes:
                rec['o'] = holes
            if mh > 0.5:
                rec['m'] = r1(mh)
            if cls in ('roof', 'shelter', 'carport'):
                rec['cp'] = 1
            if name:
                rec['n'] = name
            if off:
                rec['d'] = off['num']
                if off['ab']:
                    rec['ab'] = off['ab']
                if off['name'] != name:
                    rec['on'] = off['name']
            if x.get('facade_color'):
                rec['fc'] = x['facade_color']
            if x.get('roof_color'):
                rec['rc'] = x['roof_color']
            if x.get('roof_shape') in ('gabled', 'hipped', 'pyramidal', 'dome', 'round') and pg.area < 900:
                rec['rs'] = x['roof_shape']
            buildings.append(rec)
            bpolys.append(pg)
            bnames.append(name)
    btree = STRtree(bpolys)

    # ---------------- roads & rails ----------------
    roads, rails, walk_lines = [], [], []
    for x in data['segment']:
        if not inside(x['bbox']):
            continue
        flags = set()
        for r in (x.get('road_flags') or []):
            if r.get('between') is None:
                flags.update(r['values'])
        lvl = [r['value'] for r in (x.get('level_rules') or []) if r.get('between') is None]
        if 'is_tunnel' in flags or 'is_indoor' in flags or (lvl and lvl[0] < 0):
            continue
        g = proj_geom(wkb.loads(x['geometry']), P).intersection(clip)
        if g.is_empty:
            continue
        lines = [g] if isinstance(g, LineString) else [l for l in getattr(g, 'geoms', []) if isinstance(l, LineString)]
        st, cl = x['subtype'], x['class']
        for ln in lines:
            ln = ln.simplify(0.3)
            pts = []
            for a, b in ln.coords:
                pts += [r1(a), r1(b)]
            if len(pts) < 4:
                continue
            if st == 'rail':
                if cl in ('tram', 'standard_gauge', 'light_rail'):
                    rails.append(dict(c=cl, p=pts))
                continue
            if st != 'road':
                continue
            rec = dict(c=cl, w=ROAD_W.get(cl, 5), p=pts)
            nm = name_of(x)
            if nm and cl not in ('footway', 'path', 'service', 'steps', 'cycleway'):
                rec['n'] = nm
            if 'is_bridge' in flags:
                rec['b'] = 1
            roads.append(rec)
            if cl in ('footway', 'path', 'pedestrian', 'living_street', 'residential', 'cycleway', 'steps', 'service'):
                walk_lines.append((cl, ln))

    from shapely.ops import linemerge
    from shapely.geometry import MultiLineString
    merged = []
    for cl in set(r['c'] for r in rails):
        ls = [LineString(list(zip(r['p'][0::2], r['p'][1::2]))) for r in rails if r['c'] == cl]
        m = linemerge(MultiLineString(ls))
        for l in ([m] if isinstance(m, LineString) else list(m.geoms)):
            pts = []
            for a, b in l.coords:
                pts += [r1(a), r1(b)]
            merged.append(dict(c=cl, p=pts))
    rails = merged

    # ---------------- areas ----------------
    areas = []

    def add_area(g, c):
        g = proj_geom(g, P)
        if not g.is_valid:
            g = g.buffer(0)
        g = g.intersection(clip)
        for pg in ([g] if isinstance(g, Polygon) else list(getattr(g, 'geoms', []))):
            if not isinstance(pg, Polygon) or pg.area < 15:
                continue
            pg = orient(pg.simplify(0.5, preserve_topology=True), 1.0)
            rec = dict(c=c, p=ring(pg.exterior.coords))
            holes = [ring(i.coords) for i in pg.interiors if Polygon(i).area > 15]
            if holes:
                rec['o'] = holes
            areas.append(rec)

    for x in data['land_use']:
        if not inside(x['bbox']):
            continue
        cl = x['class']
        c = 'green' if cl in GREEN else 'pitch' if cl in PITCH else 'paved' if cl in PAVED else None
        if not c:
            continue
        g = wkb.loads(x['geometry'])
        if g.geom_type in ('Polygon', 'MultiPolygon'):
            add_area(g, c)
    woods = []
    for x in data['land']:
        if not inside(x['bbox']):
            continue
        g = wkb.loads(x['geometry'])
        if g.geom_type in ('Polygon', 'MultiPolygon') and x['class'] in GREEN | {'grass'}:
            add_area(g, 'green')
            if x['class'] in WOODS:
                woods.append(proj_geom(g, P).buffer(0).intersection(clip))
    for x in data['land_use']:
        if x['class'] in ('nature_reserve',) and inside(x['bbox']):
            g = wkb.loads(x['geometry'])
            if g.geom_type in ('Polygon', 'MultiPolygon'):
                woods.append(proj_geom(g, P).buffer(0).intersection(clip))
    for x in data['water']:
        if not inside(x['bbox']):
            continue
        g = wkb.loads(x['geometry'])
        if g.geom_type in ('Polygon', 'MultiPolygon'):
            add_area(g, 'pool' if x['class'] == 'swimming_pool' else 'water')
    order = dict(green=0, pitch=1, paved=2, water=3, pool=4)
    areas.sort(key=lambda a: order[a['c']])

    # ---------------- trees ----------------
    trees = []
    for x in data['land']:
        if x['subtype'] == 'tree' and inside(x['bbox']):
            g = wkb.loads(x['geometry'])
            if g.geom_type == 'Point':
                tx, tz = P(g.x, g.y)
                trees += [r1(tx), r1(tz)]

    # Woodland is mapped as areas, not single trees: fill it with an illustrative scatter
    # that keeps off water, paths, roads and buildings.
    import random
    rnd = random.Random(1853)
    from shapely.ops import unary_union
    from shapely.prepared import prep
    keep_off = unary_union([LineString(list(zip(r['p'][0::2], r['p'][1::2]))).buffer(r['w'] / 2 + 1.5) for r in roads]
                           + [b.buffer(3) for b in bpolys]
                           + [Polygon(list(zip(a['p'][0::2], a['p'][1::2]))).buffer(1) for a in areas if a['c'] in ('water', 'pool', 'pitch')])
    wood = unary_union(woods) if woods else Polygon()
    pw, po = prep(wood), prep(keep_off)
    wx0, wz0, wx1, wz1 = wood.bounds if not wood.is_empty else (0, 0, 0, 0)
    step, filled = 11.0, 0
    zz = wz0
    while zz < wz1:
        xx = wx0
        while xx < wx1:
            q = Point(xx + rnd.uniform(-4, 4), zz + rnd.uniform(-4, 4))
            if pw.contains(q) and not po.intersects(q):
                trees += [r1(q.x), r1(q.y)]
                filled += 1
            xx += step
        zz += step
    print('woodland trees added:', filled)

    # ---------------- walkable sample points (for spawn placement) ----------------
    samples = []
    for cl, ln in walk_lines:
        n = max(1, int(ln.length / 3))
        for i in range(n + 1):
            samples.append(ln.interpolate(i / n, normalized=True))
    stree = STRtree(samples)

    def free_spot_near(target, max_d=70, ideal=7.0):
        """Walkable sample near `target` that is clear of buildings, preferring ~`ideal` m away
        so the building is in view when you arrive."""
        cand = stree.query(target.buffer(max_d))
        best, bs = None, 1e9
        for ci in cand:
            p = samples[ci]
            d = target.distance(p)
            if d < 0.5:
                continue
            score = abs(d - ideal) + (0 if d >= 3 else 10)
            if score < bs:
                hit = btree.query(p.buffer(1.5))
                if any(bpolys[j].distance(p) < 1.5 for j in hit):
                    continue
                best, bs = p, score
        if best is None:
            c = target.centroid
            return c.x, c.y
        return best.x, best.y

    def spawn(label, kind, geom, extra=None):
        sx, sz = free_spot_near(geom)
        c = geom.centroid if geom.geom_type != 'Point' else geom
        yaw = math.atan2(-(c.x - sx), -(c.y - sz)) if (abs(c.x - sx) + abs(c.y - sz)) > 0.5 else 0
        rec = dict(n=label, t=kind, x=r1(sx), z=r1(sz), yaw=round(yaw, 3), tx=r1(c.x), tz=r1(c.y))
        if extra:
            rec.update(extra)
        return rec

    spawns = []
    # Uni buildings: pick largest polygon per name
    best = {}
    for i, (pg, nm) in enumerate(zip(bpolys, bnames)):
        if nm and buildings[i]['k'] == 'uni':
            if nm not in best or pg.area > bpolys[best[nm]].area:
                best[nm] = i
    by_num = {}
    for i, b in enumerate(buildings):   # official buildings, one start point per building number
        if b.get('d') and b['k'] != 'res':
            j = by_num.get(b['d'])
            if j is None or bpolys[i].area > bpolys[j].area:
                by_num[b['d']] = i
    best = {}
    for i in by_num.values():
        nm = bnames[i]
        if nm and (nm not in best or bpolys[i].area > bpolys[best[nm]].area):
            best[nm] = i
    extra = [r'^Bat House$', r'^UF Health', r'^University of Florida Health', r'^UF Innovate', r'^Exactech', r'^Condron']
    for i, nm in enumerate(bnames):
        if nm and buildings[i]['k'] != 'res' and any(re.search(p, nm) for p in extra):
            if nm not in best or bpolys[i].area > bpolys[best[nm]].area:
                best[nm] = i
    for nm, i in sorted(best.items()):
        b = buildings[i]
        if UNLIST.search(nm) and nm != 'Bat House':
            continue
        if not b.get('ab') and bpolys[i].area < 250 and nm not in ('Bat House', 'Century Tower'):
            continue
        ex = {k: b[k] for k in ('d', 'ab', 'on') if b.get(k)}
        spawns.append(spawn(nm, 'building', bpolys[i], ex))

    # Residence halls, apartments and Greek houses come from UF's own housing layers.
    # Each hall stands on the footprint under its map point.
    places = data['place']
    for layer, rk in (('housing_traditional', 'hall'), ('housing_suite', 'hall'), ('housing_apartment', 'apartment'), ('housing_greek', 'greek')):
        done = set()
        for f in json.load(open(os.path.join(UF, layer + '.json')))['features']:
            pr, (lon, lat) = f['properties'], f['geometry']['coordinates'][:2]
            label = pr['NAME'].strip()
            if label in done or not (x0 < lon < x1 and y0 < lat < y1):
                continue
            pt = Point(*P(lon, lat))
            hit = [j for j in btree.query(pt.buffer(45)) if not buildings[j].get('cp') and bpolys[j].area > 100]
            named = [j for j in hit if bnames[j] and words(label.replace('Complex', '').replace('Towers', 'Tower')) <= words(bnames[j])]
            if rk == 'greek':
                named = [j for j in hit if bnames[j] == label]
                hit = [j for j in hit if not (bnames[j] or '').startswith(tuple(GREEK.values()))]
            if pr.get('BLDG'):
                named = [j for j in hit if buildings[j].get('d') == pr['BLDG']] or named
            geom, ex = pt, dict(rk=rk)
            pool = named or [j for j in hit if bpolys[j].distance(pt) < 12]
            if pool:
                j = min(pool, key=lambda j: bpolys[j].distance(pt))
                geom = bpolys[j]
                buildings[j]['k'] = 'res'
                if rk == 'greek':
                    buildings[j]['n'] = bnames[j] = label
                elif not buildings[j].get('n'):
                    buildings[j]['n'] = bnames[j] = label
                for k in ('d', 'ab'):
                    if buildings[j].get(k):
                        ex[k] = buildings[j][k]
            else:
                print('  residence without a footprint:', label)
            done.add(label)
            spawns.append(spawn(label, 'residence', geom, ex))
    res_names = {s['n'] for s in spawns if s['t'] == 'residence'}
    spawns = [s for s in spawns if not (s['t'] == 'building' and s['n'] in res_names)]
    # Schedule codes: every official building with an abbreviation, and where to walk to.
    # Several departments share one big footprint (the hospital, the Stadium), so records
    # without a footprint of their own get a start point at UF's map position.
    have = {s.get('d') for s in spawns}
    for r in uf_rows:
        if r['ab'] and r['num'] not in have and r['num'] not in matched and not UNLIST.search(r['name']) and r['num'] not in ('0156', '0157'):
            spawns.append(spawn(r['name'], 'building', Point(*P(r['lon'], r['lat'])), dict(d=r['num'], ab=r['ab'])))
    # Named halls the housing layers leave out
    for i, nm in enumerate(bnames):
        if nm and buildings[i]['k'] == 'res' and buildings[i].get('ab') and nm not in {s['n'] for s in spawns}:
            spawns.append(spawn(nm, 'residence', bpolys[i], dict(rk='hall', d=buildings[i]['d'], ab=buildings[i]['ab'])))

    codes, at = {}, {}
    for i, s in enumerate(spawns):
        if s.get('d'):
            at.setdefault(s['d'], i)
    for r in uf_rows:
        if not r['ab'] or re.search(r'greenhouse|storage|lift station|shade', r['name'], re.I):
            continue
        i = at.get(r['num'])
        if i is None:
            j = next((j for j, b in enumerate(buildings) if b.get('d') == r['num']), None)
            tx, tz = (bpolys[j].centroid.x, bpolys[j].centroid.y) if j is not None else P(r['lon'], r['lat'])
            i = min(range(len(spawns)), key=lambda k: math.hypot(spawns[k]['tx'] - tx, spawns[k]['tz'] - tz))
            if math.hypot(spawns[i]['tx'] - tx, spawns[i]['tz'] - tz) > 60:
                continue
        codes.setdefault(r['ab'].upper(), [r['name'], r['num'], i])
    for ab, num in (('STA', '0157'), ('CSE', None), ('DER', '0165')):
        if num and num in at:
            codes[ab] = [next(r['name'] for r in uf_rows if r['num'] == num), num, at[num]]

    # ---------------- POIs ----------------
    pois, counts = [], {}
    cands = []
    for x in places:
        if not inside(x['bbox']):
            continue
        if x.get('operating_status') and x['operating_status'] != 'open':
            continue
        nm = name_of(x) or ''
        if not nm or BAD_NAME.match(nm.strip()):
            continue
        tax = x.get('taxonomy') or {}
        b, p, h = x.get('basic_category'), tax.get('primary'), tax.get('hierarchy') or []
        cat = None
        for cid, fn in POI_RULES:
            if fn(b, p, h, nm.lower()):
                cat = cid
                break
        if not cat or (x.get('confidence') or 0) < POI_MIN_CONF[cat]:
            continue
        g = wkb.loads(x['geometry'])
        px, pz = P(g.x, g.y)
        addr = None
        if x.get('addresses'):
            a = x['addresses'][0]
            addr = a.get('freeform')
        cands.append((x['confidence'], cat, nm.strip(), px, pz, addr))
    cands.sort(key=lambda c: -c[0])
    seen = set()
    for conf, cat, nm, px, pz, addr in cands:
        k = (nm.lower(), round(px / 15), round(pz / 15))
        if k in seen:
            continue
        seen.add(k)
        if counts.get(cat, 0) >= POI_CAP.get(cat, 999):
            continue
        counts[cat] = counts.get(cat, 0) + 1
        rec = dict(n=nm, c=cat, x=r1(px), z=r1(pz))
        if addr:
            rec['a'] = addr
        pois.append(rec)
    for x in data['infrastructure']:
        if x['class'] == 'toilets' and inside(x['bbox']):
            g = wkb.loads(x['geometry']).centroid
            px, pz = P(g.x, g.y)
            pois.append(dict(n=name_of(x) or 'Public toilets', c='toilets', x=r1(px), z=r1(pz)))

    out = dict(id=key, title=cfg['title'], origin=cfg['origin'],
               bounds=[r1(bx0), r1(bz0), r1(bx1), r1(bz1)],
               default_spawn=cfg['default_spawn'],
               buildings=buildings, roads=roads, rails=rails, areas=areas,
               trees=trees, pois=pois, spawns=spawns, codes=codes,
               source='Overture Maps Foundation release 2026-12-16.0 (includes OpenStreetMap data, ODbL); building numbers and abbreviations from campusmap.ufl.edu')
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, key + '.json'), 'w') as f:
        json.dump(out, f, separators=(',', ':'), ensure_ascii=False)
    print('schedule codes', len(codes))
    print(key, 'buildings', len(buildings), 'roads', len(roads), 'rails', len(rails), 'areas', len(areas),
          'trees', len(trees) // 2, 'pois', len(pois), counts, 'spawns', len(spawns),
          'size', os.path.getsize(os.path.join(OUT, key + '.json')))


if __name__ == '__main__':
    data = {n: load(n) for n in ['building', 'segment', 'land_use', 'water', 'land', 'infrastructure', 'place']}
    for k, cfg in CAMPUSES.items():
        build(k, cfg, data)
