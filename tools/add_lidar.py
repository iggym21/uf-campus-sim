"""Measured building heights, stepped and pitched roofs, and real trees from the State of
Florida's 2018 aerial lidar survey (FL_Peninsular_FDEM_Alachua_2018, public domain, hosted by
USGS / AWS Open Data).

Usage: python tools/add_lidar.py <lidar_dir> data/uf.json
Run last. Downloads about 660 MB into lidar_dir the first time and keeps a 0.5 m height grid
there (grid.npz). Re-running is safe. Buildings put up after 2018 are not in the survey and
keep their estimated height; see NEWER.

Per building: h = measured roof height (the eave, for pitched roofs),
  rf + rr = inset roof rings and how far they rise above h (pitched roofs),
  t = [{p, m, h, ...}] = higher wings and towers, from height m (the lowest roof) to h.
`trees` becomes flat [x, z, height] rows, all in metres.
"""
import glob, json, math, os, re, sys, time, urllib.request
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
import numpy as np
from scipy import ndimage as nd
from shapely.geometry import LineString, Point, Polygon, shape
from shapely.ops import snap
from shapely.strtree import STRtree
from shapely import affinity

SRC = 'https://usgs-lidar-public.s3.us-west-2.amazonaws.com/FL_Peninsular_FDEM_Alachua_2018/'
C = 0.5  # grid cell, metres
# Built after 2018: storeys from the builder's and UF's own pages
NEWER = {'Honors Village Building 1': 18.5, 'Honors Village Building 2': 18.5, 'Honors Village Building 3': 18.5, 'Honors Village Learning Commons': 6}
# Outlines to leave out (x, z): two wings already covered by the outline of Honors Village
# Building 4, and two shapes by Broward Hall that no UF record or survey confirms
DROP = [(226, 343), (215, 400), (230, 284), (195, 268)]
KEEP = re.compile(r'^(Ben Hill Griffin|Exactech|Century Tower|Bat House|Malachowsky)')


def world(d):
    lon0, lat0 = d['origin']
    return lon0, lat0, math.cos(math.radians(lat0)) * 111320.0, 110574.0


def fetch(where, d):
    lon0, lat0, kx, kz = world(d)
    x0, z0, x1, z1 = d['bounds']
    R = 6378137
    merc = lambda x, z: (R * math.radians(lon0 + x / kx), R * math.log(math.tan(math.pi / 4 + math.radians(lat0 - z / kz) / 2)))
    box = lambda a, b, c, e: (*merc(a, e), *merc(c, b))
    area, core = box(x0, z0, x1, z1), box(-950, -450, 520, 720)

    def get(u, f=None):
        if f and os.path.exists(f):
            return open(f, 'rb').read()
        for t in range(5):
            try:
                r = urllib.request.urlopen(SRC + u, timeout=30).read()
                break
            except OSError:
                time.sleep(1 + t)
        else:
            sys.exit('could not download ' + u)
        if f:
            open(f + '.part', 'wb').write(r)
            os.rename(f + '.part', f)
        return r

    b = json.loads(get('ept.json'))['bounds']
    W = b[3] - b[0]

    def hit(k):
        lv, x, y, _ = k
        s, A = W / 2 ** lv, core if lv == 10 else area
        return lv <= 10 and b[0] + x * s < A[2] and b[0] + (x + 1) * s > A[0] and b[1] + y * s < A[3] and b[1] + (y + 1) * s > A[1]
    os.makedirs(where + '/n', exist_ok=True)
    keys, todo = [], ['0-0-0-0']
    with ThreadPoolExecutor(24) as ex:
        while todo:
            nxt = []
            for h in ex.map(lambda k: json.loads(get(f'ept-hierarchy/{k}.json')), todo):
                for k, n in h.items():
                    if hit(tuple(map(int, k.split('-')))):
                        (nxt if n == -1 else keys).append(k)
            todo = nxt
        list(ex.map(lambda k: len(get(f'ept-data/{k}.laz', f'{where}/n/{k}.laz')), keys))


def raster(job):
    import laspy
    files, d, NX, NZ = job
    lon0, lat0, kx, kz = world(d)
    X0, Z0 = d['bounds'][:2]
    g, r, o = np.full(NX * NZ, 1e9, 'f4'), np.full(NX * NZ, -1e9, 'f4'), np.full(NX * NZ, -1e9, 'f4')
    for f in files:
        l = laspy.read(f)
        x = (np.degrees(np.asarray(l.x) / 6378137) - lon0) * kx
        z = -(np.degrees(2 * np.arctan(np.exp(np.asarray(l.y) / 6378137)) - math.pi / 2) - lat0) * kz
        y, c = np.asarray(l.z).astype('f4'), np.asarray(l.classification)
        i, j = ((x - X0) / C).astype(int), ((z - Z0) / C).astype(int)
        ok = (i >= 0) & (i < NX) & (j >= 0) & (j < NZ)
        k = j * NX + i
        for cls, a, op in ((2, g, np.minimum), (6, r, np.maximum), (1, o, np.maximum)):
            m = ok & (c == cls)
            op.at(a, k[m], y[m])
    return g, r, o


