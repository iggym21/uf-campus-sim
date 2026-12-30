"""Real ground surfaces from the same 2018 lidar survey as add_lidar.py.

Usage: python tools/add_ground.py <lidar_dir> data/uf.json data/ground.webp
Run after add_lidar.py. Grass reflects the survey's infrared laser far better than concrete, brick
or asphalt, so the brightness of the returns separates lawns from paving, about 1 m to a pixel.

ground.webp covers the map's bounds: red = lawn (255) or paving (0), green = how light the surface
is, blue = shade of the tree canopy above it. `shrubs` in uf.json = flat [x, z, height] rows of
low planting. Ground built over since 2018 falls back to the drawn map.
"""
import glob, json, math, os, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from scipy import ndimage as nd
from shapely.geometry import LineString, Polygon
import add_lidar as L

C = L.C


def bright(job):
    import laspy
    files, d, NX, NZ = job
    lon0, lat0, kx, kz = L.world(d)
    X0, Z0 = d['bounds'][:2]
    s, n = np.zeros(NX * NZ), np.zeros(NX * NZ)
    for f in files:
        l = laspy.read(f)
        # ground hit by an undivided pulse: leaves above would dim it
        m = (np.asarray(l.classification) == 2) & (np.asarray(l.number_of_returns) == 1)
        x = (np.degrees(np.asarray(l.x)[m] / 6378137) - lon0) * kx
        z = -(np.degrees(2 * np.arctan(np.exp(np.asarray(l.y)[m] / 6378137)) - math.pi / 2) - lat0) * kz
        i, j = ((x - X0) / C).astype(int), ((z - Z0) / C).astype(int)
        ok = (i >= 0) & (i < NX) & (j >= 0) & (j < NZ)
        k = (j * NX + i)[ok]
        s += np.bincount(k, np.asarray(l.intensity)[m][ok].astype(float), NX * NZ)
        n += np.bincount(k, None, NX * NZ)
    return s.astype('f4'), n.astype('f4')


