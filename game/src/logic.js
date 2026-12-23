// SIDEWAYS IS FASTER — pure race logic (no DOM). Top-down kart racing where
// drifting is the only way to charge boost, and boost only burns while you are
// still drifting: the fastest line through a corner is sideways, and letting
// go of the drift to "use" your boost wastes it. 8 karts, 3 laps, bananas,
// shells, stars, item boxes, rubber-banded AI that drifts and burns too.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const TAU = Math.PI * 2;
export function angDiff(a, b) { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; }

// ---- Track: closed Catmull-Rom loop, sampled --------------------------------
const CTRL = [ // scaled x1.35 in buildTrack for ~20s laps
  [0, -620], [420, -600], [700, -380], [640, -60], [880, 180], [760, 520],
  [380, 620], [60, 460], [-240, 640], [-620, 560], [-780, 220], [-560, -40],
  [-760, -360], [-460, -580],
];
export const TRACK_HALF = 92;            // half road width, world units
export const SAMPLES = 560;
export function buildTrack() {
  const pts = [];
  const n = CTRL.length;
  for (let i = 0; i < n; i++) {
    const p0 = CTRL[(i - 1 + n) % n], p1 = CTRL[i], p2 = CTRL[(i + 1) % n], p3 = CTRL[(i + 2) % n];
    const segs = Math.round(SAMPLES / n);
    for (let j = 0; j < segs; j++) {
      const t = j / segs, t2 = t * t, t3 = t2 * t;
      pts.push([1.35 * (
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3)),
        1.35 * (0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)),
      ]);
    }
  }
  const N = pts.length, tan = [], nor = [], curv = [];
  for (let i = 0; i < N; i++) {
    const a = pts[(i - 1 + N) % N], b = pts[(i + 1) % N];
    let dx = b[0] - a[0], dy = b[1] - a[1]; const L = Math.hypot(dx, dy) || 1;
    dx /= L; dy /= L; tan.push([dx, dy]); nor.push([-dy, dx]);
  }
  for (let i = 0; i < N; i++) {
    const a = tan[(i - 6 + N) % N], b = tan[(i + 6) % N];
    curv.push(Math.abs(angDiff(Math.atan2(b[1], b[0]), Math.atan2(a[1], a[0]))));
  }
  let length = 0;
  for (let i = 0; i < N; i++) { const a = pts[i], b = pts[(i + 1) % N]; length += Math.hypot(b[0] - a[0], b[1] - a[1]); }
  return { pts, tan, nor, curv, N, length };
}
export const TRACK = buildTrack();
export function nearestIdx(x, y, hint) {
  const { pts, N } = TRACK; let best = hint ?? 0, bd = Infinity;
  const scan = (from, to) => {
    for (let k = from; k <= to; k++) {
      const i = ((k % N) + N) % N, dx = pts[i][0] - x, dy = pts[i][1] - y, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = i; }
    }
  };
  if (hint === undefined) scan(0, N - 1); else scan(hint - 48, hint + 48);
  return { idx: best, dist: Math.sqrt(bd) };
}
export function pointAt(idxFloat, lane = 0) {
  const { pts, nor, N } = TRACK;
  const i = ((Math.floor(idxFloat) % N) + N) % N, f = idxFloat - Math.floor(idxFloat);
  const j = (i + 1) % N;
  return [
    pts[i][0] + (pts[j][0] - pts[i][0]) * f + nor[i][0] * lane,
    pts[i][1] + (pts[j][1] - pts[i][1]) * f + nor[i][1] * lane,
  ];
}

// ---- Race state --------------------------------------------------------------
export const LAPS = 3, RACERS = 8;
export const NAMES = ['YOU', 'MOMO', 'PIXL', 'BIBI', 'TURBO', 'NOODLE', 'ZAZA', 'KOBO'];
export const COLORS = ['#ffcf3f', '#ff5d73', '#4fc3f7', '#9ccc65', '#ba68c8', '#ffb74d', '#4db6ac', '#f06292'];
const ITEMS = ['banana', 'shell', 'charge', 'star'];