def grid(where, d):
    f = where + '/grid.npz'
    if not os.path.exists(f):
        fetch(where, d)
        X0, Z0, X1, Z1 = d['bounds']
        NX, NZ = int((X1 - X0) / C) + 1, int((Z1 - Z0) / C) + 1
        files = sorted(glob.glob(where + '/n/*.laz'))
        slim = {'origin': d['origin'], 'bounds': d['bounds']}
        with ProcessPoolExecutor(4) as ex:
            parts = list(ex.map(raster, [(files[i::4], slim, NX, NZ) for i in range(4)]))
        g = np.minimum.reduce([p[0] for p in parts]).reshape(NZ, NX)
        r, o = (np.maximum.reduce([p[k] for p in parts]).reshape(NZ, NX) for k in (1, 2))
        idx = nd.distance_transform_edt(g > 1e8, return_distances=False, return_indices=True)
        G = nd.zoom(nd.median_filter(g[tuple(idx)][::4, ::4], 9), 4, order=1)
        G = np.pad(G, ((0, max(0, NZ - G.shape[0])), (0, max(0, NX - G.shape[1]))), 'edge')[:NZ, :NX]
        np.savez(f, G=G.astype('f4'), roof=np.where(r > -1e8, r - G, np.nan).astype('f4'), other=np.where(o > -1e8, o - G, 0).astype('f4'))
    n = np.load(f)
    return n['G'], n['roof'], n['other']


def square_up(pg, ang):
    """Straighten a traced outline to the building's own two directions."""
    q = affinity.rotate(pg, -ang, origin=(0, 0)).simplify(1.1)
    c = list(q.exterior.coords)[:-1]
    n = len(c)
    kinds = []
    for i in range(n):
        dx, dz = c[(i + 1) % n][0] - c[i][0], c[(i + 1) % n][1] - c[i][1]
        a = abs(math.degrees(math.atan2(dz, dx))) % 180
        a = min(a, 180 - a)
        L = math.hypot(dx, dz)
        if 25 < a < 65 and L > 4:
            return pg.simplify(1.0)
        kinds.append(['H' if a < 45 else 'V', (c[i][1] + c[(i + 1) % n][1]) / 2 if a < 45 else (c[i][0] + c[(i + 1) % n][0]) / 2, L])
    runs = []
    for k in kinds:
        if runs and runs[-1][0] == k[0]:
            r = runs[-1]
            r[1] = (r[1] * r[2] + k[1] * k[2]) / (r[2] + k[2] or 1)
            r[2] += k[2]
        else:
            runs.append(k[:])
    if len(runs) > 1 and runs[0][0] == runs[-1][0]:
        a, b = runs[0], runs.pop()
        a[1] = (a[1] * a[2] + b[1] * b[2]) / (a[2] + b[2] or 1)
        a[2] += b[2]
    if len(runs) < 4:
        x0, z0, x1, z1 = q.bounds
        s = Polygon([(x0, z0), (x1, z0), (x1, z1), (x0, z1)])
    else:
        pts = []
        for i, r in enumerate(runs):
            s = runs[(i + 1) % len(runs)]
            pts.append((r[1], s[1]) if r[0] == 'V' else (s[1], r[1]))
        s = Polygon(pts)
    s = affinity.rotate(s, ang, origin=(0, 0))
    if not s.is_valid or s.area == 0 or s.symmetric_difference(pg).area > 0.3 * pg.area:
        return pg.simplify(1.0)
    return s


def main_angle(p):
    best, ang = 0, 0
    c = list(p.exterior.coords)
    for a, b in zip(c, c[1:]):
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        if L > best:
            best, ang = L, math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))
    return ang


def flat(ring, hole=False):
    """Outlines run one way round and holes the other, so that walls face outwards."""
    c = list(ring.coords)[:-1]
    if ring.is_ccw == hole:
        c.reverse()
    return [round(v, 1) for xy in c for v in xy]


