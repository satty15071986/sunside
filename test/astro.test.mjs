// Checks for the Night Sky page maths. Run: node test/astro.test.mjs
import * as Astronomy from 'astronomy-engine';
globalThis.Astronomy = Astronomy;
const C = await import('../js/astro-core.js');
const { sunPosition } = await import('./noaa-sun.mjs');
let fail = 0;
const ok = (cond, msg) => { if (!cond) { console.error('FAIL', msg); fail++; } else console.log('ok  ', msg); };
const angDiff = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };

// 1. Two independent sun formulas (NOAA in sun.js vs Astronomy Engine) agree.
let worst = 0;
for (let i = 0; i < 400; i++) {
  const ms = Date.UTC(2026, 0, 1) + i * 7.3e7, lat = -60 + (i * 37) % 120, lon = -180 + (i * 53) % 360;
  const a = sunPosition(ms, lat, lon), b = C.bodiesAt(ms, lat, lon)[0];
  if (b.alt > 3) worst = Math.max(worst, Math.abs(a.el - b.alt), b.alt < 80 ? angDiff(a.az, b.az) * Math.cos(b.alt * Math.PI / 180) : 0);
}
ok(worst < 0.05, `Sun: NOAA and Astronomy Engine agree within ${worst.toFixed(4)}°`);

// 2. Our star pipeline (matrix + refraction) matches the library's own full calculation for Polaris and Sirius.
const ms = Date.UTC(2026, 11, 2, 14, 0), lat = 22.57, lon = 88.36; // Kolkata, 7:30 pm IST
const rot = C.eqjToHor(ms, lat, lon), t = Astronomy.MakeTime(new Date(ms)), o = new Astronomy.Observer(lat, lon, 0);
for (const [name, ra, dec] of [['Polaris', 37.9545, 89.2641], ['Sirius', 101.2872, -16.7161]]) {
  Astronomy.DefineStar(Astronomy.Body.Star1, ra / 15, dec, 1000);
  const eq = Astronomy.Equator(Astronomy.Body.Star1, t, o, true, false);
  const ref = Astronomy.Horizon(t, o, eq.ra, eq.dec, 'normal'), mine = C.raDecToHor(rot, ra, dec);
  const d = Math.max(Math.abs(ref.altitude - mine.alt), angDiff(ref.azimuth, mine.az) * Math.cos(ref.altitude * Math.PI / 180));
  ok(d < 0.01, `${name}: star pipeline within ${(d * 3600).toFixed(1)}″ of reference (alt ${mine.alt.toFixed(2)}°, az ${mine.az.toFixed(2)}°)`);
}
// 3. The North Star sits due north at a height equal to your latitude (within its 0.7° offset from the pole).
const p = C.raDecToHor(rot, C.POLARIS.ra, C.POLARIS.dec);
ok(Math.abs(p.alt - lat) < 1.0 && angDiff(p.az, 0) < 1.2, `Polaris from Kolkata: ${p.alt.toFixed(2)}° up, azimuth ${p.az.toFixed(2)}°`);

// 4. Moon phase timing matches published almanac times (USNO / timeanddate): full moon 24 Dec 2026 01:28 UTC,
//    new moon 9 Dec 2026 00:52 UTC.
const mi = C.moonInfo(Date.UTC(2026, 11, 2));
ok(Math.abs(mi.nextFull - Date.UTC(2026, 11, 24, 1, 28)) < 3 * 60000, `Next full moon ${new Date(mi.nextFull).toISOString()}`);
ok(Math.abs(mi.nextNew - Date.UTC(2026, 11, 9, 0, 52)) < 3 * 60000, `Next new moon ${new Date(mi.nextNew).toISOString()}`);

