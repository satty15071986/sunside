// Space view: the Sun stays still on the right; the tilted Earth spins in front of it.
// Shows why it is day or night, why the sun is high or low at the car, and the parallel rays.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { landTexture, ll2v } from './globe.js';
import { label as baseLabel } from './skydome.js';
// labels keep the same on-screen size however far the camera is
function label(text, opts) { const sp = baseLabel(text, opts); sp.material.sizeAttenuation = false; sp.scale.multiplyScalar(0.075); return sp; }
import { subsolarPoint } from './sun.js';

const RAD = Math.PI / 180, TILT = 23.44 * RAD;
const SUN_X = 5.6;

function glowTex(inner, outer) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, inner); grd.addColorStop(0.3, outer); grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const line = (pts, color, opacity = 1) => new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
function arrow(from, to, color, head = 0.14) {
  const g = new THREE.Group(); g.add(line([from, to], color));
  const dir = to.clone().sub(from).normalize();
  const cone = new THREE.Mesh(new THREE.ConeGeometry(head * 0.45, head, 12), new THREE.MeshBasicMaterial({ color }));
  cone.position.copy(to); cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); g.add(cone);
  return g;
}

export class SpaceView {
  constructor(el) {
    this.el = el; this.mode = 'wide';
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    el.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(0x03060d);
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.01, 200);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.08, enablePan: false, minDistance: 1.6, maxDistance: 18 });
    this.controls.addEventListener('start', () => { this.mode = 'free'; this.onModeChange?.('free'); });
    this._build(); this.resize(); this.setMode('wide', true);
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(el);
    const loop = () => { this._frame(); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }

  async _build() {
    const s = this.scene;
    // stars
    const n = 1500, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const v = new THREE.Vector3().randomDirection().multiplyScalar(40 + Math.random() * 30); pos.set([v.x, v.y, v.z], i * 3); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    s.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xbfd4ff, size: 0.12, transparent: true, opacity: 0.7 })));
    // the Sun (still)
    const sun = new THREE.Mesh(new THREE.SphereGeometry(0.85, 48, 32), new THREE.MeshBasicMaterial({ color: 0xffd86b }));
    sun.position.set(SUN_X, 0, 0); s.add(sun);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(255,236,170,1)', 'rgba(255,180,60,.45)'), blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.scale.setScalar(4.2); halo.position.copy(sun.position); s.add(halo);
    const sl = label('Sun', { size: 34, color: '#fff3c4' }); sl.position.set(SUN_X, 1.35, 0); s.add(sl);
    // parallel sunlight
    for (const [y, z] of [[0.75, 0], [-0.75, 0], [0, 0.75], [0, -0.75], [0.5, 0.5], [-0.5, -0.5]]) s.add(arrow(new THREE.Vector3(SUN_X - 1.1, y, z), new THREE.Vector3(1.35, y, z), 0xffd25a, 0.16));
    const rl = label('Sunlight arrives in parallel rays', { size: 26, color: '#ffe9a8', bg: 'rgba(60,40,0,.55)' }); rl.position.set((SUN_X + 1.3) / 2, 1.05, 0); s.add(rl);
    const dl = label('DAY side', { size: 28, color: '#fff', bg: 'rgba(30,70,120,.7)' }); dl.position.set(1.0, -1.5, 0); s.add(dl); this.sideLabels = [];
    this.sideLabels.push(dl);
    const nl = label('NIGHT side', { size: 28, color: '#cfd8ea', bg: 'rgba(10,15,30,.8)' }); nl.position.set(-1.1, -1.5, 0); s.add(nl); this.sideLabels.push(nl);

    // Earth, its axis, equator and spin arrow live in one group that we orient each moment
    this.earth = new THREE.Group(); s.add(this.earth);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: null }, ready: { value: 0 } },
      vertexShader: `varying vec2 vUv; varying vec3 vW; void main(){ vUv=uv; vW=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
      fragmentShader: `uniform sampler2D map; uniform float ready; varying vec2 vUv; varying vec3 vW;
        void main(){ vec3 base = mix(vec3(0.07,0.2,0.33), texture2D(map,vUv).rgb, ready);
          float d = dot(normalize(vW), vec3(1.0,0.0,0.0));
          float day = smoothstep(-0.06, 0.1, d);
          vec3 c = mix(base*0.13 + vec3(0.0,0.01,0.03), base*(0.6+0.6*max(d,0.0)), day);
          c += vec3(1.0,0.45,0.15)*0.18*(1.0-abs(day*2.0-1.0));
          gl_FragColor = vec4(c,1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.earth.add(new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), this.mat));
    const atm = new THREE.Mesh(new THREE.SphereGeometry(1.06, 64, 48), new THREE.ShaderMaterial({
      side: THREE.BackSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
      vertexShader: `varying vec3 vN; void main(){ vN=normalize(normalMatrix*normal); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
      fragmentShader: `varying vec3 vN; void main(){ float i = pow(0.68 - dot(vN, vec3(0,0,1.0)), 3.0); gl_FragColor = vec4(0.35,0.65,1.0,1.0)*i*1.3; }`,
    }));
    s.add(atm);
    this.earth.add(line([new THREE.Vector3(0, -1.45, 0), new THREE.Vector3(0, 1.45, 0)], 0xffffff, 0.8));
    const np = label('North Pole', { size: 24, color: '#fff' }); np.position.set(0, 1.62, 0); this.earth.add(np);
    const eq = []; for (let a = 0; a <= 360; a += 4) eq.push(ll2v(0, a, 1.004)); this.earth.add(line(eq, 0xffffff, 0.35));
    // spin arrow around the axis: Earth turns west → east
    const arc = []; for (let t = 0; t <= 4.6; t += 0.1) arc.push(new THREE.Vector3(0.38 * Math.cos(t), 1.25, -0.38 * Math.sin(t)));
    this.earth.add(line(arc, 0x9fd3ff));
    const end = arc[arc.length - 1], prev = arc[arc.length - 2];
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.13, 12), new THREE.MeshBasicMaterial({ color: 0x9fd3ff }));
    cone.position.copy(end); cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), end.clone().sub(prev).normalize()); this.earth.add(cone);
    const sp = label('Spins once a day', { size: 22, color: '#cfe8ff' }); sp.position.set(0.85, 1.32, 0); this.earth.add(sp);
    this.routeLine = null;
    this.car = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(255,255,255,1)', 'rgba(120,200,255,.9)'), blending: THREE.AdditiveBlending, depthWrite: false }));
    this.car.scale.setScalar(0.16); this.earth.add(this.car);
    this.dyn = new THREE.Group(); s.add(this.dyn);
    try { this.mat.uniforms.map.value = await landTexture(Math.min(this.renderer.capabilities.maxTextureSize, 4096)); this.mat.uniforms.ready.value = 1; } catch (e) { console.warn(e); }
  }

  resize() {
    const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h;
    this.camera.fov = w / h < 1 ? 62 : 40; this.camera.updateProjectionMatrix();
  }

  setRoute(pts) {
    if (this.routeLine) { this.earth.remove(this.routeLine); this.routeLine.geometry.dispose(); }
    this.routeLine = line(pts.map(p => ll2v(p.lat, p.lon, 1.006)), 0xff7a1a, 1); this.earth.add(this.routeLine);
  }

  setMode(m, now) { this.mode = m; if (now) this._placeCamera(1); }

  // Orient Earth so the Sun sits along +X and the axis keeps its 23.4° tilt.
  update(s) {
    this.state = s;
    const ss = subsolarPoint(s.ms), d = ss.lat * RAD;
    const rising = subsolarPoint(s.ms + 86400000).lat > ss.lat;
    const side = Math.sqrt(Math.max(0, Math.sin(TILT) ** 2 - Math.sin(d) ** 2)) * (rising ? -1 : 1);
    const A = new THREE.Vector3(Math.sin(d), Math.cos(TILT), side).normalize();
    const X = new THREE.Vector3(1, 0, 0);
    const e1 = new THREE.Vector3(0, 1, 0), S = ll2v(ss.lat, ss.lon);
    const e2 = S.clone().sub(e1.clone().multiplyScalar(S.dot(e1))).normalize(), e3 = e1.clone().cross(e2);
    const f1 = A, f2 = X.clone().sub(A.clone().multiplyScalar(X.dot(A))).normalize(), f3 = f1.clone().cross(f2);
    const ME = new THREE.Matrix4().makeBasis(e1, e2, e3), MF = new THREE.Matrix4().makeBasis(f1, f2, f3);
    const R = MF.multiply(ME.transpose());
    this.earth.quaternion.setFromRotationMatrix(R);
    this.earth.updateMatrixWorld(true);
    this.car.position.copy(ll2v(s.lat, s.lon, 1.012));

    // at the car: "straight up" vs the incoming sunlight
    for (const c of [...this.dyn.children]) { this.dyn.remove(c); c.traverse?.(o => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); }); }
    const carW = this.car.position.clone().applyMatrix4(this.earth.matrixWorld);
    const up = carW.clone().normalize();
    this.dyn.add(arrow(carW, carW.clone().add(up.clone().multiplyScalar(0.55)), 0xffffff, 0.09));
    const ul = label('straight up', { size: 22, color: '#fff' }); ul.position.copy(carW.clone().add(up.clone().multiplyScalar(0.72))); this.dyn.add(ul); this.upLabel = ul;
    if (s.el > 0) {
      this.dyn.add(arrow(carW.clone().add(X.clone().multiplyScalar(1.6)), carW.clone().add(X.clone().multiplyScalar(0.04)), 0xffd25a, 0.1));
      const al = label(`sun ${Math.round(s.el)}° above the horizon`, { size: 24, color: '#fff', bg: 'rgba(160,90,0,.85)' });
      al.position.copy(carW.clone().add(new THREE.Vector3(0.75, -0.28, 0))); this.dyn.add(al);
    } else {
      const al = label('night here: Earth hides the Sun', { size: 24, color: '#fff', bg: 'rgba(20,30,50,.85)' });
      al.position.copy(carW.clone().add(up.clone().multiplyScalar(0.3)).add(new THREE.Vector3(0, -0.35, 0))); this.dyn.add(al);
    }
    this.carW = carW;
  }

  _placeCamera(k) {
    let pos, target;
    if (this.mode === 'wide') {
      // on narrow screens look along the Earth→Sun line at an angle, so both fit without shrinking Earth
      if (this.camera.aspect < 1) { target = new THREE.Vector3(1.5, 0, 0); pos = new THREE.Vector3(-3.4, 2.3, 5.6); }
      else { target = new THREE.Vector3(2.3, 0, 0); pos = new THREE.Vector3(1.6, 2.8, 10); }
    }
    else if (this.mode === 'place' && this.carW) {
      // look from the side, so "straight up" and the incoming sun ray both lie flat on screen
      const up = this.carW.clone().normalize();
      let side = up.clone().cross(new THREE.Vector3(1, 0, 0)); if (side.length() < 0.2) side = new THREE.Vector3(0, 0, 1); side.normalize();
      if (side.dot(new THREE.Vector3(0, 0.3, 1)) < 0) side.negate();
      target = this.carW.clone().add(up.clone().multiplyScalar(0.1)).add(new THREE.Vector3(0.45, 0, 0));
      pos = target.clone().add(side.multiplyScalar(this.camera.aspect < 1 ? 3.6 : 2.6)).add(up.clone().multiplyScalar(0.4));
    } else return;
    this.camera.position.lerp(pos, k); this.controls.target.lerp(target, k); this.camera.lookAt(this.controls.target);
  }

  _frame() {
    if (this.el.hidden) return;
    if (this.sideLabels) this.sideLabels.forEach(l => { l.visible = this.mode !== 'place'; });
    if (this.upLabel) this.upLabel.visible = this.mode !== 'wide';
    if (this.mode === 'free') this.controls.update(); else this._placeCamera(0.07);
    this.renderer.render(this.scene, this.camera);
  }
}
