// Процедурная анимация: ходьба на обратной кинематике, дыхание, живая поза покоя.
// Кости в исходной позе не повёрнуты; ноги решаются в сагиттальной плоскости (вращения вокруг z).
import { Bone, Skeleton, Vector3 } from 'three';

const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t, TAU = Math.PI * 2, { sin, cos, atan2, hypot, max, min, PI } = Math;
const ang = (x, y) => atan2(y, x), wrap = a => atan2(sin(a), cos(a));

export function makeSkeleton(rig) {
  const pos = rig.bones.map(b => new Vector3(b[2], b[3], b[4]));
  const bones = rig.bones.map(([n, p], i) => { const b = new Bone(); b.name = n; b.position.copy(pos[i]); if (p >= 0) b.position.sub(pos[p]); return b; });
  rig.bones.forEach(([, p], i) => p >= 0 && bones[p].add(bones[i])); bones[0].updateMatrixWorld(true);
  return new Skeleton(bones);
}

export class Motion {
  constructor(rig, skeleton, style = {}) {
    this.r = rig; this.b = skeleton.bones; this.rest = this.b.map(b => b.position.clone()); this.P = rig.bones.map(b => [b[2], b[3]]);
    const h = rig.hip; this.s = { stride: .2, lift: .085, fold: .8, duty: .64, bob: .012, nod: .05, tail: 1, pace: 1, ...style };
    this.T = 1.22 * Math.sqrt(h) / this.s.pace; this.walk = 0; this.breath = 1; this.wantWalk = 0; this.wantBreath = 1; this.t = 0; this.ph = .1; this.scroll = 0;
    this.legs = rig.legs.map(l => {
      const j = l.b.map(i => this.P[i]), seg = [0, 1, 2].map(k => [j[k + 1][0] - j[k][0], j[k + 1][1] - j[k][1]]);
      const c = seg[0][0] * seg[1][1] - seg[0][1] * seg[1][0], hw = l.side > 0 ? 0 : .5;     // латеральная последовательность: ЛЗ, ЛП, ПЗ, ПП
      return { ...l, j, seg, len: seg.map(s => hypot(...s)), a: seg.map(s => ang(...s)), bend: c >= 0 ? 1 : -1, off: rig.biped ? hw : hw + (l.front ? .75 : 0) };
    });
  }
  get speed() { return 2 * this.s.stride * this.r.hip / (this.s.duty * this.T); }
  step(dt) {
    const k = 1 - Math.exp(-dt * 3.2); this.walk += (this.wantWalk - this.walk) * k; this.breath += (this.wantBreath - this.breath) * k;
    if (Math.abs(this.walk - this.wantWalk) < .002) this.walk = this.wantWalk; if (Math.abs(this.breath - this.wantBreath) < .002) this.breath = this.wantBreath;
    this.t += dt; if (this.walk > 0) { this.ph = (this.ph + dt / this.T * this.walk) % 1; this.scroll += this.speed * dt * this.walk ** 2; } this.pose();
  }
  get busy() { return this.walk > 0 || this.breath > 0 || this.wantWalk || this.wantBreath; }
  rot(i, z = 0, y = 0, x = 0) { if (i !== undefined) this.b[i].rotation.set(x, y, z); }
  leg(l, by, w, idle) {
    const { stride, lift, fold, duty } = this.s, h = this.r.hip, A = stride * h, p = (((this.ph - l.off) % 1) + 1) % 1; let dx, up = 0, psi, fo = 0;
    if (p < duty) { const s = p / duty; dx = A * (1 - 2 * s); psi = -.5 * ss(.72, 1, s); fo = -.12 * ss(.7, 1, s) * fold; }
    else { const s = (p - duty) / (1 - duty); dx = -A + 2 * A * ss(-.05, 1, s); up = lift * h * sin(PI * s ** .8); psi = s < .35 ? mix(-.5, -.85, ss(0, .35, s)) : mix(-.85, .1, ss(.35, .85, s)) * (1 - ss(.9, 1, s)); fo = -(l.front ? .95 : .6) * fold * sin(PI * min(1, s * 1.12)) ** 1.2; }
    const st = (l.side > 0 ? 1 : -1) * (l.front ? 1 : -1) * .055 * h * idle; dx = dx * w + st * (1 - w); up *= w; psi *= w * (fold < .5 ? .55 : 1); fo *= w;
    const [J0, , , F] = l.j, fy = F[1], low = min(sin(psi) * l.sole[0] - cos(psi) * fy, sin(psi) * l.sole[1] - cos(psi) * fy);
    const fx = F[0] + dx, Fy = up - low, m = l.seg[2], ph2 = this.s.flat ? w * (p < duty ? -.5 * ss(.6, 1, p / duty) : -.5 * (1 - ss(0, .6, (p - duty) / (1 - duty)))) : dx / h * .55 + fo, c = cos(ph2), s = sin(ph2);
    const ax = J0[0] + by[0], ay = J0[1] + by[1]; let X = fx - (m[0] * c - m[1] * s) - ax, Y = Fy - (m[0] * s + m[1] * c) - ay;
    const [L0, L1] = l.len, D = min(hypot(X, Y), (L0 + L1) * .9985), base = ang(X, Y), al = Math.acos(min(1, max(-1, (L0 * L0 + D * D - L1 * L1) / (2 * L0 * D))));
    const t0 = base - l.bend * al, kx = L0 * cos(t0), ky = L0 * sin(t0), ex = D * cos(base), ey = D * sin(base), t1 = ang(ex - kx, ey - ky);
    const r0 = wrap(t0 - l.a[0]), r1 = wrap(t1 - l.a[1]), r2 = wrap(ang(fx - ax - ex, Fy - ay - ey) - l.a[2]);
    this.rot(l.b[0], r0); this.rot(l.b[1], wrap(r1 - r0)); this.rot(l.b[2], wrap(r2 - r1)); this.rot(l.b[3], wrap(psi - r2));
  }
  pose() {
    const { r, s, t } = this, w = this.walk, i = this.breath, c = this.ph * TAU, h = r.hip, slow = 1 / Math.sqrt(h);
    // корпус
    const dy = -(.018 + s.bob * cos(2 * c + .6)) * h * w - .004 * h * i * (1 - w) * (1 + sin(t * .7 * slow)), dx = .008 * h * sin(t * .43 * slow) * i * (1 - w), sway = (r.biped ? .05 : .022) * w;
    this.b[0].position.copy(this.rest[0]); this.b[0].position.x += dx; this.b[0].position.y += dy; this.b[0].position.z = sin(c) * .014 * h * w;
    this.rot(0, 0, sway * sin(c), sway * .8 * cos(c)); this.rot(r.chest, 0, -sway * 1.5 * sin(c), -sway * 1.1 * cos(c));
    // дыхание: вдох короче выдоха, при ходьбе чаще
    const rate = mix(.24, .42, w) * slow ** .8; this.bp = (this.bp || 0) + (t - (this.lt ?? t)) * rate; this.lt = t; const q = this.bp % 1, br = (q < .4 ? ss(0, .4, q) : 1 - ss(.4, .95, q)) * i, B = this.b[r.breath];
    B.scale.set(1 + .012 * br, 1 + .034 * br, 1 + .062 * br);
    for (const l of this.legs) this.leg(l, [dx, dy], w, i > 0 || w > 0 ? 1 : this.idle ?? 1);
    // шея и голова: кивок в такт шагу, взгляд по сторонам в покое
    const nod = sin(2 * c + 1.1) * s.nod * w, lx = (sin(t * .31) * .6 + sin(t * .173 + 2) * .7), look = lx * .11 * i * (1 - .7 * w), nn = r.neck.length || 1;
    r.neck.forEach((b, k) => this.rot(b, (nod * .6 + .012 * br + sin(t * .4 + k) * .012 * i) / nn, look * .8 / nn, 0));
    this.rot(r.head, -nod * .75 + sin(t * .37 + 1) * .022 * i, look, sin(t * .23) * .018 * i);
    r.ears?.forEach((b, k) => { const f = (t * .37 + k * .43) % 1, tw = f < .09 ? sin(f / .09 * TAU) : 0; this.rot(b, 0, (sin(t * .9 + k * 2) * .06 + tw * .28) * i, 0); });
    r.trunk?.forEach((b, k) => this.rot(b, sin(c * 2 - k * .7) * .035 * w + sin(t * .62 - k * .75) * (.03 + .012 * k) * i, 0, sin(c - k * .5) * .03 * w + sin(t * .41 - k * .6) * .035 * i));
    r.tail?.forEach((b, k) => { const a = s.tail * (.05 + .035 * k); this.rot(b, sin(2 * c - k * .6) * .02 * w * s.tail, sin(c - k * .55) * a * w + sin(t * 1.1 * slow - k * .6) * a * .9 * i * (1 - w * .5), 0); });
    r.arms?.forEach((a, k) => { const g = sin(c + k * PI) * w; this.rot(a[0], g * .16 + sin(t * .5 + k) * .02 * i + .012 * br); this.rot(a[1], g * .1 + sin(t * .6 + k * 2) * .03 * i); this.rot(a[2], sin(t * .8 + k) * .05 * i); });
  }
}
