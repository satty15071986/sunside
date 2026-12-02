// One-off: builds data/sky.json (stars to magnitude 5, names, constellation lines) from d3-celestial
// (Hipparcos-based, J2000, BSD-3 © Olaf Frohn). Run: node tools/build-stars.mjs
import { readFileSync, writeFileSync } from 'fs';
const d = f => JSON.parse(readFileSync(new URL('../node_modules/d3-celestial/data/' + f, import.meta.url)));
const ra = x => +(((x % 360) + 360) % 360).toFixed(4);
const stars = d('stars.6.json').features.filter(f => f.properties.mag <= 5 || f.id === 11767)
  .sort((a, b) => a.properties.mag - b.properties.mag);
const names = d('starnames.json');
const out = { src: 'd3-celestial (Hipparcos), J2000', stars: [], names: [], lines: [], cons: [], conName: {} };
stars.forEach((f, i) => {
  const [x, y] = f.geometry.coordinates;
  out.stars.push([ra(x), +y.toFixed(4), f.properties.mag, +(parseFloat(f.properties.bv) || 0.6).toFixed(2)]);
  const n = names[f.id];
  if (n?.name && (f.properties.mag <= 2.1 || f.id === 11767)) out.names.push([i, n.name, n.c]);
});
for (const f of d('constellations.lines.json').features)
  for (const l of f.geometry.coordinates) out.lines.push(l.map(([x, y]) => [ra(x), +y.toFixed(3)]));
for (const f of d('constellations.json').features) {
  const [x, y] = f.geometry.coordinates;
  { const la = f.properties.name, en = f.properties.en; out.conName[f.id] = en && en !== la ? `${la} (${en})` : la; }
  if (+f.properties.rank <= 2) out.cons.push([ra(x), y, f.properties.en || f.properties.name]);
}
writeFileSync(new URL('../data/sky.json', import.meta.url), JSON.stringify(out));
console.log(out.stars.length, 'stars,', out.names.length, 'names,', out.lines.length, 'lines,', out.cons.length, 'constellation labels');
