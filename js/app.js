import { Globe } from './globe.js';
import { subsolarPoint, compass, sunPosition } from './sun.js';
import { SkyDome } from './skydome.js';
import { SpaceView } from './space.js';
import { explain } from './explain.js';
import { OLA_MAPS_KEY } from './config.js';
import { buildTrack, analyse, verdict, zonedToUtc, driverOnRight, CLASSES } from './trip.js';

import { VERSION } from './version.js';
import { readRouteFile, lineLength } from './routefile.js';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
$('ver').textContent = VERSION;

let routeKey = ''; // which start|end the current state.route belongs to
const state = window.__state = { from: null, to: null, route: null, res: null, tz: 'UTC', idx: 0, view: 'globe' };
const SAMPLES = [
  { label: 'Kolkata → Digha', from: { name: 'Kolkata', lat: 22.5726, lon: 88.3639, cc: 'in' }, to: { name: 'Digha', lat: 21.6266, lon: 87.5074, cc: 'in' } },
  { label: 'Delhi → Jaipur', from: { name: 'New Delhi', lat: 28.6139, lon: 77.209, cc: 'in' }, to: { name: 'Jaipur', lat: 26.9124, lon: 75.7873, cc: 'in' } },
  { label: 'Mumbai → Pune', from: { name: 'Mumbai', lat: 19.076, lon: 72.8777, cc: 'in' }, to: { name: 'Pune', lat: 18.5204, lon: 73.8567, cc: 'in' } },
  { label: 'Bengaluru → Mysuru', from: { name: 'Bengaluru', lat: 12.9716, lon: 77.5946, cc: 'in' }, to: { name: 'Mysuru', lat: 12.2958, lon: 76.6394, cc: 'in' } },
];

// ---------- globe ----------
const globe = window.__globe = new Globe($('globe'), {
  onPick: kind => {
    const s = state.res?.samples;
    const msg = kind === 'start' ? `Start: ${state.from?.name}` : kind === 'end' ? `End: ${state.to?.name}` : s ? `Car at ${fmtTime(s[state.idx].ms)}` : '';
    note(msg);
  },
});
const tick = () => { const ms = state.res ? state.res.samples[state.idx].ms : Date.now(); const ss = subsolarPoint(ms); globe.setSun(ss.lat, ss.lon); };
tick(); setInterval(() => { if (!state.res) tick(); }, 60000);

let noteTimer;
function note(msg) { const n = $('pickNote'); if (!msg) return; n.textContent = msg; n.hidden = false; clearTimeout(noteTimer); noteTimer = setTimeout(() => { n.hidden = true; }, 2500); }

// ---------- form defaults & memory ----------
function pad(n) { return String(n).padStart(2, '0'); }
(function initDate() {
  const d = new Date(Date.now() + 30 * 60000); d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
  $('dateInput').value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  $('timeInput').value = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
})();
try {
  const saved = JSON.parse(localStorage.getItem('sunside') || 'null');
  if (saved?.from && saved?.to) { setPlace('from', saved.from); setPlace('to', saved.to); if (saved.pace) $('paceInput').value = saved.pace; if (saved.tripH != null) $('tripH').value = saved.tripH; if (saved.tripM != null) $('tripM').value = saved.tripM; syncPaceUI(); }
  const sf = JSON.parse(localStorage.getItem('sunsideFile') || 'null');
  if (sf && saved?.from && sf.key === `${saved.from.lat},${saved.from.lon}|${saved.to.lat},${saved.to.lon}`) {
    state.route = { ...sf.route, durations: null }; state.fileRoute = sf.info; state.newRoute = true;
    queueMicrotask(() => { routeKey = sf.key; showFileNote(); });
  }
} catch { /* storage unavailable */ }

function setPlace(key, p) { state[key] = p; $(key + 'Input').value = p ? p.name : ''; }
// the typed trip time belongs to one route: drop it when the user picks a different place
function clearTripTime() { $('tripH').value = ''; $('tripM').value = ''; syncPaceUI(); dropFileRoute(); }
function tripMinutes() { const h = +$('tripH').value || 0, m = +$('tripM').value || 0; return h * 60 + m; }
function syncPaceUI() { $('paceInput').disabled = tripMinutes() > 0; }

$('samples').innerHTML = SAMPLES.map((s, i) => `<button type="button" data-i="${i}">${esc(s.label)}</button>`).join('');
$('samples').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const s = SAMPLES[+b.dataset.i]; setPlace('from', s.from); setPlace('to', s.to); clearTripTime(); run();
});
$('swapBtn').addEventListener('click', () => {
  const f = state.from, t = state.to; setPlace('from', t); setPlace('to', f);
  if (state.fileRoute && state.route) { // drive the file's route the other way
    const r = state.route;
    state.route = { ...r, coords: [...r.coords].reverse(), durations: r.durations ? [...r.durations].reverse() : null };
    routeKey = `${state.from.lat},${state.from.lon}|${state.to.lat},${state.to.lon}`; state.newRoute = true;
    saveFileRoute(); if (state.res) compute();
  }
});

