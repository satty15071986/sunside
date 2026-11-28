// Turns a road route + departure time into a minute-by-minute sun story.
import { sunPosition, bearing, distanceM } from './sun.js';

// Countries that drive on the left, so the driver sits on the RIGHT.
const LEFT_TRAFFIC = new Set(('in gb ie au nz za jp th my sg id lk bd np bt pk ke tz ug zm zw mw mz bw na ' +
  'ls sz cy mt jm tt bb bs gy sr hk mo mu sc fj pg ws to tl bn mv ag dm gd kn lc vc ai bm ky ms tc vg ' +
  'fk sh je gg im ck nr ki tv sb vu').split(' '));
export const driverOnRight = cc => LEFT_TRAFFIC.has((cc || '').toLowerCase());

export const CLASSES = {
  left: { label: 'Sun on your left', short: 'Left', color: '#ff7a1a' },
  right: { label: 'Sun on your right', short: 'Right', color: '#8b5cf6' },
  ahead: { label: 'Sun ahead', short: 'Ahead', color: '#e5484d' },
  behind: { label: 'Sun behind', short: 'Behind', color: '#1fb89a' },
  overhead: { label: 'Sun overhead', short: 'Overhead', color: '#a3b1c2' },
  night: { label: 'Dark — no sun', short: 'Night', color: '#34425a' },
};

// coords: [[lon,lat],...]; durations: seconds per segment (length coords-1)
export function buildTrack(coords, durations, pace) {
  const n = coords.length;
  const cumT = new Float64Array(n), cumD = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const [lo1, la1] = coords[i - 1], [lo2, la2] = coords[i];
    cumD[i] = cumD[i - 1] + distanceM(la1, lo1, la2, lo2);
    cumT[i] = cumT[i - 1] + (durations ? durations[i - 1] || 0 : 0) * pace;
  }
  return { coords, cumT, cumD, totalT: cumT[n - 1], totalD: cumD[n - 1] };
}

function locate(arr, v) { // last index i with arr[i] <= v
  let lo = 0, hi = arr.length - 1;
  if (v <= arr[0]) return 0;
  if (v >= arr[hi]) return hi - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (arr[m] <= v) lo = m; else hi = m; }
  return lo;
}

function pointAt(track, arr, v) {
  const { coords } = track;
  const i = locate(arr, v);
  const j = Math.min(i + 1, coords.length - 1);
  const span = arr[j] - arr[i];
  const f = span > 0 ? Math.min(1, Math.max(0, (v - arr[i]) / span)) : 0;
  return { lon: coords[i][0] + (coords[j][0] - coords[i][0]) * f, lat: coords[i][1] + (coords[j][1] - coords[i][1]) * f, idx: i, f };
}

function classify(rel, el) {
  if (el <= 0) return 'night';
  if (el > 68) return 'overhead';
  const s = Math.sin(rel * Math.PI / 180);
  if (Math.abs(s) < 0.27) return Math.cos(rel * Math.PI / 180) > 0 ? 'ahead' : 'behind';
  return s > 0 ? 'right' : 'left';
}

