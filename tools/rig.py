"""Скелет и веса вершин. Кости берутся из тех же анатомических тяжей, из которых вылеплена модель."""
import numpy as np
from sculpt import _eval, adj, ss
from scipy.spatial import cKDTree
# какие контрольные точки ноги считать суставами: плечо/таз, локоть/колено, запястье/скакательный, путовый/стопа
def leg_joints(name, m, digit):
    if m == 8: return [0, 1, 3, 6]
    if m == 6: return [0, 1, 3, 5]
    if m == 5: return [0, 1, 3, 4] if digit else [0, 1, 2, 3]
    return [0, 1, 2, 3][:m]

def build(a, V, F):
    P = {}
    for p in a.p:
        if not p.sub: P.setdefault(p.name, []).append(p)
    main = 'body' if 'body' in P else 'shell'
    B = []; idx = {}
    def bone(n, par, q): idx[n] = len(B); B.append([n, idx[par] if par else -1, *[round(float(x), 4) for x in q]]); return idx[n]
    bs = P[main][0].S[:, :3]; rear, front = bs[int(len(bs)*.86)], bs[int(len(bs)*.12)]; ax = front-rear; Lb = np.linalg.norm(ax); ax /= Lb
    H = float(V[:, 1].max()); hip = P['hleg'][0].C[0] if 'hleg' in P else P['thigh'][0].C[0]
    bone('root', None, [hip[0], hip[1], 0]); mid = rear+ax*Lb*.5; bone('chest', 'root', mid); br = rear+ax*Lb*.6; bone('breath', 'chest', br)
    ch = []                                                      # (расстояние, параметр, [(сустав, кость)], сторона)
    def chain(name, prims, joints, par, side=0, offs=None):
        ids = []; pts = [p.C for p in prims]
        d = np.full(len(V), 1e3); u = np.zeros(len(V)); o = 0
        for p in prims:
            dd, I = _eval(V, p.S); m = dd < d; d[m] = dd[m]; u[m] = o+I[m]/p.n; o += len(p.C)-1
        C = [pts[0][0]]+[q for c in pts for q in c[1:]]
        for k, j in enumerate(joints): ids.append(bone(f'{name}{k}', par if k == 0 else f'{name}{k-1}', C[j]))
        ch.append((d, u, joints, ids, side)); return ids, C
    hd = 'chest'
    if 'neck' in P:
        c = P['neck'][0].C; j = [0, len(c)//2] if len(c) >= 4 else [0]; ids, _ = chain('neck', P['neck'][:1], j, 'chest'); hd = f'neck{len(j)-1}'
    head, _ = chain('head', P['head'][:1]+[], [0], hd)
    rig = dict(head=head[0], neck=[i for n, i in idx.items() if n[:4] == 'neck'], root=0, chest=1, breath=2, legs=[], arms=[])
    if 'trunk' in P: rig['trunk'], _ = chain('trunk', P['trunk'][:1], [0, 1, 2, 3, 4], 'head0')
    if 'tail' in P: n = len(P['tail'][0].C); rig['tail'], _ = chain('tail', P['tail'][:1], list(range(0, n-1))[:5], 'root')
    if 'ear' in P: rig['ears'] = [chain('ear'+str(i), [p], [0], 'head0', np.sign(p.C[0][2]))[0][0] for i, p in enumerate(P['ear'][:2])]
    for nm, front_ in (('fleg', 1), ('hleg', 0)):
        for i, p in enumerate(P.get(nm, [])):
            sd = np.sign(p.C[0][2]); j = leg_joints(nm, len(p.C), hasattr(a, 'fx')); ids, C = chain(f'{nm}{i}_', [p], j, 'chest' if front_ else 'root', sd)
            ft = V[(V[:, 1] < .03*H+.02) & (V[:, 2]*sd > 0) & (abs(V[:, 0]-C[j[-1]][0]) < .22*H)]
            rig['legs'].append(dict(b=ids, side=int(sd), front=front_, sole=[round(float(ft[:, 0].min()-C[j[-1]][0]), 3), round(float(ft[:, 0].max()-C[j[-1]][0]), 3)]))
    for i in range(len(P.get('thigh', []))):                      # кенгуру: бедро + голень + длинная стопа
        t, s, f = P['thigh'][i], P['shin'][i], P['foot'][i]; sd = np.sign(t.C[0][2])
        ids, C = chain(f'hleg{i}_', [t, s, f], [0, 2, 5, 7], 'root', sd); rig['legs'].append(dict(b=ids, side=int(sd), front=0, sole=[-.02, .28]))
    if 'arm' in P:
        for i, p in enumerate(P['arm'][:2]): ids, _ = chain(f'arm{i}_', [p], [0, 1, 2] if len(p.C) < 5 else [0, 1, 3], 'chest', np.sign(p.C[0][2])); rig['arms'].append(ids)
    W = np.zeros((len(V), len(B))); sg = .02*H; db = _eval(V, P[main][0].S)[0]
    if main == 'shell': db = np.minimum(db, _eval(V, P['under'][0].S)[0])
    f = lambda d: np.exp(-np.maximum(d, -sg)/sg*1.2)+1e-9
    wb = f(db); t = (V-rear)@ax/Lb; c = ss(.3, .7, t) if main == 'body' else 0*t
    bump = np.exp(-((t-.6)/.3)**2)*(.75 if main == 'body' else 0)
    if main == 'shell': wb *= 1+4*np.clip(a.w['shell']+a.w['hump'], 0, 1)
    W[:, 0] = wb*(1-c)*(1-bump); W[:, 1] = wb*c*(1-bump); W[:, 2] = wb*bump
    for d, u, js, ids, side in ch:
        w = f(d)*(1 if not side else ss(-.015*H, .03*H, V[:, 2]*side)); rest = np.ones(len(V))
        for k in range(len(js)-1, -1, -1):
            s = ss(js[k]-.3, js[k]+.3, u) if k else 1.; W[:, ids[k]] += w*rest*s; rest = rest*(1-s)
    W /= W.sum(1)[:, None]; A = adj(F, len(V))
    for _ in range(26): W = .4*W+.6*(A@W)
    rig['biped'] = not any(l['front'] for l in rig['legs']); rig['bones'] = B; rig['hip'] = round(float(hip[1]), 3); rig['H'] = round(H, 3)
    return rig, W

def top4(W):
    J = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, J, 1); w /= w.sum(1)[:, None]; return J, w
def rigid(V, W, piece, rig=None):
    """Рог, коготь, глаз — жёсткая деталь: берёт веса ближайшей кожи у основания."""
    m = min(14, len(piece)); i = cKDTree(V).query(piece[:m])[1]; w = W[i].mean(0)
    if rig:                                                      # рога, бивни, зубы и глаза сидят на черепе, даже если рядом ухо или хобот
        h = [rig['head'], *rig.get('ears', []), *rig.get('trunk', []), *rig['neck'][-1:]]
        if w[h].sum() > .5: w = np.eye(W.shape[1])[rig['head']]
    return np.repeat(w[None], len(piece), 0)
