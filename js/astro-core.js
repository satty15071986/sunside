// Astronomy maths for the Night Sky page. No drawing here, so the tests can check it in Node.
// Positions come from Astronomy Engine (Don Cross, MIT), which follows the VSOP87 planet and
// ELP lunar theories and agrees with NASA JPL to about 1 arc-minute.
// Angles in degrees. Azimuth is clockwise from true north. Altitude includes normal refraction.

const A = () => globalThis.Astronomy;
const RAD = Math.PI / 180, DEG = 180 / Math.PI;

export const BODIES = [
  { key: 'Sun', name: 'Sun', kind: 'star', color: '#ffd86b' },
  { key: 'Moon', name: 'Moon', kind: 'moon', color: '#e8e6df' },
  { key: 'Mercury', name: 'Mercury', kind: 'planet', color: '#d9cbb3' },
  { key: 'Venus', name: 'Venus', kind: 'planet', color: '#fff6d8' },
  { key: 'Mars', name: 'Mars', kind: 'planet', color: '#ff9b6b' },
  { key: 'Jupiter', name: 'Jupiter', kind: 'planet', color: '#ffe8c4' },
  { key: 'Saturn', name: 'Saturn', kind: 'planet', color: '#f2dca0' },
];
export const POLARIS = { ra: 37.9545, dec: 89.2641, mag: 1.97 }; // J2000, Hipparcos

// Star patterns shown in Space view. J2000 RA/Dec, magnitude and B–V from Hipparcos (same values as data/sky.json).
// Each star: [label on screen or '' (no label), western name, ra, dec, mag, bv]. `lines` join stars by index.
export const PATTERNS = {
  saptarshi: {
    name: 'Saptarshi', en: 'Big Dipper', bn: 'সপ্তর্ষিমণ্ডল', color: '#9fc4ff',
    stars: [
      ['Kratu', 'Dubhe', 165.932, 61.751, 1.81, 1.06], ['Pulaha', 'Merak', 165.4603, 56.3824, 2.34, 0.03],
      ['Pulastya', 'Phecda', 178.4577, 53.6948, 2.41, 0.04], ['Atri', 'Megrez', 183.8565, 57.0326, 3.32, 0.08],
      ['Angiras', 'Alioth', 193.5073, 55.9598, 1.76, -0.02], ['Vasishtha + Arundhati', 'Mizar + Alcor', 200.9814, 54.9254, 2.23, 0.06],
      ['Marichi', 'Alkaid', 206.8852, 49.3133, 1.85, -0.1], ['', 'Alcor', 201.3064, 54.988, 3.99, 0.17],
    ],
    lines: [[0, 1], [1, 2], [2, 3], [3, 0], [3, 4], [4, 5], [5, 6]],
    pointers: [1, 0], // Merak → Dubhe, carried on about 5× their gap, lands on the North Star
  },
  orion: {
    name: 'Orion', en: 'Kalpurush', bn: 'কালপুরুষ', color: '#ffc9a0',
    stars: [
      ['Betelgeuse (Ardra)', 'Betelgeuse', 88.7929, 7.4071, 0.45, 1.5], ['Rigel', 'Rigel', 78.6345, -8.2016, 0.18, -0.03],
      ['Bellatrix', 'Bellatrix', 81.2828, 6.3497, 1.64, -0.22], ['', 'Mintaka', 83.0017, -0.2991, 2.25, -0.17],
      ['Belt: 3 stars in a row', 'Alnilam', 84.0534, -1.2019, 1.69, -0.18], ['', 'Alnitak', 85.1897, -1.9426, 1.74, -0.2],
      ['Saiph', 'Saiph', 86.9391, -9.6696, 2.07, -0.17], ['', 'Meissa', 83.7845, 9.9342, 3.39, -0.16],
    ],
    lines: [[7, 0], [7, 2], [0, 5], [2, 3], [3, 4], [4, 5], [5, 6], [3, 1]],
  },
};
const raDecUnit = (ra, dec) => { const r = ra * RAD, d = dec * RAD; return [Math.cos(d) * Math.cos(r), Math.cos(d) * Math.sin(r), Math.sin(d)]; };
// Middle of a pattern as J2000 RA/Dec (mean of its star directions).
export function patternCentre(key) {
  const s = PATTERNS[key].stars.map(x => raDecUnit(x[2], x[3])).reduce((a, b) => a.map((v, i) => v + b[i]));
  const n = Math.hypot(...s);
  return { ra: (Math.atan2(s[1], s[0]) * DEG + 360) % 360, dec: Math.asin(s[2] / n) * DEG };
}
// Where a pattern is in your sky now, and when it is next well up (centre ≥ 10°) if it is low now.
export function patternSky(key, ms, lat, lon) {
  const c = patternCentre(key), h = raDecToHor(eqjToHor(ms, lat, lon), c.ra, c.dec);
  let next = null, never = true;
  for (let i = 1; i <= 144; i++) { // next 24 h in 10-minute steps
    const t = ms + i * 600000, x = raDecToHor(eqjToHor(t, lat, lon), c.ra, c.dec);
    if (x.alt >= 10) { never = false; if (next == null && h.alt < 10) next = t; if (h.alt >= 10) break; }
  }
  return { ...c, az: h.az, alt: h.alt, next, never };
}

