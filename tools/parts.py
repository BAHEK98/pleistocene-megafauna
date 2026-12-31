"""Общие анатомические детали: глаза, уши, лапы, когти, ноги, локальная система координат головы."""
import numpy as np
from sculpt import *
from sculpt import _eval

class Frame:
    """Локальная система головы: u вперёд, v вверх, z вбок; pitch в градусах (минус — нос вниз)."""
    def __init__(s, o, pitch, k): s.o = np.array(o, float); a = np.radians(pitch); s.c, s.s, s.k = np.cos(a), np.sin(a), k
    def __call__(s, P):
        return [(s.o[0]+s.k*(p[0]*s.c-p[1]*s.s), s.o[1]+s.k*(p[0]*s.s+p[1]*s.c), s.o[2]+s.k*p[2], *[s.k*q for q in p[3:]]) for p in P]
    def pt(s, u, v, z): return np.array(s([(u, v, z)])[0])

class Animal(Model):
    def __init__(s):
        super().__init__(); s.hard = []; s.eyes = []; s.paint = None; s.res = 380; s.faces = 64000; s.sigma = .03; s.ground = True; s.eyeseg = 48; s.ribs = None; s.detail = None; s.lens = 2.4
    # твёрдые части: рога, бивни, когти, зубы
    def horn(s, P, c0, c1, mirror=None, seg=14, n=8, power=1., ring=0, ringd=0, **kw):
        P = [tuple(p) for p in P]
        if mirror is None: mirror = any(abs(p[2]) > 1e-6 for p in P)
        for sg in ((1, -1) if mirror else (1,)):
            V, F, t = tube([(p[0], p[1], p[2]*sg, *p[3:]) for p in P], seg, n, **kw)
            col = hexc(c0)+(hexc(c1)-hexc(c0))*(t**power)[:, None]
            if ring: col = col*(1-ringd*(.5+.5*np.sin(t*ring*6.28)))[:, None]
            s.hard.append((V, F, col))
    def eye(s, c, r, iris='#3a2412', out=(0.25, .12, 1), lid=1., col='#2a211b', pupil='round', open_=(.46, .46), tilt=0., rim=1.):
        """Глаз утоплен в глазницу, веки лежат на глазном яблоке миндалевидной щелью. tilt — опущен внутренний угол, рад."""
        out = np.array(out, float); out /= np.linalg.norm(out); r = r*1.22; hk = getattr(s, 'hk', r*20)
        t = np.linspace(-r, r*14, 260); Q = np.array(c, float)+out*t[:, None]; ins = np.where(s.sdf(Q) < 0)[0]
        c = Q[ins.max() if len(ins) else 0]-out*r*.6
        for sg in (1, -1):
            C = np.array([c[0], c[1], c[2]*sg]); o = out*[1, 1, sg]
            V, F, X = sphere(C, r, s.eyeseg); d = X@o; f0 = np.cross([0, 1, 0], o); f0 /= np.linalg.norm(f0); up = np.cross(o, f0); fw = f0*np.sign(f0[0] or 1)   # fw — к носу
            f_ = fw*np.cos(tilt)-up*np.sin(tilt); u_ = up*np.cos(tilt)+fw*np.sin(tilt); eu, ev = X@f_, X@u_
            rad = np.where(d > 0, np.hypot(eu, ev), 2.); th = np.arctan2(ev, eu); fib = .82+.3*np.sin(th*23+3*np.sin(th*7))*np.sin(th*41); I = hexc(iris)
            pup = np.hypot(eu/.36, ev/.36) if pupil == 'round' else np.maximum(abs(eu)/.55, abs(ev)/.26)
            ic = I[None]*fib[:, None]*(.95-.62*ss(.5, .8, rad))[:, None]; sc = hexc('#3a2a20')[None]*(1+.7*ss(.85, 1, rad))[:, None]
            col_ = ic+(sc-ic)*ss(.76, .84, rad)[:, None]; col_ = hexc('#020202')+(col_-hexc('#020202'))*ss(.92, 1.08, pup)[:, None]
            s.eyes.append((V, F, col_))
            for q, op in ((1, open_[0]), (-1, open_[1])):
                P = []
                for a in np.linspace(-1.12, 1.12, 9):
                    ph = q*(op*np.cos(a*1.35)+.12); w = r*(.13+.1*np.cos(a))*lid*(1.15 if q > 0 else .9)
                    P.append((*(C+r*1.1*(np.cos(ph)*(np.cos(a)*o+np.sin(a)*f_)+np.sin(ph)*u_)), w, w))
                s.one('lid', P, k=r*.3, col=col, fur=0, n=4, over=r*.12*rim)
            if rim: s.one('lid', [(*(C+r*1.05*(o*.35+f_*1.0)), r*.16), (*(C+r*1.15*(o*.15+f_*1.35-u_*.12)), r*.08)], mark=True, col=col, fur=0, over=r*.2)     # слёзный угол
        s.eyec = c, r
    # линии и мышцы задаются в боковой проекции, глубину находит zsurf
    def groove(s, P, r, k=None, depth=.35, col=None, over=0):
        Q = [(x, y, s.zsurf(x, y)) for x, y in P]; Q = [(x, y, z+r*(1-2*depth), r*(.45 if i in (0, len(Q)-1) else 1)) for i, (x, y, z) in enumerate(Q) if z > 0]
        if len(Q) > 1: s.add('groove', Q, k=k or r*3, sub=True, col=col, fur=0 if col else None, over=over, n=6)
    def soft(s, P, r, k, amt=1.):
        """Мягкая ложбина между мышцами: инструмент лишь касается кожи, глубина ≈ k/4·(доля касания)²."""
        s.groove(P, r, k, -k*max(.62-.34*amt, .1)/(2*r))
    def bulge(s, P, k, out=.4, col=None, fur=None):
        Q = [(x, y, s.zsurf(x, y), a, b) for x, y, a, b in P]; Q = [(x, y, max(z-b*(1-out), .001), a, b) for x, y, z, a, b in Q if z > 0]
        if len(Q) > 1: s.add('musc', Q, k=k, col=col or s.p[0].col, fur=s.p[0].fur if fur is None else fur, n=6)
    def muscles(s, H, fx, rx, el, st, ho, col, fur, amt=1.):
        """Поверхностные мышцы четвероногого в долях H: el, st, ho — высота локтя, колена и скакательного сустава."""
        S = lambda P: [tuple(H*q for q in p) for p in P]; B = lambda P: s.bulge(S(P), .045*H, .3*amt, col, fur); G = lambda P, r=.014: s.soft(S(P), r*H, .07*H, amt*.45)
        B([(fx-.01, .93, .05, .03), (fx+.075, .74, .055, .035)]); B([(fx-.11, .89, .055, .03), (fx-.01, .73, .06, .035)])                       # над- и подостная
        B([(fx-.14, .72, .055, .04), (fx-.1, .61, .065, .045), (fx-.055, el+.02, .034, .03)]); B([(fx+.1, .74, .045, .035), (fx+.065, .6, .042, .035)])   # трицепс, дельта
        B([(rx+.15, .84, .05, .035), (rx+.03, .81, .065, .04)]); B([(rx+.17, .74, .05, .035), (rx+.175, .63, .055, .04), (rx+.15, st, .034, .03)])      # ягодичная, широкая бедра
        B([(rx+.01, .75, .065, .04), (rx+.05, .62, .07, .045), (rx+.085, st-.02, .036, .03)]); B([(rx-.08, .73, .036, .03), (rx-.055, .6, .042, .03), (rx+.0, st-.08, .028, .024)])
        B([(rx+.04, st-.06, .036, .03), (rx-.045, ho+.07, .022, .02)])
        G([(fx-.05, .93), (fx+.0, .82), (fx+.03, .72)]); G([(fx-.03, .73), (fx-.015, .63), (fx+.0, .54)]); G([(fx-.19, .86), (fx-.2, .72), (fx-.15, .58)])
        G([(rx+.105, .8), (rx+.115, .67), (rx+.125, st+.02)]); G([(rx-.04, .75), (rx-.005, .61), (rx+.04, st-.04)]); G([(rx+.27, .78), (rx+.255, .66), (rx+.22, .57)])
        s.ribs = (H*(rx+.32), H*(fx-.2), .0003*H*amt, H)
    def ear(s, base, tip, thick, width, col, inner='#6b4a3c', fur=.01, ref=(0, 0, 1), cup=(1, 0, .25), k=.02, shape=(.62, 1, .85, .25)):
        b, t = np.array(base, float), np.array(tip, float); n = np.array(cup, float); n /= np.linalg.norm(n)
        P = [(*(b+(t-b)*q), thick*(1.2-.6*q), width*w) for q, w in zip((0, .4, .75, 1), shape)]
        s.add('ear', P, k=k, col=col, fur=fur, ref=ref)
        P = [(*(b+(t-b)*q+n*thick*1.0), thick*1.0, width*w*.74) for q, w in zip((.12, .45, .75, .93), shape)]
        s.add('earin', P, k=thick*.4, sub=True, ref=ref, col=inner, fur=fur*.25, over=thick*.35, op=.8)
    def legs(s, name, P, swing, k, col=None, fur=None, tail=None, **kw):
        """Нога с анатомией для обеих сторон и своим махом; tail(side, fn) достраивает ступню."""
        top = P[0][1]
        for sg, w in ((1, 0), (-1, 0)):  # лепим в нейтральной стойке, шаг добавляет скелет
            def T(Q, w=w, sg=sg): return [(p[0]+w*(1-p[1]/top), p[1], p[2]*sg, *p[3:]) for p in Q]
            s.one(name, T(P), k=k, col=col, fur=fur, **kw)
            if tail: tail(T)
    def paw(s, x, z, L, W, claw, col, ccol='#2b2622', toes=4, fur=.012, claw_r=.12, h=None, cc=None):
        """Лапа: пятка в (x,z), длина L, ширина W."""
        h = h or L*.24
        def f(T):
            s.one('foot', T([(x+L*.08, h*.95, z, h*.9, W*.36), (x+L*.3, h*.95, z, h*.9, W*.45), (x+L*.55, h*.8, z, h*.7, W*.46)]), k=h*.7, col=col, fur=fur)
            for i in range(toes):
                q = (i-(toes-1)/2)/((toes-1)/2); zz = z+q*W*.39; adv = L*(.12*(1-abs(q)**2))
                r = W*.17*(4/toes)**.5
                s.one('foot', T([(x+L*.45+adv, h*.75, zz*1+0, r*1.05, r*.9), (x+L*.7+adv, h*.72, zz, r*1.15, r), (x+L*.88+adv, r*.85, zz, r*.85, r*.85)]), k=r*.35, col=col, fur=fur*.6)
                if claw:
                    e = T([(x+L*.9+adv, r*1.0, zz, claw*claw_r*1.6, claw*claw_r), (x+L*.9+adv+claw*.55, r*.95, zz, claw*claw_r*1.2, claw*claw_r*.8), (x+L*.9+adv+claw, max(r*.95-claw*.45, .004), zz, claw*.02, claw*.02)])
                    s.horn(e, ccol, cc or '#6d6255', mirror=False, seg=8, n=4)
        return f
    def hoof(s, x, y, z, L, W, col='#1d1916', split=True):
        def f(T):
            for q in ((-1, 1) if split else (0,)):
                w = W*(.27 if split else .5); zz = z+q*W*.25
                s.one('hoof', T([(x-L*.15, y*.95, zz, L*.32, w), (x+L*.05, y*.45, zz, L*.42, w*1.08), (x+L*.14, 0.0, zz, L*.5, w*1.12)]), k=.008, col=col, fur=0)
                if split: s.one('dew', T([(x-L*.42, y*1.75, zz*1.0, L*.12, W*.12), (x-L*.5, y*1.3, zz, L*.09, W*.1)]), k=.01, col=col, fur=0)
        return f

    def headball(s):
        """Шар, в котором сетка мельчится: голова без хобота."""
        P = np.vstack([p.S[:, :3] for p in s.p if p.name in ('head', 'jaw', 'nosep', 'nose', 'muz', 'lid', 'prob', 'casque')]); c = (P.max(0)+P.min(0))/2; c[2] = 0
        return c, np.linalg.norm(P-c, axis=1).max()+.16*s.hk, s.hk*.0058, s.lens
    def relief(s, V):
        o = np.zeros(len(V))
        if s.ribs:
            a, b, m, H = s.ribs; x = V[:, 0]+.22*(V[:, 1]-.7*H); t = ss(a, a+.1*H, x)*ss(b, b-.1*H, x)*ss(.5*H, .6*H, V[:, 1])*ss(.95*H, .84*H, V[:, 1]); o += m*t*np.sin(x*6.28/(.058*H))
        return o+(s.detail(V) if s.detail else 0)
    def near(s, V, name): return np.min([_eval(V, p.S)[0] for p in s.p if p.name == name], 0)
    def dress(s, V, F, N):
        C, L, D, ao = s.shade(V, N, s.sigma)
        if s.paint: C, L = s.paint(V, N, C, L, s.w)[:2]
        L = np.maximum(L, 0)
        for p in s.p:                                                   # чёткая краска: нос, губы, веки, отметины
            if not p.over: continue
            i = np.where(((V > p.lo-p.over) & (V < p.hi+p.over)).all(1))[0]
            if not len(i): continue
            t = (1-ss(0, p.over, _eval(V[i], p.S)[0]))*p.op
            if p.col: C[i] += (hexc(p.col)-C[i])*t[:, None]
            if p.fur is not None: L[i] += (p.fur-L[i])*t
        c, R, h, _ = s.headball(); i = np.where(np.linalg.norm(V-c, axis=1) < R)[0]; q = 0     # тонкое затенение складок лица
        for m, w in ((.012, .4), (.03, .35), (.07, .25)): e = m*s.hk; q = q+w*np.clip(1-s.sdf(V[i]+N[i]*e)/e, 0, 1)
        ao[i] *= 1-.85*np.clip(q-.12, 0, 1)
        return dict(V=V, F=F, N=N, C=np.clip(C, 0, 1), L=L, D=D, ao=ao)
    def build(s):
        hb = s.headball() if hasattr(s, 'hk') else None
        V, F, N = s.mesh(s.res, s.faces, head=hb, detail=s.relief if hb else None); V[:, 1] = np.maximum(V[:, 1], 0)
        if hb is None: C, L, D, ao = s.shade(V, N, s.sigma); return dict(V=V, F=F, N=N, C=np.clip(C, 0, 1), L=np.maximum(L, 0), D=D, ao=ao)
        return s.dress(V, F, N)
    def lod(s, faces):
        """Облегчённая сетка для телефона из того же полного скульпта."""
        V, F = simplify(*s.full, faces, s.headball()); V[:, 1] = np.maximum(V[:, 1], 0); return s.dress(V, F, normals(V, F))