// 4b. On New Moon morning (9 Dec 2026, 7:04 am IST, Ghatshila) the Moon is flagged hidden; a week later it is not.
{ const at = ms => { const b = C.bodiesAt(ms, 22.66, 86.50); return C.moonHidden(b[1], b[0]); };
  ok(at(Date.UTC(2026, 11, 9, 1, 34)) === true, 'Moon hidden near the Sun on New Moon morning');
  ok(at(Date.UTC(2026, 11, 16, 12, 0)) === false, 'Moon not hidden at first quarter'); }

// 5. Lit side of the Moon points towards the Sun: with the Sun set in the west and a waxing Moon in the south, lit edge is lower-right/right.
const ang = C.moonLitAngle({ az: 180, alt: 40 }, { az: 260, alt: -5 });
ok(ang > 60 && ang < 160, `Evening waxing Moon lit on the ${C.litWord(ang)} (${ang.toFixed(0)}°)`);

// 6. Space view: Earth's orientation basis is right-handed and puts "you" where the sky says the zenith is.
const sp = C.spaceAt(ms, lat, lon);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
ok(dot(cross(sp.lon0, sp.lon90), sp.pole) > 0.9999, 'Earth basis is a proper rotation');
const latR = lat * Math.PI / 180, lonR = lon * Math.PI / 180;
const rebuilt = [0, 1, 2].map(i => Math.cos(latR) * Math.cos(lonR) * sp.lon0[i] + Math.cos(latR) * Math.sin(lonR) * sp.lon90[i] + Math.sin(latR) * sp.pole[i]);
ok(Math.acos(Math.min(1, dot(rebuilt, sp.you))) * 180 / Math.PI < 0.25, 'Your position on the space-view Earth matches the real one (geodetic vs geocentric < 0.25°)');
// Sun altitude seen from the space view geometry equals the sky value
const sunDir = sp.earth.map(x => -x / Math.hypot(...sp.earth));
const altSpace = Math.asin(dot(sunDir, sp.you)) * 180 / Math.PI, altSky = C.bodiesAt(ms, lat, lon)[0].alt;
ok(Math.abs(altSpace - altSky) < 0.6, `Sun height from space geometry ${altSpace.toFixed(2)}° vs sky ${altSky.toFixed(2)}° (sky adds refraction)`);
ok(dot(sp.pole, sp.polaris) > Math.cos(1 * Math.PI / 180), 'Earth’s axis points within 1° of Polaris');

// 7. Star patterns (Orion, Saptarshi): catalogue values, pointer stars, season, and sky position.
const { readFileSync } = await import('fs');
const sky = JSON.parse(readFileSync(new URL('../data/sky.json', import.meta.url)));
let worstCat = 0;
for (const p of Object.values(C.PATTERNS)) for (const s of p.stars) {
  const m = sky.stars.reduce((b, x) => { const d = Math.hypot((x[0] - s[2]) * Math.cos(s[3] * Math.PI / 180), x[1] - s[3]); return d < b[0] ? [d, x] : b; }, [9, null]);
  worstCat = Math.max(worstCat, m[0], Math.abs(m[1][2] - s[4]));
}
ok(worstCat < 0.002, `All 16 pattern stars match the Hipparcos catalogue (worst ${worstCat.toFixed(4)})`);
const u = (ra, dec) => [Math.cos(dec * Math.PI / 180) * Math.cos(ra * Math.PI / 180), Math.cos(dec * Math.PI / 180) * Math.sin(ra * Math.PI / 180), Math.sin(dec * Math.PI / 180)];
const S = C.PATTERNS.saptarshi.stars, n = cross(u(S[1][2], S[1][3]), u(S[0][2], S[0][3])), nn = Math.hypot(...n);
const offLine = Math.abs(Math.asin(dot(n, u(C.POLARIS.ra, C.POLARIS.dec)) / nn)) * 180 / Math.PI;
ok(offLine < 3, `Pointer stars (Merak → Dubhe) line runs ${offLine.toFixed(2)}° from Polaris`);
const junSep = C.spaceAt(Date.UTC(2026, 5, 15), lat, lon).patterns.orion.sunSep, decSep = C.spaceAt(Date.UTC(2026, 11, 15), lat, lon).patterns.orion.sunSep;
ok(junSep < 25 && decSep > 150, `Orion behind the Sun in June (${junSep.toFixed(0)}°), opposite it in December (${decSep.toFixed(0)}°)`);
{
  const t2 = Date.UTC(2026, 11, 9, 17, 30), c = C.patternSky('orion', t2, lat, lon), tt = Astronomy.MakeTime(new Date(t2));
  Astronomy.DefineStar(Astronomy.Body.Star2, c.ra / 15, c.dec, 1000);
  const eq = Astronomy.Equator(Astronomy.Body.Star2, tt, o, true, false), ref = Astronomy.Horizon(tt, o, eq.ra, eq.dec, 'normal');
  ok(Math.abs(ref.altitude - c.alt) < 0.02 && c.alt > 45, `Orion at 11 pm IST, 9 Dec, Kolkata: ${c.alt.toFixed(1)}° up in the ${C.dirWord(c.az)} (reference ${ref.altitude.toFixed(1)}°)`);
}