const obsOf = (lat, lon) => new (A().Observer)(lat, lon, 0);
const T = ms => A().MakeTime(new Date(ms));

// Where each body is in the sky for someone at lat/lon (topocentric: corrects the Moon's ~1° parallax).
export function bodiesAt(ms, lat, lon) {
  const t = T(ms), o = obsOf(lat, lon);
  return BODIES.map(b => {
    const eq = A().Equator(b.key, t, o, true, true);
    const h = A().Horizon(t, o, eq.ra, eq.dec, 'normal');
    let mag = null, frac = 1;
    if (b.key === 'Sun') mag = -26.7;
    else { const il = A().Illumination(b.key, t); mag = il.mag; frac = il.phase_fraction; }
    return { ...b, az: h.azimuth, alt: h.altitude, distAU: eq.dist, mag, frac };
  });
}

// 3x3 matrix taking a J2000 equatorial unit vector to horizontal (x north, y west, z up).
export function eqjToHor(ms, lat, lon) {
  return A().Rotation_EQJ_HOR(T(ms), obsOf(lat, lon)).rot;
}
// J2000 RA/Dec (degrees) -> {az, alt} using a matrix from eqjToHor, with refraction.
export function raDecToHor(rot, raDeg, decDeg) {
  const r = raDeg * RAD, d = decDeg * RAD, cd = Math.cos(d);
  const x = cd * Math.cos(r), y = cd * Math.sin(r), z = Math.sin(d);
  const hx = rot[0][0] * x + rot[1][0] * y + rot[2][0] * z;
  const hy = rot[0][1] * x + rot[1][1] * y + rot[2][1] * z;
  const hz = rot[0][2] * x + rot[1][2] * y + rot[2][2] * z;
  let alt = Math.asin(Math.max(-1, Math.min(1, hz))) * DEG;
  const az = (Math.atan2(-hy, hx) * DEG + 360) % 360;
  alt += A().Refraction('normal', alt);
  return { az, alt };
}
// ecliptic (J2000) longitude/latitude -> RA/Dec J2000
export function eclToRaDec(lonDeg, latDeg) {
  const e = 23.4392911 * RAD, l = lonDeg * RAD, b = latDeg * RAD;
  const x = Math.cos(b) * Math.cos(l), y = Math.cos(b) * Math.sin(l), z = Math.sin(b);
  const ye = y * Math.cos(e) - z * Math.sin(e), ze = y * Math.sin(e) + z * Math.cos(e);
  return { ra: (Math.atan2(ye, x) * DEG + 360) % 360, dec: Math.asin(ze) * DEG };
}