// Sample every `step` seconds of travel.
export function analyse(track, departMs, step = 60) {
  const samples = [];
  const total = Math.max(track.totalT, 1);
  const count = Math.max(2, Math.ceil(total / step) + 1);
  let L = 0, R = 0, glareMin = 0, firstGlare = null;
  const tally = { left: 0, right: 0, ahead: 0, behind: 0, overhead: 0, night: 0 };
  for (let k = 0; k < count; k++) {
    const tt = Math.min(total, k * step);
    const p = pointAt(track, track.cumT, tt);
    const d = track.cumD[p.idx] + (track.cumD[Math.min(p.idx + 1, track.cumD.length - 1)] - track.cumD[p.idx]) * p.f;
    // heading smoothed over ±250 m of road so small wiggles don't flip sides
    const a = pointAt(track, track.cumD, Math.max(0, d - 250));
    const b = pointAt(track, track.cumD, Math.min(track.totalD, d + 250));
    const heading = (a.lat === b.lat && a.lon === b.lon) ? (samples.length ? samples[samples.length - 1].heading : 0) : bearing(a.lat, a.lon, b.lat, b.lon);
    const ms = departMs + tt * 1000;
    const { az, el } = sunPosition(ms, p.lat, p.lon);
    const rel = (az - heading + 360) % 360;
    const cls = classify(rel, el);
    const s = { ms, tt, lat: p.lat, lon: p.lon, dist: d, heading, az, el, rel, cls };
    samples.push(s);
    if (k < count - 1) {
      const w = (Math.min(total, (k + 1) * step) - tt) / 60; // minutes this sample covers
      tally[cls] += w;
      if (el > 0) {
        const strength = Math.cos(el * Math.PI / 180) * Math.min(1, el / 4);
        const side = Math.sin(rel * Math.PI / 180) * strength;
        if (side > 0) R += side * w; else L -= side * w;
        const off = Math.min(rel, 360 - rel);
        if (el < 20 && off < 35) { glareMin += w; if (firstGlare === null) firstGlare = ms; }
      }
    }
  }
  return { samples, tally, L, R, glareMin, firstGlare, phases: phases(samples) };
}

// Merge consecutive minutes with the same class; absorb blips shorter than 4 min.
function phases(samples) {
  let out = [];
  for (let i = 0; i < samples.length - 1; i++) {
    const s = samples[i], e = samples[i + 1];
    const last = out[out.length - 1];
    if (last && last.cls === s.cls) last.end = e.ms; else out.push({ cls: s.cls, start: s.ms, end: e.ms });
  }
  for (let pass = 0; pass < 3; pass++) {
    const merged = [];
    for (const p of out) {
      const last = merged[merged.length - 1];
      if (last && (p.end - p.start < 4 * 60000 || last.cls === p.cls)) last.end = p.end;
      else merged.push({ ...p });
    }
    out = merged;
  }
  if (out.length > 1 && out[0].end - out[0].start < 4 * 60000) { out[1].start = out[0].start; out.shift(); }
  return out;
}

// Plain-language verdict from the left/right sun exposure scores.
export function verdict(res) {
  const sunny = res.tally.left + res.tally.right + res.tally.ahead + res.tally.behind + res.tally.overhead;
  if (sunny < 1) return { side: null, title: 'No sun on this trip', note: 'You travel entirely in the dark, so either side is fine.' };
  const tot = res.L + res.R;
  if (tot < 0.5) return { side: null, title: 'Either side', note: 'The sun stays mostly ahead, behind or overhead, so neither side gets much direct sun.' };
  const leftShare = res.R / tot; // share of side-sun that hits the RIGHT -> left stays shaded
  if (leftShare >= 0.6) return { side: 'left', share: leftShare, title: 'Sit on the LEFT', note: `The right side takes ${Math.round(leftShare * 100)}% of the side sun.` };
  if (leftShare <= 0.4) return { side: 'right', share: 1 - leftShare, title: 'Sit on the RIGHT', note: `The left side takes ${Math.round((1 - leftShare) * 100)}% of the side sun.` };
  return { side: null, title: 'Either side — it evens out', note: `The sun switches sides; left gets ${Math.round((1 - leftShare) * 100)}%, right ${Math.round(leftShare * 100)}%.` };
}

// Convert a wall-clock time in an IANA time zone to UTC ms.
export function zonedToUtc(y, mo, d, h, mi, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const off1 = tzOffset(guess, tz);
  const t = guess - off1;
  const off2 = tzOffset(t, tz);
  return off1 === off2 ? t : guess - off2;
}
export function tzOffset(ms, tz) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(ms));
  const g = t => +parts.find(p => p.type === t).value;
  return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'), g('second')) - Math.floor(ms / 1000) * 1000;
}