class Face:
    """Лепка морды в координатах головы: формы, прорези (рот, ноздри), отметины."""
    def __init__(s, a, F, col, fur): s.a, s.F, s.k, s.col, s.fur = a, F, F.k, col, fur; a.hk = F.k
    def add(s, name, P, k=.05, col=None, fur=None, over=0, **kw): s.a.add(name, s.F(P), k=k*s.k, col=col or s.col, fur=s.fur if fur is None else fur, over=over*s.k, **kw)
    def cut(s, P, k=.014, col='#140b09', over=.012, **kw): s.a.add('cut', s.F(P), k=k*s.k, sub=True, col=col, fur=0, over=over*s.k, **kw)
    def hollow(s, P, k=.08): s.a.add('hollow', s.F(P), k=k*s.k, sub=True)
    def mark(s, P, col, w, fur=None, op=1.): s.a.add('mark', s.F(P), mark=True, col=col, fur=fur, over=w*s.k, op=op)
    def z(s, u, v): x, y, _ = s.F.pt(u, v, 0); return s.a.zsurf(x, y, 1.2*s.k)/s.k
    def line(s, P, r=.008, k=.02, col=None, over=0, depth=.5):
        """Складка по поверхности: точки (u, v) в боковой проекции."""
        s.a.groove([s.F.pt(u, v, 0)[:2] for u, v in P], r*s.k, k*s.k, depth, col, over*s.k)
    def mouth(s, P, tip, lip='#231411', w=.02, r=.009, low=.02):
        """Щель рта от угла к носу: (u, v) на боку, tip — точка по центру; дальше тёмные губы."""
        Q = [(u, v, max(s.z(u, v), .02)) for u, v in P]
        A = [(u, v, z, r*(.6 if i == 0 else 1), r*2.6) for i, (u, v, z) in enumerate(Q)]+[(tip[0], tip[1], 0, r, r*2.6)]
        s.cut(A, k=.012, col=lip, over=w); s.mark([(u, v-w*.7, max(z-.004, 0), r) for u, v, z, *_ in A[1:]], lip, w*.7, 0, .75)
    def nostril(s, P, r=.02, col='#0c0706', over=.014): s.cut([(u, v, z, q*r, q*r) for u, v, z, q in P], k=.012, col=col, over=over)
    def folds(s, u, v, rs, a0=-2.6, a1=-.5, r=.005):
        for q in rs: s.line([(u+q*np.cos(t)*1.15, v+q*np.sin(t)) for t in np.linspace(a0, a1, 6)], r, .016)
    def whiskers(s, u, v, L, n=4, rows=3, col='#e8e0d0', du=.055, dv=.03):
        for i in range(rows):
            for j in range(n):
                uu, vv = u-j*du, v-i*dv; z = s.z(uu, vv)
                if z <= 0: continue
                l = L*(.75+.25*j/n); s.mark([(uu, vv, z, .004), (uu-.004, vv, z, .004)], '#3a2a20', .008)
                s.a.horn(s.F([(uu, vv, z-.01, 0.0022), (uu-.1*l, vv-.03*l, z+.5*l, .0017), (uu-.35*l, vv-.22*l-.05*i*l, z+.9*l, .0005)]), col, col, seg=4, n=4)