const PHASES = [[10, 'New Moon'], [80, 'Waxing crescent'], [100, 'First quarter'], [170, 'Waxing gibbous'], [190, 'Full Moon'], [260, 'Waning gibbous'], [280, 'Last quarter'], [350, 'Waning crescent'], [361, 'New Moon']];
export function moonInfo(ms) {
  const t = T(ms), ph = A().MoonPhase(t), il = A().Illumination('Moon', t);
  const name = PHASES.find(p => ph < p[0])[1];
  const next = q => A().SearchMoonPhase(q, t, 40).date.getTime();
  return { phase: ph, name, frac: il.phase_fraction, age: ph / 360 * 29.530589, waxing: ph < 180, nextFull: next(180), nextNew: next(0), nextFirst: next(90), nextLast: next(270) };
}

// Which way the lit edge of the Moon points, as you face it: 0 = top, 90 = right, 180 = bottom, 270 = left.
export function moonLitAngle(moon, sun) {
  const v = (az, alt) => [Math.cos(alt * RAD) * Math.sin(az * RAD), Math.sin(alt * RAD), -Math.cos(alt * RAD) * Math.cos(az * RAD)]; // E, Up, S
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const m = v(moon.az, moon.alt), s = v(sun.az, sun.alt), z = [0, 1, 0];
  const p = s.map((x, i) => x - dot(s, m) * m[i]);
  const u = z.map((x, i) => x - dot(z, m) * m[i]);
  const r = cross(m, u);
  return (Math.atan2(dot(p, r), dot(p, u)) * DEG + 360) % 360;
}

// Angle between two sky positions, in degrees.
export function skySep(a, b) {
  return Math.acos(Math.min(1, Math.sin(a.alt * RAD) * Math.sin(b.alt * RAD) + Math.cos(a.alt * RAD) * Math.cos(b.alt * RAD) * Math.cos((a.az - b.az) * RAD))) * DEG;
}
// Around New Moon the Moon is within ~12° of the Sun: its dark side faces us and it is lost in the glare.
export const NEW_MOON_SEP = 12;
export const moonHidden = (moon, sun) => skySep(moon, sun) < NEW_MOON_SEP;

export function venusInfo(ms) {
  const e = A().Elongation('Venus', T(ms));
  return { elong: e.elongation, side: e.visibility }; // 'morning' | 'evening'
}

// Next rise and set after `ms` (and the ones just before), for any body.
export function riseSet(key, ms, lat, lon) {
  const o = obsOf(lat, lon), t = T(ms), back = T(ms - 86400000);
  const f = (dir, from) => A().SearchRiseSet(key, o, dir, from, 1.05)?.date.getTime() ?? null;
  const rise = f(+1, t), set = f(-1, t);
  return { rise, set, prevRise: f(+1, back), prevSet: f(-1, back) };
}
// When the Sun next crosses a given altitude (e.g. -12° = dark enough for most stars).
export function sunCross(ms, lat, lon, dir, alt) {
  return A().SearchAltitude('Sun', obsOf(lat, lon), dir, T(ms), 1.05, alt)?.date.getTime() ?? null;
}

// ---------- Horizon view: any target's height, its daily circle, and when it crosses your horizon ----------
// target: { kind: 'body', key } (Sun, Moon, planets) or { kind: 'star', ra, dec } (J2000 degrees; also pattern centres)
export function targetHor(tg, ms, lat, lon) {
  if (tg.kind === 'body') {
    const t = T(ms), o = obsOf(lat, lon), eq = A().Equator(tg.key, t, o, true, true), h = A().Horizon(t, o, eq.ra, eq.dec, 'normal');
    return { az: h.azimuth, alt: h.altitude };
  }
  return raDecToHor(eqjToHor(ms, lat, lon), tg.ra, tg.dec);
}
// Positions from 12 h before to 12 h after `ms`: the circle Earth's turning carries it round in a day.
export function dayPath(tg, ms, lat, lon, n = 96) {
  const pts = []; for (let i = 0; i <= n; i++) { const t = ms + (i / n - 0.5) * 86400000; pts.push({ ms: t, ...targetHor(tg, t, lat, lon) }); }
  return pts;
}
// Next rise and set within 26 h (to about a minute), or whether it never rises / never sets here.
// The Sun and Moon "rise" when their top edge touches the horizon (centre ≈ 0.27° below it, refraction already included).
export function crossings(tg, ms, lat, lon) {
  const h0 = tg.kind === 'body' && (tg.key === 'Sun' || tg.key === 'Moon') ? -0.27 : 0, step = 600000;
  let prev = targetHor(tg, ms, lat, lon).alt, rise = null, set = null, up = prev > h0, everUp = up, everDown = !up;
  for (let t = ms + step; t <= ms + 26 * 3600000 && (rise == null || set == null); t += step) {
    const a = targetHor(tg, t, lat, lon).alt, f = (h0 - prev) / (a - prev), when = t - step + f * step;
    if (prev <= h0 && a > h0 && rise == null) rise = when;
    if (prev > h0 && a <= h0 && set == null) set = when;
    if (a > h0) everUp = true; else everDown = true;
    prev = a;
  }
  return { rise, set, neverRises: !everUp, neverSets: !everDown };
}