// ---------- route from a file (KML / KMZ / GPX) ----------
function dropFileRoute() {
  if (!state.fileRoute) return;
  state.fileRoute = null; routeKey = ''; $('fileNote').hidden = true;
  try { localStorage.removeItem('sunsideFile'); } catch { /* ignore */ }
}
function showFileNote() {
  const f = state.fileRoute; if (!f) return;
  const how = f.mode === 'line' ? `following the drawn line exactly (${km(f.dist)})` : `following real roads through its ${f.count} stops`;
  $('fileNoteText').textContent = `Using your file “${f.title}”: ${how}.${f.mode === 'line' ? ' Add the trip time below for the best timing.' : ''}`;
  $('fileNote').hidden = false;
}
function saveFileRoute() {
  try {
    const f = state.fileRoute, r = state.route;
    const keep = r.coords.length > 4000 ? r.coords.filter((_, i) => i % Math.ceil(r.coords.length / 4000) === 0 || i === r.coords.length - 1) : r.coords;
    localStorage.setItem('sunsideFile', JSON.stringify({ key: routeKey, info: f, route: { coords: keep.map(c => [+c[0].toFixed(5), +c[1].toFixed(5)]), duration: r.duration, distance: r.distance } }));
  } catch { /* too big or private mode: just not remembered */ }
}
async function routeFromPlan(plan) {
  if (plan.mode === 'stops') return getRouteVia(plan.stops);
  // a drawn line has no times: borrow the road router's average speed for the same start and end
  const coords = plan.coords, dist = lineLength(coords);
  let duration = dist / (60 / 3.6); // 60 km/h if the router can't help
  try {
    const a = coords[0], b = coords[coords.length - 1];
    const r = await getRouteVia([a, b]);
    if (r.distance > 0) duration = r.duration * dist / r.distance;
  } catch { /* keep the estimate */ }
  return { coords, durations: null, duration, distance: dist };
}
async function loadRouteFile(file) {
  if (!file) return;
  const btn = $('goBtn'); btn.disabled = true;
  try {
    showStatus('Reading your route file…');
    if (file.size > 30e6) throw new Error('That file is too big for a route.');
    const plan = await readRouteFile(file.name, await file.arrayBuffer());
    showStatus(plan.mode === 'stops' ? `Finding roads through ${plan.count} stops…` : 'Getting the route ready…');
    const route = await routeFromPlan(plan);
    const s = route.coords[0], e = route.coords[route.coords.length - 1];
    clearTripTime();
    setPlace('from', { name: plan.startName || `Start of ${plan.title}`, lat: s[1], lon: s[0], cc: '' });
    setPlace('to', { name: plan.endName || `End of ${plan.title}`, lat: e[1], lon: e[0], cc: '' });
    state.route = route; routeKey = `${state.from.lat},${state.from.lon}|${state.to.lat},${state.to.lon}`; state.newRoute = true;
    state.fileRoute = { title: plan.title, mode: plan.mode, count: plan.count, dist: route.distance };
    try { localStorage.setItem('sunside', JSON.stringify({ from: state.from, to: state.to, pace: $('paceInput').value, tripH: '', tripM: '' })); } catch { /* ignore */ }
    saveFileRoute(); showFileNote(); hideStatus(); compute();
  } catch (err) {
    showStatus(err.name === 'AbortError' ? 'The route server took too long. Check your internet and try again.' : (err.message || 'Could not read that file.'), true);
  } finally { btn.disabled = false; $('routeFile').value = ''; }
}
$('fileBtn').addEventListener('click', () => $('routeFile').click());
$('routeFile').addEventListener('change', e => loadRouteFile(e.target.files[0]));
$('fileClear').addEventListener('click', () => { dropFileRoute(); state.route = null; showStatus('File route removed. Tap “Show sun side” to use the normal road route.'); });

