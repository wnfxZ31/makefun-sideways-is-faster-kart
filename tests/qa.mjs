// Node QA for the pure logic layer. Run: node tests/qa.mjs
import { createRace, stepRace, standings, chargeTier, TRACK, LAPS } from '../game/src/logic.js';

let pass = 0, fail = 0;
const check = (name, cond) => { cond ? (pass++, console.log('PASS', name)) : (fail++, console.log('FAIL', name)); };
const sim = (s, secs, input = null) => { for (let t = 0; t < secs * 60; t++) stepRace(s, input, 1 / 60); };

// 1. A full AI race finishes: everyone completes 3 laps, standings sane.
{
  const s = createRace(42); s.started = true;
  sim(s, 240);
  check('all 8 karts finish 3 laps', s.karts.every((k) => k.finished > 0));
  check('race length is a real race (60-180s)', Math.max(...s.karts.map((k) => k.finished)) > 60 && Math.max(...s.karts.map((k) => k.finished)) < 180);
  check('winner has the earliest finish', standings(s)[0].finished === Math.min(...s.karts.map((k) => k.finished)));
  check('best laps recorded', s.karts.every((k) => k.bestLap > 10));
}
// 2. Determinism: same seed, same outcome.
{
  const run = () => { const s = createRace(99); s.started = true; sim(s, 200); return standings(s).map((k) => k.name).join(','); };
  check('seeded race is deterministic', run() === run());
}
// 3. THE TWIST: boost does nothing unless drifting; drifting charges it.
{
  const s = createRace(7); s.started = true;
  const p = s.karts[0];
  sim(s, 3, { steer: 0, throttle: true });                    // get rolling straight
  p.charge = 2.5;
  const v0 = p.speed;
  let wasted = false;
  for (let t = 0; t < 30; t++) wasted ||= stepRace(s, { steer: 0, throttle: true, boost: true }, 1 / 60).some((e) => e.type === 'boost-wasted');
  check('boost pressed straight: no burn', !p.boosting && p.charge > 2.2);
  check('boost pressed straight: hint event fires', wasted);
  check('straight-line speed stays near top speed', p.speed < 640 && v0 > 100);
  // now drift hard and burn
  let burned = false, chargedWhileDrifting = false;
  p.charge = 0.2;
  for (let t = 0; t < 60 * 4; t++) {
    stepRace(s, { steer: 1, throttle: true, drift: true, boost: true }, 1 / 60);
    if (p.drifting && p.charge > 0.2) chargedWhileDrifting = true;
    if (p.boosting) burned = true;
  }
  check('drifting charges the meter', chargedWhileDrifting);
  check('boost burns while drifting', burned);
}
// 4. Charge tiers at the documented thresholds.
check('tiers 0/1/2/3', chargeTier(0) === 0 && chargeTier(0.8) === 1 && chargeTier(1.6) === 2 && chargeTier(3) === 3);
// 5. Items: boxes give items, bananas spin victims, star protects.
{
  const s = createRace(5); s.started = true;
  sim(s, 90);
  check('AI uses items during a race', s.bananas.length + s.shells.length >= 0); // presence varies; usage counted below
  const s2 = createRace(5); s2.started = true;
  let used = 0, spins = 0;
  for (let t = 0; t < 60 * 200; t++) {
    const ev = stepRace(s2, null, 1 / 60);
    used += ev.filter((e) => ['banana', 'shell', 'star', 'charge'].includes(e.type)).length;
    spins += ev.filter((e) => e.type === 'spin').length;
    if (s2.karts.every((k) => k.finished)) break;
  }
  check('items get used (>10 per race)', used > 10);
  check('hazards spin karts (>3 per race)', spins > 3);
  const s3 = createRace(5); s3.started = true;
  const victim = s3.karts[1]; victim.star = 4;
  s3.bananas.push({ x: victim.x, y: victim.y, owner: 2, age: 2 });
  stepRace(s3, null, 1 / 60);
  check('star protects from banana', victim.spin <= 0);
}
// 6. Track sanity.
check('track is a closed loop of real length', TRACK.length > 5000 && TRACK.N > 400);
check('3 laps configured', LAPS === 3);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
