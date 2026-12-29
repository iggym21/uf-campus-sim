"""Sports grounds with proper markings: running tracks (lanes), football, soccer and
lacrosse fields, ball diamonds, and tennis, pickleball, basketball and volleyball courts.
Geometry comes from OpenStreetMap leisure=track / leisure=pitch (Overture land_use).

Usage: python tools/add_landmarks.py raw/land_use.parquet data
Adds `sports` to data/<campus>.json.
"""
import json, math, sys
import pyarrow.parquet as pq
from shapely import wkb
from shapely.geometry import Polygon

LONLAT = {'uf': (-82.3740, 29.6330, -82.3310, 29.6570)}


def flat(coords):
    return [round(v, 1) for xy in coords for v in xy]


def axis(pg):
    r = pg.minimum_rotated_rectangle
    c = list(r.exterior.coords)[:4]
    e1 = (c[1][0] - c[0][0], c[1][1] - c[0][1]); e2 = (c[2][0] - c[1][0], c[2][1] - c[1][1])
    l1, l2 = math.hypot(*e1), math.hypot(*e2)
    if l2 > l1:
        e1, l1, l2 = e2, l2, l1
    return [round(r.centroid.x, 1), round(r.centroid.y, 1), round(math.atan2(e1[1], e1[0]), 4), round(l1, 1), round(l2, 1)]


def main(lu_path, data_dir):
    rows = pq.read_table(lu_path).to_pylist()
    for camp, bb in LONLAT.items():
        path = f'{data_dir}/{camp}.json'
        d = json.load(open(path))
        lon0, lat0 = d['origin']
        kx = math.cos(math.radians(lat0)) * 111320.0; kz = 110574.0
        P = lambda lon, lat: ((lon - lon0) * kx, -(lat - lat0) * kz)
        sports = []
        polys = []
        for r in rows:
            if r['subtype'] != 'recreation' or r['class'] not in ('track', 'pitch'):
                continue
            g = wkb.loads(r['geometry'])
            if g.geom_type != 'Polygon':
                continue
            c = g.centroid
            if not (bb[0] < c.x < bb[2] and bb[1] < c.y < bb[3]):
                continue
            pg = Polygon([P(x, y) for x, y in g.exterior.coords], [[P(x, y) for x, y in h.coords] for h in g.interiors]).buffer(0)
            if pg.is_empty:
                continue
            name = (r.get('names') or {}).get('primary') or ''
            tags = dict(r.get('source_tags') or [])
            if tags.get('indoor') == 'yes':
                continue
            polys.append((r['class'], name, pg, tags.get('sport') or '', tags.get('colour')))
        for cls, name, pg, sport, col in polys:
            if cls == 'track' and pg.area > 1500:
                # lanes: offsets of the outer edge, stopping before the infield
                outer = Polygon(pg.exterior.coords)
                infield = max((q for c2, n2, q, s2, col2 in polys if c2 == 'pitch' and outer.contains(q.representative_point())), key=lambda q: q.area, default=None)
                lanes = []
                for i in range(1, 9):
                    o = outer.buffer(-1.22 * i, join_style=1)
                    if o.is_empty or o.geom_type != 'Polygon' or (infield is not None and o.area < infield.area * 1.04):
                        break
                    lanes.append(flat(o.exterior.coords))
                inner = Polygon(lanes[-1][0::2] and list(zip(lanes[-1][0::2], lanes[-1][1::2]))) if lanes else None
                sports.append({'k': 'track', 'n': name, 'p': flat(outer.exterior.coords), 'h': flat(inner.exterior.coords) if inner else None, 'lanes': lanes})
            elif cls == 'pitch':
                ax = axis(pg)
                first = sport.split(';')[0]
                if 'american_football' in sport and 95 < ax[3] < 135 and 40 < ax[4] < 75:
                    sports.append({'k': 'football', 'n': name, 'ax': ax})
                elif first in ('soccer', 'lacrosse', 'american_football') and ax[3] > 40 and ax[4] > 25:
                    sports.append({'k': 'field', 'n': name, 'ax': ax})
                elif first in ('baseball', 'softball') and pg.area > 1500:
                    # home plate: the corner of the outline that is closest to a right angle
                    # and farthest from the rest of the field
                    c = list(pg.simplify(2).exterior.coords)[:-1]
                    best = None
                    for q in range(len(c)):
                        a, b, e = c[q - 1], c[q], c[(q + 1) % len(c)]
                        v1, v2 = (a[0] - b[0], a[1] - b[1]), (e[0] - b[0], e[1] - b[1])
                        l1, l2 = math.hypot(*v1), math.hypot(*v2)
                        ang = math.degrees(math.acos(max(-1, min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / (l1 * l2 or 1)))))
                        score = min(l1, l2, 60) - abs(ang - 90) * 1.5
                        if best is None or score > best[0]:
                            m = (v1[0] / l1 + v2[0] / l2, v1[1] / l1 + v2[1] / l2)
                            best = (score, b, math.atan2(m[1], m[0]))
                    sports.append({'k': 'diamond', 'n': name, 'home': [round(best[1][0], 1), round(best[1][1], 1), round(best[2], 3)],
                                   'base': 27.4 if first == 'baseball' and pg.area > 9000 else 18.3, 'r': round(math.sqrt(pg.area), 1), 'p': flat(pg.exterior.coords)})
                elif first in ('tennis', 'pickleball', 'basketball', 'beachvolleyball', 'volleyball') and pg.area > 40:
                    sports.append({'k': 'court', 't': 'volleyball' if 'volley' in first else first, 'n': name, 'ax': ax, 'col': col})
        keep = [s for s in sports if not (s['k'] in ('football', 'field') and any(b['k'] == 'football' and b is not s and math.hypot(b['ax'][0] - s['ax'][0], b['ax'][1] - s['ax'][1]) < 20 for b in sports))]
        for s in keep:
            if s['k'] == 'field':
                from shapely.geometry import Point as _P
                s['inTrack'] = any(Polygon(list(zip(t['p'][0::2], t['p'][1::2]))).contains(_P(s['ax'][0], s['ax'][1])) for t in sports if t['k'] == 'track')
        d['sports'] = keep
        json.dump(d, open(path, 'w'), separators=(',', ':'))
        from collections import Counter
        print(camp, Counter(s['k'] + ':' + s.get('t', '') for s in keep))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
