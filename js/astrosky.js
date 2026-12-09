// Sky view: you stand at the centre and look around a planetarium dome.
// Three.js frame: x = East, y = Up, z = South (so North is -z), the same as a phone's compass frame.
import * as THREE from 'three';
import { raDecToHor, eclToRaDec, moonHidden } from './astro-core.js';

const RAD = Math.PI / 180, R = 100;
export const hor2v = (az, alt, r = R) => new THREE.Vector3(r * Math.cos(alt * RAD) * Math.sin(az * RAD), r * Math.sin(alt * RAD), -r * Math.cos(alt * RAD) * Math.cos(az * RAD));
const v2hor = v => { const n = v.clone().normalize(); return { az: (Math.atan2(n.x, -n.z) / RAD + 360) % 360, alt: Math.asin(n.y) / RAD }; };

export function label(text, { size = 30, color = '#fff', bg = null, below = true } = {}) {
  const c = document.createElement('canvas'), g = c.getContext('2d');
  const font = `700 ${size}px Manrope, system-ui, sans-serif`;
  g.font = font; const w = Math.ceil(g.measureText(text).width) + 24, h = size + 16;
  c.width = w; c.height = h; g.font = font; g.textBaseline = 'middle'; g.textAlign = 'center';
  if (bg) { g.fillStyle = bg; g.beginPath(); g.roundRect(0, 0, w, h, h / 2); g.fill(); }
  else { g.shadowColor = 'rgba(0,0,0,.9)'; g.shadowBlur = 6; }
  g.fillStyle = color; g.fillText(text, w / 2, h / 2 + 1);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false }));
  const k = 0.05; sp.scale.set(w / h * k, k, 1); sp.renderOrder = 20;
  if (below) sp.center.set(0.5, 1.45);
  sp.userData.base = k * w / h;
  return sp;
}
function dotTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.25, 'rgba(255,255,255,.9)'); grd.addColorStop(0.5, 'rgba(255,255,255,.25)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); return t;
}
function ringTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  g.strokeStyle = 'rgba(255,215,120,.95)'; g.lineWidth = 6; g.beginPath(); g.arc(64, 64, 52, 0, 7); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// B–V colour index -> rough star colour
function bvColor(bv) {
  const t = Math.max(-0.4, Math.min(2, bv));
  const r = t < 0.4 ? 0.62 + t * 0.6 : 1, gr = t < 0 ? 0.75 + t * 0.3 : t < 1.2 ? 0.95 - (t - 0) * 0.18 : 0.72 - (t - 1.2) * 0.2;
  const b = t < 0 ? 1 : t < 0.6 ? 1 - t * 0.35 : Math.max(0.35, 0.79 - (t - 0.6) * 0.5);
  return new THREE.Color(r, gr, b);
}

export class SkyView {
  constructor(el) {
    this.el = el; this.az = 180; this.alt = 30; this.fov = 75; this.lim = 2.8; this.showLines = true; this.compass = false;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    el.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(this.fov, 1, 0.1, 2000); this.camera.rotation.order = 'YXZ';
    this._build(); this._input(); this.resize();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(el);
    const loop = () => { this._frame(); this.raf = requestAnimationFrame(loop); }; this.raf = requestAnimationFrame(loop);
  }

