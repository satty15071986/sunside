// Night Sky page: wires the time/place controls, the sky and space views and the panel.
import * as THREE from 'three';
import { SkyView } from './astrosky.js';
import { SpaceView } from './astrospace.js';
import { HorizonView } from './astrohorizon.js';
import { bodiesAt, eqjToHor, raDecToHor, moonInfo, moonLitAngle, venusInfo, riseSet, sunCross, spaceAt, dirWord, dirShort, heightWord, litWord, moonHidden, zonedToUtc, POLARIS, PATTERNS, patternSky, patternCentre, BODIES, targetHor, dayPath, crossings } from './astro-core.js';
import { VERSION } from './version.js';

const $ = id => document.getElementById(id);
$('ver').textContent = VERSION;
const RAD = Math.PI / 180;
const DEF = { lat: 22.5726, lon: 88.3639, name: 'Kolkata' };
let saved = null; try { saved = JSON.parse(localStorage.getItem('sunside-sky') || 'null'); } catch { /* ignore */ }
const st = { ...(saved || DEF), ms: Date.now(), live: true, view: 'sky', playing: false, lim: +(saved?.lim || 2.8) };
$('skyQ').value = String(st.lim);
const tzOf = () => { try { return tzlookup(st.lat, st.lon); } catch { return Intl.DateTimeFormat().resolvedOptions().timeZone; } };
let tz = tzOf();
const fmt = (ms, o) => new Intl.DateTimeFormat('en-IN', { timeZone: tz, ...o }).format(new Date(ms));
const dayNum = ms => Date.parse(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms))) / 86400000;
const hm = ms => {
  if (ms == null) return '—';
  const t = fmt(ms, { hour: 'numeric', minute: '2-digit' }), d = Math.round(dayNum(ms) - dayNum(st.ms));
  return d === 0 ? t : d === 1 ? t + ' tomorrow' : d === -1 ? t + ' yesterday' : t + ' ' + fmt(ms, { weekday: 'short' });
};
const dayHm = ms => ms == null ? '—' : fmt(ms, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

const sky = new SkyView($('sky'));
let space = null, horizon = null;
const skyData = await (await fetch('data/sky.json')).json();
sky.setData(skyData); sky.setLimit(st.lim); sky.setLines(true);

// ---------------- place ----------------
function setPlace(p) {
  Object.assign(st, p); tz = tzOf();
  $('placeName').textContent = `${st.name} · ${Math.abs(st.lat).toFixed(2)}°${st.lat >= 0 ? 'N' : 'S'}, ${Math.abs(st.lon).toFixed(2)}°${st.lon >= 0 ? 'E' : 'W'}`;
  $('latInput').value = st.lat.toFixed(4); $('lonInput').value = st.lon.toFixed(4);
  try { localStorage.setItem('sunside-sky', JSON.stringify({ lat: st.lat, lon: st.lon, name: st.name, lim: st.lim })); } catch { /* ignore */ }
  cache.key = null; render(true);
}
$('locBtn').addEventListener('click', () => {
  if (!navigator.geolocation) return caption('Location is not available on this device.');
  caption('Finding where you are…');
  navigator.geolocation.getCurrentPosition(async p => {
    const lat = p.coords.latitude, lon = p.coords.longitude; let name = 'My location';
    setPlace({ lat, lon, name });
    try { const r = await (await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lon}&lang=en`)).json(); const pr = r.features?.[0]?.properties; if (pr) { name = pr.name || pr.district || pr.city || name; if (pr.city && pr.city !== name) name += ', ' + pr.city; setPlace({ lat, lon, name }); } } catch { /* keep generic name */ }
    hideCaption();
  }, () => caption('Could not get your location. Type latitude and longitude instead.'), { enableHighAccuracy: false, timeout: 12000 });
});
$('llBtn').addEventListener('click', () => {
  const lat = +$('latInput').value, lon = +$('lonInput').value;
  if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return caption('Latitude must be −90…90 and longitude −180…180.');
  setPlace({ lat, lon, name: 'Custom place' });
});

// ---------------- time ----------------
function syncInputs() {
  if (document.activeElement === $('dateInput') || document.activeElement === $('timeInput')) return;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(st.ms)).map(x => [x.type, x.value]));
  $('dateInput').value = `${p.year}-${p.month}-${p.day}`; $('timeInput').value = `${p.hour}:${p.minute}`;
}
function fromInputs() {
  const d = $('dateInput').value, t = $('timeInput').value; if (!d || !t) return;
  const [y, mo, da] = d.split('-').map(Number), [h, mi] = t.split(':').map(Number);
  setLive(false); st.ms = zonedToUtc(y, mo, da, h, mi, tz); render(true);
}
$('dateInput').addEventListener('change', fromInputs); $('timeInput').addEventListener('change', fromInputs);
function setLive(on) { st.live = on; $('nowBtn').setAttribute('aria-pressed', String(on)); }
$('nowBtn').addEventListener('click', () => { stop(); setLive(true); st.ms = Date.now(); render(true); });
document.querySelectorAll('[data-step]').forEach(b => b.addEventListener('click', () => { setLive(false); st.ms += +b.dataset.step * 60000; render(true); }));
setInterval(() => { if (st.live && !st.playing) { st.ms = Date.now(); render(false); } }, 15000);

let last = 0;
function playLoop(t) {
  if (!st.playing) return;
  if (last) st.ms += (t - last) / 1000 * +$('speedSel').value * 3600000;
  last = t; render(false); requestAnimationFrame(playLoop);
}
function stop() { st.playing = false; $('playLabel').textContent = 'Play the night'; $('playIcon').setAttribute('d', 'M8 5v14l11-7z'); }
$('playBtn').addEventListener('click', () => {
  if (st.playing) return stop();
  setLive(false); st.playing = true; last = 0;
  $('playLabel').textContent = 'Pause'; $('playIcon').setAttribute('d', 'M7 5h4v14H7zM13 5h4v14h-4z');
  requestAnimationFrame(playLoop);
});

// ---------------- views ----------------
// Space ↔ Horizon keep one camera: Horizon is the close-up of you, Space is the same camera pulled back.
// Leaving Space, the camera first dives down to you; arriving in Space, it starts at you and pulls back.
let flying = false;
function setView(v) {
  if (flying || v === st.view) return;
  const from = st.view;
  if (from === 'space' && v === 'horizon' && space) {
    flying = true;
    space.flyIn(az => { flying = false; showView(v); if (Number.isFinite(az) && horizon) horizon.aim(az); });
    setTimeout(() => { if (flying) { flying = false; showView(v); } }, 4000); // never leave the tabs stuck if a flight is interrupted
    return;
  }
  const az = from === 'horizon' && v === 'space' && horizon ? horizon.heading() : null;
  showView(v);
  if (Number.isFinite(az)) space.flyOut(az);
}
function showView(v) {
  st.view = v;
  document.querySelectorAll('.seg button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.view === v)));
  $('sky').hidden = v !== 'sky'; $('space').hidden = v !== 'space'; spaceNoteShow(); $('horizon').hidden = v !== 'horizon';
  document.querySelectorAll('.hz').forEach(e => { e.hidden = v !== 'horizon'; }); $('stage').classList.toggle('hz-on', v === 'horizon');
  if (v === 'horizon' && !horizon) { horizon = new HorizonView($('horizon')); hzStrip(); }
  if (v === 'horizon') horizon.resize();
  document.querySelectorAll('.sk').forEach(e => { e.hidden = v !== 'sky'; });
  document.querySelectorAll('.sp').forEach(e => { e.hidden = v !== 'space'; });
  if (v === 'space' && !space) { space = new SpaceView($('space')); space.onModeChange = m => setSpaceMode(m, true); space.onFly = on => { $('spaceNote').style.visibility = $('spaceNoteTools').style.visibility = on ? 'hidden' : ''; }; }
  if (v === 'space') { space.resize(); } else sky.resize();
  if (v !== 'sky' && sky.compass) setCompass(false);
  hideCaption(); render(true);
  if (v === 'horizon') hzFocus(hz.focus, true);
  hzInfoShow();
}
// Space note: folded to an "ⓘ Info" button by default; remembered on the phone.
let snOpen = false; try { snOpen = localStorage.getItem('akash-spacenote') === 'open'; } catch { /* ignore */ }
function spaceNoteShow(open) {
  if (open != null) { snOpen = open; try { localStorage.setItem('akash-spacenote', open ? 'open' : 'closed'); } catch { /* ignore */ } }
  const on = st.view === 'space'; $('spaceNote').hidden = !on || !snOpen; $('spaceNoteTools').hidden = !on || snOpen;
}
$('spaceNoteClose').addEventListener('click', () => spaceNoteShow(false));
$('spaceNoteOpen').addEventListener('click', () => spaceNoteShow(true));
// The info note can be folded away so it does not cover the view; "ⓘ Info" brings it back.
function hzInfoShow(open) {
  if (open != null) { hz.infoClosed = !open; hzSave(); }
  const on = st.view === 'horizon'; $('hzInfo').hidden = !on || hz.infoClosed; $('hzInfoOpen').hidden = !on || !hz.infoClosed;
}
$('hzInfoTxt').addEventListener('click', () => $('hzCard').scrollIntoView({ behavior: 'smooth', block: 'start' }));
$('hzInfoClose').addEventListener('click', () => hzInfoShow(false));
$('hzInfoOpen').addEventListener('click', () => hzInfoShow(true));
$('hzReset').addEventListener('click', () => { const t = hzTarget(hz.focus); if (t && horizon) horizon.aim(hzNow(t).az); });
document.querySelectorAll('.seg button').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
const SPACE_BTNS = { wide: 'wideBtn', close: 'closeBtn', saptarshi: 'saptBtn', orion: 'orionBtn' };
const PAT_SHORT = {
  saptarshi: 'Seven rishis. The dashed line from Pulaha through Kratu points to the North Star.',
  orion: 'Find the 3 belt stars first: orange Betelgeuse above them, blue-white Rigel below.',
};
const PAT_FACTS = {
  saptarshi: 'Seven rishis: Kratu (Dubhe), Pulaha (Merak), Pulastya (Phecda), Atri (Megrez), Angiras (Alioth), Vasishtha (Mizar) and Marichi (Alkaid). Look closely at Vasishtha: the faint star touching it is Arundhati — a classic eyesight test. Draw a line from Pulaha through Kratu and carry it on about five times that gap: it lands on the North Star.',
  orion: 'Kalpurush, the hunter. Find the three stars in a row (his belt) first. Above it: orange-red Betelgeuse (Ardra nakshatra), a dying giant star. Below it: blue-white Rigel. Follow the belt down-left to Sirius, the brightest star. Best in winter evenings: in June it is behind the Sun.',
};
function setSpaceMode(m, fromUser) {
  for (const [k, id] of Object.entries(SPACE_BTNS)) $(id).setAttribute('aria-pressed', String(m === k));
  if (!fromUser) space.setMode(m);
  if (PATTERNS[m] && !fromUser) { const p = PATTERNS[m], sp = cache.space?.patterns?.[m]; caption(`<b>${p.name} (${p.en}, ${p.bn})</b><span>${sp && sp.sunSep < 25 ? 'Behind the Sun as seen from Earth right now, so hidden in daylight. ' : ''}${PAT_SHORT[m]} More in “In space right now” below.</span>`); }
  else if (!fromUser) hideCaption();
}
for (const [k, id] of Object.entries(SPACE_BTNS)) $(id).addEventListener('click', () => setSpaceMode(k));
$('linesBtn').addEventListener('click', () => { const on = $('linesBtn').getAttribute('aria-pressed') !== 'true'; $('linesBtn').setAttribute('aria-pressed', String(on)); sky.setLines(on); });
$('zoomIn').addEventListener('click', () => sky.zoom(0.8)); $('zoomOut').addEventListener('click', () => sky.zoom(1.25));
$('skyQ').addEventListener('change', () => { st.lim = +$('skyQ').value; sky.setLimit(st.lim); setPlace({}); });

// ---------------- compass ("point phone") ----------------
const q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)), zee = new THREE.Vector3(0, 0, 1);
let gotOrient = false;
function onOrient(e) {
  let alpha = e.alpha;
  if (typeof e.webkitCompassHeading === 'number') alpha = 360 - e.webkitCompassHeading;
  else if (e.type === 'deviceorientation' && !e.absolute) return;
  if (alpha == null || e.beta == null) return;
  gotOrient = true;
  const orient = (screen.orientation?.angle ?? window.orientation ?? 0) * RAD;
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(e.beta * RAD, alpha * RAD, -e.gamma * RAD, 'YXZ'));
  q.multiply(q1).multiply(new THREE.Quaternion().setFromAxisAngle(zee, -orient));
  sky.setOrientationQuat(q);
}
const evName = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
async function setCompass(on) {
  if (on) {
    try { if (typeof DeviceOrientationEvent?.requestPermission === 'function' && await DeviceOrientationEvent.requestPermission() !== 'granted') return caption('Compass permission was not given.'); } catch { /* not iOS */ }
    gotOrient = false; window.addEventListener(evName, onOrient, true);
    sky.setCompass(true); sky.fov = 70; sky.resize();
    caption('<b>Point your phone at the sky</b>Hold it up like a camera. If directions look off, wave the phone in a figure-of-eight to calibrate the compass, and keep away from metal railings.');
    setTimeout(() => { if (sky.compass && !gotOrient) { setCompass(false); caption('This device did not send compass readings, so "Point phone" cannot work here. Drag the sky with your finger instead.'); } }, 2500);
  } else {
    window.removeEventListener(evName, onOrient, true);
    if (sky.compass) { const v = sky.view(); sky.az = v.az; sky.alt = Math.max(-10, Math.min(90, v.alt)); }
    sky.setCompass(false);
  }
  $('compassBtn').setAttribute('aria-pressed', String(on));
}
$('compassBtn').addEventListener('click', () => setCompass($('compassBtn').getAttribute('aria-pressed') !== 'true'));

// ---------------- caption ----------------
function caption(html) { const c = $('caption'); c.innerHTML = html + '<button type="button" class="why-btn" id="capX">Close</button>'; c.hidden = false; $('capX').onclick = hideCaption; }
function hideCaption() { $('caption').hidden = true; }

const FACTS = {
  Sun: 'Our star. 150 million km away; its light takes about 8⅓ minutes to reach you. Never look at it directly.',
  Moon: 'About 384,000 km away. Its bright edge always faces the Sun. It rises about 50 minutes later each day.',
  Mercury: 'The closest planet to the Sun. Always low in twilight, so it is hard to spot.',
  Venus: 'The brightest thing in the night sky after the Moon. Clouds reflect sunlight, so it shines steadily without twinkling.',
  Mars: 'The red planet: look for a steady orange-red dot.',
  Jupiter: 'The biggest planet. Very bright and steady, often mistaken for a star; binoculars show its four big moons.',
  Saturn: 'A steady pale-yellow dot. A small telescope shows the rings.',
  Polaris: 'The North Star. It sits almost on the line of Earth\'s axis, so it stays put while every other star circles around it. Its height above the horizon equals your latitude.',
  Sirius: 'The brightest star in the night sky, in the Great Dog. It twinkles in many colours when low.',
};
const nameOfStar = i => skyData.names.find(n => n[0] === i);
sky.onPick = hit => {
  if (!hit) return caption('<b>Empty patch of sky</b>Nothing bright enough to see from your sky there. Try “Show every star” in the panel to see fainter stars.');
  if (hit.body) {
    const b = hit.body, up = b.alt > 0;
    let extra = '';
    if (b.key === 'Moon') { const mi = cache.moon; extra = ` ${mi.name}, ${Math.round(mi.frac * 100)}% lit.`; if (moonHidden(b, cache.bodies[0])) extra += ' Too close to the Sun to see: its lit side faces away from us. Look low in the west just after sunset in a day or two for a thin crescent.'; }
    if (b.key === 'Venus') { const vi = venusInfo(st.ms); extra = ` ${Math.round(b.frac * 100)}% lit (needs binoculars to see the shape). ${vi.side === 'morning' ? 'Morning star now: rises before the Sun.' : 'Evening star now: sets after the Sun.'}`; }
    caption(`<b>${b.name}${b.kind === 'planet' ? ' (planet)' : ''}</b><span>${dirWord(b.az)} (${Math.round(b.az)}°), ${heightWord(b.alt)}${up ? '' : ' — not visible now'}.${extra}</span><span class="why">${FACTS[b.key] || ''}</span>`);
  } else {
    const n = nameOfStar(hit.star), [ra, dec, mag] = skyData.stars[hit.star];
    const title = n ? `${n[1]} (star in ${skyData.conName[n[2]] || n[2]})` : 'A star';
    const isPol = Math.abs(ra - POLARIS.ra) < 0.01;
    caption(`<b>${title}</b><span>${dirWord(hit.hor.az)} (${Math.round(hit.hor.az)}°), ${heightWord(hit.hor.alt)}. Brightness ${mag.toFixed(1)} (smaller = brighter; Venus is −4, the faintest you see in a city ≈ 3).</span><span class="why">${isPol ? FACTS.Polaris : n && FACTS[n[1]] ? FACTS[n[1]] : 'Stars twinkle because their tiny point of light is jiggled by moving air.'}</span>`);
    void dec;
  }
};

// ---------------- horizon view ----------------
// Ids: 'b:<body>', 'p:<pattern>', 's:<named star>'. The user picks which ones to show (kept on this device).
const INDIAN = { Sirius: 'Lubdhak', Canopus: 'Agastya', Arcturus: 'Swati', Spica: 'Chitra', Antares: 'Jyeshtha', Regulus: 'Magha', Aldebaran: 'Rohini', Vega: 'Abhijit', Pollux: 'Punarvasu', Altair: 'Shravana', Betelgeuse: 'Ardra', Polaris: 'Dhruva' };
const hz = { ids: ['b:Sun', 'b:Moon', 'b:Venus', 's:Polaris', 'p:orion', 'p:saptarshi'], focus: 'p:saptarshi', cache: {} };
try { const h = JSON.parse(localStorage.getItem('akash-horizon') || 'null'); if (h?.ids?.length) Object.assign(hz, { ids: h.ids, focus: h.focus, infoClosed: !!h.infoClosed }); } catch { /* ignore */ }
const hzSave = () => { try { localStorage.setItem('akash-horizon', JSON.stringify({ ids: hz.ids, focus: hz.focus, infoClosed: !!hz.infoClosed })); } catch { /* ignore */ } };
function hzTarget(id) {
  const k = id[0], v = id.slice(2);
  if (k === 'b') { const b = BODIES.find(x => x.key === v); return b && { id, name: b.name, color: b.color, tg: { kind: 'body', key: v } }; }
  if (k === 'p') { const p = PATTERNS[v]; if (!p) return null; const c = patternCentre(v); return { id, name: p.name, color: p.color, tg: { kind: 'star', ra: c.ra, dec: c.dec }, pattern: v }; }
  const n = skyData.names.find(x => x[1] === v); if (!n) return null;
  const [ra, dec, mag] = skyData.stars[n[0]];
  return { id, name: INDIAN[v] ? `${v} (${INDIAN[v]})` : v, short: v, color: v === 'Polaris' ? '#ffd77a' : '#cfe0ff', tg: { kind: 'star', ra, dec }, mag };
}
function hzStrip() {
  const ts = hz.ids.map(hzTarget).filter(Boolean);
  const opt = (id, t) => hz.ids.includes(id) ? '' : `<option value="${id}">${t}</option>`;
  const stars = skyData.names.map(n => n[1]).sort();
  $('hzStrip').innerHTML = ts.map(t => {
    const h = hzNow(t);
    return `<button type="button" class="chip" data-id="${t.id}" aria-pressed="${t.id === hz.focus}"><i style="background:${t.color}"></i>${t.short || t.name}<small>${h.alt > 0 ? 'up' : 'below'}</small>${t.id === hz.focus && ts.length > 1 ? '<span class="x" role="button" aria-label="Remove" data-x="1">✕</span>' : ''}</button>`;
  }).join('') + (ts.length < 10 ? `<select id="hzAdd" aria-label="Add to horizon view"><option value="">+ Add</option>
    <optgroup label="Sun, Moon, planets">${BODIES.map(b => opt('b:' + b.key, b.name)).join('')}</optgroup>
    <optgroup label="Star patterns">${Object.entries(PATTERNS).map(([k, p]) => opt('p:' + k, `${p.name} (${p.en})`)).join('')}</optgroup>
    <optgroup label="Bright stars">${stars.map(n => opt('s:' + n, INDIAN[n] ? `${n} (${INDIAN[n]})` : n)).join('')}</optgroup></select>` : '');
  $('hzStrip').querySelector('[aria-pressed=true]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  $('hzAdd')?.addEventListener('change', e => { const id = e.target.value; if (!id) return; hz.ids.push(id); hzFocus(id); });
}
$('hzStrip').addEventListener('click', e => {
  const b = e.target.closest('.chip'); if (!b) return;
  if (e.target.dataset.x) { hz.ids = hz.ids.filter(x => x !== b.dataset.id); hzFocus(hz.ids[hz.ids.length - 1]); return; }
  hzFocus(b.dataset.id);
});
const hzNow = t => t.tg.kind === 'body' ? cache.bodies.find(b => b.key === t.tg.key) : raDecToHor(cache.rot, t.tg.ra, t.tg.dec);
function hzFocus(id, quiet) {
  if (!hz.ids.includes(id)) id = hz.ids[0];
  hz.focus = id; hzSave(); hzStrip();
  const t = hzTarget(id); if (!t || !horizon) return;
  horizon.aim(hzNow(t).az); hzRender(); hzExplain(t); void quiet;
}
// Daily circle and rise/set for the focused object, recomputed every 10 minutes of app time.
function hzPathInfo(t) {
  const key = `${t.id}|${Math.floor(st.ms / 600000)}|${st.lat}|${st.lon}`;
  if (hz.cache.key !== key) {
    const cr = crossings(t.tg, st.ms, st.lat, st.lon);
    if (cr.rise) { cr.riseAz = targetHor(t.tg, cr.rise, st.lat, st.lon).az; cr.riseTxt = hm(cr.rise); }
    if (cr.set) { cr.setAz = targetHor(t.tg, cr.set, st.lat, st.lon).az; cr.setTxt = hm(cr.set); }
    hz.cache = { key, path: dayPath(t.tg, st.ms, st.lat, st.lon), cr };
  }
  return hz.cache;
}
function hzRender() {
  horizon.setPlace(st.lat);
  const items = hz.ids.map(hzTarget).filter(Boolean).map(t => {
    const h = hzNow(t), it = { id: t.id, name: t.short || t.name, color: t.color, az: h.az, alt: h.alt, focus: t.id === hz.focus };
    if (t.pattern) { const p = PATTERNS[t.pattern]; it.stars = p.stars.map(s => ({ ...raDecToHor(cache.rot, s[2], s[3]), mag: s[4] })); it.lines = p.lines; }
    return it;
  });
  horizon.update(items);
  const f = hzTarget(hz.focus);
  if (f) { const pi = hzPathInfo(f); horizon.setPath(pi.path, f.color, pi.cr); }
  if (f && (!hzRender.t || performance.now() - hzRender.t > 700)) { hzRender.t = performance.now(); hzExplain(f); }
  const sig = items.map(i => i.alt > 0 ? 1 : 0).join(''); if (sig !== hz.sig) { hz.sig = sig; hzStrip(); } // refresh up/below tags only when they change
}
// Plain-words answer to "why can't I see it?"
function hzExplain(t) {
  const h = hzNow(t), { cr } = hzPathInfo(t), sun = cache.bodies[0];
  const where = `${dirWord(h.az).toLowerCase()} (${Math.round(h.az)}°)`;
  const isSun = t.id === 'b:Sun', isMoon = t.id === 'b:Moon', star = t.tg.kind === 'star';
  let s;
  if (h.alt > 0) {
    s = `<b>${t.name}: above your horizon</b><span>${Math.round(h.alt)}° up in the ${where}. Nothing but air between you and it.`;
    s += cr.neverSets ? ' From here it never sets: its whole daily circle stays above your ground.' : cr.set ? ` Earth’s turning carries it down to the horizon at ${hm(cr.set)}.` : '';
    if (!isSun && !isMoon && sun.alt > -6) s += ' But right now the Sun lights up the sky, so you can’t see it until it gets dark.';
    if (isMoon && moonHidden(h, sun)) s += ' It is New Moon, though: the lit side faces away from us, so you can’t see it.';
    s += '</span>';
  } else {
    s = `<b>${t.name}: below your horizon</b><span>${Math.round(-h.alt)}° under the ground in the ${where}. Your line of sight to it (dashed) goes through the Earth itself — that is all “below the horizon” means.`;
    if (isSun) s += ' That is why it is night for you.';
    if (cr.neverRises) {
      if (star && st.lat >= 0 && t.tg.dec < 0) s += ` It sits so far south in the sky that its daily circle never clears your horizon at ${st.lat.toFixed(1)}°N. You would see it from anywhere south of about ${Math.floor(90 + t.tg.dec)}°N.`;
      else if (star && st.lat < 0 && t.tg.dec > 0) s += ` It sits so far north in the sky that its daily circle never clears your horizon at ${(-st.lat).toFixed(1)}°S. You would see it from anywhere north of about ${Math.floor(t.tg.dec - 90)}°.`;
      else s += ' It does not come up at all in the next day from here.';
    } else if (cr.rise) s += ` Earth keeps turning, and it comes up in the ${dirWord(cr.riseAz).toLowerCase()} at ${hm(cr.rise)}.`;
    s += '</span>';
  }
  const short = h.alt > 0
    ? `${Math.round(h.alt)}° up in the ${where}${cr.neverSets ? ' · never sets here' : cr.set ? ` · sets ${hm(cr.set)}` : ''}`
    : `${Math.round(-h.alt)}° below, in the ${where} · ${cr.neverRises ? 'never rises from here' : cr.rise ? `rises ${hm(cr.rise)}` : 'not up in the next day'}`;
  $('hzInfoTxt').innerHTML = `<b class="${h.alt > 0 ? 'up' : 'dn'}">${t.short || t.name} · ${h.alt > 0 ? 'above' : 'below'} horizon</b><span>${short} <em>Why? ↓</em></span>`;
  $('hzCard').innerHTML = `<h2>Your horizon: ${t.name}</h2><p class="hz-why">${s.replace(/<b>.*?<\/b><span>/, '').replace('</span>', '')}</p>
    <p class="small">The coloured circle in the view is its path over 24 hours: bright where it is above your ground, dashed where it is under it. Every star’s circle turns around Earth’s axis (the gold dashed line), which points at the North Star — so the North Star hardly moves, stars near it never set, and stars far to the south only skim your horizon or never clear it.</p>
    <p class="small hint">Tap a name along the bottom of the view to switch; “+ Add” puts any planet, star pattern or bright star in. One finger turns the view; two fingers move it around and pinch to zoom (mouse: right-drag moves). ⟲ Reset brings it back; ✕ on the top note hides it.</p>`;
}

// ---------------- panel ----------------
const cache = { key: null };
function slowInfo() {
  const key = `${Math.floor(st.ms / 1800000)}|${st.lat}|${st.lon}`;
  if (cache.key === key) return cache;
  cache.key = key;
  cache.moon = moonInfo(st.ms); cache.venus = venusInfo(st.ms);
  cache.rs = {}; for (const k of ['Sun', 'Moon', 'Venus', 'Mercury', 'Mars', 'Jupiter', 'Saturn']) cache.rs[k] = riseSet(k, st.ms, st.lat, st.lon);
  cache.dark = sunCross(st.ms - 86400000 * 0.5, st.lat, st.lon, -1, -12);
  return cache;
}
function riseSetText(k) {
  const r = cache.rs[k]; const parts = [];
  if (r.rise) parts.push(`rises ${hm(r.rise)}`); if (r.set) parts.push(`sets ${hm(r.set)}`);
  return parts.sort((a, b) => (a.startsWith('rises') ? r.rise : r.set) - (b.startsWith('rises') ? r.rise : r.set)).join(' · ') || (cache.bodies.find(b => b.key === k).alt > 0 ? 'up all day' : 'does not rise today');
}
function moonSvg(frac, ang) {
  const r = 40, k = Math.max(0, Math.min(1, frac)), rx = r * Math.abs(1 - 2 * k);
  const lit = k < 0.02 ? '' : k > 0.98 ? `<circle r="${r}" fill="#f4f1e6"/>` : `<path d="M0 ${-r} A${r} ${r} 0 0 1 0 ${r} A${rx} ${r} 0 0 ${k > 0.5 ? 1 : 0} 0 ${-r}Z" fill="#f4f1e6"/>`;
  return `<svg viewBox="-48 -48 96 96" role="img" aria-label="Moon shape as you see it now"><circle r="${r}" fill="#2b3446"/><g transform="rotate(${(ang - 90).toFixed(1)})">${lit}</g></svg>`;
}
function status(b) {
  const sunAlt = cache.bodies[0].alt;
  if (b.alt <= 0) return ['down', 'Below horizon'];
  if (b.key === 'Sun') return ['day', 'Up – don’t stare'];
  if (b.key === 'Moon') return moonHidden(b, cache.bodies[0]) ? ['glare', 'New Moon – not visible'] : ['up', sunAlt > 0 ? 'Up (day sky)' : 'Visible'];
  if (b.key !== 'Polaris' && b.key !== 'star') {
    const el = b.key === 'Venus' ? cache.venus.elong : null;
    if (el != null && el < 10) return ['glare', 'Lost in glare'];
  }
  if (sunAlt > -3) return ['day', 'Sky too bright'];
  if (b.mag > sky.eye + 0.3) return ['down', 'Too faint here'];
  return ['up', 'Visible'];
}
function row(b, title, sub, color) {
  const [cls, txt] = status(b);
  return `<li><button type="button" data-az="${b.az.toFixed(2)}" data-alt="${b.alt.toFixed(2)}"><span class="dot" style="background:${color}"></span><span><b>${title}</b><small>${sub}</small></span><span class="st ${cls}">${txt}</span></button></li>`;
}
function panel() {
  slowInfo();
  const B = Object.fromEntries(cache.bodies.map(b => [b.key, b]));
  const mi = cache.moon, sun = B.Sun, moon = B.Moon, ven = B.Venus;
  const ang = moonLitAngle(moon, sun);
  $('moonCard').innerHTML = `${moonSvg(mi.frac, ang)}<div><h2>${mi.name}</h2>
    <p>${Math.round(mi.frac * 100)}% lit · ${mi.age.toFixed(1)} days since New Moon</p>
    <p>${moon.alt > 0 && moonHidden(moon, sun) ? `Up in the ${dirWord(moon.az).toLowerCase()} near the Sun, but you can’t see it: its lit side faces away from us and the Sun’s glare hides it.` : moon.alt > 0 ? `Now in the ${dirWord(moon.az).toLowerCase()}, ${Math.round(moon.alt)}° up. Bright edge on the <b>${litWord(ang)}</b> — that side faces the Sun.` : `Below the horizon now. ${riseSetText('Moon')}.`}</p>
    <span class="pill">Full: ${dayHm(mi.nextFull)}</span><span class="pill">New: ${dayHm(mi.nextNew)}</span></div>`;
  const pol = raDecToHor(cache.rot, POLARIS.ra, POLARIS.dec);
  const polB = { key: 'Polaris', az: pol.az, alt: pol.alt, mag: POLARIS.mag };
  const vi = cache.venus;
  $('lookList').innerHTML = [
    row(sun, 'Sun', `${dirWord(sun.az)} (${Math.round(sun.az)}°), ${heightWord(sun.alt)} · ${riseSetText('Sun')}`, '#ffc94a'),
    row(moon, 'Moon', `${dirWord(moon.az)} (${Math.round(moon.az)}°), ${heightWord(moon.alt)} · ${riseSetText('Moon')}`, '#e9e5da'),
    row(ven, 'Venus', `${dirWord(ven.az)} (${Math.round(ven.az)}°), ${heightWord(ven.alt)} · ${riseSetText('Venus')} · ${vi.side === 'morning' ? 'morning star (look east before sunrise)' : 'evening star (look west after sunset)'}, ${Math.round(vi.elong)}° from the Sun`, '#fff3c8'),
    row(polB, 'North Star (Polaris)', pol.alt > 0 ? `Due north, ${heightWord(pol.alt)}. Stays in the same spot all night, every night.` : 'Never visible from the southern half of Earth.', '#ffd77a'),
    ...Object.keys(PATTERNS).map(k => {
      const p = PATTERNS[k], x = patternSky(k, st.ms, st.lat, st.lon), b = { key: 'pattern', az: x.az, alt: x.alt, mag: 2 };
      const when = x.alt >= 10 ? `${dirWord(x.az)} (${Math.round(x.az)}°), ${heightWord(x.alt)}` : x.never ? `Too far ${x.dec > 0 ? 'north' : 'south'} to rise well from here` : `Low or below the horizon now; well up from about ${hm(x.next)}`;
      return row(b, `${p.name} (${p.en})`, `${when} · ${k === 'saptarshi' ? 'seven stars shaped like a ladle' : 'look for three stars in a row'}`, p.color);
    }),
  ].join('') + `<li><button type="button" data-space="1"><span class="dot" style="background:radial-gradient(circle at 35% 35%,#7fc3ff,#1a5a9a)"></span><span><b>Earth</b><small>You are standing on it. Open Space view to see where you are on it right now and which way it is turned.</small></span><span class="st up">Space view</span></button></li>`;
  // other bright things up now
  const items = [];
  for (const k of ['Mercury', 'Mars', 'Jupiter', 'Saturn']) { const b = B[k]; if (b.alt > 0) items.push({ b, title: `${k} (planet)`, sub: `${dirWord(b.az)}, ${heightWord(b.alt)} · steady light · ${riseSetText(k)}`, color: b.color, mag: b.mag }); }
  for (const [i, name, c] of skyData.names) {
    const s = skyData.stars[i]; if (s[2] > 1.6 || name === 'Polaris') continue;
    const h = raDecToHor(cache.rot, s[0], s[1]); if (h.alt < 3) continue;
    items.push({ b: { key: 'star', az: h.az, alt: h.alt, mag: s[2] }, title: `${name} (star)`, sub: `${dirWord(h.az)}, ${heightWord(h.alt)} · in ${skyData.conName[c] || c}`, color: '#cfe0ff', mag: s[2] });
  }
  items.sort((a, b) => a.mag - b.mag);
  $('brightList').innerHTML = items.slice(0, 8).map(x => row(x.b, x.title, x.sub, x.color)).join('') || '<li class="small">Nothing bright above the horizon right now.</li>';
  // space facts
  const sp = cache.space || spaceAt(st.ms, st.lat, st.lon);
  const dE = Math.hypot(...sp.earth), dM = Math.hypot(...sp.moon) * 149597870.7;
  const dV = Math.hypot(sp.venus[0] - sp.earth[0], sp.venus[1] - sp.earth[1], sp.venus[2] - sp.earth[2]);
  $('spaceCard').innerHTML = `<h2>In space right now</h2><dl class="space-facts">
    <dt>Earth → Sun</dt><dd>${(dE * 149.5978707).toFixed(1)} million km (${dE.toFixed(3)} AU). Light takes ${(dE * 499.005 / 60).toFixed(1)} min.</dd>
    <dt>Earth → Moon</dt><dd>${Math.round(dM).toLocaleString('en-IN')} km (centre to centre)</dd>
    <dt>Earth → Venus</dt><dd>${(dV * 149.5978707).toFixed(0)} million km · on the ${vi.side === 'morning' ? 'morning (west)' : 'evening (east)'} side of the Sun</dd>
    ${Object.entries(PATTERNS).map(([k, p]) => { const x = sp.patterns[k]; return `<dt>${p.name} (${p.en}, ${p.bn})</dt><dd>${x.sunSep < 25 ? 'Behind the Sun as seen from Earth now — hidden in daylight for a few weeks. ' : x.sunSep > 120 ? 'On the far side of Earth from the Sun now, so it is up at night this season. ' : ''}${PAT_FACTS[k]}</dd>`; }).join('')}
    <dt>Your sky</dt><dd>${sun.alt > 0 ? 'Daytime: your side of Earth faces the Sun.' : sun.alt > -12 ? 'Twilight: the Sun is just below your horizon.' : `Night: Earth is between you and the Sun. Dark enough for stars from about ${hm(cache.dark)}.`}</dd></dl>`;
}
for (const id of ['lookList', 'brightList']) $(id).addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.space) { setView('space'); return; }
  if (st.view !== 'sky') setView('sky');
  if (sky.compass) setCompass(false);
  sky.lookAt(+b.dataset.az, +b.dataset.alt);
  document.querySelector('.stage').scrollIntoView({ behavior: 'smooth', block: 'start' });
});

let lastPanel = 0;
function render(force) {
  const bodies = bodiesAt(st.ms, st.lat, st.lon), rot = eqjToHor(st.ms, st.lat, st.lon);
  cache.bodies = bodies; cache.rot = rot; sky.sunAlt = bodies[0].alt; sky._applyLimit();
  if (st.view === 'sky') sky.update(st.ms, st.lat, st.lon, bodies, rot);
  else if (st.view === 'horizon') { if (horizon) hzRender(); }
  else if (space) { cache.space = spaceAt(st.ms, st.lat, st.lon); space.setPlace(st.lat, st.lon); space.update(st.ms, cache.space, bodies); }
  syncInputs();
  $('timeNote').textContent = `${fmt(st.ms, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' })} (${tz})${st.live ? ' · live' : ''}`;
  const now = performance.now();
  if (force || now - lastPanel > 500) { lastPanel = now; cache.space = cache.space && st.view === 'space' ? cache.space : spaceAt(st.ms, st.lat, st.lon); panel(); }
}

setPlace({});
showView('sky');
// start by facing the Moon if it is up, else Venus, else south
{ const b = cache.bodies; const m = b[1], v = b[3]; const t = m.alt > 5 ? m : v.alt > 5 && b[0].alt < 0 ? v : { az: 180, alt: 35 }; sky.az = t.az; sky.alt = Math.min(60, Math.max(20, t.alt)); }

// ---------- Coming back to the app (it was only in the background) also picks up a newer website version ----------
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) return;
  try {
    const live = (await (await fetch('version.json', { cache: 'no-store' })).json()).web, mine = document.querySelector('meta[name=akash-web]')?.content;
    if (live && mine && live !== mine) { const u = new URL(location.href); u.searchParams.set('v', live); location.replace(u); }
  } catch { /* offline */ }
});

// ---------- Android app: offer an update when a newer app file exists ----------
(async () => {
  const m = navigator.userAgent.match(/SunSideApp\/([\d.]+)/); if (!m) return; // app's user-agent tag kept from the SunSide days
  document.documentElement.classList.add('in-app');
  try {
    const v = await (await fetch('version.json', { cache: 'no-store' })).json();
    const older = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0); } return false; };
    if (older(m[1], v.app)) {
      const bar = document.createElement('a'); bar.className = 'update-bar'; bar.href = v.apk;
      bar.textContent = 'New version of the Akash app – Update now'; document.body.prepend(bar);
    }
  } catch { /* offline or no version file */ }
})();
