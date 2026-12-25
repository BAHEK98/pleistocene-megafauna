"""Мини-движок SDF-скульптинга: анатомические «тяжи» -> гладкое объединение -> marching cubes.
Оси: +x — голова, +y — вверх, z — вбок. Единицы — метры."""
import numpy as np, numba as nb
from skimage.measure import marching_cubes
from scipy.ndimage import map_coordinates
import fast_simplification

def hexc(h):
    h = h.lstrip('#'); c = np.array([int(h[i:i+2], 16) for i in (0, 2, 4)]) / 255.
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)

def spline(P, n):
    """Catmull-Rom (центростремительный по индексу) по строкам P."""
    P = np.asarray(P, float); m = len(P)
    if m == 2: return P[0] + (P[1] - P[0]) * np.linspace(0, 1, 2)[:, None]
    E = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]]); out = []
    for i in range(1, m):
        p0, p1, p2, p3 = E[i-1:i+3]
        for t in np.linspace(0, 1, n, endpoint=False):
            out.append(.5 * (2*p1 + (p2-p0)*t + (2*p0-5*p1+4*p2-p3)*t*t + (3*p1-p0-3*p2+p3)*t**3))
    return np.array(out + [P[-1]])

@nb.njit(fastmath=True, cache=True)
def _d1(x, y, z, S):
    best = 1e9; bi = 0
    for i in range(S.shape[0] - 1):
        a = S[i]; b = S[i+1]
        dx = b[0]-a[0]; dy = b[1]-a[1]; dz = b[2]-a[2]
        L2 = dx*dx+dy*dy+dz*dz+1e-12
        px = x-a[0]; py = y-a[1]; pz = z-a[2]
        t = (px*dx+py*dy+pz*dz)/L2; t = min(1., max(0., t))
        px -= t*dx; py -= t*dy; pz -= t*dz
        ra = a[3]+t*(b[3]-a[3]); rb = a[4]+t*(b[4]-a[4]); rc = min(ra, rb)
        nx = a[5]+t*(b[5]-a[5]); ny = a[6]+t*(b[6]-a[6]); nz = a[7]+t*(b[7]-a[7])
        bx = a[8]+t*(b[8]-a[8]); by = a[9]+t*(b[9]-a[9]); bz = a[10]+t*(b[10]-a[10])
        u = px*nx+py*ny+pz*nz; v = px*bx+py*by+pz*bz
        w2 = max(0., px*px+py*py+pz*pz-u*u-v*v)
        k0 = np.sqrt((u/ra)**2+(v/rb)**2+w2/(rc*rc))
        k1 = np.sqrt((u/ra**2)**2+(v/rb**2)**2+w2/rc**4)
        d = k0*(k0-1)/k1 if k1 > 1e-9 else -rc
        if d < best: best = d; bi = i
    return best, bi

@nb.njit(parallel=True, fastmath=True, cache=True)
def _field(D, o, h, S, lo, hi, k, sub):
    for i in nb.prange(lo[0], hi[0]):
        for j in range(lo[1], hi[1]):
            for l in range(lo[2], hi[2]):
                d, _ = _d1(o[0]+i*h, o[1]+j*h, o[2]+l*h, S)
                c = D[i, j, l]
                if sub:
                    q = max(k-abs(-d-c), 0.)/k; D[i, j, l] = max(c, -d)+q*q*k*.25
                else:
                    q = max(k-abs(d-c), 0.)/k; D[i, j, l] = min(c, d)-q*q*k*.25

@nb.njit(parallel=True, fastmath=True, cache=True)
def _eval(V, S):
    d = np.empty(len(V)); I = np.empty(len(V), np.int64)
    for i in nb.prange(len(V)): d[i], I[i] = _d1(V[i, 0], V[i, 1], V[i, 2], S)
    return d, I

