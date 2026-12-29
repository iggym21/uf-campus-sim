"""Put every place marker on the right building, at its shopfront.

Overture/OSM place points are often geocoded to the middle of a street, a campus
centroid or a nearby building. This pass cross-checks each place against a second
source and the building footprints:

1. Street address -> address point (Overture `addresses` theme). If the address point is
   more than 20 m from the place point, the address point wins.
2. Places from UF's own map layers (`uf`) keep UF's building.
3. The place is then moved onto the facade of its building that faces the street in
   its address (or the nearest path), 1.2 m outside the wall so the marker is visible.
   Several places in one building are spread along the facade instead of stacking.

Usage: python tools/refine_pois.py raw/address.parquet data
Writes data/<campus>.json in place and prints a report of what moved.
"""
import json, math, re, sys
import pyarrow.parquet as pq
from shapely import wkb
from shapely.geometry import Point, Polygon, LineString, MultiLineString
from shapely.ops import nearest_points
from shapely.strtree import STRtree

ABBR = {'ST': 'STREET', 'RD': 'ROAD', 'AVE': 'AVENUE', 'AV': 'AVENUE', 'PL': 'PLACE', 'LN': 'LANE', 'DR': 'DRIVE',
        'HWY': 'HIGHWAY', 'BLVD': 'BOULEVARD', 'CT': 'COURT', 'TER': 'TERRACE', 'CIR': 'CIRCLE', 'WAY': 'WAY', 'PKWY': 'PARKWAY'}
DIRS = {'NW': 'NORTHWEST', 'NE': 'NORTHEAST', 'SW': 'SOUTHWEST', 'SE': 'SOUTHEAST', 'W': 'WEST', 'E': 'EAST', 'N': 'NORTH', 'S': 'SOUTH'}
STREET_WORDS = set(ABBR) | set(ABBR.values())
LONLAT = {'uf': (-82.3740, 29.6330, -82.3310, 29.6570)}

def norm_street(s):
    s = s.upper().replace('.', ' ').replace(',', ' ')
    s = re.sub(r"\s+", ' ', s).strip()
    words = s.split(' ')
    if words and words[0] in DIRS:
        words[0] = DIRS[words[0]]
    if words and words[-1] in ABBR:
        words[-1] = ABBR[words[-1]]
    return ' '.join(words)


def parse_addr(a):
    """'1702 W University Ave Ste 4' -> ('1702', 'WEST UNIVERSITY AVENUE')"""
    m = re.match(r"\s*(\d+)(?:-\d+)?\s+((?:[NS][EW]|[NSEW])\s+)?([\w' ]+?)\s+(%s)\b" % '|'.join(sorted(STREET_WORDS, key=len, reverse=True)), a or '', re.I)
    if not m:
        return None
    return m.group(1), norm_street(((m.group(2) or '') + m.group(3) + ' ' + m.group(4)))


def load_addresses(path, P, bounds_list):
    t = pq.read_table(path, columns=['street', 'number', 'geometry'])
    idx = {}
    streets = t.column('street').to_pylist(); nums = t.column('number').to_pylist(); geoms = t.column('geometry').to_pylist()
    for st, nu, g in zip(streets, nums, geoms):
        if not st or not nu:
            continue
        pt = wkb.loads(g)
        if not any(b[0] <= pt.x <= b[2] and b[1] <= pt.y <= b[3] for b in bounds_list):
            continue
        x, z = P(pt.x, pt.y)
        st = norm_street(st)
        # index every number in a range "305-331" at its first number, and the range itself
        first = re.findall(r"\d+", nu)
        if not first:
            continue
        lo = int(first[0]); hi = int(first[1]) if len(first) > 1 and '-' in nu else lo
        for k in {lo, hi} | (set(range(lo, hi + 1, 2)) if hi - lo <= 40 else set()):
            idx.setdefault((str(k), st), []).append((x, z))
    return idx