export function createRace(seed = 20261223) {
  const rng = mulberry32(seed);
  const karts = [];
  for (let i = 0; i < RACERS; i++) {
    const row = Math.floor(i / 2), lane = (i % 2 === 0 ? -1 : 1) * 38;
    const back = 14 + row * 16;                       // samples behind the line
    const [x, y] = pointAt(-back, lane);
    const t = TRACK.tan[(((-back) % TRACK.N) + TRACK.N) % TRACK.N];
    karts.push({
      id: i, name: NAMES[i], color: COLORS[i], isPlayer: i === 0,
      x, y, vx: 0, vy: 0, angle: Math.atan2(t[1], t[0]),
      idx: ((TRACK.N - back) % TRACK.N), progress: -back, lap: 1,
      charge: 0, drifting: false, driftDir: 0, boosting: false, slip: 0,
      item: null, roulette: 0, spin: 0, star: 0, finished: 0, bestLap: 0, lapStart: 0,
      skill: i === 0 ? 1 : 0.9 + rng() * 0.14, laneBias: (rng() - 0.5) * 70,
      aiPhase: rng() * TAU, offTrack: false, speed: 0,
    });
  }
  const boxes = [];
  for (const at of [0.18, 0.46, 0.75, 0.98]) // straights, where the racing line actually goes
    for (const lane of [-42, 0, 42]) {
      const idx = Math.floor(at * TRACK.N), [x, y] = pointAt(idx, lane);
      boxes.push({ x, y, idx, lane, active: true, respawn: 0 });
    }
  return { seed, rng, karts, boxes, bananas: [], shells: [], time: 0, started: false, events: [] };
}

function aiInput(state, k) {
  const look = 26 + k.speed * 0.055;
  const wobble = Math.sin(state.time * 0.35 + k.aiPhase) * 26;
  const [tx, ty] = pointAt(k.progress + look, clamp(k.laneBias + wobble, -58, 58));
  const want = Math.atan2(ty - k.y, tx - k.x);
  const diff = angDiff(want, k.angle);
  const curveAhead = TRACK.curv[((Math.floor(k.progress + 34) % TRACK.N) + TRACK.N) % TRACK.N];
  // rubber band: gentle, keeps the pack honest without teleporting anyone
  const player = state.karts[0];
  const gap = (player.progress - k.progress) / TRACK.N;      // laps behind player
  const band = clamp(1 + gap * 0.16, 0.93, 1.09);
  const drift = curveAhead > 0.2 && k.speed > 210 && Math.abs(diff) > 0.12;
  return {
    steer: clamp(diff * 2.4, -1, 1),
    throttle: Math.abs(diff) > 1.15 ? 0.25 : 1,
    brake: curveAhead > 0.85 && k.speed > 430,
    drift,
    boost: drift && k.charge > 0.3,               // AI obeys the same twist
    item: k.item && state.rng() < 0.006,
    band,
  };
}

const MAX_SPEED = 520, BOOST_SPEED = 700;
export function stepRace(state, playerInput, dt) {
  state.events.length = 0;
  if (state.started) state.time += dt;
  for (const k of state.karts) {
    const inp = k.isPlayer && playerInput ? playerInput : aiInput(state, k);
    stepKart(state, k, inp, dt);
  }
  // kart-kart soft collisions
  for (let i = 0; i < RACERS; i++) for (let j = i + 1; j < RACERS; j++) {
    const a = state.karts[i], b = state.karts[j];
    const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
    if (d2 > 0.01 && d2 < 42 * 42) {
      const d = Math.sqrt(d2), push = (42 - d) / 2, nx = dx / d, ny = dy / d;
      a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rel < 0) { a.vx += nx * rel * 0.6; a.vy += ny * rel * 0.6; b.vx -= nx * rel * 0.6; b.vy -= ny * rel * 0.6; }
    }
  }
  stepItems(state, dt);
  return state.events;
}