class Prim:
    def __init__(s, name, P, k=.05, col=None, fur=None, sub=False, ref=(0, 0, 1), n=12, side=0, over=0, mark=False, op=1.):
        P = np.array([list(p) + ([p[3]] if len(p) == 4 else []) for p in P], float)
        S = spline(P, n); S[:, 3:5] = np.maximum(S[:, 3:5], 1e-4)
        T = np.gradient(S[:, :3], axis=0); T /= np.linalg.norm(T, axis=1)[:, None] + 1e-9
        r = np.array(ref, float); B = r - (T @ r)[:, None] * T; B /= np.linalg.norm(B, axis=1)[:, None] + 1e-9
        s.S = np.hstack([S, np.cross(B, T), B]); s.T = T
        s.C = P[:, :3].copy(); s.n = n if len(P) > 2 else 1
        s.name, s.k, s.col, s.fur, s.sub = name, max(k, 1e-4), col, fur, sub
        s.over, s.mark, s.op = over, mark, op               # over: чёткая покраска поверх (ширина края, м); mark: только краска, без формы
        r = s.S[:, 3:5].max(1)[:, None]; s.lo, s.hi = (S[:, :3]-r).min(0), (S[:, :3]+r).max(0)

class Model:
    """add(name, [(x,y,z,a[,b])...]) — a: полутолщина в сагиттальной плоскости, b: полуширина вбок."""
    def __init__(s): s.p = []; s.extra = []
    def add(s, name, P, mirror=None, **kw):
        P = [tuple(p) for p in P]
        if mirror is None: mirror = any(abs(p[2]) > 1e-6 for p in P)
        s.p.append(Prim(name, P, **kw))
        if mirror:
            kw = dict(kw); r = kw.get('ref', (0, 0, 1)); kw['ref'] = (r[0], r[1], -r[2]) if tuple(r) != (0, 0, 1) else r
            s.p.append(Prim(name, [(p[0], p[1], -p[2], *p[3:]) for p in P], **kw))
    def one(s, name, P, **kw): s.p.append(Prim(name, P, **kw))

    def sdf(s, V, pad=.03):
        """Точное поле в точках: та же последовательность гладких объединений, что и в сетке."""
        V = np.asarray(V, float); D = np.full(len(V), 1e3)
        for p in s.p:
            if p.mark: continue
            e = p.k+pad; i = np.where(((V > p.lo-e) & (V < p.hi+e)).all(1))[0]
            if not len(i): continue
            d = _eval(V[i], p.S)[0]; c = D[i]
            if p.sub: q = np.maximum(p.k-abs(-d-c), 0)/p.k; D[i] = np.maximum(c, -d)+q*q*p.k*.25
            else: q = np.maximum(p.k-abs(d-c), 0)/p.k; D[i] = np.minimum(c, d)-q*q*p.k*.25
        return D
    def zsurf(s, x, y, zmax=1.2, n=160):
        """Полуширина тела в точке бокового вида (x, y); 0 — мимо силуэта."""
        z = np.linspace(0, zmax, n); d = s.sdf(np.c_[np.full(n, x), np.full(n, y), z], .02); i = np.where(d < 0)[0]
        if not len(i) or i[-1] == n-1: return 0.
        i = i[-1]; return z[i]+(z[1]-z[0])*d[i]/(d[i]-d[i+1]) if d[i+1] < 1e2 else z[i]
    def refine(s, V, F, C, R, target):
        """Мельчим сетку внутри шара головы и сажаем вершины на точную поверхность."""
        lv = int(np.clip(np.ceil(np.log2(s.h/target)), 0, 3))
        for _ in range(lv):
            a = np.linalg.norm(V-C, axis=1) < R; E = np.sort(np.vstack([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), 1); m = a[E].all(1)
            U, inv = np.unique(E[m], axis=0, return_inverse=True); id_ = np.full(len(E), -1); id_[m] = len(V)+inv.ravel(); id_ = id_.reshape(3, -1).T
            V = np.vstack([V, V[U].mean(1)]); n = (id_ >= 0).sum(1); out = [F[n == 0]]
            f, e = F[n == 3], id_[n == 3]; out += [np.c_[f[:, 0], e[:, 0], e[:, 2]], np.c_[f[:, 1], e[:, 1], e[:, 0]], np.c_[f[:, 2], e[:, 2], e[:, 1]], e]
            for k in range(3): q = (n == 1) & (id_[:, k] >= 0); f, e = F[q], id_[q, k]; out += [np.c_[f[:, k], e, f[:, (k+2) % 3]], np.c_[e, f[:, (k+1) % 3], f[:, (k+2) % 3]]]
            F = np.vstack(out)
        i = np.where(np.linalg.norm(V-C, axis=1) < R*.98)[0]; P = V[i]; e = target*.5; K = np.array([[1, -1, -1], [-1, -1, 1], [-1, 1, -1], [1, 1, 1.]]); lim = s.h*1.5
        for it in range(5):
            if it in (0, 2, 4): G = sum(k*s.sdf(P+k*e)[:, None] for k in K); G /= np.linalg.norm(G, axis=1)[:, None]+1e-9
            P = P-G*np.clip(s.sdf(P), -lim, lim)[:, None]*.85
        V[i] = P; return taubin(V, F, 1), F

    def mesh(s, res=230, faces=60000, smooth=2, head=None, detail=None):
        pos = [p for p in s.p if not p.sub and not p.mark]
        lo = np.min([(p.S[:, :3]-p.S[:, 3:5].max(1)[:, None]).min(0) for p in pos], 0)
        hi = np.max([(p.S[:, :3]+p.S[:, 3:5].max(1)[:, None]).max(0) for p in pos], 0)
        h = (hi-lo).max()/res; lo = lo-5*h; dim = np.ceil((hi-lo)/h).astype(int)+6
        D = np.full(dim, 1e3, np.float32)
        for p in s.p:
            if p.mark: continue
            m = p.S[:, 3:5].max(1)[:, None]; e = p.k+4*h
            a = np.clip(np.floor(((p.S[:, :3]-m).min(0)-e-lo)/h).astype(int), 0, dim)
            b = np.clip(np.ceil(((p.S[:, :3]+m).max(0)+e-lo)/h).astype(int), 0, dim)
            _field(D, lo, h, p.S, a, b, max(p.k, 1e-4), p.sub)
        s.D, s.lo, s.h = D, lo, h
        V, F, N, _ = marching_cubes(np.minimum(D, 6*h), 0)
        V = V*h+lo
        V = taubin(V, F, smooth)
        if (normals(V, F)*(V-V.mean(0))).sum() < 0: F = F[:, ::-1]
        if head is not None: V, F = s.refine(V, F, *head[:3])
        if detail: V = V+normals(V, F)*detail(V)[:, None]
        F = keep_big(V, F); V, F = compact(V, F); s.full = V, F; V, F = simplify(V, F, faces, head)
        N = normals(V, F)
        if (N*(V-V.mean(0))).sum() < 0: F = F[:, ::-1]; N = -N
        return V, F, N

    def shade(s, V, N, sigma, default=('#777777', .0)):
        """Цвет, длина меха и направление ворса из ближайших примитивов + AO по полю."""
        W = 0; C = 0; L = 0; Dn = 0; s.w = {}
        for p in s.p:
            if p.sub or p.mark: continue
            d, I = _eval(V, p.S); w = np.exp(-np.maximum(d, -sigma)/sigma)+1e-12
            s.w[p.name] = s.w.get(p.name, 0)+w
            C = C+w[:, None]*hexc(p.col or default[0]); L = L+w*(default[1] if p.fur is None else p.fur)
            Dn = Dn+w[:, None]*p.T[I]; W = W+w
        for k in s.w: s.w[k] = s.w[k]/W
        ao = np.zeros(len(V)); tot = 0
        for i, m in enumerate((1.5, 3, 6, 12, 20)):
            q = (V+N*s.h*m-s.lo)/s.h
            f = map_coordinates(s.D, q.T, order=1, mode='nearest'); g = .75**i
            ao += g*np.clip(1-f/(s.h*m), 0, 1); tot += g
        return C/W[:, None], L/W, Dn/(np.linalg.norm(Dn, axis=1)[:, None]+1e-9), np.clip(1-ao/tot*1.15, 0, 1)

def simplify(V, F, faces, head=None):
    """Квадрики в «линзе»: голова увеличена, поэтому на неё уходит больше треугольников."""
    if len(F) <= faces: return V, F
    if head is None: V, F = fast_simplification.simplify(V.astype(np.float32), F.astype(np.int32), target_count=faces, agg=4)
    else:
        C, R, _, m = head; d = V-C; r = np.linalg.norm(d, axis=1)+1e-9; V = C+d*(np.where(r < R, m*r, r+(m-1)*R)/r)[:, None]
        V, F = fast_simplification.simplify(V.astype(np.float32), F.astype(np.int32), target_count=faces, agg=4); V = np.asarray(V, float)
        d = V-C; r = np.linalg.norm(d, axis=1)+1e-9; V = C+d*(np.where(r < R*m, r/m, r-(m-1)*R)/r)[:, None]
    return compact(V, keep_big(V, F))
def adj(F, n):
    from scipy.sparse import coo_matrix
    i = np.r_[F[:, 0], F[:, 1], F[:, 2]]; j = np.r_[F[:, 1], F[:, 2], F[:, 0]]
    A = coo_matrix((np.ones(len(i)*2), (np.r_[i, j], np.r_[j, i])), (n, n)).tocsr(); A.data[:] = 1
    from scipy.sparse import diags
    return diags(1/np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A
def taubin(V, F, it):
    A = adj(F, len(V))
    for _ in range(it): V = V+.5*(A@V-V); V = V-.52*(A@V-V)
    return V
def normals(V, F):
    f = np.cross(V[F[:, 1]]-V[F[:, 0]], V[F[:, 2]]-V[F[:, 0]]); N = np.zeros_like(V, float)
    for i in range(3): np.add.at(N, F[:, i], f)
    return N/(np.linalg.norm(N, axis=1)[:, None]+1e-12)
def keep_big(V, F):
    from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components
    _, l = connected_components(coo_matrix((np.ones(len(F)*2), (np.r_[F[:, 0], F[:, 1]], np.r_[F[:, 1], F[:, 2]])), (len(V),)*2))
    c = np.bincount(l[F[:, 0]]); return F[c[l[F[:, 0]]] > .004*len(F)]
def compact(V, F):
    u, inv = np.unique(F, return_inverse=True); return np.asarray(V, float)[u], inv.reshape(F.shape)

def tube(P, seg=14, n=8, ref=(0, 0, 1), twist=0):
    """Сплошная трубка-кость/рог/бивень. P: (x,y,z,a[,b])."""
    P = np.array([list(p)+([p[3]] if len(p) == 4 else []) for p in P], float); S = spline(P, n)
    T = np.gradient(S[:, :3], axis=0); T /= np.linalg.norm(T, axis=1)[:, None]+1e-9
    B = np.zeros_like(T); b = np.array(ref, float)
    for i, t in enumerate(T):  # параллельный перенос репера, без скручивания
        b = b-(b@t)*t; b /= np.linalg.norm(b)+1e-9; B[i] = b
    M = np.cross(B, T); th = np.linspace(0, 2*np.pi, seg, endpoint=False)
    V = (S[:, None, :3]+S[:, 3, None, None]*np.cos(th)[None, :, None]*M[:, None]+S[:, 4, None, None]*np.sin(th)[None, :, None]*B[:, None]).reshape(-1, 3)
    m = len(S); F = []
    for i in range(m-1):
        for j in range(seg):
            a, b_ = i*seg+j, i*seg+(j+1) % seg; F += [(a, b_, a+seg), (b_, b_+seg, a+seg)]
    V = np.vstack([V, S[0, :3], S[-1, :3]]); q = len(V)
    for j in range(seg): F += [(q-2, (j+1) % seg, j), (q-1, (m-1)*seg+j, (m-1)*seg+(j+1) % seg)]
    F = np.array(F); t = np.r_[np.repeat(np.linspace(0, 1, m), seg), 0, 1]
    f = np.cross(V[F[:, 1]]-V[F[:, 0]], V[F[:, 2]]-V[F[:, 0]])
    if (f*(V[F].mean(1))).sum() < 0: F = F[:, ::-1]
    return V, F, t
def sphere(c, r, n=20):
    u, v = np.meshgrid(np.linspace(0, 2*np.pi, n+1), np.linspace(0, np.pi, n//2+1)); u, v = u.ravel(), v.ravel()
    X = np.c_[np.sin(v)*np.cos(u), np.cos(v), np.sin(v)*np.sin(u)]; F = []
    for i in range(n//2):
        for j in range(n):
            a = i*(n+1)+j; F += [(a, a+1, a+n+1), (a+1, a+n+2, a+n+1)]
    return X*r+np.array(c), np.array(F), X
def fbm(V, f, oct=4, seed=0):
    """Дешёвый псевдошум из синусов — для пятен и неровностей."""
    r = np.random.RandomState(seed); o = 0; a = 1; s = 0
    for _ in range(oct):
        for _ in range(4):
            d = r.randn(3); d /= np.linalg.norm(d); o = o+a*np.sin(V@d*f*6.28+r.rand()*6.28+1.3*np.sin(V@r.randn(3)*f*3))
        s += a*2.8; a *= .55; f *= 2.03
    return o/s
def ss(a, b, x): t = np.clip((x-a)/(b-a), 0, 1); return t*t*(3-2*t)