  _build() {
    const s = this.scene;
    // sky colour depends on how far the Sun is below the horizon
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { sunDir: { value: new THREE.Vector3(0, -1, 0) }, sunAlt: { value: -30 } },
      vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
      fragmentShader: `uniform vec3 sunDir; uniform float sunAlt; varying vec3 vD;
        void main(){
          float h = clamp(vD.y, 0.0, 1.0);
          float day = smoothstep(-6.0, 6.0, sunAlt);
          float dusk = smoothstep(-18.0, -4.0, sunAlt) * (1.0 - smoothstep(2.0, 12.0, sunAlt));
          vec3 night = mix(vec3(0.018,0.032,0.07), vec3(0.004,0.008,0.022), pow(h,0.5));
          vec3 duskC = mix(vec3(0.10,0.16,0.32), vec3(0.03,0.06,0.16), pow(h,0.6));
          vec3 dayC = mix(vec3(0.60,0.76,0.93), vec3(0.17,0.42,0.80), pow(h,0.6));
          vec3 c = mix(mix(night, duskC, dusk), dayC, day);
          float toward = max(dot(normalize(vD), normalize(vec3(sunDir.x, 0.0, sunDir.z))), 0.0);
          c += vec3(1.0,0.45,0.15) * dusk * pow(toward, 6.0) * exp(-h*6.0) * 0.8;
          c += vec3(1.0,0.95,0.8) * day * pow(max(dot(normalize(vD), sunDir),0.0), 40.0) * 0.5;
          gl_FragColor = vec4(c,1.0);
          #include <colorspace_fragment>
        }`,
    });
    s.add(new THREE.Mesh(new THREE.SphereGeometry(800, 48, 32), this.skyMat));

    // stars: positions are filled in update()
    this.starGeo = new THREE.BufferGeometry();
    this.starMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { lim: { value: 3 }, px: { value: 1 }, map: { value: dotTex() } },
      vertexShader: `attribute float mag; attribute vec3 col; uniform float lim; uniform float px; varying vec3 vC; varying float vA;
        void main(){ vC = col; float d = lim - mag; vA = clamp(d*0.9 + 0.25, 0.0, 1.0);
          gl_PointSize = px * clamp(2.2 + (2.4 - mag) * 1.25, 2.0, 11.0) * (d > -0.2 ? 1.0 : 0.0);
          gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
      fragmentShader: `uniform sampler2D map; varying vec3 vC; varying float vA; void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vC, t.a*vA); }`,
    });
    this.starPts = new THREE.Points(this.starGeo, this.starMat); this.starPts.frustumCulled = false; s.add(this.starPts);
    this.lineGeo = new THREE.BufferGeometry();
    this.lineMat = new THREE.LineBasicMaterial({ color: 0x7fa6e0, transparent: true, opacity: 0.38, depthWrite: false });
    this.lines = new THREE.LineSegments(this.lineGeo, this.lineMat); this.lines.frustumCulled = false; s.add(this.lines);
    this.eclGeo = new THREE.BufferGeometry();
    this.ecl = new THREE.Line(this.eclGeo, new THREE.LineDashedMaterial({ color: 0xffc46b, dashSize: 1.6, gapSize: 1.4, transparent: true, opacity: 0.45 })); this.ecl.frustumCulled = false; s.add(this.ecl);
    this.eclLabel = label('path of the Sun, Moon & planets', { size: 22, color: '#ffd89b' }); s.add(this.eclLabel);
    this.labels = new THREE.Group(); s.add(this.labels); this.conLabels = new THREE.Group(); s.add(this.conLabels);

    // ground hides (dims) whatever is below the horizon
    const ground = new THREE.Mesh(new THREE.SphereGeometry(300, 64, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x0e1710, transparent: true, opacity: 0.9, side: THREE.BackSide, depthTest: false, depthWrite: false }));
    ground.renderOrder = 10; s.add(ground); this.ground = ground;
    const hz = []; for (let a = 0; a <= 360; a += 2) hz.push(hor2v(a, 0, 299));
    const hl = new THREE.Line(new THREE.BufferGeometry().setFromPoints(hz), new THREE.LineBasicMaterial({ color: 0x9fb89c, transparent: true, opacity: 0.6, depthTest: false })); hl.renderOrder = 11; s.add(hl);
    ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].forEach((t, i) => {
      const big = t.length === 1;
      const l = label(big ? { N: 'N  North', E: 'E  East', S: 'S  South', W: 'W  West' }[t] : t, { size: big ? 34 : 24, color: t === 'N' ? '#ffb4b4' : '#e9f1df', below: false });
      l.position.copy(hor2v(i * 45, -2.5, 290)); s.add(l);
    });
    for (const a of [30, 60]) {
      const pts = []; for (let z = 0; z <= 360; z += 3) pts.push(hor2v(z, a, 295));
      const g = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 2, gapSize: 4, transparent: true, opacity: 0.12 }));
      g.computeLineDistances(); s.add(g);
    }

    // Sun, Moon and planets
    const moonR = R * Math.tan(1.25 * RAD); // drawn 2.5° across (the real Moon is 0.5°)
    // the Moon's surface looks evenly bright right up to the shadow line (not like a matte ball), so light it that way
    this.moonMat = new THREE.ShaderMaterial({
      uniforms: { sunDir: { value: new THREE.Vector3(1, 0, 0) } },
      vertexShader: `varying vec3 vN; void main(){ vN = normalize(mat3(modelMatrix)*normal); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
      fragmentShader: `uniform vec3 sunDir; varying vec3 vN; void main(){ float d = dot(normalize(vN), sunDir);
        float lit = smoothstep(-0.03, 0.05, d); vec3 c = mix(vec3(0.07,0.075,0.09), vec3(0.93,0.91,0.85)*(0.9+0.1*d), lit);
        gl_FragColor = vec4(c,1.0);
        #include <colorspace_fragment>
      }`,
    });
    this.moon = new THREE.Mesh(new THREE.SphereGeometry(moonR, 48, 32), this.moonMat);
    s.add(this.moon);
    // New Moon: a faint outline instead of a black ball (nothing of it can really be seen then)
    this.moonGhost = new THREE.Mesh(new THREE.RingGeometry(moonR * 0.9, moonR, 48), new THREE.MeshBasicMaterial({ color: 0x5d6d8c, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
    this.moonGhost.visible = false; s.add(this.moonGhost);
    this.sunSp = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTex(), color: 0xffe9a0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.sunSp.scale.setScalar(R * Math.tan(4 * RAD)); s.add(this.sunSp);
    this.sunDisc = new THREE.Mesh(new THREE.CircleGeometry(moonR, 40), new THREE.MeshBasicMaterial({ color: 0xfff2c0 })); s.add(this.sunDisc);
    this.planets = {};
    this.dotMap = dotTex();
    this.ring = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTex(), depthTest: false, transparent: true, sizeAttenuation: false })); this.ring.scale.setScalar(0.06); this.ring.renderOrder = 12; s.add(this.ring);
  }

  setData(sky) {
    this.data = sky;
    const n = sky.stars.length;
    this.starPos = new Float32Array(n * 3);
    const mag = new Float32Array(n), col = new Float32Array(n * 3);
    sky.stars.forEach((st, i) => { mag[i] = st[2]; const c = bvColor(st[3]); col.set([c.r, c.g, c.b], i * 3); });
    this.starGeo.setAttribute('position', new THREE.BufferAttribute(this.starPos, 3));
    this.starGeo.setAttribute('mag', new THREE.BufferAttribute(mag, 1));
    this.starGeo.setAttribute('col', new THREE.BufferAttribute(col, 3));
    let segs = 0; for (const l of sky.lines) segs += l.length - 1;
    this.linePos = new Float32Array(segs * 6);
    this.lineGeo.setAttribute('position', new THREE.BufferAttribute(this.linePos, 3));
    this.eclPts = []; for (let l = 0; l <= 360; l += 3) this.eclPts.push(eclToRaDec(l, 0));
    this.eclPos = new Float32Array(this.eclPts.length * 3); this.eclGeo.setAttribute('position', new THREE.BufferAttribute(this.eclPos, 3));
    this.starLabels = sky.names.map(([i, name]) => { const l = label(name, { size: 24, color: '#dbe6ff' }); l.userData.i = i; this.labels.add(l); return l; });
    this.cLabels = sky.cons.map(([ra, dec, name]) => { const l = label(name.toUpperCase(), { size: 20, color: '#88a6d6', below: false }); l.userData.rd = [ra, dec]; this.conLabels.add(l); return l; });
    for (const k of ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn']) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dotMap, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false }));
      this.scene.add(sp); const lb = label(k, { size: 28, color: '#ffe6a8' }); this.scene.add(lb);
      this.planets[k] = { sp, lb };
    }
    this.moonLb = label('Moon (drawn 5× bigger)', { size: 26, color: '#fff' }); this.scene.add(this.moonLb);
    this.moonLb.center.set(0.5, 2.6);
    this.moonNewLb = label('New Moon — not visible (too close to the Sun)', { size: 24, color: '#e6ecff', bg: 'rgba(10,16,32,.6)' }); this.scene.add(this.moonNewLb);
    this.moonNewLb.center.set(0.5, 2.6); this.moonNewLb.visible = false;
    this.sunLb = label('Sun', { size: 30, color: '#fff3c4' }); this.sunLb.center.set(0.5, 2.4); this.scene.add(this.sunLb);
    this.polLb = label('North Star (Polaris)', { size: 28, color: '#ffd77a', bg: 'rgba(40,28,0,.65)' }); this.polLb.center.set(0.5, 1.9); this.scene.add(this.polLb);
  }

  setLimit(lim) { this.lim = lim; this._applyLimit(); }
  setLines(on) { this.showLines = on; this.lines.visible = this.conLabels.visible = this.ecl.visible = this.eclLabel.visible = on; }

  // effective faintest magnitude your eye can see given the sky brightness
  _eyeLimit() {
    const sa = this.sunAlt ?? -30;
    const twilight = sa > 0 ? -5 : sa > -6 ? -1.5 + (-sa / 6) * 2 : sa > -12 ? 0.5 + ((-sa - 6) / 6) * 2.5 : sa > -18 ? 3 + ((-sa - 12) / 6) * 3 : 6.5;
    return this.lim >= 9 ? 6.5 : Math.min(this.lim, twilight);
  }
  _applyLimit() { this.eye = this._eyeLimit(); this.starMat.uniforms.lim.value = this.eye; }

  update(ms, lat, lon, bodies, rot) {
    if (!this.data) return;
    this.bodies = bodies; this.rot = rot;
    const sun = bodies.find(b => b.key === 'Sun'); this.sunAlt = sun.alt; this._applyLimit();
    const sd = hor2v(sun.az, sun.alt, 1);
    this.skyMat.uniforms.sunDir.value.copy(sd); this.skyMat.uniforms.sunAlt.value = sun.alt;
    this.starsHor = [];
    this.data.stars.forEach((st, i) => { const h = raDecToHor(rot, st[0], st[1]); this.starsHor.push(h); const v = hor2v(h.az, h.alt); this.starPos.set([v.x, v.y, v.z], i * 3); });
    this.starGeo.attributes.position.needsUpdate = true;
    let k = 0;
    for (const l of this.data.lines) for (let j = 0; j < l.length - 1; j++) {
      const a = raDecToHor(rot, l[j][0], l[j][1]), b = raDecToHor(rot, l[j + 1][0], l[j + 1][1]);
      const va = hor2v(a.az, a.alt, 99), vb = hor2v(b.az, b.alt, 99); this.linePos.set([va.x, va.y, va.z, vb.x, vb.y, vb.z], k); k += 6;
    }
    this.lineGeo.attributes.position.needsUpdate = true;
    let best = null;
    this.eclPts.forEach((p, i) => { const h = raDecToHor(rot, p.ra, p.dec); const v = hor2v(h.az, h.alt, 98); this.eclPos.set([v.x, v.y, v.z], i * 3); if (h.alt > 15 && (!best || Math.abs(h.alt - 35) < Math.abs(best.alt - 35))) best = h; });
    this.eclGeo.attributes.position.needsUpdate = true; this.ecl.computeLineDistances();
    this.eclLabel.visible = this.showLines && !!best; if (best) this.eclLabel.position.copy(hor2v(best.az, best.alt, 98));
    for (const l of this.starLabels) { const h = this.starsHor[l.userData.i]; l.position.copy(hor2v(h.az, h.alt)); l.userData.mag = this.data.stars[l.userData.i][2]; }
    for (const l of this.cLabels) { const h = raDecToHor(rot, ...l.userData.rd); l.position.copy(hor2v(h.az, h.alt, 97)); }
    const pi = this.data.names.find(n => n[1] === 'Polaris')[0], ph = this.starsHor[pi];
    this.ring.position.copy(hor2v(ph.az, ph.alt)); this.polLb.position.copy(this.ring.position);

    // Sun, Moon, planets
    this.sunSp.position.copy(sd.clone().multiplyScalar(R)); this.sunDisc.position.copy(this.sunSp.position); this.sunDisc.lookAt(0, 0, 0);
    this.sunLb.position.copy(this.sunSp.position);
    this.moonMat.uniforms.sunDir.value.copy(sd);
    this.lineMat.opacity = 0.14 + 0.26 * (1 - Math.min(1, Math.max(0, (sun.alt + 6) / 8)));
    const m = bodies.find(b => b.key === 'Moon'); this.moon.position.copy(hor2v(m.az, m.alt)); this.moonLb.position.copy(this.moon.position);
    this.moonIsNew = moonHidden(m, sun);
    this.moon.visible = this.moonLb.visible = !this.moonIsNew;
    this.moonGhost.visible = this.moonNewLb.visible = this.moonIsNew;
    this.moonGhost.position.copy(this.moon.position); this.moonGhost.lookAt(0, 0, 0); this.moonNewLb.position.copy(this.moon.position);
    for (const b of bodies) {
      const p = this.planets[b.key]; if (!p) continue;
      p.sp.position.copy(hor2v(b.az, b.alt)); p.lb.position.copy(p.sp.position);
      p.sp.material.color.set(b.color); p.mag = b.mag;
      p.sp.scale.setScalar(0.012 + Math.max(0, (1.5 - b.mag)) * 0.0045);
    }
  }

  // ---------- looking around ----------
  lookAt(az, alt) {
    if (this.compass) return;
    let d = ((az - this.az + 540) % 360) - 180;
    this.anim = { az0: this.az, alt0: this.alt, daz: d, dalt: Math.max(-5, Math.min(85, alt)) - this.alt, t: 0 };
  }
  zoom(f) { this.fov = Math.max(15, Math.min(110, this.fov * f)); this.resize(); }
  _input() {
    const c = this.renderer.domElement, pts = new Map(); let pinch = 0, moved = 0;
    c.addEventListener('pointerdown', e => { c.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = 0; this.anim = null; });
    c.addEventListener('pointermove', e => {
      const p = pts.get(e.pointerId); if (!p) return;
      if (pts.size === 2) {
        const [a, b] = [...pts.values()]; const d0 = Math.hypot(a.x - b.x, a.y - b.y);
        p.x = e.clientX; p.y = e.clientY; const [a2, b2] = [...pts.values()]; const d1 = Math.hypot(a2.x - b2.x, a2.y - b2.y);
        if (d0 > 0) this.zoom(d0 / d1); moved += 10; return;
      }
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
      if (this.compass) return;
      const k = this.fov / (c.clientHeight || 1);
      this.az = (this.az - dx * k + 360) % 360; this.alt = Math.max(-10, Math.min(90, this.alt + dy * k));
    });
    const up = e => {
      if (pts.has(e.pointerId) && pts.size === 1 && moved < 8) this._tap(e);
      pts.delete(e.pointerId);
    };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', e => pts.delete(e.pointerId));
    c.addEventListener('wheel', e => { e.preventDefault(); this.zoom(e.deltaY > 0 ? 1.1 : 0.9); }, { passive: false });
    void pinch;
  }
  _tap(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, this.camera);
    const h = v2hor(ray.ray.direction);
    const sep = (a, b) => Math.acos(Math.min(1, Math.sin(a.alt * RAD) * Math.sin(b.alt * RAD) + Math.cos(a.alt * RAD) * Math.cos(b.alt * RAD) * Math.cos((a.az - b.az) * RAD))) / RAD;
    const lim = Math.max(2.5, this.fov * 0.045);
    let hit = null;
    for (const b of this.bodies || []) { const d = sep(h, b) - (b.key === 'Moon' || b.key === 'Sun' ? 1.5 : 0); if (d < lim && (!hit || d < hit.d)) hit = { d, body: b }; }
    if (!hit) (this.starsHor || []).forEach((sh, i) => {
      const mag = this.data.stars[i][2]; if (mag > this.eye + 0.2) return;
      const d = sep(h, sh) - Math.max(0, 2 - mag) * 0.4; if (d < lim && (!hit || d < hit.d)) hit = { d, star: i, hor: sh };
    });
    this.onPick?.(hit, h);
  }
  setCompass(on) { this.compass = on; }
  setOrientationQuat(q) { this.qTarget = q; }

  resize() {
    const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h;
    // keep the same horizontal field on narrow phones
    this.camera.fov = w / h < 1 ? Math.min(120, 2 * Math.atan(Math.tan(this.fov * RAD / 2) / (w / h) * 0.75) / RAD) : this.fov;
    this.camera.updateProjectionMatrix();
    this.starMat.uniforms.px.value = this.renderer.getPixelRatio() * Math.min(1.6, Math.max(0.8, 70 / this.fov));
  }
  view() { const d = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion); return v2hor(d); }

  _frame() {
    if (this.el.hidden) return;
    if (this.anim) {
      const a = this.anim; a.t = Math.min(1, a.t + 0.05); const e = 1 - (1 - a.t) ** 3;
      this.az = (a.az0 + a.daz * e + 360) % 360; this.alt = a.alt0 + a.dalt * e; if (a.t >= 1) this.anim = null;
    }
    if (this.compass && this.qTarget) this.camera.quaternion.slerp(this.qTarget, 0.25);
    else { this.camera.rotation.set(this.alt * RAD, -this.az * RAD, 0); }
    // fade labels for things you cannot see
    const eye = this.eye ?? 3;
    for (const l of this.starLabels || []) l.visible = l.userData.mag <= Math.min(eye, 1.6) || (l.userData.mag <= eye && this.fov < 50);
    for (const p of Object.values(this.planets)) { const vis = p.mag <= eye + 0.5; p.sp.visible = vis; p.lb.visible = vis; }
    this.conLabels.visible = this.showLines && this.fov < 95;
    this.renderer.render(this.scene, this.camera);
  }
}