def main(where, js, img):
    from PIL import Image
    from rasterio.features import rasterize
    from rasterio.transform import Affine
    d = json.load(open(js))
    X0, Z0, X1, Z1 = d['bounds']
    _, roof, other = L.grid(where, d)
    NZ, NX = roof.shape
    f = where + '/bright.npz'
    if not os.path.exists(f):
        files = sorted(glob.glob(where + '/n/*.laz'))
        slim = {'origin': d['origin'], 'bounds': d['bounds']}
        with ProcessPoolExecutor(4) as ex:
            r = list(ex.map(bright, [(files[i::4], slim, NX, NZ) for i in range(4)]))
        np.savez(f, s=sum(a for a, _ in r).reshape(NZ, NX), n=sum(b for _, b in r).reshape(NZ, NX))
    q = np.load(f)
    s, n = q['s'], q['n']
    T = Affine(C, 0, X0, 0, C, Z0)
    fill = lambda shapes, v=1: rasterize(shapes, out_shape=(NZ, NX), transform=T, default_value=v).astype(bool) if shapes else np.zeros((NZ, NX), bool)
    poly = lambda a: Polygon(list(zip(a['p'][::2], a['p'][1::2])), [list(zip(o[::2], o[1::2])) for o in a.get('o', [])]).buffer(0)
    green = fill([poly(a) for a in d['areas'] if a['c'] in ('green',)])
    lots = fill([poly(a) for a in d['areas'] if a['c'] in ('lot', 'paved')])
    ways = [(LineString(list(zip(r['p'][::2], r['p'][1::2]))), r['w']) for r in d['roads'] if len(r['p']) >= 4]
    road = fill([g.buffer(w / 2) for g, w in ways])

    # fill the gaps from the nearest measured ground, widening the search as needed
    val, wt = np.zeros_like(s), np.zeros_like(s)
    for sig, keep in ((0.8, 0.5), (1.6, 0.35), (4, 0.2), (9, 0.05)):
        a, b = nd.gaussian_filter(s, sig, truncate=2.5), nd.gaussian_filter(n, sig, truncate=2.5)
        m = (wt == 0) & (b > keep * 0.12)
        val[m], wt[m] = a[m] / b[m], 1
    v = val / 52000
    if '--stats' in sys.argv:
        open_ = (n > 0) & (other < 2)
        for k, m in (('green', green & ~road), ('lot', lots), ('road', road)):
            print(k, np.percentile(v[m & open_], [5, 25, 50, 75, 95]).round(2))
    lawn = np.clip((v - 0.79) / 0.08, 0, 1)
    lawn = nd.median_filter((lawn * 255).astype('u1'), 5) / 255.0
    lawn = np.where(wt == 0, green, lawn)
    # built since: trust the map around those buildings
    B = d['buildings']
    is_roof = np.nan_to_num(roof, nan=0) > 2
    new = []
    for b in B:
        g = poly(b)
        if g.area > 300 and not b.get('cp'):
            x, y = g.representative_point().coords[0]
            j, i = int((y - Z0) / C), int((x - X0) / C)
            w = is_roof[max(0, j - 6):j + 7, max(0, i - 6):i + 7]
            if w.size and w.mean() < 0.3 and g.intersection(Polygon([(X0, Z0), (X1, Z0), (X1, Z1), (X0, Z1)])).area > 0 and not b.get('t') and not b.get('rf'):
                new.append(g.buffer(45 if b.get('ab') == 'MALA' else 14))  # Malachowsky's lawns came with it
    newer = fill(new)
    lawn = np.where(newer, ~lots, lawn)
    # small bare patches that no path or building touches are mulch and soil, not concrete
    lab, k = nd.label(lawn < 0.5)
    size = np.bincount(lab.ravel(), minlength=k + 1)
    tied = np.zeros(k + 1, bool)
    tied[np.unique(lab[fill([g for g, _ in ways]) | lots | nd.binary_dilation(is_roof, iterations=2)])] = True
    soil = (size < 160 / C / C) & ~tied
    soil[0] = False
    soil = soil[lab]
    lawn = np.where(nd.binary_dilation(soil, iterations=3), 1, lawn)
    can = nd.gaussian_filter(np.where(is_roof | newer, 0, np.clip((other - 3) / 8, 0, 1)), 3)
    tone = np.clip((v - 0.3) / 0.7, 0, 1)
    tone = np.where(newer | (wt == 0), 0.72, tone)
    tone = np.where(soil, 0.2, tone)
    out = np.stack([nd.gaussian_filter(lawn.astype('f4'), 0.8), nd.gaussian_filter(tone, 1.0), can], -1)
    im = Image.fromarray((np.clip(out, 0, 1) * 255).astype('u1')).resize((4096, round(4096 * NZ / NX)), Image.BOX)
    im.save(img, quality=62, method=6)
    print(im.size, os.path.getsize(img) // 1024, 'KB;', round(float((lawn > 0.5).mean()), 2), 'lawn;', len(new), 'newer sites')

    # ---- low planting: things knee to head high that stand on soil on campus ----
    walls = nd.binary_dilation(is_roof | fill([poly(b) for b in B]), iterations=1)
    near = nd.binary_dilation(walls, iterations=14)
    low = np.where((other > 0.45) & (other < 2.1), other, 0)
    hard = road | lots | (lawn < 0.45)
    low = np.where(walls | nd.binary_dilation(hard, iterations=1) | newer, 0, low)
    dense = nd.uniform_filter((low > 0).astype('f4'), 5) > 0.42
    sm = nd.gaussian_filter(low, 0.8)
    top = dense & (sm == nd.maximum_filter(sm, 5)) & (sm > 0.2) & near
    jj, ii = np.nonzero(top)
    x, z, h = X0 + (ii + .5) * C, Z0 + (jj + .5) * C, nd.maximum_filter(low, 3)[jj, ii]
    ok = (x > -1000) & (x < 520) & (z > -430) & (z < 760)
    rows = np.stack([x[ok], z[ok], h[ok]], 1)
    d['shrubs'] = [round(float(q), 1) for r in rows for q in r]
    print(len(rows), 'shrubs')
    json.dump(d, open(js, 'w'), separators=(',', ':'), ensure_ascii=False)


if __name__ == '__main__':
    main(*sys.argv[1:4])
