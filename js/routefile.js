// Read a route from a KML, KMZ or GPX file and decide how to use it.
// Pure functions (no DOM) so they can be tested in Node.
import { distanceM } from './sun.js';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const text = s => (s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '')
  .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : (ENT[e] ?? m)).trim();
const ok = (lon, lat) => Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon) <= 180 && Math.abs(lat) <= 90 && !(lon === 0 && lat === 0);
const tag = (body, t) => { const m = body.match(new RegExp(`<(?:\\w+:)?${t}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${t}>`, 'i')); return m ? m[1] : null; };
const attr = (s, a) => { const m = s.match(new RegExp(`\\b${a}\\s*=\\s*["']([^"']+)["']`, 'i')); return m ? +m[1] : NaN; };

function kmlCoords(s) { // "lon,lat[,alt] lon,lat ..."
  const out = [];
  for (const t of s.trim().split(/\s+/)) { const [lon, lat] = t.split(',').map(Number); if (ok(lon, lat)) out.push([lon, lat]); }
  return out;
}

// -> { title, points: [{name, lon, lat}], lines: [{name, coords: [[lon,lat],...]}] }
export function parseRouteText(src) {
  const points = [], lines = [];
  const isGpx = /<gpx\b/i.test(src);
  const title = text(tag(src, 'name') || '');
  if (isGpx) {
    for (const m of src.matchAll(/<trk\b[\s\S]*?<\/trk>/gi)) {
      const name = text(tag(m[0], 'name') || '');
      for (const seg of m[0].matchAll(/<trkseg\b[\s\S]*?<\/trkseg>/gi)) {
        const coords = [...seg[0].matchAll(/<trkpt\b([^>]*)>/gi)].map(p => [attr(p[1], 'lon'), attr(p[1], 'lat')]).filter(([a, b]) => ok(a, b));
        if (coords.length >= 2) lines.push({ name, coords });
      }
    }
    for (const m of src.matchAll(/<rte\b[\s\S]*?<\/rte>/gi)) { // a planned route = stops to drive through
      for (const p of m[0].matchAll(/<rtept\b([^>]*)>([\s\S]*?)<\/rtept>|<rtept\b([^>]*)\/>/gi)) {
        const a = p[1] ?? p[3], lon = attr(a, 'lon'), lat = attr(a, 'lat');
        if (ok(lon, lat)) points.push({ name: text(tag(p[2] || '', 'name') || ''), lon, lat });
      }
    }
    if (!points.length) for (const p of src.matchAll(/<wpt\b([^>]*)>([\s\S]*?)<\/wpt>|<wpt\b([^>]*)\/>/gi)) {
      const a = p[1] ?? p[3], lon = attr(a, 'lon'), lat = attr(a, 'lat');
      if (ok(lon, lat)) points.push({ name: text(tag(p[2] || '', 'name') || ''), lon, lat });
    }
  } else {
    for (const m of src.matchAll(/<Placemark\b[\s\S]*?<\/Placemark>/gi)) {
      const pm = m[0], name = text(tag(pm, 'name') || '');
      for (const ls of pm.matchAll(/<(?:\w+:)?LineString\b[\s\S]*?<(?:\w+:)?coordinates>([\s\S]*?)<\/(?:\w+:)?coordinates>/gi)) {
        const coords = kmlCoords(ls[1]); if (coords.length >= 2) lines.push({ name, coords });
      }
      const gx = [...pm.matchAll(/<gx:coord>([^<]+)<\/gx:coord>/gi)].map(c => c[1].trim().split(/\s+/).map(Number)).filter(([a, b]) => ok(a, b)).map(([a, b]) => [a, b]);
      if (gx.length >= 2) lines.push({ name, coords: gx });
      const pt = pm.match(/<(?:\w+:)?Point\b[\s\S]*?<(?:\w+:)?coordinates>([\s\S]*?)<\/(?:\w+:)?coordinates>/i);
      if (pt) { const c = kmlCoords(pt[1])[0]; if (c) points.push({ name, lon: c[0], lat: c[1] }); }
    }
  }
  return { title, points, lines };
}

