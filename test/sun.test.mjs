import SunCalc from 'suncalc';
import { sunPosition, subsolarPoint } from '../js/sun.js';
import { buildTrack, analyse, verdict, zonedToUtc } from '../js/trip.js';
let maxAz=0,maxEl=0;
for (let i=0;i<5000;i++){
  const ms = Date.UTC(2026,0,1)+Math.random()*3e10, lat=-70+Math.random()*140, lon=-180+Math.random()*360;
  const a=sunPosition(ms,lat,lon), s=SunCalc.getPosition(new Date(ms),lat,lon);
  const el=s.altitude*180/Math.PI, az=(s.azimuth*180/Math.PI+180)%360;
  if (el>2){ maxEl=Math.max(maxEl,Math.abs(a.el-el)); let d=Math.abs(a.az-az); d=Math.min(d,360-d); if(el<85) maxAz=Math.max(maxAz,d);}
}
console.log('max diff vs suncalc (suncalc ignores refraction, lower precision): el',maxEl.toFixed(3),'az',maxAz.toFixed(3));
console.log('subsolar 2026-06-21 12:00Z', subsolarPoint(Date.UTC(2026,5,21,12)));
console.log('IST 7:00 ->', new Date(zonedToUtc(2026,11,29,7,0,'Asia/Kolkata')).toISOString());
console.log('NY 2026-03-08 03:30 (DST) ->', new Date(zonedToUtc(2026,3,8,3,30,'America/New_York')).toISOString());
// synthetic straight drive Kolkata -> Digha
const coords=[]; const N=200; for(let i=0;i<=N;i++){coords.push([88.36+(87.51-88.36)*i/N, 22.57+(21.63-22.57)*i/N]);}
const dur=new Array(N).fill(4*3600/N);
const tr=buildTrack(coords,dur,1);
const r=analyse(tr, zonedToUtc(2026,11,29,7,0,'Asia/Kolkata'));
console.log(r.tally, r.L.toFixed(1), r.R.toFixed(1), verdict(r), r.phases.map(p=>[p.cls,new Date(p.start).toISOString().slice(11,16)]));

if (maxEl > 0.8 || maxAz > 3) { console.error('Sun position drifted from reference'); process.exit(1); }
if (r.tally.left < 200) { console.error('Sample trip classification changed'); process.exit(1); }
import('../js/explain.js').then(({ explain }) => {
  const e = explain({ az: 120, el: 12, heading: 215, rel: 265, cls: 'left', lat: 22.5 }, { maxEl: 46, decl: -21, month: 10 });
  if (!/LEFT/.test(e.title) || !/early/.test(e.lines.join(' '))) { console.error('explain() wording broke', e); process.exit(1); }
  console.log('tests passed');
});
