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
        super().__init__(); s.hard = []; s.eyes = []; s.paint = None; s.res = 380; s.faces = 64000; s.sigma = .03; s.ground = True
    # твёрдые части: рога, бивни, когти, зубы
    def horn(s, P, c0, c1, mirror=None, seg=14, n=8, power=1., ring=0, ringd=0, **kw):
        P = [tuple(p) for p in P]
        if mirror is None: mirror = any(abs(p[2]) > 1e-6 for p in P)
        for sg in ((1, -1) if mirror else (1,)):
            V, F, t = tube([(p[0], p[1], p[2]*sg, *p[3:]) for p in P], seg, n, **kw)
            col = hexc(c0)+(hexc(c1)-hexc(c0))*(t**power)[:, None]
            if ring: col = col*(1-ringd*(.5+.5*np.sin(t*ring*6.28)))[:, None]
            s.hard.append((V, F, col))
    def eye(s, c, r, iris='#3a2412', out=(0.25, .12, 1), lid=1., col='#2a211b', pupil='round'):
        out = np.array(out, float); out /= np.linalg.norm(out)
        # глаз «сажаем» на поверхность: идём от c наружу до выхода из уже вылепленной головы
        t = np.linspace(0, r*14, 160); Q = np.array(c, float)+out*t[:, None]; D = np.full(160, 1e3)
        for q_ in s.p:
            if q_.sub: continue
            d = _eval(Q, q_.S)[0]; h = np.maximum(q_.k-abs(d-D), 0)/q_.k; D = np.minimum(D, d)-h*h*q_.k*.25
        ins = np.where(D < 0)[0]; c = Q[ins.max() if len(ins) else 0]-out*r*.28
        for sg in (1, -1):
            C = np.array([c[0], c[1], c[2]*sg]); o = out*[1, 1, sg]
            V, F, X = sphere(C, r, 56); d = X@o; f0 = np.cross([0, 1, 0], o); f0 /= np.linalg.norm(f0); eu, ev = X@f0, X@np.cross(o, f0)
            rad = np.where(d > 0, np.hypot(eu, ev), 2.); th = np.arctan2(ev, eu); fib = .8+.28*np.sin(th*23+3*np.sin(th*7))*np.sin(th*41); I = hexc(iris)
            pup = np.hypot(eu/.24, ev/.24) if pupil == 'round' else np.maximum(abs(eu)/.36, abs(ev)/.14)
            ic = I[None]*fib[:, None]*(1.5-1.1*ss(.3, .6, rad))[:, None]; sc = hexc('#33231b')[None]*(1+.8*ss(.75, 1, rad))[:, None]
            col_ = ic+(sc-ic)*ss(.6, .68, rad)[:, None]; col_ = hexc('#030303')+(col_-hexc('#030303'))*ss(.92, 1.08, pup)[:, None]
            s.eyes.append((V, F, col_))
            f = np.cross([0, 1, 0], o); f /= np.linalg.norm(f); up = np.cross(o, f); f = f*sg
            for u_, w_ in ((1, .5), (-1, .42)):
                P = []
                for a in np.linspace(-1.25, 1.25, 5):
                    q = C+f*np.sin(a)*r*1.35+up*u_*np.cos(a)*r*(.95 if u_ > 0 else .92)+o*r*(.42-.12*abs(a))
                    P.append((*q, r*w_*lid, r*w_*lid))
                s.one('lid', P, k=r*.5, col=col, fur=0, n=4)
    def ear(s, base, tip, thick, width, col, inner='#6b4a3c', fur=.01, ref=(0, 0, 1), cup=(1, 0, .25), k=.02, shape=(.62, 1, .85, .25)):
        b, t = np.array(base, float), np.array(tip, float); n = np.array(cup, float); n /= np.linalg.norm(n)
        P = [(*(b+(t-b)*q), thick*(1.2-.6*q), width*w) for q, w in zip((0, .4, .75, 1), shape)]
        s.add('ear', P, k=k, col=col, fur=fur, ref=ref)
        P = [(*(b+(t-b)*q+n*thick*1.05), thick*.9, width*w*.68) for q, w in zip((.12, .45, .75, .93), shape)]
        s.add('earin', P, k=thick*.5, sub=True, ref=ref)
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

    def build(s):
        V, F, N = s.mesh(s.res, s.faces)
        V[:, 1] = np.maximum(V[:, 1], 0)
        C, L, D, ao = s.shade(V, N, s.sigma)
        if s.paint:
            r = s.paint(V, N, C, L, s.w)
            C, L = r[:2]
        return dict(V=V, F=F, N=N, C=np.clip(C, 0, 1), L=np.maximum(L, 0), D=D, ao=ao)