def main(addr_path, data_dir):
    report = []
    for camp in ['uf']:
        path = f'{data_dir}/{camp}.json'
        d = json.load(open(path))
        lon0, lat0 = d['origin']
        kx = math.cos(math.radians(lat0)) * 111320.0; kz = 110574.0
        P = lambda lon, lat: ((lon - lon0) * kx, -(lat - lat0) * kz)
        addr = load_addresses(addr_path, P, [LONLAT[camp]])
        polys, names = [], []
        for bd in d['buildings']:
            if bd.get('cp'):
                polys.append(None); names.append(''); continue
            r = bd['p']
            try:
                pg = Polygon(list(zip(r[0::2], r[1::2]))).buffer(0)
            except Exception:
                pg = None
            polys.append(pg if pg is not None and not pg.is_empty else None)
            names.append((bd.get('n') or '').lower())
        valid = [i for i, p in enumerate(polys) if p is not None]
        tree = STRtree([polys[i] for i in valid])
        roads = {}
        for r in d['roads']:
            if r.get('n'):
                roads.setdefault(norm_street(r['n']), []).append(LineString(list(zip(r['p'][0::2], r['p'][1::2]))))
        roads = {k: MultiLineString(v) for k, v in roads.items()}
        walk = [LineString(list(zip(r['p'][0::2], r['p'][1::2]))) for r in d['roads'] if len(r['p']) >= 4]
        wtree = STRtree(walk)

        def building_at(pt, maxd=0.0):
            cand = tree.query(pt.buffer(maxd) if maxd else pt)
            best, bd_ = None, 1e9
            for c in cand:
                i = valid[int(c)]
                dd = polys[i].distance(pt)
                if dd <= maxd and dd < bd_ and polys[i].area > 25:
                    best, bd_ = i, dd
            return best

        per_building = {}
        moved = []
        for p in d['pois']:
            if p['c'] in ('park', 'bike') or (p['c'] in ('toilets', 'gym') and not p.get('off')):
                continue
            orig = Point(p['x'], p['z'])
            cur = orig
            how = []
            pa = parse_addr(p.get('a'))
            street = None
            if pa:
                street = pa[1]
                hits = addr.get(pa)
                if hits:
                    # several points can share an address: take the one nearest the place point
                    hx, hz = min(hits, key=lambda h: (h[0] - p['x']) ** 2 + (h[1] - p['z']) ** 2)
                    if math.hypot(hx - p['x'], hz - p['z']) > 20:
                        cur = Point(hx, hz); how.append('address')
            bi = None
            if p.get('off'):
                bi = building_at(cur, 0.5)
                how.append('official list')
            if bi is None:
                bi = building_at(cur, 0.0)
            if bi is None:
                bi = building_at(cur, 22.0)
            if bi is None:
                if how:
                    p['x'], p['z'] = round(cur.x, 1), round(cur.y, 1)
                    moved.append((p['n'], orig.distance(cur), how))
                continue
            pg = polys[bi]
            if pg.area > 6000 and pg.contains(cur) and not p.get('uf'):
                # a shop inside a big centre : leave it inside
                if how:
                    p['x'], p['z'] = round(cur.x, 1), round(cur.y, 1)
                    moved.append((p['n'], orig.distance(cur), how))
                continue
            if pg.geom_type == 'MultiPolygon':
                pg = max(pg.geoms, key=lambda g: g.area)
            ring = pg.exterior
            # which facade: the one facing the address street, else the one nearest the point
            anchor = cur
            if street in roads and roads[street].distance(pg) < 40 and (not pg.buffer(3).contains(cur) or 'named building' in how):
                anchor = nearest_points(roads[street], pg)[1] if not pg.contains(cur) else nearest_points(pg.exterior, roads[street])[0]
                if pg.buffer(3).contains(cur) and 'named building' not in how:
                    anchor = cur
            if ('named building' in how or 'official list' in how) and street not in roads:
                # face the nearest walkway
                wi = wtree.query(pg.buffer(30))
                if len(wi):
                    wl = min((walk[int(k)] for k in wi), key=lambda l: l.distance(pg.centroid))
                    anchor = nearest_points(ring, wl)[0]
            s = ring.project(anchor)
            # spread places that share a building
            used = per_building.setdefault(bi, [])
            for _ in range(12):
                if all(abs(s - u) > 6 for u in used):
                    break
                s = (s + 7) % ring.length
            used.append(s)
            q = ring.interpolate(s)
            q2 = ring.interpolate((s + 0.5) % ring.length)
            tx, tz = q2.x - q.x, q2.y - q.y
            tl = math.hypot(tx, tz) or 1
            nx, nz = tz / tl, -tx / tl
            out = Point(q.x + nx * 1.2, q.y + nz * 1.2)
            if pg.contains(out):
                out = Point(q.x - nx * 1.2, q.y - nz * 1.2)
            dmv = orig.distance(out)
            if dmv > 3:
                how.append('facade')
                moved.append((p['n'], dmv, how))
            p['x'], p['z'] = round(out.x, 1), round(out.y, 1)
        json.dump(d, open(path, 'w'), separators=(',', ':'))
        big = sorted(moved, key=lambda m: -m[1])
        report.append(f'{camp}: {len(moved)} of {len(d["pois"])} places moved; by address {sum("address" in m[2] for m in moved)}')
        for n, dist, how in big[:25]:
            report.append(f'   {dist:6.0f} m  {n}  ({", ".join(how)})')
    print('\n'.join(report))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