// ---------- Space view: everything in the J2000 ecliptic frame, in AU ----------
export function spaceAt(ms, lat, lon) {
  const t = T(ms), toEcl = A().Rotation_EQJ_ECL();
  const ecl = v => { const r = A().RotateVector(toEcl, v); return [r.x, r.y, r.z]; };
  const unit = a => { const n = Math.hypot(...a); return a.map(x => x / n); };
  const earth = ecl(A().HelioVector('Earth', t));
  const venus = ecl(A().HelioVector('Venus', t));
  const moon = ecl(A().GeoMoon(t));
  // Earth's orientation: where three places on Earth point in space right now (includes precession).
  const ov = (la, lo) => unit(ecl(A().ObserverVector(t, obsOf(la, lo), false)));
  const lon0 = ov(0, 0), lon90 = ov(0, 90), pole = ov(90, 0);
  const you = ov(lat, lon);
  const pr = POLARIS.ra * RAD, pd = POLARIS.dec * RAD;
  const polaris = ecl(new (A().Vector)(Math.cos(pd) * Math.cos(pr), Math.cos(pd) * Math.sin(pr), Math.sin(pd), t));
  // Star patterns: directions only (stars are hundreds of light-years away). sunSep = angle from the Sun as seen from Earth.
  const sunDir = unit(earth.map(x => -x)), patterns = {};
  for (const [k, p] of Object.entries(PATTERNS)) {
    const dirs = p.stars.map(s => ecl(new (A().Vector)(...raDecUnit(s[2], s[3]), t)));
    const c = patternCentre(k), centre = ecl(new (A().Vector)(...raDecUnit(c.ra, c.dec), t));
    const sunSep = Math.acos(Math.max(-1, Math.min(1, centre.reduce((a, v, i) => a + v * sunDir[i], 0)))) * DEG;
    patterns[k] = { dirs, centre, sunSep };
  }
  return { earth, venus, moon, lon0, lon90, pole, you, polaris, patterns };
}
export function orbitPoints(key, ms, days, n) {
  const toEcl = A().Rotation_EQJ_ECL(), pts = [];
  for (let i = 0; i <= n; i++) {
    const t = T(ms + (i / n) * days * 86400000);
    const v = key === 'Moon' ? A().GeoMoon(t) : A().HelioVector(key, t);
    const r = A().RotateVector(toEcl, v); pts.push([r.x, r.y, r.z]);
  }
  return pts;
}

// ---------- words ----------
const DIRS = ['North', 'North-east', 'East', 'South-east', 'South', 'South-west', 'West', 'North-west'];
export const dirWord = az => DIRS[Math.round(az / 45) % 8];
export const dirShort = az => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(az / 45) % 8];
export function heightWord(alt) {
  if (alt < 0) return 'below the horizon';
  const f = alt / 10; // a fist held at arm's length covers about 10°
  if (alt < 4) return 'just on the horizon';
  if (alt > 80) return 'almost straight overhead';
  return `${Math.round(alt)}° up (about ${f < 1.5 ? 'one fist' : Math.round(f) + ' fists'} above the horizon)`;
}
export function litWord(angle) {
  const n = ['top', 'upper right', 'right', 'lower right', 'bottom', 'lower left', 'left', 'upper left'];
  return n[Math.round(angle / 45) % 8];
}

// Local clock time in a time zone → UTC milliseconds (handles daylight saving).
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
