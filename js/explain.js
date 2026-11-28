// Plain-language "why" for one moment of the trip — written so a child can follow it.
const DIRS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const dirName = deg => DIRS[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// s: sample {az, el, heading, rel, cls, lat}; day: {maxEl, decl, month}
export function explain(s, day) {
  const el = Math.round(s.el), lines = [];
  lines.push(`The road goes ${dirName(s.heading)}.`);
  if (s.el <= 0) {
    return {
      title: 'No sun right now', short: 'The sun has set, so either side is fine.',
      lines: [lines[0], 'The sun is below the horizon: your side of Earth has turned away from it.', 'Either side is fine.'],
    };
  }
  const height = el < 15 ? `low, only ${el}° up` : el < 45 ? `${el}° up` : el <= 68 ? `high, ${el}° up` : `almost overhead, ${el}° up`;
  lines.push(`The sun is in the ${dirName(s.az)}, ${height}.`);
  const rel = s.rel, span = rel <= 180 ? rel : 360 - rel;
  const result = {
    left: { title: 'Sun on your LEFT', text: `Turn ${Math.round(span)}° left from the car's nose to face the sun, so it shines in through the left windows. The right side stays in shade.` },
    right: { title: 'Sun on your RIGHT', text: `Turn ${Math.round(span)}° right from the car's nose to face the sun, so it shines in through the right windows. The left side stays in shade.` },
    ahead: { title: s.el < 20 ? 'Low sun AHEAD — glare' : 'Sun AHEAD', text: s.el < 20 ? 'The sun is in front of the car and low, so it shines straight into the driver’s eyes. Both sides are shaded.' : 'The sun is in front of the car, so it comes through the windscreen. Both sides are mostly shaded.' },
    behind: { title: 'Sun BEHIND', text: 'The sun is behind the car, so it lands on the rear glass. Both sides are mostly shaded.' },
    overhead: { title: 'Sun OVERHEAD', text: 'The sun is so high that the roof takes it. Both sides are shaded.' },
  }[s.cls];
  lines.push(result.text);
  // why is it this high?
  const morning = s.az < 180;
  let why;
  if (s.el < 15) why = morning ? 'It is low because it is early: this part of Earth has only just turned to face the sun.' : 'It is low because the day is ending: Earth is turning this place away from the sun.';
  else if (day && s.el >= day.maxEl - 4) {
    const month = MONTHS[day.month];
    if (s.lat > day.decl + 5) why = `It is close to midday, the highest the sun gets today (about ${Math.round(day.maxEl)}°). It is not overhead because in ${month} the sun shines most directly on the southern half of Earth, so from here it stays in the southern sky.`;
    else if (s.lat < day.decl - 5) why = `It is close to midday, the highest the sun gets today (about ${Math.round(day.maxEl)}°). In ${month} the sun shines most directly on the northern half of Earth, so from here it stays in the northern sky.`;
    else why = `It is close to midday and the sun is nearly overhead (about ${Math.round(day.maxEl)}°), because in ${month} the sun is right above this part of Earth.`;
  } else why = morning ? 'It is still climbing: Earth keeps turning this place towards the sun until midday.' : 'It is coming down: after midday Earth turns this place slowly away from the sun.';
  lines.push(why);
  const where = el < 15 ? 'low' : el > 68 ? 'overhead' : `${el}° up`;
  const end = { left: 'so it lands on the LEFT side.', right: 'so it lands on the RIGHT side.', ahead: s.el < 20 ? 'so it is in front of you, in your eyes.' : 'so it is in front of you.', behind: 'so it is behind you.', overhead: 'so the roof takes it.' }[s.cls];
  const short = `Road heads ${dirName(s.heading)}, sun is ${dirName(s.az)} and ${where}, ${end}`;
  return { title: result.title, short, lines };
}
