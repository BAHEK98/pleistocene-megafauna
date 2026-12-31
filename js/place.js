// Место действия: фотопанорама вокруг, её же свет на звере, земля под ногами и трава.
import * as THREE from 'three';
import { ENV, BAND } from '../data/env.js';

export const PLACE = { mammoth: 'snow', coelodonta: 'snow', cavelion: 'snow', arctodus: 'snow', mastodon: 'meadow', megaloceros: 'meadow', aurochs: 'meadow', cervalces: 'meadow', cavebear: 'meadow', elasmotherium: 'steppe', bison: 'steppe', saiga: 'steppe', macrauchenia: 'steppe',
  horse: 'pampa', smilodon: 'pampa', megatherium: 'pampa', doedicurus: 'pampa', buffalo: 'savanna', megalotragus: 'savanna', sivatherium: 'savanna', camelops: 'desert', direwolf: 'desert', diprotodon: 'desert', procoptodon: 'desert' };
const url = p => new URL('../img/env/' + p, import.meta.url).href;
// трава: цвет относительно земли, высота, доля былинок
const GRASS = { snow: null, meadow: [[1.75, 1.75, 1.7], 1.9, 1], steppe: [[2, 1.9, 1.7], 1.5, 1], pampa: [[2, 1.9, 1.5], 1.3, 1], desert: [[1.7, 1.9, 1.7], 1.3, .14], savanna: [[2, 1.95, 1.9], 2.1, 1], sunset: [[1.7, 1.6, 1.5], 2, 1] };
const TONE = { snow: [1.24, 1.24, 1.27], meadow: [1.42, 1.36, .95], savanna: [1.5, 1.42, 1.3], pampa: [1.7, 1.6, 1.15], steppe: [1.12, 1.06, 1], desert: [1.15, 1.12, 1.1] };      // подгонка ближней земли под фон на глаз
const TILE = { snow: 3.2, grass: 2.4, dirt: 2.6 };

// Кривая плёнки подобрана по самим панорамам: зверь и фон проявлены одинаково
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(/vec3 CustomToneMapping\( vec3 color \) \{ return color; \}/,
  'vec3 CustomToneMapping( vec3 color ) { color=max(color*toneMappingExposure,0.); return saturate(color*(color*10.59+.69)/(color*(color*9.605+5.198)+1.)); }');

export const NOISE = /* glsl */`
float h31(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float vn(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }`;

export const uni = { uScroll: { value: 0 }, uTime: { value: 0 }, uR: { value: 8 }, uBox: { value: new THREE.Vector4(1, 1, 0, 1) }, uTile: { value: 2.4 }, uSnow: { value: 0 }, uTall: { value: 1 } };
// чем испачканы ноги: цвет, (высота, сила)
export const dust = { uDust: { value: new THREE.Color() }, uDk: { value: new THREE.Vector2(.3, .5) } };
// рассеянный свет неба для дешёвого меха: первые гармоники панорамы
export const sky = { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) };

