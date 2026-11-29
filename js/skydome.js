// Sky-dome view: the car at the centre of a compass, a see-through sky dome with today's
// sun path, the sun, its ray and the car's shadow, plus the two angles that decide the answer.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const RAD = Math.PI / 180;
const R = 8; // dome radius
// azimuth clockwise from north, elevation up from horizon. North = -Z, East = +X.
export const sky2v = (az, el, r = 1) => new THREE.Vector3(r * Math.cos(el * RAD) * Math.sin(az * RAD), r * Math.sin(el * RAD), -r * Math.cos(el * RAD) * Math.cos(az * RAD));

export function label(text, { size = 34, color = '#fff', bg = null, scale = 1 } = {}) {
  const c = document.createElement('canvas'), g = c.getContext('2d');
  const font = `700 ${size}px Manrope, system-ui, sans-serif`;
  g.font = font; const w = Math.ceil(g.measureText(text).width) + 28, h = size + 20;
  c.width = w; c.height = h; g.font = font; g.textBaseline = 'middle'; g.textAlign = 'center';
  if (bg) { g.fillStyle = bg; g.beginPath(); g.roundRect(0, 0, w, h, h / 2); g.fill(); }
  else { g.shadowColor = 'rgba(0,0,0,.65)'; g.shadowBlur = 6; }
  g.fillStyle = color; g.fillText(text, w / 2, h / 2 + 1);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sp.scale.set(w / h * 0.55 * scale, 0.55 * scale, 1); sp.renderOrder = 10;
  return sp;
}
function lineFrom(points, color, opts = {}) {
  const geo = new THREE.BufferGeometry().setFromPoints(points);
  const mat = opts.dashed ? new THREE.LineDashedMaterial({ color, dashSize: opts.dash || 0.25, gapSize: opts.gap || 0.18, transparent: true, opacity: opts.opacity ?? 1 })
    : new THREE.LineBasicMaterial({ color, transparent: true, opacity: opts.opacity ?? 1 });
  const l = new THREE.Line(geo, mat); if (opts.dashed) l.computeLineDistances(); return l;
}
function glow() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,240,190,1)'); grd.addColorStop(0.25, 'rgba(255,200,90,.7)'); grd.addColorStop(1, 'rgba(255,170,60,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class SkyDome {
  constructor(el) {
    this.el = el;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.1, 200);
    this.camera.position.set(0, 6, 11);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.08, enablePan: false, minDistance: 5, maxDistance: 26, maxPolarAngle: Math.PI * 0.49, target: new THREE.Vector3(0, 0.8, 0) });
    this.follow = true;
    this.controls.addEventListener('start', () => { this.follow = false; this.onFollowChange?.(false); });
    this.heading = 0; this.state = null;
    this._build();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(el); this.resize();
    const loop = () => { this._frame(); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }

  _build() {
    const s = this.scene;
    this.amb = new THREE.HemisphereLight(0xcfe6ff, 0x3b4a2e, 0.9); s.add(this.amb);
    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 2.2);
    this.sunLight.castShadow = true; this.sunLight.shadow.mapSize.set(1024, 1024);
    Object.assign(this.sunLight.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 40 });
    s.add(this.sunLight); s.add(this.sunLight.target);

    // ground with compass
    const ground = new THREE.Mesh(new THREE.CircleGeometry(R + 1.5, 96), new THREE.MeshStandardMaterial({ color: 0x6e8f5a, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; s.add(ground);
    this.ground = ground;
    for (let a = 0; a < 360; a += 15) {
      const long = a % 90 === 0, r1 = R - (long ? 0.7 : 0.35);
      s.add(lineFrom([sky2v(a, 0, r1).setY(0.02), sky2v(a, 0, R).setY(0.02)], 0xffffff, { opacity: long ? 0.9 : 0.5 }));
    }
    [['N', 0], ['E', 90], ['S', 180], ['W', 270]].forEach(([t, a]) => {
      const l = label(t, { size: 46, color: t === 'N' ? '#ffd7d7' : '#ffffff', scale: 1.3 }); l.position.copy(sky2v(a, 0, R + 0.9)).setY(0.4); s.add(l);
    });
    // dome: horizon + 30°/60° rings + 4 meridians
    const ring = (el, op) => { const pts = []; for (let a = 0; a <= 360; a += 4) pts.push(sky2v(a, el, R)); s.add(lineFrom(pts, 0xffffff, { opacity: op })); };
    ring(0, 0.85); ring(30, 0.22); ring(60, 0.22);
    for (const a of [0, 90, 180, 270]) { const pts = []; for (let e = 0; e <= 90; e += 3) pts.push(sky2v(a, e, R)); s.add(lineFrom(pts, 0xffffff, { opacity: 0.16 })); }
    const l30 = label('30° up', { size: 26, color: '#dfeaff' }); l30.position.copy(sky2v(200, 30, R)); s.add(l30);
    const l60 = label('60° up', { size: 26, color: '#dfeaff' }); l60.position.copy(sky2v(200, 60, R)); s.add(l60);
    const shell = new THREE.Mesh(new THREE.SphereGeometry(R, 64, 32, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.05, side: THREE.BackSide, depthWrite: false }));
    s.add(shell);

    // road + car rotate together with the heading
    this.carGroup = new THREE.Group(); s.add(this.carGroup);
    const road = new THREE.Mesh(new THREE.PlaneGeometry(2.2, (R + 1.5) * 2), new THREE.MeshStandardMaterial({ color: 0x3c4148, roughness: 0.95 }));
    road.rotation.x = -Math.PI / 2; road.position.y = 0.01; road.receiveShadow = true; this.carGroup.add(road);
    for (let z = -R; z < R; z += 1.2) { const d = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.55), new THREE.MeshBasicMaterial({ color: 0xf2f2f2 })); d.rotation.x = -Math.PI / 2; d.position.set(0, 0.02, z); this.carGroup.add(d); }
    const car = new THREE.Group(); this.carGroup.add(car);
    const mat = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.1 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.55, 3.2), mat(0xf4f6f9)); body.position.y = 0.55; car.add(body);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.5, 1.7), mat(0xe8edf3)); cabin.position.set(0, 1.07, 0.15); car.add(cabin);
    const glassMat = () => new THREE.MeshStandardMaterial({ color: 0x8fb9e6, roughness: 0.2, emissive: 0x000000 });
    this.leftGlass = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.36, 1.5), glassMat()); this.leftGlass.position.set(-0.67, 1.08, 0.15); car.add(this.leftGlass);
    this.rightGlass = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.36, 1.5), glassMat()); this.rightGlass.position.set(0.67, 1.08, 0.15); car.add(this.rightGlass);
    this.frontGlass = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.36, 0.04), glassMat()); this.frontGlass.position.set(0, 1.08, -0.71); this.frontGlass.rotation.x = -0.35; car.add(this.frontGlass);
    this.backGlass = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.34, 0.04), glassMat()); this.backGlass.position.set(0, 1.08, 1.01); this.backGlass.rotation.x = 0.35; car.add(this.backGlass);
    for (const [x, z] of [[-0.76, -1.05], [0.76, -1.05], [-0.76, 1.05], [0.76, 1.05]]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.22, 20), mat(0x1d232b)); w.rotation.z = Math.PI / 2; w.position.set(x, 0.3, z); car.add(w); }
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.1, 0.05), new THREE.MeshBasicMaterial({ color: 0xfff6c8 })); lamp.position.set(0, 0.62, -1.62); car.add(lamp);
    car.traverse(o => { if (o.isMesh) o.castShadow = true; });
    // heading arrow ahead of the car
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.8, 3), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    arrow.rotation.x = -Math.PI / 2; arrow.position.set(0, 0.05, -2.6); this.carGroup.add(arrow);
    this.leftTag = label('LEFT', { size: 30, color: '#fff', bg: 'rgba(20,30,45,.75)' }); this.leftTag.position.set(-1.75, 1.0, 2.3); this.carGroup.add(this.leftTag);
    this.rightTag = label('RIGHT', { size: 30, color: '#fff', bg: 'rgba(20,30,45,.75)' }); this.rightTag.position.set(1.75, 1.0, 2.3); this.carGroup.add(this.rightTag);

    // sun, ray, angle arcs (rebuilt on update)
    this.sun = new THREE.Group();
    this.sun.add(new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 16), new THREE.MeshBasicMaterial({ color: 0xffd25a })));
    const g = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); g.scale.setScalar(3.2); this.sun.add(g);
    s.add(this.sun);
    this.dyn = new THREE.Group(); s.add(this.dyn);
    this.arcGroup = new THREE.Group(); s.add(this.arcGroup);
  }

  resize() {
    const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h;
    this.camera.fov = w / h < 0.9 ? 60 : 48; this.camera.updateProjectionMatrix();
  }

  setFollow(on) { this.follow = on; }

  // today's sun path: [{az, el}] plus sunrise/sunset/noon labels
  setArc(points, marks) {
    for (const c of [...this.arcGroup.children]) { this.arcGroup.remove(c); c.geometry?.dispose(); c.material?.map?.dispose(); c.material?.dispose(); }
    let seg = [];
    const flush = () => { if (seg.length > 1) this.arcGroup.add(lineFrom(seg, 0xffd25a, { dashed: true, dash: 0.3, gap: 0.2, opacity: 0.95 })); seg = []; };
    for (const p of points) { if (p.el > -0.5) seg.push(sky2v(p.az, Math.max(0, p.el), R)); else flush(); }
    flush();
    for (const m of marks) { const l = label(m.text, { size: 24, color: '#fff3c4', bg: 'rgba(60,40,0,.55)' }); l.position.copy(sky2v(m.az, Math.max(0, m.el), R + 0.2)).add(new THREE.Vector3(0, 0.45, 0)); this.arcGroup.add(l); }
  }

  update(s) {
    this.state = s; this.heading = s.heading;
    this.carGroup.rotation.y = -s.heading * RAD;
    const night = s.el <= 0;
    // sky colour: night → twilight → day
    const day = new THREE.Color(0x86bdf0), dusk = new THREE.Color(0xe7925a), dark = new THREE.Color(0x0a1426);
    const bg = s.el > 8 ? day : s.el > 0 ? dusk.clone().lerp(day, s.el / 8) : s.el > -8 ? dark.clone().lerp(dusk, (s.el + 8) / 8) : dark;
    this.scene.background = bg;
    this.amb.intensity = night ? 0.35 : 0.65 + Math.min(0.4, s.el / 60);
    this.ground.material.color.set(night ? 0x34452c : 0x6e8f5a);
    const sv = sky2v(s.az, Math.max(-2, s.el), R);
    this.sun.position.copy(sv); this.sun.visible = s.el > -1;
    this.sunLight.visible = !night; this.sunLight.position.copy(sky2v(s.az, Math.max(1.5, s.el), 25));
    // window colours: the side in the sun glows warm, the other stays cool
    const warm = 0xffa33a, cool = 0x8fb9e6, set = (m, on) => { m.material.color.set(on ? warm : cool); m.material.emissive.set(on ? 0x7a3600 : 0x000000); };
    set(this.leftGlass, s.cls === 'left'); set(this.rightGlass, s.cls === 'right'); set(this.frontGlass, s.cls === 'ahead'); set(this.backGlass, s.cls === 'behind');
    this.leftTag.material.opacity = s.cls === 'left' ? 1 : 0.55; this.rightTag.material.opacity = s.cls === 'right' ? 1 : 0.55;

    for (const c of [...this.dyn.children]) { this.dyn.remove(c); c.geometry?.dispose(); c.material?.map?.dispose(); c.material?.dispose(); }
    if (night) return;
    const top = new THREE.Vector3(0, 1.1, 0);
    // sun ray into the car
    this.dyn.add(lineFrom([sv, top], 0xffd25a, { opacity: 0.9 }));
    // sun direction on the ground
    const gp = sky2v(s.az, 0, R - 0.2).setY(0.04);
    this.dyn.add(lineFrom([new THREE.Vector3(0, 0.04, 0), gp], 0xffd25a, { dashed: true, opacity: 0.9 }));
    // elevation angle: arc in the vertical plane of the sun
    const er = 3.4, ep = []; for (let e = 0; e <= s.el; e += Math.max(1, s.el / 30)) ep.push(sky2v(s.az, e, er)); ep.push(sky2v(s.az, s.el, er));
    this.dyn.add(lineFrom(ep, 0xffffff));
    const el = label(`${Math.round(s.el)}° up`, { size: 30, color: '#fff', bg: 'rgba(160,90,0,.85)' });
    el.position.copy(sky2v(s.az, s.el, er + 1.1)).add(new THREE.Vector3(0, 0.55, 0)); this.dyn.add(el);
    // turn angle on the ground: from the car's nose to the sun's direction
    const rel = s.rel, right = rel <= 180, span = right ? rel : 360 - rel, gr = 2.4, gpts = [];
    for (let k = 0; k <= 40; k++) { const a = s.heading + (right ? 1 : -1) * span * k / 40; gpts.push(sky2v(a, 0, gr).setY(0.06)); }
    this.dyn.add(lineFrom(gpts, 0xffffff));
    const word = span < 15 ? 'straight ahead' : span > 165 ? 'right behind' : `${Math.round(span)}° to the ${right ? 'right' : 'left'}`;
    const tl = label(word, { size: 28, color: '#fff', bg: 'rgba(20,30,45,.85)' });
    tl.position.copy(sky2v(s.heading + (right ? 1 : -1) * span / 2, 0, gr + 1.3)).setY(0.25); this.dyn.add(tl);
  }

  _frame() {
    if (this.el.hidden) return;
    if (this.follow) {
      const h = this.heading * RAD;
      const want = new THREE.Vector3(Math.sin(h) * -11, 6.2, Math.cos(h) * 11); // behind and above the car
      this.camera.position.lerp(want, 0.08);
      this.controls.target.set(0, 0.8, 0);
      this.camera.lookAt(this.controls.target);
    } else this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  northUp() { this.follow = false; this.camera.position.set(0, 17, 6); this.controls.target.set(0, 0, 0); this.controls.update(); }
}
