// 3D-просмотрщик: модель + «оболочечный» мех (shell fur) на GPU, без текстур и UV.
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/three/loaders/GLTFLoader.js';
import { OrbitControls } from '../vendor/three/controls/OrbitControls.js';
import { RoomEnvironment } from '../vendor/three/environments/RoomEnvironment.js';
import { makeSkeleton, Motion } from './motion.js';
import { MeshoptDecoder } from '../vendor/three/libs/meshopt_decoder.module.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map();
export const loadModel = id => {
  if (!cache.has(id)) cache.set(id, loader.loadAsync(new URL(`../models/${id}.glb`, import.meta.url).href).catch(e => { cache.delete(id); throw e; }));
  return cache.get(id);
};

const NOISE = /* glsl */`
float h31(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float vn(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }`;

// Кожа: процедурный микрорельеф (морщины/поры) возмущением нормали
function skinMaterial(src, scale, kind) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: src.roughness, metalness: 0 });
  if (kind === 'eyes') return new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .35, clearcoat: 1, clearcoatRoughness: .03, envMapIntensity: 1.5 });
  const flat = kind !== 'body'; m.customProgramCacheKey = () => 'skin-' + kind;
  m.onBeforeCompile = s => {
    s.uniforms.uS = { value: scale };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvO=position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vO; uniform float uS;${NOISE}
      float bump(vec3 p){ ${kind === 'hard'
        ? 'return vn(p*uS*vec3(2.,.6,2.))*.7+vn(p*uS*4.)*.3;'
        : 'float a=vn(p*uS), b=vn(p*uS*2.7+3.); return (1.-abs(a*2.-1.))*.6+(1.-abs(b*2.-1.))*.35+vn(p*uS*7.)*.15;'} }`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n float bh=bump(vO); diffuseColor.rgb*=${flat ? '.86+.2*bh' : '.78+.34*bh'};`)
      .replace('#include <normal_fragment_maps>', flat ? '#include <normal_fragment_maps>' : `#include <normal_fragment_maps>
        { vec3 px=dFdx(-vViewPosition), py=dFdy(-vViewPosition); vec3 r1=cross(py,normal), r2=cross(normal,px); float det=dot(px,r1);
          float k=${'.5'}/uS; vec3 g=sign(det)*(dFdx(bh)*r1+dFdy(bh)*r2)*k; normal=normalize(abs(det)*normal-g); }`);
  };
  return m;
}

// Общая для «оболочек» и отдельных прядей форма волоса: корень, направление, изгиб под тяжестью
const HAIR = /* glsl */`${NOISE}
  vec3 hairOff(vec3 p, vec3 nn, vec4 fur, float L, float h, out vec3 d){
    d=normalize(fur.xyz+vec3(0.,-.55,0.)); d=normalize(d-nn*dot(d,nn)+1e-4);
    float cl=vn(p*(1.6/(L+.05))), cl2=vn(p*(.55/(L+.03))+7.);
    d=normalize(d+cross(nn,d)*(cl2-.5)*1.1);
    return (nn*(1.-.62*h)*(.55+.2*cl)+d*h*(.75+.5*cl)*(1.+L*.7)+vec3(0.,-1.,0.)*h*h*L*.7)*fur.w*L*h*(.72+.5*cl);
  }`;
const SKIN_T = `\n#ifdef USE_SKINNING\n vT=(skinMatrix*vec4(vT,0.)).xyz;\n#endif\n vT=(modelViewMatrix*vec4(vT,0.)).xyz;`;
// Блик вдоль волоса (модель Каджия — Кая) и просвечивание кромки против солнца
const SHEEN = /* glsl */`#include <lights_fragment_end>
  #if NUM_DIR_LIGHTS > 0
  { vec3 T=normalize(vT+(vec3(h31(vec3(hr,1.,2.)),h31(vec3(hr,3.,4.)),h31(vec3(hr,5.,6.)))-.5)*.55), Ld=directionalLights[0].direction, V=normalize(vViewPosition), Hv=normalize(Ld+V);
    float lit=clamp(dot(reflectedLight.directDiffuse,vec3(.33))/(dot(diffuseColor.rgb,vec3(.33))+.01),0.,1.);
    float a=dot(T,Hv), b=dot(T,Hv+normal*.12); float s1=pow(max(0.,1.-a*a),70.), s2=pow(max(0.,1.-b*b),18.);
    reflectedLight.directSpecular+=directionalLights[0].color*lit*(s1*.035*vec3(1.)+s2*.16*diffuseColor.rgb)*smoothstep(.1,1.,vH);
    float rim=pow(1.-abs(dot(normal,V)),3.)*max(0.,dot(-V,Ld)*.5+.5); reflectedLight.directDiffuse+=diffuseColor.rgb*directionalLights[0].color*rim*.35*vH; }
  #endif`;