function groundMat() {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, transparent: true });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, uni, { uG: m.userData.g ??= { value: null } }); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vG;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvG=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vG; uniform float uScroll,uR,uTile,uSnow; uniform vec4 uBox; uniform sampler2D uG;${NOISE}
      float relief(vec2 p){ return uSnow>.5 ? vn(vec3(p*.7,1.))*.5+vn(vec3(p*2.3,3.))*.2+vn(vec3(p*8.,5.))*.05+vn(vec3(p*31.,7.))*.008 : vn(vec3(p*1.6,1.))*.16+vn(vec3(p*6.,2.))*.05; }`).replace('#include <color_fragment>', `
      vec2 gp=vec2(vG.x+uScroll,vG.z); vec3 t1=texture2D(uG,gp/uTile).rgb, t2=texture2D(uG,gp.yx/uTile*.37+.31).rgb; float far=clamp(length(fwidth(gp))*6.,0.,1.);
      vec3 tx=mix(t1*sqrt(t2*2.2)*1.483,vec3(1.),far*.35)*2.2/2.2; diffuseColor.rgb*=mix(tx*2.2,vec3(1.),uSnow*.5); float gb=dot(t1,vec3(.4));
      diffuseColor.rgb*=.82+.36*vn(vec3(gp*.55,9.));
      float rr=length(vG.xz)/uR; diffuseColor.a=1.-smoothstep(.62,1.35,rr);
      vec2 q=(vG.xz-uBox.zw)/uBox.xy; float ao=exp(-dot(q,q)*1.3); float occ=1.-.62*ao;`)
      .replace('#include <normal_fragment_maps>', `{ float e=.012+length(fwidth(gp))*.5, h0=relief(gp); vec3 gn=normalize(vec3(h0-relief(gp+vec2(e,0.)),e*mix(2.6,2.7,uSnow),h0-relief(gp+vec2(0.,e)))); 
        vec3 px=dFdx(-vViewPosition),py=dFdy(-vViewPosition),r1=cross(py,normal),r2=cross(normal,px); float det=dot(px,r1); vec3 g=sign(det)*(clamp(dFdx(gb),-.12,.12)*r1+clamp(dFdy(gb),-.12,.12)*r2);
        normal=normalize((viewMatrix*vec4(gn,0.)).xyz); g*=uTile*.018*(1.-far); float gl=length(g), lim=abs(det)*.35; if(gl>lim) g*=lim/gl; normal=normalize(abs(det)*normal-g); }`)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse*=occ; reflectedLight.directDiffuse*=mix(1.,occ,.35);');
  }; return m;
}
function grass(n) {
  const G = new THREE.InstancedBufferGeometry(), p = [], ix = []; for (let b = 0; b < 6; b++) { const a = b * 2.4, k = p.length / 3; for (const [x, y] of [[-1, 0], [1, 0], [-.8, .4], [.8, .4], [-.45, .75], [.45, .75], [0, 1]]) p.push(x, y, a); ix.push(k, k + 1, k + 2, k + 1, k + 3, k + 2, k + 2, k + 3, k + 4, k + 3, k + 5, k + 4, k + 4, k + 5, k + 6); }
  G.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); G.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); G.setIndex(ix);
  const I = new Float32Array(n * 4); for (let i = 0; i < n; i++) { const r = Math.sqrt(Math.random()), a = Math.random() * 6.283; I.set([Math.random() * 2 - 1, r * Math.sin(a), Math.random(), Math.random()], i * 4); } G.setAttribute('aI', new THREE.InstancedBufferAttribute(I, 4)); G.instanceCount = n;
  const m = new THREE.MeshStandardMaterial({ roughness: .75, side: THREE.DoubleSide, envMapIntensity: .9 });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, uni); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 aI; uniform float uScroll,uTime,uR,uTall; uniform vec4 uBox; varying float vY,vK,vO;${NOISE}`)
      .replace('#include <begin_vertex>', `float gx=mod(aI.x*uR-uScroll+uR,2.*uR)-uR, gz=aI.y*uR; vec3 wq=vec3(gx+uScroll,0.,gz); float den=smoothstep(.2,.8,vn(wq*.8))*.7+.6*vn(wq*2.9), rr=length(vec2(gx,gz))/uR;
        vec2 bq=(vec2(gx,gz)-uBox.zw)/uBox.xy; float under=exp(-dot(bq,bq)*1.6); vO=1.-.6*under;
        float ht=(.04+.14*aI.z*aI.z)*(.25+1.3*den)*(1.-smoothstep(.72,1.,rr))*(.7+uR*.04)*uTall*(1.-.45*under); float an=position.z+aI.w*6.28; vec2 dr=vec2(cos(an),sin(an)), base=vec2(cos(an*3.1),sin(an*2.3))*.055*(.5+uR*.06);
        float ln=position.y*position.y*(.35+.75*fract(aI.w*7.3+position.z)), hh=.55+.6*fract(aI.z*5.1+position.z*.7); vec3 transformed=vec3(gx+base.x,0.,gz+base.y)+vec3(dr.x*ln,position.y*(1.-.18*ln),dr.y*ln)*ht*hh+vec3(-dr.y,0.,dr.x)*position.x*(.0022+uR*.0003);
        transformed.x+=sin(uTime*1.7+gx*1.3+gz*.8)*.1*ht*position.y*position.y; vY=position.y; vK=fract(aI.w*13.7+position.z*.37);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vY,vK,vO;').replace('#include <color_fragment>', `diffuseColor.rgb*=mix(vec3(.34,.36,.3),vec3(1.12,1.06,.92),smoothstep(0.,.8,vY))*(.62+.7*vK)*vO; diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.75,.92,.62),step(.82,vK));`)
      .replace('#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal; float faceDirection=1.;');
  };
  const g = new THREE.Mesh(G, m); g.frustumCulled = false; g.receiveShadow = true; return g;
}
function dome() {
  const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false, uniforms: { t: { value: null }, uBlur: { value: 0 } }, vertexShader: 'varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*vec4(mat3(modelViewMatrix)*position,1.); gl_Position=p.xyww; }',
    fragmentShader: `varying vec3 d; uniform sampler2D t; uniform float uBlur;
      vec3 at(vec2 u){ return texture2D(t,vec2(fract(u.x),clamp(u.y,.002,.998))).rgb; }
      void main(){ vec3 n=normalize(d); vec2 u=vec2(atan(n.z,n.x)*.15915494+.5,(asin(clamp(n.y,-1.,1.))*57.29578-(${BAND[1]}.))/${BAND[0] - BAND[1]}.);
        vec3 c=vec3(0.); if(uBlur>0.){ float w=0.; for(int i=0;i<48;i++){ float r=sqrt((float(i)+.5)/48.)*uBlur, a=float(i)*2.39996; vec3 s=at(u+vec2(cos(a)/360.,sin(a)/${BAND[0] - BAND[1]}.)*r); float k=1.+3.*dot(s,s); c+=s*k; w+=k; } c/=w; } else c=at(u);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }` }); const s = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), m); s.frustumCulled = false; s.renderOrder = -10; return s;
}

const loader = new THREE.TextureLoader();
const tex = async (p, wrap, aniso) => { const t = await loader.loadAsync(url(p)); t.colorSpace = THREE.SRGBColorSpace; if (wrap) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; } else { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; } return t; };

export class Place {
  constructor(r, scene, { bare, lite }) {
    this.r = r; this.scene = scene; this.bare = bare; this.lite = lite; this.pm = new THREE.PMREMGenerator(r); this.envs = {}; this.tx = {}; this.pan = {};
    this.sun = new THREE.DirectionalLight(); scene.add(this.sun, this.sun.target); if (bare) return;
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(1, 72).rotateX(-Math.PI / 2), groundMat()); this.floor.receiveShadow = true; this.grass = grass(lite ? 7000 : 26000); this.sky = dome(); scene.add(this.floor, this.grass, this.sky); this.sky.visible = this.grass.visible = this.floor.visible = false;
  }
  async use(k) {
    this.want = k; const e = ENV[k], hi = this.lite ? '-m' : '';
    const [env, pan, g] = await Promise.all([
      this.envs[k] ??= fetch(url(k + '.bin')).then(x => x.arrayBuffer()).then(b => { const t = new THREE.DataTexture(new Uint16Array(b), 128, 64, THREE.RGBAFormat, THREE.HalfFloatType); t.mapping = THREE.EquirectangularReflectionMapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return this.dead ? null : this.pm.fromEquirectangular(t).texture; }),
      this.bare || (this.pan[k] ??= tex(k + (this.hi ?? hi) + '.webp')), this.bare || (this.tx[e.tex] ??= tex(`g-${e.tex}.webp`, true, this.lite ? 4 : 8))]);
    if (this.want !== k || this.dead) return; this.k = k; this.scene.environment = env; this.sun.color.setRGB(...e.sun); this.sun.intensity = Math.PI; this.dir = new THREE.Vector3(...e.dir);
    e.sh.forEach((c, i) => sky.value[i].set(...c)); if (this.bare) return;
    this.sky.material.uniforms.t.value = pan; const m = this.floor.material; (m.userData.g ??= { value: null }).value = g; const tone = TONE[k] || [1, 1, 1], gc = e.ground.map((c, i) => c * tone[i]); m.color.setRGB(...gc); uni.uTile.value = TILE[e.tex]; uni.uSnow.value = +(e.tex === 'snow');
    dust.uDust.value.setRGB(...e.ground.map(c => Math.min(.8, c * 1.5)));
    const gr = GRASS[k]; this.sky.visible = this.floor.visible = true; this.grass.visible = !!gr; if (gr) { this.grass.material.color.setRGB(...gc.map((c, i) => c * gr[0][i])); uni.uTall.value = gr[1]; this.grass.geometry.instanceCount = Math.round(this.grass.geometry.attributes.aI.count * gr[2]); }
  }
  fit(S, box) { this.S = S; if (box) dust.uDk.value.set(box.max.y * (this.k === 'snow' ? .085 : .15), this.k === 'snow' ? .7 : .45); if (box) uni.uBox.value.set((box.max.x - box.min.x) * .42, (box.max.z - box.min.z) * .62, 0, 0); uni.uR.value = Math.max(S * 1.9, 3.5); if (this.floor) this.floor.scale.setScalar(uni.uR.value * 1.4); }
  dispose() { this.dead = true; this.pm.dispose(); }
}