function stepKart(state, k, inp, dt) {
  const fx = Math.cos(k.angle), fy = Math.sin(k.angle);
  const rx = -fy, ry = fx;
  let vf = k.vx * fx + k.vy * fy, vr = k.vx * rx + k.vy * ry;
  k.speed = Math.hypot(k.vx, k.vy);
  k.slip = k.speed > 40 ? Math.atan2(vr, Math.max(1, vf)) : 0;

  const near = nearestIdx(k.x, k.y, k.idx);
  let dIdx = near.idx - k.idx;
  if (dIdx > TRACK.N / 2) dIdx -= TRACK.N; if (dIdx < -TRACK.N / 2) dIdx += TRACK.N;
  const prevLap = Math.floor(k.progress / TRACK.N);
  k.idx = near.idx; k.progress += dIdx;
  const newLap = Math.floor(k.progress / TRACK.N);
  k.offTrack = near.dist > TRACK_HALF;
  if (state.started && newLap > prevLap && k.progress > 0) {
    const lapTime = state.time - k.lapStart; k.lapStart = state.time;
    if (k.lap >= 1 && lapTime > 5 && (!k.bestLap || lapTime < k.bestLap)) k.bestLap = lapTime;
    k.lap = newLap + 1;
    if (newLap >= LAPS && !k.finished) {
      k.finished = state.time;
      state.events.push({ type: 'finish', kart: k.id });
    } else if (k.isPlayer) state.events.push({ type: 'lap', lap: k.lap, final: k.lap === LAPS });
  }
  // soft wall at the grass edge: bounce back in, lose a little speed
  if (near.dist > TRACK_HALF + 30) {
    const c = TRACK.pts[near.idx];
    let nx = k.x - c[0], ny = k.y - c[1]; const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L;
    k.x = c[0] + nx * (TRACK_HALF + 30); k.y = c[1] + ny * (TRACK_HALF + 30);
    const vn = k.vx * nx + k.vy * ny;
    if (vn > 0) { k.vx -= nx * vn * 1.4; k.vy -= ny * vn * 1.4; }
  }

  if (k.spin > 0) {
    k.spin -= dt; k.angle += dt * 11; vf *= Math.exp(-2.4 * dt); vr *= Math.exp(-2.4 * dt);
    k.drifting = false; k.boosting = false;
  } else if (state.started && !k.finished) {
    const steer = clamp(inp.steer || 0, -1, 1);
    const wantDrift = !!inp.drift && k.speed > 200 && Math.abs(steer) > 0.15 && vf > 60;
    if (wantDrift && !k.drifting) k.driftDir = Math.sign(steer);
    k.drifting = wantDrift;
    const turnRate = (k.drifting ? 2.55 : 1.85) * clamp(Math.abs(vf) / 260, 0, 1) * (vf < 0 ? -1 : 1);
    k.angle += steer * turnRate * dt * (k.drifting ? 1 : clamp(1 - Math.abs(vf) / 1400, 0.55, 1));

    // THE TWIST: drift charges; boost burns only while still drifting.
    if (k.drifting) k.charge = clamp(k.charge + dt * (0.95 + Math.abs(k.slip) * 2.2), 0, 3.4);
    else k.charge = clamp(k.charge - dt * 0.12, 0, 3.4);
    k.boosting = !!(inp.boost && k.drifting && k.charge > 0.02);
    if (inp.boost && !k.drifting && k.isPlayer && k.charge > 0.3)
      state.events.push({ type: 'boost-wasted' });
    if (k.boosting) k.charge = clamp(k.charge - dt * 1.15, 0, 3.4);

    const top = (k.boosting || k.star > 0 ? BOOST_SPEED : MAX_SPEED) * (inp.band || 1) * (k.isPlayer ? 1 : k.skill);
    if (inp.throttle) vf += (k.offTrack ? 150 : 330) * dt * clamp(1 - vf / (top * 1.25), 0, 1.4);
    if (inp.brake) vf -= (vf > 30 ? 460 : 190) * dt;
    if (k.boosting) vf += 560 * dt;
    if (k.star > 0) { vf += 300 * dt; k.star -= dt; }
    const drag = k.offTrack ? 1.15 : 0.32;
    vf *= Math.exp(-drag * dt * (vf > top ? 2.6 : 1));
    vf = clamp(vf, -150, BOOST_SPEED + 60);
    const grip = k.drifting ? 1.15 : 7.5;
    vr *= Math.exp(-grip * dt);
    if (inp.item && k.item && k.roulette <= 0) useItem(state, k);
  } else {
    vf *= Math.exp(-1.2 * dt); vr *= Math.exp(-1.2 * dt);
    k.drifting = false; k.boosting = false;
  }
  if (k.roulette > 0) {
    k.roulette = Math.max(0, k.roulette - dt);
    if (k.roulette <= 0) { k.item = ITEMS[Math.floor(state.rng() * ITEMS.length)]; if (k.isPlayer) state.events.push({ type: 'item', item: k.item }); }
  }
  const nfx = Math.cos(k.angle), nfy = Math.sin(k.angle);
  k.vx = nfx * vf - nfy * vr; k.vy = nfy * vf + nfx * vr;
  k.x += k.vx * dt; k.y += k.vy * dt;
}

