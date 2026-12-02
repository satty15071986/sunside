// Space view: Sun, Venus, Earth (tilted and spinning, with you on it), the Moon, and the
// direction to the North Star. Directions and positions are real (J2000 ecliptic frame, from
// Astronomy Engine); sizes and the Earth–Moon distance are enlarged so everything can be seen.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { landTexture, ll2v } from './globe.js';
import { label } from './astrosky.js';
import { orbitPoints } from './astro-core.js';

const AU = 7, SUN_R = 0.9, EARTH_R = 0.36, MOON_D = 1.35, MOON_R = 0.1, VENUS_R = 0.34, MOON_MEAN = 0.002570;
// ecliptic (x, y, z) -> three.js (x, z, -y): ecliptic north is up
const cv = a => new THREE.Vector3(a[0], a[2], -a[1]);
const line = (pts, color, opacity = 1, dashed) => {
  const m = dashed ? new THREE.LineDashedMaterial({ color, transparent: true, opacity, dashSize: 0.12, gapSize: 0.1 }) : new THREE.LineBasicMaterial({ color, transparent: true, opacity });
  const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), m); if (dashed) l.computeLineDistances(); return l;
};
function glowTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,240,180,1)'); grd.addColorStop(0.3, 'rgba(255,180,60,.5)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function starTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 30); grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(1, 'rgba(255,220,140,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  g.fillStyle = 'rgba(255,240,200,.95)'; g.beginPath();
  for (let i = 0; i < 8; i++) { const r = i % 2 ? 9 : 62, a = i * Math.PI / 4; g.lineTo(64 + r * Math.sin(a), 64 - r * Math.cos(a)); }
  g.closePath(); g.fill(); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const sl = (t, o) => { const l = label(t, o); l.center.set(0.5, 0); return l; };

export class SpaceView {
  constructor(el) {
    this.el = el; this.mode = 'wide';
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    el.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(0x03060d);
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.01, 500);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.08, enablePan: false, minDistance: 0.8, maxDistance: 40 });
    this.controls.addEventListener('start', () => { this.mode = 'free'; this.onModeChange?.('free'); });
    this._build(); this.resize();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(el);
    const loop = () => { this._frame(); this.raf = requestAnimationFrame(loop); }; this.raf = requestAnimationFrame(loop);
  }

  async _build() {
    const s = this.scene;
    const n = 1500, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const v = new THREE.Vector3().randomDirection().multiplyScalar(150 + Math.random() * 80); pos.set([v.x, v.y, v.z], i * 3); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    s.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xbfd4ff, size: 0.35, transparent: true, opacity: 0.6 })));
    s.add(new THREE.Mesh(new THREE.SphereGeometry(SUN_R, 48, 32), new THREE.MeshBasicMaterial({ color: 0xffd86b })));
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), blending: THREE.AdditiveBlending, depthWrite: false })); halo.scale.setScalar(4.5); s.add(halo);
    const sunL = sl('Sun', { size: 30, color: '#fff3c4' }); sunL.position.set(0, SUN_R + 0.25, 0); s.add(sunL);
    s.add(new THREE.PointLight(0xffffff, 4, 0, 0)); s.add(new THREE.AmbientLight(0xffffff, 0.07));

    this.earth = new THREE.Group(); s.add(this.earth);           // moves around the Sun
    this.spin = new THREE.Group(); this.earth.add(this.spin);    // Earth-fixed frame (globe.js ll2v)
    this.earthMat = new THREE.MeshLambertMaterial({ color: 0x2a5d8a });
    this.spin.add(new THREE.Mesh(new THREE.SphereGeometry(EARTH_R, 72, 48), this.earthMat));
    this.spin.add(line([new THREE.Vector3(0, -EARTH_R * 1.5, 0), new THREE.Vector3(0, EARTH_R * 1.5, 0)], 0xffffff, 0.8));
    const eq = []; for (let a = 0; a <= 360; a += 4) eq.push(ll2v(0, a, EARTH_R * 1.005)); this.spin.add(line(eq, 0xffffff, 0.3));
        // you, your "straight up", and your horizon (anything above that disc you can see)
    this.you = new THREE.Group(); this.spin.add(this.you);
    const hz = new THREE.Mesh(new THREE.CircleGeometry(0.17, 48), new THREE.MeshBasicMaterial({ color: 0x6fd08a, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
    this.you.add(hz); this.hz = hz;
    const ring = []; for (let a = 0; a <= 360; a += 6) ring.push(new THREE.Vector3(0.17 * Math.cos(a * Math.PI / 180), 0.17 * Math.sin(a * Math.PI / 180), 0)); this.you.add(line(ring, 0x9df0b4, 0.9));
    this.you.add(line([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0.34)], 0xffffff));
    const youL = sl('You', { size: 22, color: '#d9ffe4', bg: 'rgba(10,50,25,.75)' }); youL.position.set(0, 0, 0.36); this.you.add(youL); this.closeOnly = [youL];
    // compass on your horizon disc: local x = East, y = North, z = straight up
    for (const [t, x, y, col] of [['N', 0, 1, '#ff8a8a'], ['E', 1, 0, '#ffffff'], ['S', 0, -1, '#ffffff'], ['W', -1, 0, '#ffffff']]) {
      this.you.add(line([new THREE.Vector3(0, 0, 0.002), new THREE.Vector3(x * 0.2, y * 0.2, 0.002)], t === 'N' ? 0xff8a8a : 0xffffff, 0.9));
      const l = label(t, { size: 26, color: col, bg: 'rgba(0,0,0,.55)', below: false }); l.scale.multiplyScalar(0.75);
      l.position.set(x * 0.25, y * 0.25, 0.01); this.you.add(l); this.closeOnly.push(l);
    }

    this.moon = new THREE.Mesh(new THREE.SphereGeometry(MOON_R, 32, 24), new THREE.MeshLambertMaterial({ color: 0xdedbd2 })); s.add(this.moon);
    this.moonL = sl('Moon', { size: 24, color: '#fff' }); s.add(this.moonL);
    this.venus = new THREE.Mesh(new THREE.SphereGeometry(VENUS_R, 32, 24), new THREE.MeshLambertMaterial({ color: 0xf3e2b0 })); s.add(this.venus);
    this.venusL = sl('Venus', { size: 26, color: '#ffeeb8' }); s.add(this.venusL);
    this.earthL = sl('Earth', { size: 26, color: '#cfe8ff' }); s.add(this.earthL);
    this.dyn = new THREE.Group(); s.add(this.dyn);
    this.polStar = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTex(), color: 0xfff0b8, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.polStar.scale.setScalar(0.6); this.polStar.visible = false; s.add(this.polStar);
    this.polL = sl('Polaris (North Star) – this way', { size: 22, color: '#ffe2a0', bg: 'rgba(40,28,0,.7)' }); this.polL.visible = false; s.add(this.polL);
    this.orbitGroup = new THREE.Group(); s.add(this.orbitGroup);
    try { this.earthMat.map = await landTexture(Math.min(this.renderer.capabilities.maxTextureSize, 4096)); this.earthMat.color.set(0xffffff); this.earthMat.needsUpdate = true; } catch (e) { console.warn(e); }
  }

  _orbits(ms) {
    const day = 86400000;
    if (this.orbitsFor && Math.abs(ms - this.orbitsFor) < 20 * day) return;
    this.orbitsFor = ms;
    for (const c of [...this.orbitGroup.children]) { this.orbitGroup.remove(c); c.geometry.dispose(); }
    this.orbitGroup.add(line(orbitPoints('Earth', ms - 182 * day, 366, 200).map(p => cv(p).multiplyScalar(AU)), 0x6fa8ff, 0.45));
    this.orbitGroup.add(line(orbitPoints('Venus', ms - 112 * day, 225, 160).map(p => cv(p).multiplyScalar(AU)), 0xffd98a, 0.45));
    const ep = orbitPoints('Earth', ms, 366, 4); this.seasonPts = ep.slice(1, 4).map(p => cv(p).multiplyScalar(AU));
    this.moonOrbit = orbitPoints('Moon', ms - 14 * day, 27.4, 120).map(p => cv(p).multiplyScalar(MOON_D / MOON_MEAN));
  }

  update(ms, sp, bodies) {
    this.last = [ms, sp, bodies];
    this._orbits(ms);
    const E = cv(sp.earth).multiplyScalar(AU), V = cv(sp.venus).multiplyScalar(AU);
    const Mrel = cv(sp.moon).multiplyScalar(MOON_D / MOON_MEAN);
    this.earth.position.copy(E); this.venus.position.copy(V); this.moon.position.copy(E.clone().add(Mrel));
    this.earthL.position.copy(E).add(new THREE.Vector3(0, -EARTH_R * 2.6, 0));
    this.venusL.position.copy(V).add(new THREE.Vector3(0, VENUS_R + 0.15, 0));
    this.moonL.position.copy(this.moon.position).add(new THREE.Vector3(0, MOON_R + 0.08, 0));
    // Earth's real orientation: ll2v axes (lon 0, north pole, -lon 90) -> where they point in space now
    const m = new THREE.Matrix4().makeBasis(cv(sp.lon0), cv(sp.pole), cv(sp.lon90).negate());
    this.spin.quaternion.setFromRotationMatrix(m);
    const youLocal = ll2v(this.lat, this.lon, EARTH_R * 1.01);
    this.you.position.copy(youLocal);
    const upW = cv(sp.you).normalize();
    // face the horizon disc along "straight up" (local +z of the group points up)
    // full local frame at your spot: East, North (towards the North Pole along the ground), Up
    const poleW = cv(sp.pole).normalize();
    const northW = poleW.clone().sub(upW.clone().multiplyScalar(poleW.dot(upW))).normalize();
    const eastW = northW.clone().cross(upW).normalize();
    const qWorld = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(eastW, northW, upW));
    this.you.quaternion.copy(this.spin.quaternion.clone().invert().multiply(qWorld));
    this.V = V; this.youW = E.clone().add(upW.clone().multiplyScalar(EARTH_R * 1.01)); this.upW = upW; this.E = E;

    for (const c of [...this.dyn.children]) { this.dyn.remove(c); c.traverse?.(o => { o.geometry?.dispose(); if (o.material?.map && !o.userData.sharedMap) o.material.map.dispose(); o.material?.dispose(); }); }
    // the Moon's orbit around Earth
    this.dyn.add(line(this.moonOrbit.map(p => p.clone().add(E)), 0xcfd6e6, 0.35));
    // your lines of sight to the Moon, Venus and the Sun: solid if above your horizon, dashed if hidden by Earth
    const sight = (target, color, key) => {
      const b = bodies.find(x => x.key === key); const up = b.alt > 0;
      const dir = target.clone().sub(this.youW).normalize();
      const end = this.youW.clone().add(dir.multiplyScalar(Math.min(target.distanceTo(this.youW) - (key === 'Sun' ? SUN_R : 0.12), 6)));
      this.dyn.add(line([this.youW, end], color, up ? 0.95 : 0.35, !up));
    };
    sight(this.moon.position, 0xffffff, 'Moon'); sight(V, 0xffe08a, 'Venus'); sight(new THREE.Vector3(), 0xffb238, 'Sun');
    // The North Star (Polaris) is 433 light-years away – far too far to draw – so we show its real DIRECTION.
    // That direction is the same from every place on Earth and from every point of Earth's orbit, and
    // Earth's axis points along it (within 0.7°), which is why Polaris never moves in your sky.
    const P = cv(sp.polaris).normalize(), pole = cv(sp.pole).normalize();
    const base = E.clone().add(pole.clone().multiplyScalar(EARTH_R * 1.05));
    const tip = base.clone().add(P.clone().multiplyScalar(this.mode === 'close' ? 0.7 : 2.6));
    this.dyn.add(line([base, tip], 0xffd77a, 0.95, true));
    this.polStar.position.copy(tip); this.polStar.visible = true; this.polStar.scale.setScalar(this.mode === 'close' ? 0.28 : 0.6);
    this.polL.position.copy(tip).add(new THREE.Vector3(0, this.mode === 'close' ? 0.1 : 0.22, 0)); this.polL.visible = true;
    // the same arrow at three other seasons: Earth's axis keeps pointing at Polaris all year round
    for (const p of this.seasonPts || []) {
      this.dyn.add(line([p, p.clone().add(P.clone().multiplyScalar(1.4))], 0xffd77a, 0.4, true));
      const sp2 = this.polStar.clone(); sp2.material = this.polStar.material.clone(); sp2.material.opacity = 0.55; sp2.userData.sharedMap = true; sp2.scale.multiplyScalar(0.6);
      sp2.position.copy(p.clone().add(P.clone().multiplyScalar(1.4))); this.dyn.add(sp2);
    }
    this._placeCamera(this.firstDone ? 0 : 1); this.firstDone = true;
  }
  setPlace(lat, lon) { this.lat = lat; this.lon = lon; }
  setMode(m) { this.mode = m; if (this.last) this.update(...this.last); this._placeCamera(1); }

  _placeCamera(k) {
    if (!this.E) return;
    let pos, target; const E = this.E, toSun = E.clone().negate().normalize(), up = new THREE.Vector3(0, 1, 0);
    const side = toSun.clone().cross(up).normalize();
    if (this.V && side.dot(this.V.clone().sub(E)) > 0) side.negate(); // keep Venus behind the camera's back, not in its face
    if (this.mode === 'wide') {
      target = E.clone().multiplyScalar(0.45);
      pos = target.clone().add(up.clone().multiplyScalar(this.camera.aspect < 1 ? 7 : 4.5)).add(side.clone().multiplyScalar(this.camera.aspect < 1 ? 6 : 4)).add(toSun.clone().multiplyScalar(this.camera.aspect < 1 ? -13 : -11));
    } else if (this.mode === 'close') {
      target = E.clone();
      pos = E.clone().add(toSun.clone().multiplyScalar(1.1)).add(side.clone().multiplyScalar(1.0)).add(up.clone().multiplyScalar(2.4)).sub(E).normalize().multiplyScalar(this.camera.aspect < 1 ? 4.2 : 3.2).add(E);
    } else return;
    if (k >= 1) { this.camera.position.copy(pos); this.controls.target.copy(target); }
    else { this.camera.position.lerp(pos, 0.08); this.controls.target.lerp(target, 0.08); }
    this.camera.lookAt(this.controls.target);
  }
  resize() {
    const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.fov = w / h < 1 ? 60 : 45; this.camera.updateProjectionMatrix();
  }
  _frame() {
    if (this.el.hidden) return;
    if (this.mode === 'free') this.controls.update(); else this._placeCamera(0);
    const near = this.E ? this.camera.position.distanceTo(this.E) < 7 : false;
    for (const o of this.closeOnly || []) o.visible = near;
    this.renderer.render(this.scene, this.camera);
  }
}
