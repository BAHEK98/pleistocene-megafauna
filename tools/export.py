"""python export.py вид ... — строит модели и пишет несжатые GLB в $OUT/raw (сжатие: optimize.mjs)."""
import sys, os, json, struct, numpy as np, species, rig as R
def glb(path, meshes, extras):
    bl = b''; ac = []; bv = []; ms = []; nd = []; mt = []
    def acc(a, t, ct, mm=False, target=34962):
        nonlocal bl
        a = np.ascontiguousarray(a); bv.append(dict(buffer=0, byteOffset=len(bl), byteLength=a.nbytes, target=target)); bl += a.tobytes(); bl += b'\0'*(-len(bl) % 4)
        d = dict(bufferView=len(bv)-1, componentType=ct, count=len(a), type=t)
        if mm: d.update(min=a.min(0).tolist(), max=a.max(0).tolist())
        ac.append(d); return len(ac)-1
    for name, V, F, N, C, X, r, W in meshes:
        at = dict(POSITION=acc(V.astype(np.float32), 'VEC3', 5126, True), NORMAL=acc(N.astype(np.float32), 'VEC3', 5126), COLOR_0=acc(np.c_[C, np.ones(len(C))].astype(np.float32), 'VEC4', 5126))
        if X is not None: at['_FUR'] = acc(X.astype(np.float32), 'VEC4', 5126)
        if W is not None:
            J, w = R.top4(W); at['_BONE'] = acc((J/255).astype(np.float32), 'VEC4', 5126); at['_BW'] = acc(w.astype(np.float32), 'VEC4', 5126)
        mt.append(dict(name=name, pbrMetallicRoughness=dict(metallicFactor=0, roughnessFactor=r)))
        ms.append(dict(name=name, primitives=[dict(attributes=at, indices=acc(F.astype(np.uint32).ravel(), 'SCALAR', 5125, target=34963), material=len(mt)-1)])); nd.append(dict(mesh=len(ms)-1, name=name))
    j = dict(asset=dict(version='2.0', generator='pleistocene-megafauna sculpt.py', copyright='CC0'), scene=0, scenes=[dict(nodes=list(range(len(nd))), extras=extras)], nodes=nd, meshes=ms, materials=mt, accessors=ac, bufferViews=bv, buffers=[dict(byteLength=len(bl))])
    js = json.dumps(j).encode(); js += b' '*(-len(js) % 4)
    open(path, 'wb').write(struct.pack('<III', 0x46546C67, 2, 28+len(js)+len(bl))+struct.pack('<II', len(js), 0x4E4F534A)+js+struct.pack('<II', len(bl), 0x004E4942)+bl)
def merge(g):
    from sculpt import normals
    Vs, Fs, Cs, Ns, o = [], [], [], [], 0
    for V, F, C in g: Vs.append(V); Fs.append(F+o); Cs.append(C); Ns.append(normals(V, F)); o += len(V)
    return np.vstack(Vs), np.vstack(Fs), np.vstack(Ns), np.clip(np.vstack(Cs), 0, 1)
def thin(V, F, C):
    """Крупные твёрдые детали (рога оленя) — упрощаем для телефона, цвет берём от ближайшей вершины."""
    if len(F) < 3000: return V, F, C
    from scipy.spatial import cKDTree; import fast_simplification as fs
    v, f = fs.simplify(V.astype(np.float32), F.astype(np.int32), target_count=max(1500, len(F)//4)); return np.asarray(v, float), f, C[cKDTree(V).query(v)[1]]
if __name__ == '__main__':
    O = os.environ['OUT']+'/raw'; os.makedirs(O+'/lod', exist_ok=True)
    for k in sys.argv[1:]:
        a = (species.ALL.get(k) or getattr(species, k))()
        def out(b, path, small):
          m = float(max(b['L'].max(), 1e-3)); L = b['L']/m; L[L < .02] = 0
          ms = [('body', b['V'], b['F'], b['N'], b['C']*b['ao'][:, None]**.85, np.c_[b['D'], L], .85, None)]; rig = None
          if k != 'human': rig, W = R.build(a, b['V'], b['F']); ms[0] = (*ms[0][:7], W); hw = lambda g: np.vstack([R.rigid(b['V'], W, p[0], rig) for p in g])
          else: hw = lambda g: None
          hard = [thin(*p) for p in a.hard] if small else a.hard
          if hard: V, F, N, C = merge(hard); ms.append(('hard', V, F, N, C, None, .5, hw(hard)))
          V, F, N, C = merge(a.eyes); ms.append(('eyes', V, F, N, C, None, .12, hw(a.eyes)))
          bb = np.vstack([x[1] for x in ms]); glb(path, ms, dict(furLength=m, size=(bb.max(0)-bb.min(0)).round(3).tolist(), rig=rig, eye=a.eyes[0][0].mean(0).round(3).tolist(), hk=round(float(getattr(a, 'hk', .3)), 3)))
          return m
        b = a.build(); m = out(b, f'{O}/{k}.glb', False)
        if k != 'human': out(a.lod(getattr(a, 'small', 30000)), f'{O}/lod/{k}.glb', True)
        print(k, 'fur', round(m, 3), 'k', round(getattr(a, 'hk', 0), 2), flush=True)