function furMaterial(L, cell) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85, metalness: 0, envMapIntensity: .75 });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uL: { value: L }, uC: { value: cell } });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 _fur; attribute float aShell; uniform float uL; varying vec3 vR,vNo,vT; varying float vH,vLen;${HAIR}`)
      .replace('#include <begin_vertex>', `vec3 nn=normalize(normal), d; vR=position; vH=aShell; vLen=_fur.w; vNo=nn;
        vec3 transformed=position+hairOff(position,nn,_fur,uL,aShell,d); vT=mix(nn,d,.35+.6*aShell); ${SKIN_T}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uC,uL; varying vec3 vR,vNo,vT; varying float vH,vLen;${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        if(vLen<.03) discard;
        vec3 q=vR/uC; vec3 ce=floor(q); vec3 f=fract(q)-.5; vec3 n0=normalize(vNo); f-=n0*dot(f,n0);
        float hr=h31(ce+11.); float hh=.45+.55*hr; float t=vH/hh;
        float r=.66*(1.-t*t*.7); float w=max(length(fwidth(q))*.6,.04);
        float a=(1.-smoothstep(r-w,r+w,length(f)))*step(vH,hh);
        a=mix(a,(1.-t)*.75*step(vH,hh),clamp(w*1.1-.35,0.,1.));
        if(a<.3) discard; diffuseColor.a=1.;
        float tuft=vn(vR/uC*.13), lg=clamp(uL*9.,0.,1.);
        float sh=smoothstep(.02,.075,uL), px=clamp(length(fwidth(q))*.9,0.,1.);
        diffuseColor.rgb*=mix(mix(.74,.3,sh),1.1,pow(vH,.75))*mix(1.,.8+.4*hr,mix(.4,1.,sh)*(1.-.6*px))*mix(.86+.2*tuft,.66+.55*tuft,lg);
        diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.12,1.02,.86),step(.8,hr)*.6);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal=normalize(normal+(vec3(h31(ce+3.),h31(ce+5.),h31(ce+7.))-.5)*.5*mix(.35,1.,sh));`)
      .replace('#include <lights_fragment_end>', SHEEN);
  };
  return m;
}

// Отдельные пряди остевого волоса: ленты, растущие из той же кожи. Дают живой, рваный силуэт.
function strands(geo, L, count, S) {
  const P = geo.attributes.position, N = geo.attributes.normal, X = geo.attributes._fur, C = geo.attributes.color, I = geo.index, J = geo.attributes.skinIndex, W = geo.attributes.skinWeight;
  const n = I.count / 3, acc = new Float32Array(n), A = new THREE.Vector3(), B = new THREE.Vector3(), D = new THREE.Vector3(), SEG = 6; let sum = 0, seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) { const a = I.getX(i * 3), b = I.getX(i * 3 + 1), c = I.getX(i * 3 + 2); A.fromBufferAttribute(P, a); B.fromBufferAttribute(P, b).sub(A); D.fromBufferAttribute(P, c).sub(A); const l = X.getW(a); sum += B.cross(D).length() * (l < .06 ? 0 : .35 + l); acc[i] = sum; }
  const V = SEG * 2, o = { position: 3, normal: 3, _fur: 4, color: 3, skinIndex: 4, skinWeight: 4, aS: 3 }, buf = {}; for (const k in o) buf[k] = new (k === 'skinIndex' ? Uint8Array : Float32Array)(count * V * o[k]); const idx = new Uint32Array(count * (SEG - 1) * 6); let q = 0;
  for (let s = 0; s < count; s++) {
    const r = rnd() * sum; let lo = 0, hi = n - 1; while (lo < hi) { const m = lo + hi >> 1; acc[m] < r ? lo = m + 1 : hi = m; }
    const v = [0, 1, 2].map(k => I.getX(lo * 3 + k)); let u = rnd(), w = rnd(); if (u + w > 1) { u = 1 - u; w = 1 - w; } const bc = [1 - u - w, u, w], rn = rnd(); const get = (at, c) => bc[0] * at.getComponent(v[0], c) + bc[1] * at.getComponent(v[1], c) + bc[2] * at.getComponent(v[2], c);
    const p = [0, 1, 2].map(c => get(P, c)), no = [0, 1, 2].map(c => get(N, c)), fu = [0, 1, 2, 3].map(c => get(X, c)), co = [0, 1, 2].map(c => get(C, c));
    for (let g = 0; g < SEG; g++) for (let e = 0; e < 2; e++) { const k = s * V + g * 2 + e; buf.position.set(p, k * 3); buf.normal.set(no, k * 3); buf._fur.set(fu, k * 4); buf.color.set(co, k * 3); for (let c = 0; c < 4; c++) { buf.skinIndex[k * 4 + c] = J.getComponent(v[0], c); buf.skinWeight[k * 4 + c] = W.getComponent(v[0], c); } buf.aS.set([g / (SEG - 1), e ? 1 : -1, rn], k * 3); }
    for (let g = 0; g < SEG - 1; g++) { const a = s * V + g * 2; idx.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], q); q += 6; }
  }
  const G = new THREE.BufferGeometry(); for (const k in o) G.setAttribute(k, new THREE.BufferAttribute(buf[k], o[k])); G.setIndex(new THREE.BufferAttribute(idx, 1));
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, side: THREE.DoubleSide, envMapIntensity: .75 });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uL: { value: L }, uW: { value: Math.max(L * .016, S * .00042) } });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 _fur; attribute vec3 aS; uniform float uL,uW; varying vec3 vT; varying float vH,hR;${HAIR}`)
      .replace('#include <begin_vertex>', `vec3 nn=normalize(normal), d, e2; float hs=aS.x*(1.02+.32*aS.z); vec3 transformed=position+hairOff(position,nn,_fur,uL,hs,d);
        vec3 nx=position+hairOff(position,nn,_fur,uL,hs+.06,e2); vT=normalize(nx-transformed+1e-6); float sw=(aS.z-.5)*aS.x*aS.x*.3; transformed+=cross(nn,d)*sw*_fur.w*uL; vH=min(1.,.25+aS.x); hR=aS.z; ${SKIN_T}`)
      .replace('#include <project_vertex>', `vec4 mvPosition=modelViewMatrix*vec4(transformed,1.); { vec3 sd=normalize(cross(vT,mvPosition.xyz)); mvPosition.xyz+=sd*aS.y*max(uW,-mvPosition.z*.00028)*(1.-aS.x*.88); } gl_Position=projectionMatrix*mvPosition;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vT; varying float vH,hR;${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n float hr=hR; diffuseColor.rgb*=mix(.4,1.1,vH)*(.68+.55*hr); if(hr>.82) diffuseColor.rgb*=vec3(1.25,1.12,.92);`)
      .replace('#include <normal_fragment_begin>', `vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal; float faceDirection=1.;`)
      .replace('#include <lights_fragment_end>', SHEEN);
  };
  m.customProgramCacheKey = () => 'strands'; return [G, m];
}

