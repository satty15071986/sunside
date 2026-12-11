// Horizon view: you stand in the middle of your horizon (green disc). Above it is the sky you can see;
// below it, drawn see-through, is the Earth under your feet. Picked objects sit in their real directions,
// and the focused one shows its whole daily circle, so you can see where it dips under the ground and why.
// Frame as in the Sky view: x = East, y = Up, z = South.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { label, hor2v } from './astrosky.js';

const R = 10, RAD = Math.PI / 180;
const line = (pts, color, opacity = 1, dashed, order = 5) => {
  const m = dashed ? new THREE.LineDashedMaterial({ color, transparent: true, opacity, dashSize: 0.3, gapSize: 0.25, depthTest: false })
    : new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: false });
  const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), m); if (dashed) l.computeLineDistances(); l.renderOrder = order; return l;
};
function dotTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.35, 'rgba(255,255,255,.9)'); grd.addColorStop(0.6, 'rgba(255,255,255,.25)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
}
const dispose = o => o.traverse(x => { x.geometry?.dispose(); if (x.material) { x.material.map?.dispose(); x.material.dispose(); } });

export class HorizonView {
  constructor(el) {
    this.el = el; this.tex = dotTex();
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    el.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(0x040810);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 500);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.08, enablePan: true, screenSpacePanning: true, minDistance: 8, maxDistance: 60 });
    this._build(); this.resize(); this.aim(200);
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(el);
    const loop = () => { if (!this.el.hidden) { if (!Number.isFinite(this.camera.position.x + this.camera.position.y + this.camera.position.z + this.controls.target.x + this.controls.target.y + this.controls.target.z)) this.aim(this.lastAz ?? 200); this.controls.update(); this.renderer.render(this.scene, this.camera); } this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }

  _build() {
    const s = this.scene;
    // sky dome (what you can see) and the Earth under your feet (what blocks the view)
    const sky = new THREE.Mesh(new THREE.SphereGeometry(R, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x2a5aa8, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false }));
    s.add(sky); this.skyMesh = sky;
    const under = new THREE.Mesh(new THREE.SphereGeometry(R, 48, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x5a3c1e, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }));
    s.add(under);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(R, 72), new THREE.MeshBasicMaterial({ color: 0x2f7a45, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false }));
    disc.rotation.x = -Math.PI / 2; s.add(disc);
    const ring = []; for (let a = 0; a <= 360; a += 3) ring.push(hor2v(a, 0, R)); s.add(line(ring, 0x9df0b4, 0.9));
    for (const a of [30, 60]) { const p = []; for (let z = 0; z <= 360; z += 4) p.push(hor2v(z, a, R)); s.add(line(p, 0xffffff, 0.12, true, 1)); }
    for (const [t, az] of [['N', 0], ['E', 90], ['S', 180], ['W', 270]]) {
      s.add(line([new THREE.Vector3(), hor2v(az, 0, R)], t === 'N' ? 0xff8a8a : 0xffffff, 0.25, false, 1));
      const l = label(t, { size: 30, color: t === 'N' ? '#ff9b9b' : '#fff', bg: 'rgba(0,0,0,.55)', below: false }); l.position.copy(hor2v(az, 0, R * 1.09)); s.add(l);
    }
    const skyL = label('Sky you can see', { size: 20, color: '#9fc0ff' }); skyL.position.set(0, R * 1.08, 0); skyL.center.set(0.5, 0); s.add(skyL);
    const gL = label('Under the ground: Earth blocks these', { size: 18, color: '#e0c39a', bg: 'rgba(40,24,8,.7)', below: false }); s.add(gL); this.groundL = gL; // placed at the side of the bowl in aim()
    // you: a small figure in the middle
    const you = new THREE.Group(); s.add(you);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 0.9, 12), new THREE.MeshBasicMaterial({ color: 0xd9ffe4 })); body.position.y = 0.45; you.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), new THREE.MeshBasicMaterial({ color: 0xd9ffe4 })); head.position.y = 1.05; you.add(head);
    const youL = label('You', { size: 22, color: '#d9ffe4', bg: 'rgba(10,50,25,.8)', below: false }); youL.position.set(0, 1.5, 0); youL.center.set(0.5, 0); s.add(youL);
    this.axis = new THREE.Group(); s.add(this.axis);   // Earth's axis, through you, pointing at the North Star
    this.objs = new THREE.Group(); s.add(this.objs);   // picked objects
    this.path = new THREE.Group(); s.add(this.path);   // focused object's daily circle
  }

  setPlace(lat) {
    if (this.lat === lat) return; this.lat = lat;
    for (const c of [...this.axis.children]) { this.axis.remove(c); dispose(c); }
    // Every star's daily circle is centred on this line, which is why the North Star barely moves.
    const up = hor2v(lat >= 0 ? 0 : 180, Math.abs(lat), R * 1.25);
    this.axis.add(line([up.clone().negate(), up], 0xffd77a, 0.5, true, 2));
    const l = label(lat >= 0 ? "Earth's axis → North Star" : "Earth's axis → south pole of the sky", { size: 18, color: '#ffe2a0', bg: 'rgba(40,28,0,.7)', below: false });
    l.position.copy(up); l.center.set(0.5, 0); this.axis.add(l);
  }

  // items: [{ id, name, color, az, alt, mag, stars?: [{az, alt}], lines?: [[i, j]], focus }]
  update(items) {
    for (const c of [...this.objs.children]) { this.objs.remove(c); dispose(c); }
    for (const it of items) {
      const up = it.alt > 0, col = new THREE.Color(it.color), p = hor2v(it.az, it.alt, R);
      // line of sight: solid if you can look straight at it, dashed if the ground is in the way
      this.objs.add(line([new THREE.Vector3(0, 1.05, 0), p], col, up ? (it.focus ? 0.95 : 0.6) : 0.4, !up, 3));
      const pts = it.stars ? it.stars.map(s => hor2v(s.az, s.alt, R)) : [p];
      pts.forEach((v, i) => {
        const d = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, color: col, transparent: true, depthTest: false, sizeAttenuation: false, opacity: up ? 1 : 0.6 }));
        d.scale.setScalar(it.stars ? Math.max(0.012, 0.026 - (it.stars[i].mag ?? 2) * 0.004) : it.id === 'b:Sun' ? 0.07 : it.id === 'b:Moon' ? 0.055 : 0.032);
        d.position.copy(v); d.renderOrder = 6; this.objs.add(d);
      });
      if (it.lines) this.objs.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(it.lines.flatMap(([a, b]) => [pts[a], pts[b]])), Object.assign(new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: up ? 0.7 : 0.4, depthTest: false }), {})));
      const l = label(it.focus && !up ? `${it.name} (below)` : it.name, { size: it.focus ? 24 : 19, color: up ? it.color : '#b9c3d3', bg: it.focus ? 'rgba(5,12,24,.85)' : 'rgba(5,12,24,.55)' });
      l.position.copy(p); l.center.set(0.5, up ? -0.35 : 1.35); this.objs.add(l);
    }
  }

  // The focused object's daily circle: bright where it is above your horizon, dashed where it is under the ground.
  setPath(path, color, rs) {
    for (const c of [...this.path.children]) { this.path.remove(c); dispose(c); }
    if (!path) return;
    const col = new THREE.Color(color);
    let run = [], runUp = null;
    const flush = () => { if (run.length > 1) this.path.add(line(run, col, runUp ? 0.9 : 0.4, !runUp, 2)); };
    for (const q of path) {
      const v = hor2v(q.az, q.alt, R), u = q.alt > 0;
      if (runUp !== null && u !== runUp) { const last = run[run.length - 1]; flush(); run = [last]; }
      run.push(v); runUp = u;
    }
    flush();
    for (const [key, word] of [['riseAz', 'rises'], ['setAz', 'sets']]) {
      if (rs?.[key] == null) continue;
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, color: word === 'rises' ? 0x7dff9e : 0xff9e7d, depthTest: false, sizeAttenuation: false }));
      m.scale.setScalar(0.03); m.position.copy(hor2v(rs[key], 0, R)); m.renderOrder = 7; this.path.add(m);
      const l = label(word, { size: 18, color: word === 'rises' ? '#9dffb4' : '#ffc0a8', bg: 'rgba(5,12,24,.75)', below: false });
      l.position.copy(m.position); l.center.set(0.5, 1.3); this.path.add(l);
    }
  }

  // Look across the horizon towards a direction (camera stands on the opposite side, a little above the ground).
  aim(az) {
    if (!Number.isFinite(az)) az = this.lastAz ?? 200; this.lastAz = az; // never aim at an invalid direction
    const back = hor2v(az + 180, 9, R * (this.camera.aspect < 1 ? 3.2 : 2.7));
    this.camera.position.copy(back); this.controls.target.set(0, this.camera.aspect < 1 ? 1.2 : -0.6, 0); // portrait: scene sits lower, clear of the note at the top
    this.groundL.position.copy(hor2v(az + 90, -50, R * 1.02)); this.camera.lookAt(this.controls.target);
  }
  // Compass direction (degrees from North) the camera is looking towards, so the Space view can match it.
  heading() {
    const f = this.controls.target.clone().sub(this.camera.position);
    if (!(Math.hypot(f.x, f.z) >= 1e-6)) return null;
    return (Math.atan2(f.x, -f.z) / RAD + 360) % 360; // frame: x = East, z = South
  }
  resize() {
    const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.fov = w / h < 1 ? 68 : 50; this.camera.updateProjectionMatrix();
  }
}