export function lineLength(coords) { let d = 0; for (let i = 1; i < coords.length; i++) d += distanceM(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]); return d; }

function dedupe(pts) { return pts.filter((p, i) => i === 0 || distanceM(p[1], p[0], pts[i - 1][1], pts[i - 1][0]) > 30); }
function thin(pts, max) { if (pts.length <= max) return pts; const out = []; for (let i = 0; i < max; i++) out.push(pts[Math.round(i * (pts.length - 1) / (max - 1))]); return out; }
const MAX_STOPS = 25;

// Decide how to use the file:
//  'line'  – a detailed track (GPS trace, directions export): drive exactly along it
//  'stops' – pins (or a rough line): follow real roads through them in order
export function planRoute(parsed) {
  const { points, lines } = parsed;
  const dense = lines.filter(l => l.coords.length >= 20 && lineLength(l.coords) / (l.coords.length - 1) <= 1500);
  if (dense.length) {
    const best = dense.reduce((a, b) => lineLength(b.coords) > lineLength(a.coords) ? b : a);
    const coords = dedupe(best.coords);
    return { mode: 'line', coords, startName: best.name || '', endName: '', count: coords.length };
  }
  if (points.length >= 2) {
    // pins named "1. Home", "2) Kharagpur …" are in driving order; prefer those when there are at least two
    const num = points.map((p, i) => ({ ...p, i, n: (p.name.match(/^\s*(\d{1,3})\s*[.)\-:]/) || [])[1] })).filter(p => p.n != null);
    const use = num.length >= 2 ? num.sort((a, b) => a.n - b.n || a.i - b.i) : points;
    const stops = thin(dedupe(use.map(p => [p.lon, p.lat])), MAX_STOPS);
    if (stops.length < 2) throw new Error('The pins in this file are all at the same spot.');
    const named = use.length === stops.length ? use : null;
    const clean = s => (s || '').replace(/^\s*\d{1,3}\s*[.)\-:]\s*/, '');
    return { mode: 'stops', stops, startName: clean(named ? named[0].name : use[0].name), endName: clean(named ? named[named.length - 1].name : use[use.length - 1].name), count: stops.length };
  }
  if (lines.length) {
    const best = lines.reduce((a, b) => lineLength(b.coords) > lineLength(a.coords) ? b : a);
    const stops = thin(dedupe(best.coords), MAX_STOPS);
    if (stops.length < 2) throw new Error('The line in this file is too short.');
    return { mode: 'stops', stops, startName: '', endName: '', count: stops.length };
  }
  throw new Error('No route found in this file. It needs a line or at least two pins.');
}

// KMZ = a zip holding doc.kml. Returns the KML text.
export async function unzipKml(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('This KMZ file looks damaged.');
  let p = dv.getUint32(eocd + 16, true); const n = dv.getUint16(eocd + 10, true);
  const dec = new TextDecoder(); let pick = null;
  for (let k = 0; k < n && dv.getUint32(p, true) === 0x02014b50; k++) {
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    if (/\.kml$/i.test(name) && (!pick || /(^|\/)doc\.kml$/i.test(name))) pick = { method, size, off };
    p += 46 + nl + el + cl;
  }
  if (!pick) throw new Error('No KML inside this KMZ file.');
  const start = pick.off + 30 + dv.getUint16(pick.off + 26, true) + dv.getUint16(pick.off + 28, true);
  const raw = u8.slice(start, start + pick.size);
  if (pick.method === 0) return dec.decode(raw);
  if (pick.method !== 8) throw new Error('This KMZ uses an unusual compression.');
  const out = await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
  return dec.decode(out);
}

export async function readRouteFile(name, buf) {
  const u8 = new Uint8Array(buf);
  const zip = u8[0] === 0x50 && u8[1] === 0x4b;
  const src = zip ? await unzipKml(buf) : new TextDecoder().decode(u8);
  if (!/<(kml|gpx)\b/i.test(src)) throw new Error('Please pick a KML, KMZ or GPX file.');
  const parsed = parseRouteText(src);
  return { ...planRoute(parsed), title: parsed.title || name.replace(/\.(kml|kmz|gpx)$/i, '') };
}