// Квантованная геометрия из GLB -> метры во float32, плюс веса скелета
function unpack(o) {
  const g = o.geometry, G = new THREE.BufferGeometry(); G.index = g.index; const P = g.attributes.position, a = new Float32Array(P.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld).toArray(a, i * 3); G.setAttribute('position', new THREE.BufferAttribute(a, 3));
  const c = g.attributes.color, C = new Float32Array(P.count * 3); for (let i = 0; i < P.count; i++) for (let k = 0; k < 3; k++) C[i * 3 + k] = c.getComponent(i, k); G.setAttribute('color', new THREE.BufferAttribute(C, 3));
  for (const k of ['normal', '_fur']) if (g.attributes[k]) G.setAttribute(k, g.attributes[k]);
  const J = g.attributes._bone, W = g.attributes._bw;
  if (J) { const j = new Uint8Array(P.count * 4), w = new Float32Array(P.count * 4); for (let i = 0; i < P.count; i++) { let s = 0; for (let k = 0; k < 4; k++) { j[i * 4 + k] = Math.round(J.getComponent(i, k) * 255); s += w[i * 4 + k] = Math.max(0, W.getComponent(i, k)); } for (let k = 0; k < 4; k++) w[i * 4 + k] /= s; } G.setAttribute('skinIndex', new THREE.BufferAttribute(j, 4)); G.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4)); }
  G.computeBoundingSphere(); G.computeBoundingBox(); return G;
}
// Походка: слоны идут на прямых ногах, кошки и волки мягко складывают лапу
const GAIT = {
  mammoth: { stride: .23, lift: .05, fold: .35, duty: .7, bob: .006, nod: .025, pace: .85 }, mastodon: { stride: .22, lift: .05, fold: .35, duty: .7, bob: .006, nod: .025, pace: .85 },
  coelodonta: { stride: .27, lift: .08, fold: .55, nod: .04 }, elasmotherium: { stride: .28, lift: .08, fold: .6, nod: .04 }, bison: { stride: .27, fold: .85, nod: .045 }, megaloceros: { stride: .28, fold: 1, nod: .035 }, macrauchenia: { stride: .27, fold: .95, nod: .04 },
  smilodon: { stride: .27, fold: .7, tail: .8 }, cavelion: { stride: .29, fold: .75, tail: 1.3 }, direwolf: { stride: .29, fold: .9, tail: .9, pace: 1.1 }, cavebear: { stride: .26, lift: .09, fold: .6, nod: .06 }, arctodus: { stride: .27, lift: .09, fold: .65, nod: .05 },
  megatherium: { stride: .16, lift: .07, fold: .4, duty: .68, bob: .01, nod: .03, tail: .35, pace: .7 }, doedicurus: { stride: .24, lift: .09, fold: .5, duty: .7, bob: .008, tail: .3, pace: .9 }, diprotodon: { stride: .23, lift: .07, fold: .45, duty: .68, tail: .4 }, procoptodon: { flat: 1, stride: .2, lift: .07, fold: .45, duty: .62, bob: .014, nod: .05, tail: .35, pace: .95 },
};