// ---------- place search (Photon, OpenStreetMap data) ----------
const KIND = { city: 'City', town: 'Town', village: 'Village', hamlet: 'Hamlet', suburb: 'Area', neighbourhood: 'Area', locality: 'Locality', county: 'District', state: 'State', district: 'District', street: 'Street', house: 'Address' };
const RANK = { city: 0, town: 1, county: 2, district: 2, suburb: 3, village: 4, locality: 5, neighbourhood: 5, hamlet: 6 };
async function geocode(q, bias) {
  if (OLA_MAPS_KEY) { try { const r = await olaSearch(q, bias); if (r.length) return r; } catch (e) { console.warn('Ola search failed, using OpenStreetMap', e); } }
  return photonSearch(q, bias);
}
// Ola Maps autocomplete: good coverage of Indian apartments, shops and landmarks
async function olaSearch(q, bias) {
  let url = `https://api.olamaps.io/places/v1/autocomplete?input=${encodeURIComponent(q)}&api_key=${OLA_MAPS_KEY}`;
  if (bias) url += `&location=${bias.lat.toFixed(5)},${bias.lon.toFixed(5)}`;
  const r = await fetchT(url, 8000, { 'X-Request-Id': crypto.randomUUID?.() || String(Date.now()) });
  if (!r.ok) throw new Error('ola ' + r.status);
  const j = await r.json();
  return (j.predictions || []).slice(0, 8).map(p => {
    const sf = p.structured_formatting || {};
    const name = sf.main_text || (p.description || q).split(',')[0];
    const secondary = sf.secondary_text || (p.description || '').split(',').slice(1).join(',').trim();
    const area = secondary.split(',').map(x => x.trim()).filter(Boolean);
    const loc = p.geometry?.location;
    return { name, sub: secondary, area, lat: loc?.lat, lon: loc?.lng, placeId: p.place_id, cc: 'in', src: 'ola' };
  });
}
async function olaDetails(it) {
  const r = await fetchT(`https://api.olamaps.io/places/v1/details?place_id=${encodeURIComponent(it.placeId)}&api_key=${OLA_MAPS_KEY}`, 8000, { 'X-Request-Id': String(Date.now()) });
  const j = await r.json(); const loc = j.result?.geometry?.location;
  if (!loc) throw new Error('no location');
  return { ...it, lat: loc.lat, lon: loc.lng };
}
async function photonSearch(q, bias) {
  // a gentle location bias only, so small villages near you don't outrank the well-known town
  let url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=8&lang=en`;
  if (bias) url += `&lat=${bias.lat.toFixed(3)}&lon=${bias.lon.toFixed(3)}&location_bias_scale=0.1&zoom=7`;
  const r = await fetchT(url, 10000);
  if (!r.ok) throw new Error('search ' + r.status);
  const j = await r.json();
  return (j.features || []).map(f => {
    const p = f.properties || {};
    const kind = KIND[p.type] || KIND[p.osm_value] || '';
    const area = [p.city && p.city !== p.name ? p.city : null, p.county || p.district, p.state, p.country].filter((v, i, a) => v && a.indexOf(v) === i);
    return { name: p.name || p.street || q, kind, type: p.type || p.osm_value || '', sub: (kind ? kind + ' · ' : '') + area.join(', '), area, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], cc: (p.countrycode || '').toLowerCase() };
  });
}
// "Digha, Purba Medinipur" – name plus district (or city/state) so a wrong match is easy to spot
const placeLabel = it => it.area?.length ? `${it.name}, ${it.area[0]}` : it.name;
function setupSearch(key) {
  const input = $(key + 'Input'), list = $(key + 'List');
  let timer, items = [], active = -1, seq = 0;
  const close = () => { list.hidden = true; active = -1; };
  const render = () => {
    list.innerHTML = items.map((it, i) => `<li><button type="button" data-i="${i}" class="${i === active ? 'active' : ''}"><b>${esc(it.name)}</b><small>${esc(it.sub)}</small></button></li>`).join('')
      + `<li class="src-note">Not listed? Tap the pin button to choose it on the map.</li>`;
    list.hidden = !items.length;
  };
  input.addEventListener('input', () => {
    clearTripTime();
    state[key] = null; clearTimeout(timer);
    const q = input.value.trim(); if (q.length < 2) { items = []; close(); return; }
    timer = setTimeout(async () => {
      const my = ++seq;
      try { const res = await geocode(q, state[key === 'from' ? 'to' : 'from']); if (my === seq) { items = res; active = -1; render(); } } catch { /* ignore while typing */ }
    }, 320);
  });
  list.addEventListener('pointerdown', e => e.preventDefault());
  list.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; pick(+b.dataset.i); });
  input.addEventListener('keydown', e => {
    if (list.hidden) return;
    if (e.key === 'ArrowDown') { active = Math.min(items.length - 1, active + 1); render(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { active = Math.max(0, active - 1); render(); e.preventDefault(); }
    else if (e.key === 'Enter' && items.length) { pick(Math.max(0, active)); e.preventDefault(); }
    else if (e.key === 'Escape') close();
  });
  input.addEventListener('blur', () => setTimeout(close, 150));
  async function pick(i) {
    let it = items[i]; if (!it) return; close();
    if (it.lat == null && it.placeId) { try { it = await olaDetails(it); } catch { return showStatus('Could not get that place\'s location. Try another result or pick it on the map.', true); } }
    setPlace(key, { ...it, name: placeLabel(it) }); if (key === 'from') $('toInput').focus();
  }
}
setupSearch('from'); setupSearch('to');

$('locBtn').addEventListener('click', () => {
  if (!navigator.geolocation) return showStatus('Location is not available on this device.', true);
  showStatus('Finding where you are…');
  navigator.geolocation.getCurrentPosition(p => { setPlace('from', { name: 'My location', lat: p.coords.latitude, lon: p.coords.longitude, cc: '' }); clearTripTime(); hideStatus(); },
    () => showStatus('Could not get your location. Type the start place instead.', true), { enableHighAccuracy: false, timeout: 12000 });
});

function showStatus(msg, err) { const s = $('status'); s.textContent = msg; s.className = 'status' + (err ? ' err' : ''); s.hidden = false; }
function hideStatus() { $('status').hidden = true; }
async function fetchT(url, ms, headers) { const c = new AbortController(); const t = setTimeout(() => c.abort(), ms); try { return await fetch(url, { signal: c.signal, headers }); } finally { clearTimeout(t); } }

// ---------- routing (OSRM) ----------
async function getRoute(a, b) { return getRouteVia([[a.lon, a.lat], [b.lon, b.lat]]); }
async function getRouteVia(stops) { // stops: [[lon,lat],...] in driving order
  const url = `https://router.project-osrm.org/route/v1/driving/${stops.map(p => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join(';')}?overview=full&geometries=geojson&annotations=duration`;
  const r = await fetchT(url, 25000);
  if (r.status === 429) throw new Error('The free route server is busy. Wait a minute and try again.');
  const j = await r.json().catch(() => ({}));
  if (j.code !== 'Ok' || !j.routes?.length) throw new Error(j.code === 'NoRoute' ? 'No road route between these places (is there a sea in the way?).' : 'Could not get a road route right now. Please try again.');
  const rt = j.routes[0], coords = rt.geometry.coordinates;
  let durations = rt.legs.flatMap(l => l.annotation?.duration || []);
  if (!durations || durations.length !== coords.length - 1) durations = null;
  else { // keep per-stretch times consistent with the route's total time
    const sum = durations.reduce((a, b) => a + b, 0);
    if (sum > 0 && Math.abs(sum - rt.duration) / rt.duration > 0.05) durations = durations.map(d => d * rt.duration / sum);
  }
  return { coords, durations, duration: rt.duration, distance: rt.distance };
}

$('tripForm').addEventListener('submit', e => { e.preventDefault(); run(); });