// 8. Horizon view: rise/set search matches Astronomy Engine; never-rises / never-sets cases.
{
  const t0 = Date.UTC(2026, 11, 9, 12, 0), cr = C.crossings({ kind: 'body', key: 'Sun' }, t0, lat, lon), rs = C.riseSet('Sun', t0, lat, lon);
  ok(Math.abs(cr.rise - rs.rise) < 90000 && Math.abs(cr.set - rs.set) < 90000, `Sun rise/set from the horizon search within ${(Math.max(Math.abs(cr.rise - rs.rise), Math.abs(cr.set - rs.set)) / 1000).toFixed(0)} s of Astronomy Engine`);
  const mr = C.crossings({ kind: 'body', key: 'Moon' }, t0, lat, lon), mrs = C.riseSet('Moon', t0, lat, lon);
  ok(Math.abs(mr.rise - mrs.rise) < 120000, `Moonrise from the horizon search within ${(Math.abs(mr.rise - mrs.rise) / 1000).toFixed(0)} s`);
  const acr = C.crossings({ kind: 'star', ra: 186.6496, dec: -63.0991 }, t0, 30, lon); // Acrux from 30°N: never rises (needs < 26.9°N)
  const pol = C.crossings({ kind: 'star', ra: C.POLARIS.ra, dec: C.POLARIS.dec }, t0, lat, lon);
  ok(acr.neverRises && pol.neverSets, 'Acrux never rises from 30°N; Polaris never sets from Kolkata');
  const path = C.dayPath({ kind: 'star', ra: C.POLARIS.ra, dec: C.POLARIS.dec }, t0, lat, lon);
  ok(Math.max(...path.map(p => p.alt)) - Math.min(...path.map(p => p.alt)) < 1.6, 'Polaris’s daily circle is tiny (stays at your latitude)');
}

// 9. The three version marks must match, or the app's "always load the newest" check would reload in a loop or miss updates.
{
  const { readFileSync } = await import('fs');
  const vjs = readFileSync(new URL('../js/version.js', import.meta.url), 'utf8').match(/'v([\d.]+)/)[1];
  const vjson = JSON.parse(readFileSync(new URL('../version.json', import.meta.url))).web;
  const vhtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8').match(/name="akash-web" content="([\d.]+)"/)[1];
  ok(vjs === vjson && vjson === vhtml, `Version marks match: js/version.js ${vjs}, version.json ${vjson}, index.html ${vhtml}`);
}

console.log('Moon now:', mi.name, (mi.frac * 100).toFixed(0) + '% lit', '| Venus:', C.venusInfo(ms));
console.table(C.bodiesAt(ms, lat, lon).map(b => ({ b: b.name, az: b.az.toFixed(1), alt: b.alt.toFixed(1), mag: b.mag?.toFixed(1) })));
if (fail) { console.error(fail, 'astro checks failed'); process.exit(1); }
console.log('astro tests passed');
