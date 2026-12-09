// Earth helpers for the Space view: lat/lon → 3D point, and a land-and-borders texture for the globe.
import * as THREE from 'three';

const RAD = Math.PI / 180;
export function ll2v(lat, lon, r = 1) {
  const p = lat * RAD, l = lon * RAD;
  return new THREE.Vector3(r * Math.cos(p) * Math.cos(l), r * Math.sin(p), -r * Math.cos(p) * Math.sin(l));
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

