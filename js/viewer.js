// 3D-просмотрщик: модель + «оболочечный» мех (shell fur) на GPU, без текстур и UV.
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/three/loaders/GLTFLoader.js';
import { OrbitControls } from '../vendor/three/controls/OrbitControls.js';
import { RoomEnvironment } from '../vendor/three/environments/RoomEnvironment.js';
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
  if (kind === 'eyes') { m.roughness = .08; m.envMapIntensity = 1.6; return m; }
  const flat = kind !== 'body'; m.customProgramCacheKey = () => 'skin-' + kind;
  m.onBeforeCompile = s => {
    s.uniforms.uS = { value: scale };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvO=(modelMatrix*vec4(position,1.)).xyz;');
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

function furMaterial(L, cell, shells) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .78, metalness: 0, envMapIntensity: .75 });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uL: { value: L }, uC: { value: cell }, uN: { value: shells }, uL0: { value: L } });
    m.userData.u = s.uniforms;
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 _fur; attribute float aShell; uniform float uL; varying vec3 vR,vNo; varying float vH,vLen;${NOISE}`)
      .replace('#include <begin_vertex>', `
        vec3 wp=(modelMatrix*vec4(position,1.)).xyz; vec3 nn=normalize(objectNormal);
        vec3 d=normalize(_fur.xyz+vec3(0.,-.55,0.)); d=normalize(d-nn*dot(d,nn)+1e-4);
        float len=_fur.w*uL; float cl=vn(wp*(1.6/ (uL+.05))); float cl2=vn(wp*(.55/(uL+.03))+7.);
        d=normalize(d+cross(nn,d)*(cl2-.5)*1.1);
        float h=aShell; vec3 off=(nn*(1.-.62*h)*(.55+.2*cl)+d*h*(.75+.5*cl)*(1.+uL*1.5)+vec3(0.,-1.,0.)*h*h*uL*1.1)*len*h*(.72+.5*cl);
        vR=wp; vH=h; vLen=_fur.w; vNo=nn; mat3 sc=mat3(modelMatrix); float k=length(sc[0]);
        vec3 transformed=position+off/k;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uC,uN,uL0; varying vec3 vR,vNo; varying float vH,vLen;${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        if(vLen<.03) discard;
        vec3 q=vR/uC; vec3 ce=floor(q); vec3 f=fract(q)-.5; vec3 n0=normalize(vNo); f-=n0*dot(f,n0);
        float rnd=h31(ce+11.); float hh=.45+.55*rnd; float t=vH/hh;
        float r=.66*(1.-t*t*.7); float w=max(length(fwidth(q))*.6,.04);
        float a=(1.-smoothstep(r-w,r+w,length(f)))*step(vH,hh);
        a=mix(a,(1.-t)*.75*step(vH,hh)+.0,clamp(w*1.1-.35,0.,1.));
        if(a<.3) discard; diffuseColor.a=1.;
        float tuft=vn(vR/uC*.13);
        diffuseColor.rgb*=mix(.34,1.12,pow(vH,.75))*(.72+.4*rnd)*mix(.86+.2*tuft,.62+.62*tuft,clamp(uL0*9.,0.,1.));`)
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>');
  };
  return m;
}

export async function makeAnimal(id, { fur = true, shells = 26 } = {}) {
  let N = shells;
  const g = await loadModel(id); const root = new THREE.Group(); root.name = id;
  const ex = { ...g.scene.userData, ...g.userData }; const size = ex.size || [2, 2, 1]; const S = Math.max(...size); if (ex.furLength > .2) N = Math.round(shells * 1.5);
  g.scene.updateMatrixWorld(true);
  g.scene.traverse(o => {
    if (!o.isMesh) return;
    const part = /hard/.test(o.name) ? 'hard' : /eyes/.test(o.name) ? 'eyes' : id === 'human' ? 'plain' : 'body';
    const m = new THREE.Mesh(o.geometry, skinMaterial(o.material, part === 'hard' ? 40 / S : 62 / Math.sqrt(S) * .9, part));
    m.applyMatrix4(o.matrixWorld); m.castShadow = true; m.receiveShadow = part === 'body'; m.name = part; root.add(m);
    if (part === 'body' && ex.furLength && o.geometry.attributes._fur) {
      const ig = new THREE.InstancedBufferGeometry(); ig.index = o.geometry.index;
      for (const k in o.geometry.attributes) ig.setAttribute(k, o.geometry.attributes[k]);
      ig.setAttribute('aShell', new THREE.InstancedBufferAttribute(Float32Array.from({ length: N }, (_, i) => (i + 1) / N), 1)); ig.instanceCount = N;
      ig.boundingSphere = o.geometry.boundingSphere?.clone() ?? null;
      const cell = THREE.MathUtils.clamp(ex.furLength * .085, S * .0011, S * .0032);
      const f = new THREE.Mesh(ig, furMaterial(ex.furLength, cell, N)); f.applyMatrix4(o.matrixWorld); f.name = 'fur'; f.frustumCulled = false; f.receiveShadow = true; f.visible = fur; f.raycast = () => {}; root.add(f);
    }
  });
  root.userData = { size, eye: ex.eye, furLength: ex.furLength }; return root;
}

function groundTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d');
  const g = x.createRadialGradient(256, 256, 40, 256, 256, 256); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.45, 'rgba(255,255,255,.75)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 512, 512); return new THREE.CanvasTexture(c);
}
const LIGHT = {
  day: { sky: '#cfd9da', ground: '#8f8a72', sun: '#fff0d8', si: 2.7, env: .42, dir: [.55, 1, .75], hemi: .5 },
  dusk: { sky: '#3a4453', ground: '#4a453d', sun: '#ff9d5c', si: 3.6, env: .22, dir: [-.9, .42, .55], hemi: .35 },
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
      this.floor = new THREE.Mesh(new THREE.CircleGeometry(1, 72).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: groundTexture(), transparent: true, roughness: 1, depthWrite: false })); this.floor.receiveShadow = true; this.floor.renderOrder = -1; this.scene.add(this.floor);
    }
    this.setLight('day');
    if (controls) {
      const c = this.ctl = new OrbitControls(this.cam, r.domElement); c.enableDamping = true; c.maxPolarAngle = Math.PI * .53; c.enablePan = false; c.autoRotateSpeed = .8;
      c.addEventListener('change', () => { this.dirty = true; }); c.addEventListener('start', () => { c.autoRotate = false; this.onStop?.(); });
    }
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(el); this.resize();
    r.setAnimationLoop(() => { this.ctl?.update(); if (this.dirty) { this.dirty = false; this.render(); } });
  }
  setLight(k) {
    const l = LIGHT[k]; this.light = k; this.sun.color.set(l.sun); this.sun.intensity = l.si; this.scene.environmentIntensity = l.env; this.hemi.intensity = l.hemi;
    if (!this.transparent) { this.scene.background = new THREE.Color(l.sky); this.floor.material.color.set(l.ground); } this.placeSun(); this.dirty = true;
  }
  placeSun() {
    const S = this.S || 4, d = new THREE.Vector3(...LIGHT[this.light].dir).normalize(); this.sun.target.position.set(0, S * .25, 0); this.sun.position.copy(d.multiplyScalar(S * 2)).add(this.sun.target.position);
    const c = this.sun.shadow.camera; c.left = c.bottom = -S; c.right = c.top = S; c.near = .1; c.far = S * 5; c.updateProjectionMatrix(); this.floor?.scale.setScalar(S * 1.6);
  }
  resize() { const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1; this.r.setPixelRatio(Math.min(devicePixelRatio, 2)); this.r.setSize(w, h); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); if (this.S && !this.moved) this.frame(); this.dirty = true; }
  render() { this.r.render(this.scene, this.cam); this.onRender?.(); }
  async show(id) {
    const small = matchMedia('(max-width:700px)').matches; const a = await makeAnimal(id, { shells: small ? 14 : 26 }); if (this.dead) return;
    const box = new THREE.Box3().setFromObject(a); const c = box.getCenter(new THREE.Vector3()); a.position.set(-c.x, 0, 0); this.scene.add(a); this.parts.animal = a; this.main = a;
    this.box = box.clone().translate(a.position); const s = this.box.getSize(new THREE.Vector3()); this.S = Math.max(s.x, s.y); this.H = s.y; this.placeSun(); this.frame();
  }
  frame(az = .62, el = .13) {
    const s = this.box.getSize(new THREE.Vector3()); const t = new THREE.Vector3(0, s.y * .47, 0); const f = Math.tan(this.cam.fov * Math.PI / 360);
    const w = s.x * Math.cos(az) + s.z * Math.sin(az); const d = Math.max(s.y / 2 / f, w / 2 / f / this.cam.aspect) * 1.18 + s.z / 2 + s.x * .22;
    this.cam.position.set(Math.sin(az) * Math.cos(el) * d, t.y + Math.sin(el) * d, Math.cos(az) * Math.cos(el) * d); this.cam.near = d / 50; this.cam.far = d * 12; this.cam.updateProjectionMatrix();
    if (this.ctl) { this.ctl.target.copy(t); this.ctl.minDistance = d * .22; this.ctl.maxDistance = d * 2.2; this.ctl.update(); } else this.cam.lookAt(t); this.dirty = true;
  }
  setFur(v) { this.parts.animal?.traverse(o => { if (o.name === 'fur') o.visible = v; }); this.dirty = true; }
  async setHuman(v) {
    if (v && !this.parts.human) { const h = await makeAnimal('human', { fur: false }); h.position.set(this.box.max.x * .1, 0, this.box.max.z + .45); h.rotation.y = -.5; this.parts.human = h; this.scene.add(h); }
    if (this.parts.human) this.parts.human.visible = v; this.dirty = true;
  }
  async setScan(cfg, v) {
    if (v && !this.parts.scan) {
      const g = await loadModel(cfg.model); const o = g.scene.clone(); o.rotation.set(...(cfg.rot || [0, 0, 0])); const w = new THREE.Group(); w.add(o);
      let b = new THREE.Box3().setFromObject(w); const k = cfg.width * this.box.getSize(new THREE.Vector3()).x / b.getSize(new THREE.Vector3()).x; w.scale.setScalar(k);
      b = new THREE.Box3().setFromObject(w); const c = b.getCenter(new THREE.Vector3()); w.position.set(-c.x, -b.min.y, -c.z); w.traverse(m => { if (m.isMesh) { if (!m.material.map) m.material.color.set('#c9b68e'); m.castShadow = m.receiveShadow = true; } }); this.parts.scan = w; this.scene.add(w);
    }
    if (this.parts.scan) this.parts.scan.visible = v; this.main.visible = !v; this.dirty = true;
  }
  // точка анатомии: задана в координатах модели (x, y), z находим лучом сбоку
  anchor([x, y]) {
    this.main.updateMatrixWorld(true); const o = new THREE.Vector3(x + this.main.position.x, y, 9); const h = new THREE.Raycaster(o, new THREE.Vector3(0, 0, -1)).intersectObjects(this.main.children, false)[0];
    const p = h ? h.point.clone() : this.nearest(o); p.z += (this.main.userData.furLength || 0) * .4; return p;
  }
  nearest(o) {
    let best = 1e9; const r = new THREE.Vector3(), v = new THREE.Vector3();
    for (const m of this.main.children) if (m.name === 'body' || m.name === 'hard') for (let i = 0, a = m.geometry.attributes.position; i < a.count; i += 2) {
      v.fromBufferAttribute(a, i).applyMatrix4(m.matrixWorld); const d = Math.hypot(v.x - o.x, v.y - o.y) - v.z * .02; if (v.z > -.01 && d < best) { best = d; r.copy(v); }
    }
    return r;
  }
  project(p) { const v = p.clone().project(this.cam); return { x: (v.x + 1) / 2 * this.el.clientWidth, y: (1 - v.y) / 2 * this.el.clientHeight }; }
  dispose() { this.dead = true; this.r.setAnimationLoop(null); this.ro.disconnect(); this.ctl?.dispose(); this.r.dispose(); this.r.forceContextLoss(); this.r.domElement.remove(); }
}