async function resolve(key) {
  if (state[key]) return state[key];
  const q = $(key + 'Input').value.trim();
  if (!q) throw new Error(key === 'from' ? 'Type where you start from.' : 'Type where you are going.');
  const res = await geocode(q);
  if (!res.length) throw new Error(`Couldn't find “${q}”. Try a nearby town name.`);
  // typed but not picked: among exact-name matches prefer a city or town over a same-named village
  if (res[0].src === 'ola') { const it0 = res[0].lat == null ? await olaDetails(res[0]) : res[0]; setPlace(key, { ...it0, name: placeLabel(it0) }); return state[key]; }
  const exact = res.filter(r => r.name.toLowerCase() === q.toLowerCase());
  const pool = exact.length ? exact : res;
  const it = [...pool].sort((a, b) => (RANK[a.type] ?? 9) - (RANK[b.type] ?? 9))[0];
  const full = it.lat == null && it.placeId ? await olaDetails(it) : it;
  setPlace(key, { ...full, name: placeLabel(full) });
  return state[key];
}

async function run() {
  const btn = $('goBtn'); btn.disabled = true;
  try {
    showStatus('Finding the road route…');
    const from = await resolve('from'), to = await resolve('to');
    const key = `${from.lat},${from.lon}|${to.lat},${to.lon}`;
    if (key !== routeKey || !state.route) { state.route = await getRoute(from, to); routeKey = key; state.newRoute = true; }
    try { localStorage.setItem('sunside', JSON.stringify({ from, to, pace: $('paceInput').value, tripH: $('tripH').value, tripM: $('tripM').value })); } catch { /* ignore */ }
    hideStatus(); compute();
  } catch (err) {
    showStatus(err.name === 'AbortError' ? 'The route server took too long. Check your internet and try again.' : (err.message || 'Something went wrong.'), true);
  } finally { btn.disabled = false; }
}

// recompute instantly when time or speed changes (no new route needed)
['dateInput', 'timeInput', 'paceInput', 'tripH', 'tripM'].forEach(id => $(id).addEventListener('change', () => { syncPaceUI(); if (state.route && state.res) compute(); }));
['tripH', 'tripM'].forEach(id => $(id).addEventListener('input', syncPaceUI));
['tripH', 'tripM', 'paceInput'].forEach(id => $(id).addEventListener('change', () => {
  try { const v = JSON.parse(localStorage.getItem('sunside') || 'null'); if (v) localStorage.setItem('sunside', JSON.stringify({ ...v, pace: $('paceInput').value, tripH: $('tripH').value, tripM: $('tripM').value })); } catch { /* ignore */ }
}));

// ---------- analysis ----------
function compute() {
  const { from, to, route } = state;
  let tz = 'UTC'; try { tz = tzlookup(from.lat, from.lon); } catch { /* fallback UTC */ }
  state.tz = tz;
  const [y, mo, d] = $('dateInput').value.split('-').map(Number);
  const [h, mi] = $('timeInput').value.split(':').map(Number);
  if (!y || isNaN(h)) return showStatus('Pick a date and a start time.', true);
  const depart = zonedToUtc(y, mo, d, h, mi, tz);
  // pace = how much slower than the free map. A typed trip time (e.g. from Google Maps) wins over Road speed.
  const tripMin = tripMinutes();
  const pace = tripMin > 0 && route.duration > 0 ? tripMin * 60 / route.duration : +$('paceInput').value;
  state.usingTripTime = tripMin > 0;
  let durations = route.durations;
  if (!durations) { // spread total time by distance if per-segment times are missing
    const tmp = buildTrack(route.coords, null, 1); durations = [];
    for (let i = 1; i < route.coords.length; i++) durations.push((tmp.cumD[i] - tmp.cumD[i - 1]) / tmp.totalD * route.duration);
  }
  const track = buildTrack(route.coords, durations, pace);
  const res = analyse(track, depart, 60);
  state.track = track; state.res = res; state.idx = 0;
  state.driverRight = driverOnRight(from.cc || to.cc || (tz === 'Asia/Kolkata' ? 'in' : ''));
  render(state.newRoute); state.newRoute = false;
}

const fmtTime = ms => new Intl.DateTimeFormat('en-IN', { timeZone: state.tz, hour: 'numeric', minute: '2-digit' }).format(ms);
const fmtDay = ms => new Intl.DateTimeFormat('en-IN', { timeZone: state.tz, weekday: 'short', day: 'numeric', month: 'short' }).format(ms);
const fmtDur = min => { min = Math.round(min); const h = Math.floor(min / 60), m = min % 60; return h ? `${h} h ${pad(m)} m` : `${m} min`; };
const km = m => m >= 10000 ? `${Math.round(m / 1000)} km` : `${(m / 1000).toFixed(1)} km`;

function colorAtTime(tt) { const s = state.res.samples; return CLASSES[s[Math.min(s.length - 1, Math.floor(tt / 60))].cls].color; }

