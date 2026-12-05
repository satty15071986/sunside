// Checks the route-file reader: map-pointing KML, GPX tracks, KMZ zips.
import assert from 'node:assert/strict';
import { deflateRawSync, crc32 } from 'node:zlib';
import { parseRouteText, planRoute, readRouteFile, lineLength } from '../js/routefile.js';

// 1. KML like the map-pointing skill makes: numbered red pins + thin NH line + thick stretch + off-NH line
const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Agate Akash to Ghatshila &amp; NH49</name>
<Folder><name>Rivers, routes and stretches</name>
<Placemark><name>NH 16</name><LineString><coordinates>88.20,22.70,0 87.32,22.33,0 86.93,21.49,0 85.82,20.29,0</coordinates></LineString></Placemark>
<Placemark><name>YOUR NH16 STRETCH: Dankuni to Kharagpur ~110 km</name><LineString><coordinates>88.20,22.70,0 87.32,22.33,0</coordinates></LineString></Placemark>
<Placemark><name>Off NH: Home to Dankuni ~25 km</name><LineString><coordinates>88.46,22.58,0 88.20,22.70,0</coordinates></LineString></Placemark></Folder>
<Folder><name>Places</name>
<Placemark><name>3. Kharagpur - leave NH16, join NH49</name><Point><coordinates>87.3200,22.3300,0</coordinates></Point></Placemark>
<Placemark><name>1. Agate Akash</name><Point><coordinates>88.4600,22.5800,0</coordinates></Point></Placemark>
<Placemark><name>NH 16 - 4. Balasore</name><Point><coordinates>86.93,21.49,0</coordinates></Point></Placemark>
<Placemark><name>2. Dankuni - join NH16</name><Point><coordinates>88.2000,22.7000,0</coordinates></Point></Placemark>
<Placemark><name>4. Ghatshila</name><Point><coordinates>86.4800,22.5800,0</coordinates></Point></Placemark>
</Folder></Document></kml>`;
const p1 = parseRouteText(kml);
assert.equal(p1.title, 'Agate Akash to Ghatshila & NH49');
assert.equal(p1.points.length, 5); assert.equal(p1.lines.length, 3);
const plan1 = planRoute(p1);
assert.equal(plan1.mode, 'stops', 'sparse skill lines + numbered pins -> road route through the pins');
assert.deepEqual(plan1.stops, [[88.46, 22.58], [88.2, 22.7], [87.32, 22.33], [86.48, 22.58]], 'numbered pins sorted 1..4, NH town pin left out');
assert.equal(plan1.startName, 'Agate Akash'); assert.equal(plan1.endName, 'Ghatshila');

// 2. Unnumbered pins keep file order
const plan2 = planRoute(parseRouteText(`<kml><Document><Placemark><name>A</name><Point><coordinates>88,22</coordinates></Point></Placemark><Placemark><name>B</name><Point><coordinates>87,22.5</coordinates></Point></Placemark></Document></kml>`));
assert.deepEqual(plan2.stops, [[88, 22], [87, 22.5]]);

// 3. Only a rough line -> its corners become stops
const plan3 = planRoute(parseRouteText(`<kml><Placemark><LineString><coordinates>88,22 87.5,22.2 87,22.4</coordinates></LineString></Placemark></kml>`));
assert.equal(plan3.mode, 'stops'); assert.equal(plan3.stops.length, 3);

// 4. Dense GPX track -> used exactly as drawn
const trk = Array.from({ length: 300 }, (_, i) => `<trkpt lat="${(22.58 + i * 0.0005).toFixed(5)}" lon="${(88.46 - i * 0.003).toFixed(5)}"><ele>5</ele></trkpt>`).join('\n');
const gpx = `<?xml version="1.0"?><gpx version="1.1" creator="x"><trk><name>Drive</name><trkseg>${trk}</trkseg></trk></gpx>`;
const plan4 = planRoute(parseRouteText(gpx));
assert.equal(plan4.mode, 'line'); assert.equal(plan4.coords.length, 300);
assert.ok(Math.abs(lineLength(plan4.coords) / 1000 - 93) < 3, 'track length ~93 km');

// 5. GPX route points (rtept) are stops
const plan5 = planRoute(parseRouteText(`<gpx><rte><rtept lat="22.58" lon="88.46"><name>Home</name></rtept><rtept lat="22.58" lon="86.48"><name>Ghatshila</name></rtept></rte></gpx>`));
assert.equal(plan5.mode, 'stops'); assert.equal(plan5.endName, 'Ghatshila');

// 6. KMZ (zip with doc.kml, deflated) read end to end
function zip(name, data) {
  const nameB = Buffer.from(name), raw = Buffer.from(data), comp = deflateRawSync(raw), crc = crc32(raw);
  const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nameB.length, 26);
  const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(8, 10); cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(comp.length, 20); cd.writeUInt32LE(raw.length, 24); cd.writeUInt16LE(nameB.length, 28); cd.writeUInt32LE(0, 42);
  const cdOff = 30 + nameB.length + comp.length, cdLen = 46 + nameB.length;
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(cdLen, 12); end.writeUInt32LE(cdOff, 16);
  const all = Buffer.concat([lh, nameB, comp, cd, nameB, end]);
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.length);
}
const r6 = await readRouteFile('trip.kmz', zip('doc.kml', kml));
assert.equal(r6.mode, 'stops'); assert.equal(r6.count, 4); assert.equal(r6.title, 'Agate Akash to Ghatshila & NH49');

// 7. Junk is refused politely
await assert.rejects(readRouteFile('x.txt', new TextEncoder().encode('hello').buffer), /KML, KMZ or GPX/);
assert.throws(() => planRoute(parseRouteText('<kml><Document></Document></kml>')), /No route found/);

console.log('route file tests passed');