export async function makeAnimal(id, { fur = true, shells = 26, hairs = 16000 } = {}) {
  const g = await loadModel(id), root = new THREE.Group(); root.name = id;
  const ex = { ...g.scene.userData, ...g.userData }, size = ex.size || [2, 2, 1], S = Math.max(...size), L = ex.furLength; g.scene.updateMatrixWorld(true);
  const sk = ex.rig && makeSkeleton(ex.rig); if (sk) root.add(sk.bones[0]);
  const add = (geo, mat, name) => { const m = sk ? new THREE.SkinnedMesh(geo, mat) : new THREE.Mesh(geo, mat); m.name = name; m.frustumCulled = false; root.add(m); if (sk) m.bind(sk, new THREE.Matrix4()); return m; };
  const src = []; g.scene.traverse(o => o.isMesh && src.push(o));
  for (const o of src) {
    const part = /hard/.test(o.name) ? 'hard' : /eyes/.test(o.name) ? 'eyes' : id === 'human' ? 'plain' : 'body', geo = unpack(o);
    const m = add(geo, skinMaterial(o.material, part === 'hard' ? 40 / S : 62 / Math.sqrt(S) * .9, part), part); m.castShadow = true; m.receiveShadow = part === 'body';
    if (part === 'body' && L && geo.attributes._fur) {
      const N = L > .2 ? Math.round(shells * 1.4) : shells, ig = new THREE.InstancedBufferGeometry(); ig.index = geo.index; for (const k in geo.attributes) ig.setAttribute(k, geo.attributes[k]);
      ig.setAttribute('aShell', new THREE.InstancedBufferAttribute(new Float32Array(N), 1)); ig.boundingSphere = geo.boundingSphere; setShells(ig, N);
      const f = add(ig, furMaterial(L, THREE.MathUtils.clamp(L * .085, S * .0011, S * .0032)), 'fur'); f.receiveShadow = true; f.visible = fur;
      if (hairs && L > .028) { const [hg, hm] = strands(geo, L, Math.round(hairs * (L > .1 ? 1.7 : 1)), S); const h = add(hg, hm, 'hair'); h.receiveShadow = true; h.visible = fur; }
    }
  }
  root.userData = { size, eye: ex.eye, furLength: L, motion: sk && new Motion(ex.rig, sk, GAIT[id]) }; return root;
}
function setShells(g, n) { const a = g.attributes.aShell; for (let i = 0; i < n; i++) a.array[i] = (i + 1) / n; a.needsUpdate = true; g.instanceCount = n; }

