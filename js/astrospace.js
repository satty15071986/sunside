// Space view: Sun, Venus, Earth (tilted and spinning, with you on it), the Moon, and the
// direction to the North Star. Directions and positions are real (J2000 ecliptic frame, from
// Astronomy Engine); sizes and the Earth–Moon distance are enlarged so everything can be seen.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { landTexture, ll2v } from './earth.js';
import { label } from './astrosky.js';
import { orbitPoints, PATTERNS } from './astro-core.js';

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
function dotTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.3, 'rgba(255,255,255,.85)'); grd.addColorStop(0.6, 'rgba(255,255,255,.2)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
}
// soft disc: solid near the middle, fading to nothing at the edge, with a few faint rings
function sheetTex() {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
  const grd = g.createRadialGradient(256, 256, 0, 256, 256, 256);
  grd.addColorStop(0, 'rgba(255,255,255,.55)'); grd.addColorStop(0.5, 'rgba(255,255,255,.28)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 512, 512);
  g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 2;
  for (const r of [60, 120, 180]) { g.globalAlpha = 1 - r / 256; g.beginPath(); g.arc(256, 256, r, 0, Math.PI * 2); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const bvColor =bv => bv > 1 ? 0xffb87a : bv > 0.5 ? 0xfff0d0 : bv > 0 ? 0xf4f6ff : 0xcfe0ff;
// Star patterns sit on a "sky sphere" PAT_D around Earth, in their real directions. Stars are hundreds of
// light-years away, so only the direction means anything – the same from anywhere on Earth or its orbit.
const RIM = 7.4; // rim of the extended horizon sheet, about the Sun's distance (AU = 7)
const PAT_D = 3, PAT_D_CLOSE = 1.15, NAME_GAP = 34; // px: star names show only when the stars are at least this far apart on screen
// Turn direction a towards b. Safe when they are the same (0 ÷ 0 used to blank the views) or opposite.
const slerp = (a, b, t) => {
  const w = Math.acos(Math.max(-1, Math.min(1, a.dot(b)))), s = Math.sin(w);
  if (s < 1e-5) return w < 1 ? a.clone().lerp(b, t).normalize() : a.clone(); // same direction: nothing to turn; opposite: stay put
  return a.clone().multiplyScalar(Math.sin((1 - t) * w) / s).add(b.clone().multiplyScalar(Math.sin(t * w) / s));
};
const finite = v => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);

export class SpaceView {
  constructor(el) {
    this.el = el; this.mode = 'wide';
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    el.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(0x03060d);
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.01, 500);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.08, enablePan: true, screenSpacePanning: true, minDistance: 0.8, maxDistance: 40 }); // two fingers: pinch zooms, slide moves (v2.3.4)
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
    // the same horizon carried far out into space (fades at the edge): anything under this sheet is below your ground,
    // which is why the Sun can look "high" in this view yet be set where you stand
    const sheet = new THREE.Mesh(new THREE.CircleGeometry(9, 96), new THREE.MeshBasicMaterial({ map: sheetTex(), color: 0x6fd08a, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false }));
    sheet.renderOrder = -1; this.you.add(sheet); this.sheet = sheet;
    const rim = []; for (let a = 0; a <= 360; a += 3) rim.push(new THREE.Vector3(RIM * Math.cos(a * Math.PI / 180), RIM * Math.sin(a * Math.PI / 180), 0));
    this.rimLine = line(rim, 0x9df0b4, 0.3); this.you.add(this.rimLine);
    // N/E/S/W on the rim of that sheet, about as far out as the Sun – the same place the Horizon view puts them
    for (const [t, x, y] of [['N', 0, 1], ['E', 1, 0], ['S', 0, -1], ['W', -1, 0]]) {
      this.you.add(line([new THREE.Vector3(0, 0, 0), new THREE.Vector3(x * RIM, y * RIM, 0)], t === 'N' ? 0xff8a8a : 0xffffff, 0.18));
      const l = label(t, { size: 26, color: t === 'N' ? '#ff9b9b' : '#fff', bg: 'rgba(0,0,0,.55)', below: false }); l.scale.multiplyScalar(0.85);
      l.position.set(x * RIM * 1.06, y * RIM * 1.06, 0); this.you.add(l);
    }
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
    this._buildPatterns();
    try { this.earthMat.map = await landTexture(Math.min(this.renderer.capabilities.maxTextureSize, 4096)); this.earthMat.color.set(0xffffff); this.earthMat.needsUpdate = true; } catch (e) { console.warn(e); }
  }

  _buildPatterns() {
    const tex = dotTex(); this.pats = {};
    for (const [k, p] of Object.entries(PATTERNS)) {
      const g = new THREE.Group(); this.scene.add(g);
      const stars = p.stars.map(st => {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: bvColor(st[5]), transparent: true, depthWrite: false, sizeAttenuation: false, blending: THREE.AdditiveBlending }));
        sp.scale.setScalar(Math.max(0.011, 0.03 - st[4] * 0.0055)); g.add(sp); return sp;
      });
      const segs = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: p.color, transparent: true, opacity: 0.55 })); g.add(segs);
      const ray = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: p.color, transparent: true, opacity: 0.25, dashSize: 0.08, gapSize: 0.08 })); g.add(ray);
      const title = sl(`${p.name} (${p.en})`, { size: 22, color: p.color, bg: 'rgba(5,12,24,.65)' }); g.add(title);
      const names = p.stars.map((st, i) => {
        if (!st[0]) return null;
        const l = label(st[0], { size: 22, color: '#eaf1ff', bg: 'rgba(5,12,24,.6)', below: false }); l.scale.multiplyScalar(0.8); l.visible = false; l.userData.i = i; g.add(l); return l;
      }).filter(Boolean);
      let pointer = null;
      if (p.pointers) { pointer = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: 0xffd77a, transparent: true, opacity: 0.7, dashSize: 0.06, gapSize: 0.06 })); pointer.visible = false; g.add(pointer); }
      this.pats[k] = { p, g, stars, segs, ray, title, names, pointer, showNames: false };
    }
  }
  // Place the patterns around Earth for the current mode; dim and re-title one that is behind the Sun.
  _placePatterns(sp) {
    if (!this.pats || !sp.patterns) return;
    const D = this.mode === 'close' || (this.mode === 'free' && this.patD === PAT_D_CLOSE) ? PAT_D_CLOSE : PAT_D; this.patD = D;
    for (const [k, o] of Object.entries(this.pats)) {
      const d = sp.patterns[k], pts = d.dirs.map(v => cv(v).normalize().multiplyScalar(D).add(this.E));
      o.pts = pts; o.centre = cv(d.centre).normalize();
      pts.forEach((v, i) => o.stars[i].position.copy(v));
      o.segs.geometry.setFromPoints(o.p.lines.flatMap(([a, b]) => [pts[a], pts[b]]));
      const r0 = this.E.clone().add(o.centre.clone().multiplyScalar(EARTH_R * 1.1)), r1 = this.E.clone().add(o.centre.clone().multiplyScalar(D * 0.93));
      o.ray.geometry.setFromPoints([r0, r1]); o.ray.computeLineDistances();
      const hidden = d.sunSep < 25, dim = hidden ? 0.4 : 1;
      o.stars.forEach(s => { s.material.opacity = dim; }); o.segs.material.opacity = 0.55 * dim;
      if (o.hidden !== hidden) {
        o.hidden = hidden; o.g.remove(o.title); o.title.material.map.dispose(); o.title.material.dispose();
        o.title = sl(hidden ? `${o.p.name} – behind the Sun now` : `${o.p.name} (${o.p.en})`, { size: 22, color: hidden ? '#9aa6b8' : o.p.color, bg: 'rgba(5,12,24,.65)' }); o.g.add(o.title);
      }
      // Saptarshi's title goes under the ladle, because the North Star label sits just above it
      const below = k === 'saptarshi', yEdge = pts.reduce((m, v) => below ? Math.min(m, v.y) : Math.max(m, v.y), below ? Infinity : -Infinity);
      o.title.position.copy(o.centre).multiplyScalar(D).add(this.E); o.title.position.y = yEdge + (below ? -0.08 : 0.06) * D / PAT_D;
      o.title.center.set(0.5, below ? 1 : 0);
      o.names.forEach(l => l.position.copy(pts[l.userData.i]));
      if (o.pointer) { // Merak → Dubhe, carried on to the North Star
        const [a, b] = o.p.pointers, dB = cv(d.dirs[b]).normalize(), P = cv(sp.polaris).normalize(), arc = [pts[a]];
        for (let i = 0; i <= 24; i++) arc.push(slerp(dB, P, i / 24 * 0.94).multiplyScalar(D).add(this.E));
        o.pointer.geometry.setFromPoints(arc); o.pointer.computeLineDistances();
      }
    }
  }
  // Every frame: show star names only where they will not overlap, and put each name on the outer side of its star.
  _patternNames() {
    if (!this.pats) return;
    const w = this.el.clientWidth, h = this.el.clientHeight; this.camera.updateMatrixWorld();
    const scr = v => { const q = v.clone().project(this.camera); return [(q.x + 1) / 2 * w, (1 - q.y) / 2 * h, q.z]; };
    for (const o of Object.values(this.pats)) {
      if (!o.pts) continue;
      const s = o.names.map(l => scr(o.pts[l.userData.i]));
      let gap = Infinity;
      for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) gap = Math.min(gap, Math.hypot(s[i][0] - s[j][0], s[i][1] - s[j][1]));
      const inView = s.some(p => p[2] < 1 && p[0] > 0 && p[0] < w && p[1] > 0 && p[1] < h);
      o.showNames = inView && gap >= NAME_GAP && !o.hidden;
      const cx = s.reduce((a, p) => a + p[0], 0) / s.length;
      o.names.forEach((l, i) => {
        l.visible = o.showNames;
        if (o.p.stars[l.userData.i][0].startsWith('Belt')) l.center.set(0.5, 1.6); // under the belt
        else l.center.set(s[i][0] >= cx ? -0.08 : 1.08, 0.5);
      });
      if (o.pointer) o.pointer.visible = o.showNames;
      o.title.visible = !o.showNames && this.patD !== PAT_D_CLOSE && !this.anim; // star names replace the title; no titles in the crowded Earth & Moon view
    }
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
    this.northW = northW; this.eastW = eastW;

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
    this._placePatterns(sp);
    this._placeCamera(this.firstDone ? 0 : 1); this.firstDone = true;
    if (this.pendingOut != null) { const az = this.pendingOut; this.pendingOut = null; this.flyOut(az); }
  }
  setPlace(lat, lon) { this.lat = lat; this.lon = lon; }
  setMode(m) { this.mode = m; if (this.last) this.update(...this.last); this._placeCamera(1); }

  // ---- matching the Horizon view ----
  // Compass direction (degrees from North) the camera is looking towards, measured on your horizon.
  heading() {
    if (!this.northW) return null;
    const f = this.controls.target.clone().sub(this.camera.position).normalize();
    const n = f.dot(this.northW), e = f.dot(this.eastW);
    if (!(Math.hypot(n, e) >= 0.15)) return null; // looking almost straight down at you (or no valid camera): no clear direction
    return (Math.atan2(e, n) / Math.PI * 180 + 360) % 360;
  }
  // The Horizon view's camera, in space: just behind and above you, facing `az`, your "straight up" pointing up.
  _youPose(az) {
    // The Horizon view is a model: the sky is a dome of radius R around you and its camera stands 3.2 R (portrait) or
    // 2.7 R (landscape) away, 9° above the ground. Here the Sun's distance plays the dome (N/E/S/W sit on the RIM), so the
    // camera stands the same number of rims away, scaled for this view's narrower lens: things land on the same spots.
    const a = az * Math.PI / 180, fwd = this.northW.clone().multiplyScalar(Math.cos(a)).add(this.eastW.clone().multiplyScalar(Math.sin(a)));
    const port = this.camera.aspect < 1, R = RIM, t = x => Math.tan(x / 2 * Math.PI / 180);
    const d = (port ? 3.2 : 2.7) * R * t(port ? 68 : 50) / t(this.camera.fov), el = 9 * Math.PI / 180;
    const pos = this.youW.clone().add(fwd.clone().multiplyScalar(-d * Math.cos(el))).add(this.upW.clone().multiplyScalar(d * Math.sin(el)));
    return { pos, target: this.youW.clone().add(this.upW.clone().multiplyScalar(R * (port ? 0.12 : -0.06))), up: this.upW.clone() };
  }
  // Smooth flight between two camera poses (each worked out fresh every frame, so it follows Earth if time is running).
  // The camera's "up" turns from your straight-up to the orbit's north (or back): that turn is Earth's tilt plus your latitude.
  _fly(fromFn, toFn, ms, done) {
    this.anim = { fromFn, toFn, t0: null, ms, done }; this.onFly?.(true); // the clock starts on the first drawn frame, so slow phones still see the start
  }
  _flyStep() {
    const A = this.anim; if (A.t0 == null) A.t0 = performance.now();
    const raw = Math.min(1, (performance.now() - A.t0) / A.ms), t = ease(raw);
    const a = A.fromFn(), b = A.toFn(); if (!a || !b) { this.anim = null; return; }
    const target = a.target.clone().lerp(b.target, t);
    const oa = a.pos.clone().sub(a.target), ob = b.pos.clone().sub(b.target);
    const da = oa.length(), db = ob.length(), dir = slerp(oa.normalize(), ob.normalize(), t);
    const dist = da * Math.pow(db / da, t);
    const ua = a.up || new THREE.Vector3(0, 1, 0), ub = b.up || new THREE.Vector3(0, 1, 0);
    const up = slerp(ua.clone().normalize(), ub.clone().normalize(), ease(Math.min(1, Math.max(0, (raw - 0.15) / 0.7))));
    this.camera.position.copy(target).add(dir.multiplyScalar(dist));
    this.controls.target.copy(target);
    if (Math.abs(up.dot(this.camera.position.clone().sub(target).normalize())) < 0.995) this.camera.up.copy(up);
    this.camera.lookAt(target);
    if (raw >= 1) { const done = A.done; this.anim = null; this.camera.up.set(0, 1, 0); this.onFly?.(false); done?.(); }
  }
  // Arriving from the Horizon view: start exactly where that view was looking, then pull back to Sun, Venus & Earth.
  flyOut(az) {
    if (!this.E) { this.pendingOut = az; return; }
    this.mode = 'wide'; this.onModeChange?.('wide');
    this.camera.up.set(0, 1, 0);
    const p = this._youPose(az); this.camera.position.copy(p.pos); this.controls.target.copy(p.target); this.camera.up.copy(p.up); this.camera.lookAt(p.target);
    this._fly(() => this._youPose(az), () => this._pose('wide'), 2200, () => { this.mode = 'wide'; this.onModeChange?.('wide'); });
  }
  // Leaving for the Horizon view: dive down to you, facing the way the camera faces now; then `done(az)` switches views.
  flyIn(done) {
    if (!this.E || this.el.hidden) return done(null);
    const az = this.heading() ?? 180, from = { pos: this.camera.position.clone(), target: this.controls.target.clone(), up: new THREE.Vector3(0, 1, 0) };
    this._fly(() => from, () => this._youPose(az), 1500, () => done(az));
  }

  _pose(mode) {
    const save = this.mode; this.mode = mode; const p = this._placeCamera(1, true); this.mode = save; return p;
  }
  _placeCamera(k, only) {
    if (!this.E || (this.anim && !only)) return;
    let pos, target; const E = this.E, toSun = E.clone().negate().normalize(), up = new THREE.Vector3(0, 1, 0);
    const side = toSun.clone().cross(up).normalize();
    if (this.V && side.dot(this.V.clone().sub(E)) > 0) side.negate(); // keep Venus behind the camera's back, not in its face
    if (this.mode === 'wide') {
      target = E.clone().multiplyScalar(0.45);
      pos = target.clone().add(up.clone().multiplyScalar(this.camera.aspect < 1 ? 7 : 4.5)).add(side.clone().multiplyScalar(this.camera.aspect < 1 ? 6 : 4)).add(toSun.clone().multiplyScalar(this.camera.aspect < 1 ? -13 : -11));
    } else if (this.mode === 'close') {
      target = E.clone();
      pos = E.clone().add(toSun.clone().multiplyScalar(1.1)).add(side.clone().multiplyScalar(1.0)).add(up.clone().multiplyScalar(2.4)).sub(E).normalize().multiplyScalar(this.camera.aspect < 1 ? 4.2 : 3.2).add(E);
    } else if (this.pats?.[this.mode]?.pts) {
      // look out from beside Earth at one star pattern, far enough back to fit it (and the North Star for Saptarshi)
      const o = this.pats[this.mode], pts = [...o.pts];
      if (this.mode === 'saptarshi' && this.camera.aspect > 1.2) pts.push(this.polStar.position.clone()); // room for the North Star on wide screens
      const c = pts.reduce((a, v) => a.add(v), new THREE.Vector3()).multiplyScalar(1 / pts.length);
      const r = Math.max(...pts.map(v => v.distanceTo(c)));
      const vf = this.camera.fov / 2 * Math.PI / 180, hf = Math.atan(Math.tan(vf) * this.camera.aspect);
      const dist = r / Math.sin(Math.min(vf, hf)) * (this.camera.aspect < 1.2 && this.mode === 'orion' ? 1.75 : 1.3); // margin for the toolbar above and the caption below
      const tdir = c.clone().sub(E).normalize(), off = tdir.clone().cross(up).normalize();
      const view = tdir.clone().add(off.multiplyScalar(0.22)).normalize();
      target = c; pos = c.clone().sub(view.multiplyScalar(dist));
    } else return;
    if (only) return { pos, target };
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
    // safety net: a camera that ever becomes invalid (NaN) would leave the view blank for good – put it back
    if (!finite(this.camera.position) || !finite(this.controls.target) || !finite(this.camera.up)) {
      const done = this.anim?.done; this.anim = null; this.onFly?.(false); this.camera.up.set(0, 1, 0); this.mode = 'wide'; this.onModeChange?.('wide');
      this.camera.position.set(0, 20, 20); this.controls.target.set(0, 0, 0); this._placeCamera(1); done?.(null);
    }
    if (this.anim) this._flyStep();
    else if (this.mode === 'free') this.controls.update(); else this._placeCamera(0);
    const near = this.E ? this.camera.position.distanceTo(this.E) < 7 : false;
    for (const o of this.closeOnly || []) o.visible = near;
    if (this.closeOnly && this.anim) this.closeOnly[0].visible = true; // "You" stays labelled during a flight
    // during a flight the horizon is the star: stronger sheet and rim, no Polaris / pattern titles crowding the middle
    if (this.sheet) { this.sheet.material.opacity = this.anim ? 0.7 : 0.14; this.rimLine.material.opacity = this.anim ? 0.85 : 0.3; }
    if (this.polL && this.E) this.polL.visible = !this.anim;
    this._patternNames();
    this.renderer.render(this.scene, this.camera);
  }
}
