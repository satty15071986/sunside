// 3D globe: day/night lighting from the real sun, atmosphere, glowing markers,
// coloured route, drag-to-spin with idle auto-rotate, click-to-focus, smooth camera moves.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

const RAD = Math.PI / 180;
export function ll2v(lat, lon, r = 1) {
  const p = lat * RAD, l = lon * RAD;
  return new THREE.Vector3(r * Math.cos(p) * Math.cos(l), r * Math.sin(p), -r * Math.cos(p) * Math.sin(l));
}

function glowTexture(inner, outer) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, inner); grd.addColorStop(0.18, inner); grd.addColorStop(0.35, outer); grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const canvasCache = {};
export async function landTexture(maxSize) {
  if (!canvasCache[maxSize]) canvasCache[maxSize] = drawLand(maxSize);
  const t = new THREE.CanvasTexture(await canvasCache[maxSize]);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
async function drawLand(maxSize) {
  const topo = await (await fetch('data/countries-50m.json')).json();
  const W = maxSize, H = maxSize / 2;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const sea = g.createLinearGradient(0, 0, 0, H);
  sea.addColorStop(0, '#0d2f52'); sea.addColorStop(0.5, '#124a7a'); sea.addColorStop(1, '#0d2f52');
  g.fillStyle = sea; g.fillRect(0, 0, W, H);
  const proj = d3.geoEquirectangular().scale(W / (2 * Math.PI)).translate([W / 2, H / 2]).precision(0.1);
  const path = d3.geoPath(proj, g);
  const land = topojson.merge(topo, topo.objects.countries.geometries);
  g.beginPath(); path(land); g.fillStyle = '#5f8a5a'; g.fill();
  g.beginPath(); path(land); g.lineWidth = W / 5000; g.strokeStyle = 'rgba(214,234,200,.8)'; g.stroke();
  const borders = topojson.mesh(topo, topo.objects.countries, (a, b) => a !== b);
  g.beginPath(); path(borders); g.lineWidth = W / 4096; g.strokeStyle = 'rgba(240,248,230,.55)'; g.stroke();
  // faint lat/lon grid
  g.strokeStyle = 'rgba(255,255,255,.06)'; g.lineWidth = 1;
  for (let lon = -180; lon <= 180; lon += 15) { const x = (lon + 180) / 360 * W; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  for (let lat = -75; lat <= 75; lat += 15) { const y = (90 - lat) / 180 * H; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  return c;
}

export class Globe {
  constructor(el, { onPick } = {}) {
    this.el = el; this.onPick = onPick;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    el.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.001, 100);
    this.camera.position.copy(ll2v(18, 82, 3.4));
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.07, enablePan: false, minDistance: 1.03, maxDistance: 6, rotateSpeed: 0.5, zoomSpeed: 0.8, autoRotate: true, autoRotateSpeed: 0.6 });
    this.idleSpin = true;
    this.controls.addEventListener('start', () => { this.controls.autoRotate = false; clearTimeout(this._resume); this.tween = null; });
    this.controls.addEventListener('end', () => { clearTimeout(this._resume); if (this.idleSpin) this._resume = setTimeout(() => { this.controls.autoRotate = true; }, 4000); });
    this.sunDir = new THREE.Vector3(1, 0, 0);
    this.markers = [];
    this._build();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(el);
    this.resize();
    this.renderer.domElement.addEventListener('pointerdown', e => { this._down = [e.clientX, e.clientY]; });
    this.renderer.domElement.addEventListener('pointerup', e => this._click(e));
    const loop = t => { this._frame(t); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }

  async _build() {
    const s = this.scene;
    s.add(new THREE.AmbientLight(0xffffff, 0.4));
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: null }, sunDir: { value: this.sunDir }, ready: { value: 0 } },
      vertexShader: `varying vec2 vUv; varying vec3 vN; void main(){ vUv=uv; vN=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
      fragmentShader: `uniform sampler2D map; uniform vec3 sunDir; uniform float ready; varying vec2 vUv; varying vec3 vN;
        void main(){
          vec3 base = mix(vec3(0.07,0.2,0.33), texture2D(map,vUv).rgb, ready);
          float d = dot(normalize(vN), normalize(sunDir));
          float day = smoothstep(-0.10, 0.14, d);
          vec3 dayC = base * (0.62 + 0.55*max(d,0.0));
          vec3 nightC = base * 0.16 + vec3(0.0,0.012,0.04);
          vec3 c = mix(nightC, dayC, day);
          c += vec3(1.0,0.45,0.15) * 0.16 * (1.0 - abs(day*2.0-1.0));
          gl_FragColor = vec4(c,1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.earthMat = mat;
    this.earth = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 96), mat);
    s.add(this.earth);
    // atmosphere rim
    const atm = new THREE.Mesh(new THREE.SphereGeometry(1.08, 96, 64), new THREE.ShaderMaterial({
      side: THREE.BackSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
      vertexShader: `varying vec3 vN; void main(){ vN=normalize(normalMatrix*normal); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
      fragmentShader: `varying vec3 vN; void main(){ float i = pow(0.68 - dot(vN, vec3(0,0,1.0)), 3.0); gl_FragColor = vec4(0.35,0.65,1.0,1.0) * i * 1.6; }`,
    }));
    s.add(atm);
    // stars
    const n = 1800, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const v = new THREE.Vector3().randomDirection().multiplyScalar(30 + Math.random() * 20); pos.set([v.x, v.y, v.z], i * 3); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    s.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xbfd4ff, size: 0.08, sizeAttenuation: true, transparent: true, opacity: 0.75 })));
    // the sun itself, far out along the sun direction
    this.sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('rgba(255,250,220,1)', 'rgba(255,190,80,.35)'), blending: THREE.AdditiveBlending, depthWrite: false }));
    this.sunSprite.scale.setScalar(4); s.add(this.sunSprite);
    this.routeGroup = new THREE.Group(); s.add(this.routeGroup);
    const size = Math.min(this.renderer.capabilities.maxTextureSize, 8192, matchMedia('(max-width: 700px)').matches ? 4096 : 8192);
    try { mat.uniforms.map.value = await landTexture(size); mat.uniforms.ready.value = 1; } catch (e) { console.warn('land texture', e); }
  }

  resize() {
    const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    if (this.lineMat) this.lineMat.resolution.set(w, h);
  }

  setSun(lat, lon) {
    this.sunDir.copy(ll2v(lat, lon));
    if (this.sunSprite) this.sunSprite.position.copy(this.sunDir).multiplyScalar(14);
  }

  marker(lat, lon, color, kind) {
    const grp = new THREE.Group();
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('rgba(255,255,255,1)', color), blending: THREE.AdditiveBlending, depthTest: true, depthWrite: false, transparent: true }));
    grp.add(sp);
    grp.position.copy(ll2v(lat, lon, 1.002));
    grp.userData = { kind, lat, lon, sp, phase: Math.random() * 6 };
    sp.userData = grp.userData;
    this.routeGroup.add(grp); this.markers.push(grp);
    return grp;
  }

  clearRoute() {
    for (const c of [...this.routeGroup.children]) { this.routeGroup.remove(c); c.traverse?.(o => { o.geometry?.dispose(); o.material?.dispose?.(); }); }
    this.markers = []; this.car = null; this.line = null;
  }

  // pts: [{lat,lon,color}] already thinned
  setRoute(pts, start, end) {
    this.clearRoute();
    const positions = [], colors = [], col = new THREE.Color();
    for (const p of pts) { const v = ll2v(p.lat, p.lon, 1.0015); positions.push(v.x, v.y, v.z); col.set(p.color); colors.push(col.r, col.g, col.b); }
    const geo = new LineGeometry(); geo.setPositions(positions); geo.setColors(colors);
    this.lineMat = new LineMaterial({ linewidth: 5, vertexColors: true, worldUnits: false, depthTest: true });
    this.resize();
    this.line = new Line2(geo, this.lineMat); this.line.computeLineDistances();
    this.routeGroup.add(this.line);
    this.marker(start.lat, start.lon, 'rgba(48,214,120,.9)', 'start');
    this.marker(end.lat, end.lon, 'rgba(255,72,96,.9)', 'end');
    this.car = this.marker(start.lat, start.lon, 'rgba(120,200,255,.95)', 'car');
    this.idleSpin = false; this.controls.autoRotate = false; clearTimeout(this._resume);
    // fit: centre of route, distance from its angular size
    const c = new THREE.Vector3(); pts.forEach(p => c.add(ll2v(p.lat, p.lon))); c.normalize();
    let maxAng = 0; pts.forEach(p => { maxAng = Math.max(maxAng, c.angleTo(ll2v(p.lat, p.lon))); });
    this.routeFit = { dir: c, dist: Math.min(4, 1 + Math.max(0.2, maxAng * 3.2)) };
    this.flyTo(c, this.routeFit.dist);
  }

  updateRouteColors(colors) {
    if (!this.line) return;
    const arr = [], col = new THREE.Color();
    colors.forEach(c => { col.set(c); arr.push(col.r, col.g, col.b); });
    this.line.geometry.setColors(arr);
  }

  setCar(lat, lon) { if (this.car) { this.car.position.copy(ll2v(lat, lon, 1.002)); this.car.userData.lat = lat; this.car.userData.lon = lon; } }

  fitRoute() { if (this.routeFit) this.flyTo(this.routeFit.dir, this.routeFit.dist); }
  focusCar(close = true) { if (this.car) this.flyTo(ll2v(this.car.userData.lat, this.car.userData.lon), close ? Math.max(1.06, Math.min(1.35, (this.routeFit?.dist || 1.4) * 0.6)) : this.camera.position.length()); }

  flyTo(dir, dist, ms = 1600) {
    const from = this.camera.position.clone();
    this.tween = { from: from.clone().normalize(), fromD: from.length(), to: dir.clone().normalize(), toD: dist, t0: performance.now(), ms };
  }

  _click(e) {
    if (!this._down || Math.hypot(e.clientX - this._down[0], e.clientY - this._down[1]) > 6) return;
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, this.camera);
    const hits = ray.intersectObjects(this.markers.map(m => m.userData.sp), false);
    if (hits.length) {
      const u = hits[0].object.userData;
      this.flyTo(ll2v(u.lat, u.lon), Math.max(1.06, Math.min(this.camera.position.length(), 1.4)));
      this.onPick?.(u.kind);
    }
  }

  _frame(t) {
    if (this.tween) {
      const k = Math.min(1, (performance.now() - this.tween.t0) / this.tween.ms);
      const e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
      const q = new THREE.Quaternion().setFromUnitVectors(this.tween.from, this.tween.to);
      const dir = this.tween.from.clone().applyQuaternion(new THREE.Quaternion().slerp(q, e));
      // lift the camera a bit mid-flight for a gentle arc
      const lift = Math.sin(e * Math.PI) * Math.min(0.6, this.tween.from.angleTo(this.tween.to) * 0.5);
      this.camera.position.copy(dir.multiplyScalar(this.tween.fromD + (this.tween.toD - this.tween.fromD) * e + lift));
      this.camera.lookAt(0, 0, 0);
      if (k >= 1) this.tween = null;
    }
    const dist = this.camera.position.length();
    this.controls.rotateSpeed = Math.min(0.5, (dist - 1) * 0.35 + 0.03);
    this.controls.zoomSpeed = 0.8;
    if (!this.tween) this.controls.update();
    const s = (t || 0) / 1000;
    for (const m of this.markers) {
      const camD = m.position.distanceTo(this.camera.position);
      const base = m.userData.kind === 'car' ? 0.075 : 0.06;
      m.userData.sp.scale.setScalar(camD * base * (1 + 0.18 * Math.sin(s * 3 + m.userData.phase)));
    }
    if (!this.el.hidden) this.renderer.render(this.scene, this.camera);
  }
}