// Степь: бесконечная земля, трава и небо. Под шагающим зверем всё едет назад.
const uni = { uScroll: { value: 0 }, uTime: { value: 0 }, uR: { value: 8 }, uFade: { value: 1 } };
function groundMat() {
  const m = new THREE.MeshStandardMaterial({ roughness: 1 });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, uni); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vG;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvG=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vG; uniform float uScroll;${NOISE}`).replace('#include <color_fragment>', `#include <color_fragment>
      vec3 g=vec3(vG.x+uScroll,0.,vG.z); float a=vn(g*.7),b=vn(g*3.1+4.),c=vn(g*17.),e=vn(g*61.); float far=clamp(length(fwidth(vG))*9.,0.,1.);
      diffuseColor.rgb*=.62+.34*a+.26*b+mix(.24*c+.2*e,.22,far); diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.82,.95,.62),smoothstep(.45,.8,a)*.7);`);
  }; return m;
}
function grass(n) {
  const G = new THREE.InstancedBufferGeometry(), p = [], ix = []; for (let b = 0; b < 5; b++) { const a = b * 2.4, k = p.length / 3; for (const [x, y] of [[-1, 0], [1, 0], [-.6, .55], [.6, .55], [0, 1]]) p.push(x, y, a); ix.push(k, k + 1, k + 2, k + 1, k + 3, k + 2, k + 2, k + 3, k + 4); }
  G.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); G.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); G.setIndex(ix);
  const I = new Float32Array(n * 4); for (let i = 0; i < n; i++) { const r = Math.sqrt(Math.random()), a = Math.random() * 6.283; I.set([Math.random() * 2 - 1, r * Math.sin(a), Math.random(), Math.random()], i * 4); } G.setAttribute('aI', new THREE.InstancedBufferAttribute(I, 4)); G.instanceCount = n;
  const m = new THREE.MeshStandardMaterial({ roughness: .9, side: THREE.DoubleSide });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, uni); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 aI; uniform float uScroll,uTime,uR; varying float vY,vK;${NOISE}`)
      .replace('#include <begin_vertex>', `float gx=mod(aI.x*uR-uScroll+uR,2.*uR)-uR, gz=aI.y*uR; vec3 wq=vec3(gx+uScroll,0.,gz); float den=vn(wq*.9), rr=length(vec2(gx,gz))/uR;
        float ht=(.05+.13*aI.z*aI.z)*(.35+1.3*den)*(1.-smoothstep(.7,1.,rr))*(.75+uR*.035); float an=position.z+aI.w*6.28; vec2 dr=vec2(cos(an),sin(an));
        float ln=position.y*position.y*(.45+.4*aI.w); vec3 transformed=vec3(gx,0.,gz)+vec3(dr.x*ln,position.y,dr.y*ln)*ht+vec3(-dr.y,0.,dr.x)*position.x*(.0028+uR*.00035);
        transformed.x+=sin(uTime*1.7+gx*1.3+gz*.8)*.12*ht*position.y*position.y; vY=position.y; vK=aI.w;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vY,vK;').replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb*=mix(vec3(.5,.5,.42),vec3(1.25,1.15,.85),vY)*(.75+.5*vK); diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.7,.95,.55),step(.6,vK));')
      .replace('#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal; float faceDirection=1.;');
  };
  const g = new THREE.Mesh(G, m); g.frustumCulled = false; g.receiveShadow = true; return g;
}
function skyDome() {
  const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { a: { value: new THREE.Color() }, b: { value: new THREE.Color() }, uTime: uni.uTime }, vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 d; uniform vec3 a,b; uniform float uTime;${NOISE}
      void main(){ vec3 n=normalize(d); float h=max(n.y,0.); vec3 c=mix(a,b,pow(clamp(h*1.7,0.,1.),.62)); vec2 p=n.xz/(h+.22)*1.4+uTime*.006; float f=vn(vec3(p,1.))*.5+vn(vec3(p*2.3,3.))*.3+vn(vec3(p*5.,5.))*.2; c=mix(c,mix(a,vec3(1.),.45),smoothstep(.48,.85,f)*.6*smoothstep(.02,.2,h)); gl_FragColor=vec4(c,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }` }); const s = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), m); s.frustumCulled = false; s.renderOrder = -2; return s;
}
const LIGHT = {
  day: { sky: '#d3dcda', top: '#7fa3bd', ground: '#75653f', grass: '#a08c4c', sun: '#fff0d8', si: 2.7, env: .42, dir: [.55, 1, .75], hemi: .5 },
  dusk: { sky: '#8a6a5c', top: '#232c40', ground: '#51432f', grass: '#75653f', sun: '#ff9d5c', si: 3.6, env: .22, dir: [-.9, .42, .55], hemi: .35 },
};