function useItem(state, k) {
  const item = k.item; k.item = null;
  if (item === 'banana') {
    state.bananas.push({ x: k.x - Math.cos(k.angle) * 34, y: k.y - Math.sin(k.angle) * 34, owner: k.id, age: 0 });
    state.events.push({ type: 'banana', kart: k.id });
  } else if (item === 'shell') {
    state.shells.push({ x: k.x + Math.cos(k.angle) * 36, y: k.y + Math.sin(k.angle) * 36,
      vx: Math.cos(k.angle) * 760 + k.vx * 0.4, vy: Math.sin(k.angle) * 760 + k.vy * 0.4, owner: k.id, age: 0 });
    state.events.push({ type: 'shell', kart: k.id });
  } else if (item === 'charge') {
    k.charge = 3.4; state.events.push({ type: 'charge', kart: k.id });
  } else if (item === 'star') {
    k.star = 4; state.events.push({ type: 'star', kart: k.id });
  }
}

function stepItems(state, dt) {
  for (const b of state.boxes) {
    if (!b.active) { b.respawn -= dt; if (b.respawn <= 0) b.active = true; continue; }
    for (const k of state.karts) {
      if (k.item || k.roulette > 0 || k.finished) continue;
      const dx = k.x - b.x, dy = k.y - b.y;
      if (dx * dx + dy * dy < 46 * 46) {
        b.active = false; b.respawn = 10; k.roulette = 0.7;
        if (k.isPlayer) state.events.push({ type: 'pickup' });
        break;
      }
    }
  }
  state.bananas = state.bananas.filter((b) => {
    b.age += dt; if (b.age > 45) return false;
    for (const k of state.karts) {
      if (k.id === b.owner && b.age < 1.2) continue;
      const dx = k.x - b.x, dy = k.y - b.y;
      if (dx * dx + dy * dy < 26 * 26) {
        if (k.star <= 0 && k.spin <= 0) { k.spin = 1.15; k.charge *= 0.4; state.events.push({ type: 'spin', kart: k.id, by: 'banana' }); }
        return false;
      }
    }
    return true;
  });
  state.shells = state.shells.filter((s) => {
    s.age += dt; if (s.age > 6) return false;
    // gentle homing toward the nearest kart ahead of the owner
    let target = null, bd = 520 * 520;
    for (const k of state.karts) {
      if (k.id === s.owner) continue;
      const dx = k.x - s.x, dy = k.y - s.y, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; target = k; }
    }
    if (target) {
      const want = Math.atan2(target.y - s.y, target.x - s.x);
      const cur = Math.atan2(s.vy, s.vx), sp = Math.hypot(s.vx, s.vy);
      const na = cur + clamp(angDiff(want, cur), -2.2 * dt, 2.2 * dt);
      s.vx = Math.cos(na) * sp; s.vy = Math.sin(na) * sp;
    }
    s.x += s.vx * dt; s.y += s.vy * dt;
    for (const k of state.karts) {
      if (k.id === s.owner && s.age < 0.8) continue;
      const dx = k.x - s.x, dy = k.y - s.y;
      if (dx * dx + dy * dy < 28 * 28) {
        if (k.star <= 0 && k.spin <= 0) { k.spin = 1.3; k.charge *= 0.4; state.events.push({ type: 'spin', kart: k.id, by: 'shell' }); }
        return false;
      }
    }
    return true;
  });
}

export function standings(state) {
  return [...state.karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finished - b.finished;
    if (a.finished) return -1; if (b.finished) return 1;
    return b.progress - a.progress;
  });
}
export function chargeTier(charge) { return charge >= 2.6 ? 3 : charge >= 1.5 ? 2 : charge >= 0.7 ? 1 : 0; }
export function fmtTime(t) {
  if (!t && t !== 0) return '--:--.-';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}