def main(where, out):
    from rasterio.features import rasterize, shapes
    from rasterio.transform import Affine
    d = json.load(open(out))
    X0, Z0, X1, Z1 = d['bounds']
    G, roof, other = grid(where, d)
    NZ, NX = G.shape
    T = Affine(C, 0, X0, 0, C, Z0)
    is_roof = nd.binary_closing(np.nan_to_num(roof, nan=0) > 2, iterations=2)
    mid = lambda b: Polygon(list(zip(b['p'][::2], b['p'][1::2]))).centroid
    d['buildings'] = [b for b in d['buildings'] if b.get('n') or not any(math.hypot(c.x - x, c.y - z) < 3 for c in [mid(b)] for x, z in DROP)]
    B = d['buildings']
    polys = [Polygon(list(zip(b['p'][::2], b['p'][1::2])), [list(zip(o[::2], o[1::2])) for o in b.get('o', [])]).buffer(0) for b in B]
    st = dict(measured=0, pitched=0, stepped=0, unmeasured=0)
    newer = []
    for b, p in zip(B, polys):
        for k in ('rf', 'rr', 't'):
            b.pop(k, None)
        if b.get('cp') or KEEP.match(b.get('n', '')) or p.is_empty:
            continue
        x0, z0, x1, z1 = p.bounds
        i0, j0 = max(0, int((x0 - X0) / C) - 4), max(0, int((z0 - Z0) / C) - 4)
        i1, j1 = min(NX, int((x1 - X0) / C) + 5), min(NZ, int((z1 - Z0) / C) + 5)
        if i1 - i0 < 6 or j1 - j0 < 6:
            continue
        W, tr = np.s_[j0:j1, i0:i1], T * Affine.translation(i0, j0)
        mask = rasterize([p], out_shape=(j1 - j0, i1 - i0), transform=tr).astype(bool)
        inner = nd.binary_erosion(mask, iterations=2)
        if inner.sum() < 12:
            inner = mask
        if not inner.any() or is_roof[W][inner].mean() < 0.5:
            st['unmeasured'] += 1
            b['h'] = NEWER.get(b.get('n'), b['h'])
            if p.area > 300 and b.get('n'):
                newer.append(b['n'])
            continue
        hh = roof[W]
        ok = ~np.isnan(hh) & (hh > 1.8) & mask
        idx = nd.distance_transform_edt(~ok, return_distances=False, return_indices=True)
        hh = nd.median_filter(hh[tuple(idx)], 5)
        st['measured'] += 1
        # split the roof where the height jumps; each piece is a wing, a step or a tower
        jump = nd.maximum_filter(hh, 3) - nd.minimum_filter(hh, 3) > 1.7
        lab, n = nd.label(mask & ~jump)
        need = max(28 / C / C, 0.03 * mask.sum())
        size = np.bincount(lab.ravel())
        good = [k for k in range(1, n + 1) if size[k] >= need]
        if not good:
            good = [int(np.argmax(size[1:])) + 1] if n else []
        if not good:
            b['h'] = round(max(2.5, float(np.median(hh[inner]))), 1)
            continue
        idx = nd.distance_transform_edt(~np.isin(lab, good), return_distances=False, return_indices=True)
        lab = np.where(mask, lab[tuple(idx)], 0)
        parts = {k: lab == k for k in good}
        # neighbours at nearly the same level belong together
        lev = {k: float(np.median(hh[m])) for k, m in parts.items()}
        for k in sorted(good, key=lambda k: size[k]):
            for q in list(parts):
                if k != q and k in parts and abs(lev[k] - lev[q]) < 1.8 and (nd.binary_dilation(parts[k], iterations=2) & parts[q]).any():
                    parts[q] = parts[q] | parts.pop(k)
                    lev[q] = float(np.median(hh[parts[q]]))

        gz, gx = np.gradient(nd.gaussian_filter(hh, 1.2), C)
        slope = np.hypot(gx, gz)
        ang = main_angle(p)

        def roof_of(m, pg):
            core = nd.binary_erosion(m, iterations=3)
            if core.sum() < 20:
                return dict(h=round(float(np.median(hh[m])), 1))
            v, s = hh[core], slope[core]
            rim = m & ~nd.binary_erosion(m, iterations=4)
            eave, ridge = float(np.percentile(hh[rim], 30)), float(np.percentile(v, 93))
            deep = nd.distance_transform_edt(np.pad(m, 1)).max() * C
            if ((s > 0.22) & (s < 1.3)).mean() > 0.6 and 1.2 < ridge - eave < 1.1 * deep and deep < 16 and not pg.interiors:
                for f in (0.82, 0.6, 0.4):
                    q = pg.buffer(-deep * f, join_style=2)
                    top = [g for g in getattr(q, 'geoms', [q]) if g.area > 0.5]
                    if top:
                        st['pitched'] += 1
                        return dict(h=round(max(2.4, eave), 1), rf=[flat(g.exterior) for g in top], rr=round(ridge - eave, 1))
            return dict(h=round(max(2.5, float(np.median(v))), 1))

        if len(parts) == 1:
            b.update(roof_of(mask, p))
            continue
        low = min(parts, key=lambda k: lev[k])
        b['h'] = max(2.5, roof_of(parts[low], p)['h'])
        tiers = []
        for k, m in parts.items():
            if k == low:
                continue
            polys_k = [shape(s) for s, val in shapes(m.astype('u1'), mask=m, transform=tr) if val]
            g = max(polys_k, key=lambda a: a.area)
            g = Polygon(g.exterior, [r for r in g.interiors if Polygon(r).area > 25])
            g = square_up(g, ang) if not g.interiors else g.simplify(1.0)
            g = snap(g.buffer(0.3, join_style=2), p, 1.0).buffer(0).intersection(p)
            g = max(getattr(g, 'geoms', [g]), key=lambda a: a.area)
            if g.geom_type != 'Polygon' or g.area < 20:
                continue
            t = {'p': flat(g.exterior), 'm': b['h'], **roof_of(m, g)}
            if g.interiors:
                t['o'] = [flat(r, True) for r in g.interiors]
            if t['h'] > t['m'] + 1:
                tiers.append(t)
        if tiers:
            b['t'] = tiers
            st['stepped'] += 1
    print(st)
    print('not in the 2018 survey:', ', '.join(sorted(set(newer))))

    # ---- trees: tops of the canopy, kept clear of walls and roads ----
    allb = nd.binary_dilation(is_roof | rasterize([p for p in polys if not p.is_empty], out_shape=(NZ, NX), transform=T).astype(bool), iterations=3)
    can = np.where(allb | (other > 42), 0, other)
    can = nd.grey_opening(can, size=(3, 3))
    sm = nd.gaussian_filter(can, 2.0)
    top = (sm == nd.maximum_filter(sm, size=11)) & (sm > 3.2)
    jj, ii = np.nonzero(top)
    hs = nd.maximum_filter(can, 5)[jj, ii]
    order = np.argsort(-hs)
    roads = [(LineString(list(zip(r['p'][::2], r['p'][1::2]))), r['w']) for r in d['roads'] if len(r['p']) >= 4]
    rt = STRtree([r[0] for r in roads])
    camp = [p for p, b in zip(polys, B) if b.get('d')]
    ct = STRtree(camp)
    lots = STRtree([Polygon(list(zip(a['p'][::2], a['p'][1::2]))) for a in d['areas'] if a['c'] in ('water', 'pool', 'pitch')])
    cells, trees = {}, []
    for k in order:
        x, z, h = X0 + (ii[k] + .5) * C, Z0 + (jj[k] + .5) * C, float(hs[k])
        pt = Point(x, z)
        near = len(ct.query(pt, predicate='dwithin', distance=70)) > 0
        gap = 5.0 if near else 10.0
        cx, cz = int(x // 10), int(z // 10)
        if any(math.hypot(x - a, z - c) < gap for u in (-1, 0, 1) for w in (-1, 0, 1) for a, c in cells.get((cx + u, cz + w), ())):
            continue
        for _ in range(2):  # a crown can hang over a path, its trunk can't stand on it
            bad = None
            for q in rt.query(Point(x, z).buffer(9)):
                ln, w = roads[q]
                dd = ln.distance(Point(x, z))
                if dd < w / 2 + 0.7 and (bad is None or dd - w / 2 < bad[0]):
                    bad = (dd - w / 2, ln, w)
            if not bad:
                break
            c = bad[1].interpolate(bad[1].project(Point(x, z)))
            L = math.hypot(x - c.x, z - c.y) or 1
            nx, nz = (x - c.x) / L, (z - c.y) / L
            if L < 0.05:
                nx, nz = 1, 0
            x, z = c.x + nx * (bad[2] / 2 + 1.0), c.y + nz * (bad[2] / 2 + 1.0)
        else:
            if any(roads[q][0].distance(Point(x, z)) < roads[q][1] / 2 for q in rt.query(Point(x, z).buffer(9))):
                continue
        if len(lots.query(Point(x, z), predicate='within')):
            continue
        cells.setdefault((cx, cz), []).append((x, z))
        trees += [round(x, 1), round(z, 1), round(h)]
    d['trees'] = trees
    d['trees_h'] = 1
    print(len(trees) // 3, 'trees')
    json.dump(d, open(out, 'w'), separators=(',', ':'), ensure_ascii=False)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