export class Viewer {
  constructor(el, { transparent = false, controls = true } = {}) {
    this.el = el; const r = this.r = new THREE.WebGLRenderer({ antialias: true, alpha: transparent, preserveDrawingBuffer: transparent, powerPreference: 'high-performance' });
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.08; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    el.append(r.domElement); this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(28, 1, .05, 200);
    const pm = new THREE.PMREMGenerator(r); this.scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture; pm.dispose();
    this.sun = new THREE.DirectionalLight(); this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.radius = 5; this.sun.shadow.normalBias = .03;
    this.hemi = new THREE.HemisphereLight('#dfeaf0', '#6b5d45', .5); this.scene.add(this.sun, this.sun.target, this.hemi); this.transparent = transparent;
    this.dirty = true; this.parts = {}; this.spots = [];
    if (!transparent) {
      this.floor = new THREE.Mesh(new THREE.CircleGeometry(1, 72).rotateX(-Math.PI / 2), groundMat()); this.floor.receiveShadow = true; this.grass = grass(matchMedia('(max-width:700px)').matches ? 7000 : 17000); this.sky = skyDome(); this.scene.add(this.floor, this.grass, this.sky); this.scene.fog = new THREE.Fog('#fff', 1, 10);
    }
    this.setLight('day');
    if (controls) {
      const c = this.ctl = new OrbitControls(this.cam, r.domElement); c.enableDamping = true; c.maxPolarAngle = Math.PI * .53; c.enablePan = false; c.autoRotateSpeed = .8;
      c.addEventListener('change', () => { this.dirty = true; }); c.addEventListener('start', () => { c.autoRotate = false; this.onStop?.(); });
    }
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(el); this.resize();
    this.on = true; this.io = new IntersectionObserver(e => { this.on = e[0].isIntersecting; this.last = 0; }); this.io.observe(el); if (controls) r.setAnimationLoop(t => this.tick(t));
  }
  tick(t) {
    if (!this.on) return; const raw = this.last ? (t - this.last) / 1000 : .016, dt = Math.min(raw, .05); this.last = t; this.ctl?.update();
    const m = this.motion; if (m?.busy && this.main.visible) { m.step(dt); uni.uScroll.value = m.scroll; uni.uTime.value += dt; this.dirty = true; this.tune(raw); }
    if (this.dirty) { this.dirty = false; this.render(); }
  }
  // если кадры идут медленно, понемногу убираем слои меха, а затем чёткость
  tune(dt) {
    this.ft = (this.ft ?? .016) * .94 + Math.min(dt, .3) * .06; if ((this.fc = (this.fc || 0) + 1) < 40 || this.ft < .03) return; this.fc = 0; const f = this.main.getObjectByName('fur'), h = this.main.getObjectByName('hair');
    if (f && f.geometry.instanceCount > 10) setShells(f.geometry, Math.max(10, Math.round(f.geometry.instanceCount * .72))); else if (this.pr > 1) { this.pr = Math.max(1, this.pr - .4); this.resize(); } else if (h && h.geometry.drawRange.count > 6e4) h.geometry.setDrawRange(0, Math.floor(Math.min(h.geometry.drawRange.count, h.geometry.index.count) / 60) * 30);
  }
  setWalk(v) { if (this.motion) this.motion.wantWalk = +v; } setBreath(v) { if (this.motion) this.motion.wantBreath = +v; }
  pose(ph, walk = 1) { const m = this.motion; m.walk = walk; m.ph = ph; m.breath = 0; m.pose(); this.main.updateMatrixWorld(true); this.dirty = true; }
  setLight(k) {
    const l = LIGHT[k]; this.light = k; this.sun.color.set(l.sun); this.sun.intensity = l.si; this.scene.environmentIntensity = l.env; this.hemi.intensity = l.hemi;
    if (!this.transparent) { this.scene.fog.color.set(l.sky); this.sky.material.uniforms.a.value.set(l.sky); this.sky.material.uniforms.b.value.set(l.top); this.floor.material.color.set(l.ground); this.grass.material.color.set(l.grass); } this.placeSun(); this.dirty = true;
  }
  placeSun() {
    const S = this.S || 4, d = new THREE.Vector3(...LIGHT[this.light].dir).normalize(); this.sun.target.position.set(0, S * .25, 0); this.sun.position.copy(d.multiplyScalar(S * 2)).add(this.sun.target.position);
    const c = this.sun.shadow.camera; c.left = c.bottom = -S; c.right = c.top = S; c.near = .1; c.far = S * 5; c.updateProjectionMatrix(); if (this.floor) { this.floor.scale.setScalar(S * 14); this.sky.scale.setScalar(S * 16); uni.uR.value = S * 1.7; this.scene.fog.near = S * 2.6; this.scene.fog.far = S * 10; }
  }
  resize() { const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1; this.pr ??= Math.min(devicePixelRatio, 2); this.r.setPixelRatio(this.pr); this.r.setSize(w, h); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); if (this.S && !this.moved) this.frame(); this.dirty = true; }
  render() { this.r.render(this.scene, this.cam); this.onRender?.(); }
  async show(id) {
    const small = matchMedia('(max-width:700px)').matches; const a = await makeAnimal(id, { shells: small ? 14 : 26, hairs: small ? 6000 : 16000 }); if (this.dead) return;
    const box = new THREE.Box3(); a.traverse(o => { if (o.isMesh && /body|hard|plain/.test(o.name)) box.union(o.geometry.boundingBox); }); const c = box.getCenter(new THREE.Vector3()); a.position.set(-c.x, 0, 0); this.scene.add(a); this.parts.animal = a; this.main = a; this.motion = a.userData.motion; this.motion?.pose();
    this.box = box.clone().translate(a.position); const s = this.box.getSize(new THREE.Vector3()); this.S = Math.max(s.x, s.y); this.H = s.y; this.placeSun(); this.frame();
  }
  frame(az = .62, el = .13) {
    const s = this.box.getSize(new THREE.Vector3()); const t = new THREE.Vector3(0, s.y * .47, 0); const f = Math.tan(this.cam.fov * Math.PI / 360);
    const w = s.x * Math.cos(az) + s.z * Math.sin(az); const d = Math.max(s.y / 2 / f, w / 2 / f / this.cam.aspect) * 1.18 + s.z / 2 + s.x * .22;
    this.ctl && (this.ctl.maxPolarAngle = Math.PI * .505); this.cam.position.set(Math.sin(az) * Math.cos(el) * d, t.y + Math.sin(el) * d, Math.cos(az) * Math.cos(el) * d); this.cam.near = d / 50; this.cam.far = d * 2.5 + this.S * 34; this.cam.updateProjectionMatrix();
    if (this.ctl) { this.ctl.target.copy(t); this.ctl.minDistance = d * .22; this.ctl.maxDistance = d * 2.2; this.ctl.update(); } else this.cam.lookAt(t); this.dirty = true;
  }
  setFur(v) { this.parts.animal?.traverse(o => { if (o.name === 'fur' || o.name === 'hair') o.visible = v; }); this.dirty = true; }
  async setHuman(v) {
    if (v && !this.parts.human) { const h = await makeAnimal('human', { fur: false }); const low = this.box.max.y < 2.1; low ? h.position.set(this.box.min.x - .45, 0, 0) : h.position.set(this.box.max.x * .1, 0, this.box.max.z + .45); h.rotation.y = low ? 0 : -.5; this.low = low; this.parts.human = h; this.scene.add(h); }
    if (this.parts.human) this.parts.human.visible = v;
    if (this.low && this.ctl && v !== !!this.back) {                 // рядом с невысоким зверем отъезжаем, чтобы человек вошёл в кадр
      const t = this.ctl.target, o = this.cam.position.clone().sub(t), w = this.box.max.x - this.box.min.x, d = o.length();
      if (v) this.back = Math.min(2, Math.max((w + 1.3) / w, 2.2 * (1.8 - t.y) / (2 * Math.tan(this.cam.fov * Math.PI / 360)) * 1.25 / d));
      this.cam.position.copy(t).addScaledVector(o, v ? this.back : 1 / this.back); if (!v) this.back = 0;
    }
    this.dirty = true;
  }
  async setScan(cfg, v) {
    if (v && !this.parts.scan) {
      const g = await loadModel(cfg.model); const o = g.scene.clone(); o.rotation.set(...(cfg.rot || [0, 0, 0])); const w = new THREE.Group(); w.add(o);
      let b = new THREE.Box3().setFromObject(w); const k = cfg.width * this.box.getSize(new THREE.Vector3()).x / b.getSize(new THREE.Vector3()).x; w.scale.setScalar(k);
      b = new THREE.Box3().setFromObject(w); const c = b.getCenter(new THREE.Vector3()); w.position.set(-c.x, -b.min.y, -c.z); w.traverse(m => { if (m.isMesh) { if (!m.material.map) m.material.color.set('#c9b68e'); m.castShadow = m.receiveShadow = true; } }); this.parts.scan = w; this.scene.add(w);
    }
    if (this.parts.scan) this.parts.scan.visible = v; this.main.visible = !v; this.dirty = true;
  }
  // точка анатомии (x, y) в координатах модели -> ближайшая вершина на видимом боку; дальше она движется вместе с телом
  anchor([x, y]) {
    let best = 1e9, r; const tol = this.S * .012;
    for (const m of this.main.children) if (m.name === 'body' || m.name === 'hard') for (let i = 0, a = m.geometry.attributes.position; i < a.count; i++) { const z = a.getZ(i); if (z < -.01) continue; const d = Math.max(tol, Math.hypot(a.getX(i) - x, a.getY(i) - y)) - z * .03; if (d < best) { best = d; r = { m, i }; } }
    return r;
  }
  at({ m, i }) { const p = m.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(m.matrixWorld); p.z += (this.main.userData.furLength || 0) * .4; return p; }
  project(a) { const v = this.at(a).project(this.cam); return { x: (v.x + 1) / 2 * this.el.clientWidth, y: (1 - v.y) / 2 * this.el.clientHeight }; }
  dispose() { this.dead = true; this.r.setAnimationLoop(null); this.ro.disconnect(); this.io.disconnect(); this.ctl?.dispose(); this.r.dispose(); this.r.forceContextLoss(); this.r.domElement.remove(); }
}