function render(newRoute) {
  const { res, track, from, to } = state;
  $('results').hidden = false; $('stageTools').hidden = false;
  // globe route, thinned to ~1500 points
  const n = track.coords.length, stride = Math.max(1, Math.floor(n / 1500));
  const pts = [];
  for (let i = 0; i < n; i += stride) pts.push({ lat: track.coords[i][1], lon: track.coords[i][0], color: colorAtTime(track.cumT[i]), tt: track.cumT[i] });
  if (pts[pts.length - 1].tt !== track.cumT[n - 1]) pts.push({ lat: track.coords[n - 1][1], lon: track.coords[n - 1][0], color: colorAtTime(track.cumT[n - 1]), tt: track.cumT[n - 1] });
  if (newRoute || !globe.line) globe.setRoute(pts, from, to); else globe.updateRouteColors(pts.map(p => p.color));
  state.routePts = pts; if (space && newRoute) space.setRoute(pts);
  if (state.view === 'map') drawMap(newRoute);
  else state.mapStale = true;

  // verdict
  const v = verdict(res);
  const first = res.samples[0], last = res.samples[res.samples.length - 1];
  const sideWord = s => s === 'left' ? (state.driverRight ? 'passenger side' : "driver's side") : (state.driverRight ? "driver's side" : 'passenger side');
  const sunny = res.tally.left + res.tally.right + res.tally.ahead + res.tally.behind + res.tally.overhead;
  $('verdict').innerHTML = `
    <div class="kicker">${esc(from.name)} → ${esc(to.name)}</div>
    <div class="big">${v.side ? `Sit on the <em>${v.side.toUpperCase()}</em>` : esc(v.title)}</div>
    <p>${esc(v.note)}${v.side ? ` That's the ${sideWord(v.side)}.` : ''}</p>
    <div class="meta">
      <span class="pill">${fmtDay(first.ms)}, ${fmtTime(first.ms)} → ${fmtTime(last.ms)}${fmtDay(first.ms) !== fmtDay(last.ms) ? ' (' + fmtDay(last.ms) + ')' : ''}</span>
      <span class="pill">${km(track.totalD)}</span><span class="pill">${fmtDur(track.totalT / 60)} driving${state.usingTripTime ? ' (your time)' : ''}</span>
      <span class="pill">${fmtDur(sunny)} in daylight</span>
    </div>
    ${res.glareMin >= 3 ? `<div class="warn">Low sun ahead for about ${fmtDur(res.glareMin)}, from ${fmtTime(res.firstGlare)}. Expect windscreen glare; keep sunglasses handy.</div>` : ''}`;

  // strip + ticks
  const total = res.samples[res.samples.length - 1].ms - first.ms || 1;
  $('strip').innerHTML = res.phases.map(p => `<span style="width:${((p.end - p.start) / total * 100).toFixed(3)}%;background:${CLASSES[p.cls].color}" title="${CLASSES[p.cls].label}"></span>`).join('');
  const hrs = total / 3600000, stepH = hrs <= 3 ? 0.5 : hrs <= 8 ? 1 : hrs <= 16 ? 2 : hrs <= 30 ? 4 : 6;
  const ticks = []; const firstTick = Math.ceil(first.ms / (stepH * 3600000)) * stepH * 3600000;
  for (let t = firstTick; t <= last.ms; t += stepH * 3600000) { const x = (t - first.ms) / total * 100; const edge = Math.min(30, 70 / Math.max(1, $('strip').clientWidth) * 100); if (x > edge && x < 100 - edge && (!ticks.lastX || x - ticks.lastX > edge)) { ticks.lastX = x; ticks.push(`<span style="left:${x}%">${fmtTime(t)}</span>`); } }
  $('ticks').innerHTML = `<span style="left:0;transform:none">${fmtTime(first.ms)}</span>${ticks.join('')}<span style="left:auto;right:0;transform:none">${fmtTime(last.ms)}</span>`;
  const sl = $('slider'); sl.max = res.samples.length - 1; sl.value = 0;

  // bars
  const t = res.tally, rows = [
    ['left', 'Sun on left', t.left], ['right', 'Sun on right', t.right],
    ['ahead', 'Ahead', t.ahead], ['behind', 'Behind', t.behind], ['overhead', 'Overhead', t.overhead], ['night', 'Dark', t.night]];
  const maxv = Math.max(...rows.map(r => r[2]), 1);
  $('bars').innerHTML = rows.filter(r => r[2] >= 0.5 || r[0] === 'left' || r[0] === 'right').map(r => `<div class="bar-row"><span><i style="background:${CLASSES[r[0]].color}"></i>${r[1]}</span><div class="track"><div class="fill" style="width:${(r[2] / maxv * 100).toFixed(1)}%;background:${CLASSES[r[0]].color}"></div></div><span class="num">${fmtDur(r[2])}</span></div>`).join('');

  // phases table
  const shady = { left: 'Right', right: 'Left', ahead: 'Both', behind: 'Both', overhead: 'Both', night: '—' };
  $('phaseRows').innerHTML = res.phases.map(p => `<tr><td>${fmtTime(p.start)}–${fmtTime(p.end)}</td><td><i style="display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;background:${CLASSES[p.cls].color}"></i>${CLASSES[p.cls].short}</td><td>${shady[p.cls]}</td><td class="num">${fmtDur((p.end - p.start) / 60000)}</td></tr>`).join('');
  $('tzNote').textContent = `Times are shown in ${state.tz} (the start point's time zone). Driver sits on the ${state.driverRight ? 'right' : 'left'} here.`;
  dayCache = null; state.lastCls = null; $('atMsg').hidden = true;
  $('atInput').value = new Intl.DateTimeFormat('en-GB', { timeZone: state.tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(first.ms);
  setIndex(0);
  if (state.view === 'sky') setView('sky');
  if (matchMedia('(max-width:900px)').matches) $('verdict').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---------- scrubbing ----------
function setIndex(i) {
  const s = state.res.samples[i]; state.idx = i;
  const ss = subsolarPoint(s.ms); globe.setSun(ss.lat, ss.lon); globe.setCar(s.lat, s.lon);
  if (mapCar) mapCar.setLatLng([s.lat, s.lon]);
  $('nowTime').textContent = fmtTime(s.ms);
  $('nowSub').textContent = `${km(s.dist)} of ${km(state.track.totalD)} · heading ${compass(s.heading)}`;
  drawCar(s);
  const c = CLASSES[s.cls];
  const height = s.el <= 0 ? 'below the horizon' : s.el < 15 ? `low, ${Math.round(s.el)}° up` : s.el < 45 ? `${Math.round(s.el)}° up` : `high, ${Math.round(s.el)}° up`;
  const what = {
    left: 'Left windows get direct sun. Right side is shaded.', right: 'Right windows get direct sun. Left side is shaded.',
    ahead: s.el < 20 ? 'Low sun through the windscreen — glare for the driver.' : 'Sun through the windscreen; both sides fairly shaded.',
    behind: 'Sun through the rear glass; both sides fairly shaded.', overhead: 'Sun nearly overhead; the roof takes it.', night: 'Dark. No sun to worry about.' }[s.cls];
  $('readout').innerHTML = `<div class="side" style="color:${c.color}">${c.label}</div><div>${what}</div>
    <dl><dt>Sun height</dt><dd>${height}</dd><dt>Sun direction</dt><dd>${compass(s.az)} (${Math.round(s.az)}°)</dd><dt>Car heading</dt><dd>${compass(s.heading)} (${Math.round(s.heading)}°)</dd></dl>`;
  const day = dayInfo(s);
  if (sky) { if (day.changed) sky.setArc(day.points, day.marks); sky.update(s); }
  if (space) space.update(s);
  const ex = explain(s, day);
  const cap = $('caption');
  cap.innerHTML = `<b><span class="t">${fmtTime(s.ms)}</span>${esc(ex.title)}</b><span>${esc(ex.short)}</span>${state.whyOpen ? `<span class="why">${ex.lines.map(esc).join(' ')}</span>` : ''}<button type="button" class="why-btn" id="whyBtn">${state.whyOpen ? 'Less' : 'Why?'}</button>`;
  cap.hidden = false;
  if (state.lastCls && state.lastCls !== s.cls && playing) { cap.classList.remove('flash'); void cap.offsetWidth; cap.classList.add('flash'); }
  state.lastCls = s.cls;
}

// today's sun path at the car's position (recomputed when the day changes or the car moves ~15 km)
let dayCache = null;
state.whyOpen = !matchMedia('(max-width:900px)').matches;
$('caption').addEventListener('click', e => { if (e.target.id === 'whyBtn') { state.whyOpen = !state.whyOpen; if (state.res) setIndex(state.idx); } });
function dayInfo(s) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: state.tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(s.ms).split('-').map(Number);
  const key = parts.join('-');
  const moved = dayCache ? Math.hypot(s.lat - dayCache.lat, (s.lon - dayCache.lon) * Math.cos(s.lat * Math.PI / 180)) * 111 : 1e9;
  if (dayCache && dayCache.key === key && moved < 15) { dayCache.changed = false; return dayCache; }
  const start = zonedToUtc(parts[0], parts[1], parts[2], 0, 0, state.tz);
  const points = []; let maxEl = -90, noon = null, rise = null, set = null, prev = null;
  for (let m = 0; m <= 1440; m += 6) {
    const t = start + m * 60000, p = sunPosition(t, s.lat, s.lon), pt = { ...p, t };
    points.push(pt);
    if (p.el > maxEl) { maxEl = p.el; noon = pt; }
    if (prev && prev.el <= 0 && p.el > 0) rise = pt;
    if (prev && prev.el > 0 && p.el <= 0) set = prev;
    prev = pt;
  }
  const marks = [];
  if (rise) marks.push({ az: rise.az, el: 0, text: `Sunrise ${fmtTime(rise.t)}` });
  if (set) marks.push({ az: set.az, el: 0, text: `Sunset ${fmtTime(set.t)}` });
  if (noon && maxEl > 0) marks.push({ az: noon.az, el: maxEl, text: `Midday ${Math.round(maxEl)}° up` });
  const decl = subsolarPoint(noon ? noon.t : start).lat;
  dayCache = { key, lat: s.lat, lon: s.lon, points, marks, maxEl, decl, month: parts[1] - 1, changed: true };
  return dayCache;
}
$('slider').addEventListener('input', e => { stopPlay(); setIndex(+e.target.value); });

let playing = null;
function stopPlay() { if (playing) { cancelAnimationFrame(playing); playing = null; $('playIcon').setAttribute('d', 'M8 5v14l11-7z'); $('playLabel').textContent = 'Simulate'; } }
$('playBtn').addEventListener('click', () => {
  if (playing) return stopPlay();
  if (state.view !== 'sky' && state.view !== 'space') setView('sky');
  const n = state.res.samples.length; if (state.idx >= n - 1) state.idx = 0;
  // whole trip in 20–45 s: slow enough to read the captions
  const dur = Math.min(45000, Math.max(20000, n * 90)) * (n - 1 - state.idx) / Math.max(1, n - 1); const startIdx = state.idx; const t0 = performance.now();
  $('playIcon').setAttribute('d', 'M7 5h4v14H7zM13 5h4v14h-4z'); $('playLabel').textContent = 'Pause';
  if (matchMedia('(max-width:900px)').matches) window.scrollTo({ top: 0, behavior: 'smooth' });
  const step = now => {
    const i = Math.min(n - 1, Math.max(startIdx, Math.round(startIdx + Math.max(0, now - t0) / Math.max(1, dur) * (n - 1 - startIdx))));
    $('slider').value = i; setIndex(i);
    if (i < n - 1) playing = requestAnimationFrame(step); else stopPlay();
  };
  playing = requestAnimationFrame(step);
});

// car seen from above; ahead is up, the sun sits around it at its relative bearing
function drawCar(s) {
  const night = s.el <= 0, r = night ? 0 : 92 * (1 - Math.max(0, s.el) / 110);
  const a = s.rel * Math.PI / 180, sx = Math.sin(a) * r, sy = -Math.cos(a) * r;
  const lit = s.cls === 'left' ? 'L' : s.cls === 'right' ? 'R' : '';
  const sunC = '#ffb238', shadeC = '#5aa9e6', winL = lit === 'L' ? sunC : shadeC, winR = lit === 'R' ? sunC : shadeC;
  const dx = state.driverRight ? 11 : -11;
  $('carView').innerHTML = `
    <circle r="100" fill="none" stroke="currentColor" stroke-opacity=".12" stroke-dasharray="3 5"/>
    <text y="-100" dy="-2" text-anchor="middle" font-size="11" fill="currentColor" opacity=".55">AHEAD</text>
    <text x="-74" y="4" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor" opacity=".7">LEFT</text>
    <text x="74" y="4" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor" opacity=".7">RIGHT</text>
    ${!night && lit ? `<polygon points="${lit === 'R' ? '-26,-38 -26,40 -60,52 -60,-50' : '26,-38 26,40 60,52 60,-50'}" fill="#5aa9e6" opacity=".18"/>` : ''}
    <rect x="-27" y="-52" width="54" height="104" rx="17" fill="#e9eef5" stroke="#1d2b3d" stroke-width="2.5"/>
    <path d="M-21 -30 Q0 -40 21 -30 L18 -16 Q0 -21 -18 -16Z" fill="${s.cls === 'ahead' ? sunC : '#9fc4ea'}"/>
    <path d="M-19 30 Q0 37 19 30 L17 20 Q0 24 -17 20Z" fill="${s.cls === 'behind' ? sunC : '#9fc4ea'}"/>
    <rect x="-26" y="-12" width="5" height="28" rx="2" fill="${winL}"/><rect x="21" y="-12" width="5" height="28" rx="2" fill="${winR}"/>
    <circle cx="${dx}" cy="-6" r="6" fill="#1d2b3d"/><text x="${dx}" y="-3" font-size="8" text-anchor="middle" fill="#fff" font-weight="700">D</text>
    ${night ? `<path d="M0 -84 a12 12 0 1 0 12 14 a9 9 0 1 1 -12 -14z" fill="#c9d6ea" opacity=".8"/>`
      : `<line x1="${sx}" y1="${sy}" x2="${sx * 0.35}" y2="${sy * 0.35}" stroke="${sunC}" stroke-width="3" stroke-dasharray="2 5" stroke-linecap="round"/>
         <circle cx="${sx}" cy="${sy}" r="13" fill="${sunC}"/><circle cx="${sx}" cy="${sy}" r="19" fill="${sunC}" opacity=".25"/>`}`;
}

// ---------- 2D map (Leaflet + OpenStreetMap tiles) ----------
let map, mapLayer, mapCar;
function drawMap(fit) {
  if (!map) {
    map = L.map('map', { zoomControl: false, attributionControl: true });
    L.control.zoom({ position: 'topleft' }).addTo(map);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap contributors' }).addTo(map);
    fit = true;
  }
  if (mapLayer) mapLayer.remove();
  mapLayer = L.layerGroup().addTo(map);
  const { track, res } = state; const c = track.coords;
  let seg = [[c[0][1], c[0][0]]], cls = res.samples[0].cls;
  const flush = () => { if (seg.length > 1) L.polyline(seg, { color: CLASSES[cls].color, weight: 6, opacity: 0.95 }).addTo(mapLayer); };
  for (let i = 1; i < c.length; i++) {
    const k = res.samples[Math.min(res.samples.length - 1, Math.floor(track.cumT[i] / 60))].cls;
    seg.push([c[i][1], c[i][0]]);
    if (k !== cls) { flush(); seg = [[c[i][1], c[i][0]]]; cls = k; }
  }
  flush();
  L.circleMarker([c[0][1], c[0][0]], { radius: 8, color: '#fff', weight: 3, fillColor: '#30d678', fillOpacity: 1 }).bindTooltip('Start').addTo(mapLayer);
  L.circleMarker([c[c.length - 1][1], c[c.length - 1][0]], { radius: 8, color: '#fff', weight: 3, fillColor: '#ff4860', fillOpacity: 1 }).bindTooltip('End').addTo(mapLayer);
  const s = res.samples[state.idx];
  mapCar = L.circleMarker([s.lat, s.lon], { radius: 9, color: '#0b1d33', weight: 3, fillColor: '#78c8ff', fillOpacity: 1 }).addTo(mapLayer);
  state.mapStale = false;
  if (fit) map.fitBounds(L.latLngBounds(c.map(p => [p[1], p[0]])), { padding: [30, 30] });
}

let sky = null, space = null;
function setView(v) {
  state.view = v;
  document.querySelectorAll('.seg button').forEach(x => x.setAttribute('aria-selected', String(x.dataset.view === v)));
  $('globe').hidden = v !== 'globe'; $('map').hidden = v !== 'map'; $('sky').hidden = v !== 'sky'; $('space').hidden = v !== 'space';
  document.querySelectorAll('.gm').forEach(b => { b.hidden = v === 'sky' || v === 'space'; });
  document.querySelectorAll('.sk').forEach(b => { b.hidden = v !== 'sky'; });
  document.querySelectorAll('.sp').forEach(b => { b.hidden = v !== 'space'; });
  $('spaceNote').hidden = v !== 'space';
  if (v === 'space' && state.res) {
    if (!space) { space = new SpaceView($('space')); space.onModeChange = m => { $('wideBtn').setAttribute('aria-pressed', String(m === 'wide')); $('placeBtn').setAttribute('aria-pressed', String(m === 'place')); }; }
    space.resize(); if (state.routePts) space.setRoute(state.routePts); space.update(state.res.samples[state.idx]);
  }
  $('stage').classList.toggle('on-map', v === 'map');
  if (v === 'sky' && state.res) {
    if (!sky) { sky = new SkyDome($('sky')); sky.onFollowChange = on => $('behindBtn').setAttribute('aria-pressed', String(on)); }
    sky.resize(); const s = state.res.samples[state.idx]; const d = dayInfo(s); sky.setArc(d.points, d.marks); sky.update(s);
  }
  if (v === 'map' && state.res) { const first = !map; drawMap(first || state.mapStale); map.invalidateSize(); }
}
document.querySelector('.seg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setView(b.dataset.view); });
$('behindBtn').addEventListener('click', () => { sky?.setFollow(true); $('behindBtn').setAttribute('aria-pressed', 'true'); });
$('northBtn').addEventListener('click', () => { sky?.northUp(); $('behindBtn').setAttribute('aria-pressed', 'false'); });
$('wideBtn').addEventListener('click', () => { space?.setMode('wide'); space?.onModeChange('wide'); });
$('placeBtn').addEventListener('click', () => { space?.setMode('place'); space?.onModeChange('place'); });

// "Show me at" a clock time during the trip
$('atForm').addEventListener('submit', e => {
  e.preventDefault(); stopPlay();
  const v = $('atInput').value; const msg = $('atMsg'); msg.hidden = true;
  if (!v || !state.res) return;
  const [h, m] = v.split(':').map(Number); const smp = state.res.samples;
  const fmtHM = ms => new Intl.DateTimeFormat('en-GB', { timeZone: state.tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms).split(':').map(Number);
  const target = h * 60 + m;
  // first minute of the trip whose local clock matches (handles trips past midnight)
  let best = -1, bestDiff = 1e9;
  smp.forEach((s, i) => { const [hh, mm] = fmtHM(s.ms); const d = Math.abs(hh * 60 + mm - target); if (d < bestDiff) { bestDiff = d; best = i; } });
  if (bestDiff > 2) {
    const [h0, m0] = fmtHM(smp[0].ms), [h1, m1] = fmtHM(smp[smp.length - 1].ms);
    const before = target < h0 * 60 + m0 && h1 * 60 + m1 > h0 * 60 + m0;
    best = before ? 0 : smp.length - 1;
    msg.textContent = `That time is outside this trip (${fmtTime(smp[0].ms)} – ${fmtTime(smp[smp.length - 1].ms)}), so showing the ${best === 0 ? 'start' : 'end'}.`; msg.hidden = false;
  }
  $('slider').value = best; setIndex(best);
  if (state.view !== 'sky' && state.view !== 'space') setView('sky');
  if (matchMedia('(max-width:900px)').matches) window.scrollTo({ top: 0, behavior: 'smooth' });
});
$('fitBtn').addEventListener('click', () => { if (state.view === 'globe') globe.fitRoute(); else if (map) map.fitBounds(L.latLngBounds(state.track.coords.map(p => [p[1], p[0]])), { padding: [30, 30] }); });
$('carBtn').addEventListener('click', () => { const s = state.res.samples[state.idx]; if (state.view === 'globe') globe.focusCar(); else if (map) map.setView([s.lat, s.lon], Math.max(map.getZoom(), 12)); });

// ---------- pick a spot on the map ----------
let pickMap = null, pickKey = 'from';
document.querySelectorAll('.pin-btn').forEach(b => b.addEventListener('click', () => openPicker(b.dataset.for)));
function openPicker(key) {
  pickKey = key; $('picker').hidden = false;
  $('pickTitle').textContent = key === 'from' ? 'Put the pin on where you start' : 'Put the pin on where you are going';
  const other = state[key === 'from' ? 'to' : 'from'];
  const here = state[key] || other;
  if (!pickMap) {
    pickMap = L.map('pickMap', { zoomControl: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap contributors' }).addTo(pickMap);
    pickMap.on('click', e => pickMap.panTo(e.latlng));
  }
  setTimeout(() => {
    pickMap.invalidateSize();
    if (here) pickMap.setView([here.lat, here.lon], state[key] ? 16 : 12);
    else {
      pickMap.setView([22.5726, 88.3639], 11);
      navigator.geolocation?.getCurrentPosition(p => pickMap.setView([p.coords.latitude, p.coords.longitude], 16), () => {}, { timeout: 8000 });
    }
  }, 30);
}
$('pickClose').addEventListener('click', () => { $('picker').hidden = true; });
$('pickUse').addEventListener('click', async () => {
  const c = pickMap.getCenter(); const btn = $('pickUse'); btn.disabled = true;
  let name = `Pinned spot (${c.lat.toFixed(4)}, ${c.lng.toFixed(4)})`, cc = '';
  try { // friendly name for the spot, if a free lookup answers quickly
    const r = await fetchT(`https://photon.komoot.io/reverse?lat=${c.lat}&lon=${c.lng}&lang=en`, 5000);
    const p = (await r.json()).features?.[0]?.properties;
    if (p) { cc = (p.countrycode || '').toLowerCase(); const near = p.name || p.street || p.district || p.city; if (near) name = `Pin near ${near}${p.city && p.city !== near ? ', ' + p.city : ''}`; }
  } catch { /* keep the coordinates as the name */ }
  setPlace(pickKey, { name, lat: c.lat, lon: c.lng, cc }); clearTripTime();
  btn.disabled = false; $('picker').hidden = true;
});

// ---------- Android app: offer an update when a newer app file exists ----------
(async () => {
  const m = navigator.userAgent.match(/SunSideApp\/([\d.]+)/); if (!m) return;
  document.documentElement.classList.add('in-app');
  try {
    const v = await (await fetch('version.json', { cache: 'no-store' })).json();
    const older = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0); } return false; };
    if (older(m[1], v.app)) {
      const bar = document.createElement('a'); bar.className = 'update-bar'; bar.href = v.apk;
      bar.textContent = 'New version of the SunSide app – Update now'; document.body.prepend(bar);
    }
  } catch { /* offline or no version file */ }
})();
