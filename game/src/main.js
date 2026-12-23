// SIDEWAYS IS FASTER — canvas renderer, input, WebAudio. Logic lives in logic.js.
import { createRace, stepRace, standings, chargeTier, fmtTime, TRACK, TRACK_HALF, LAPS, pointAt, mulberry32, clamp } from './logic.js';

const cv = document.getElementById('game'), ctx = cv.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(2, devicePixelRatio || 1);
  W = innerWidth; H = innerHeight;
  cv.width = W * DPR; cv.height = H * DPR;
}
addEventListener('resize', resize); resize();

// deterministic scenery: trees + tire stacks off the racing surface
const scenery = [];
{
  const rng = mulberry32(777);
  for (let i = 0; i < 900 && scenery.length < 240; i++) {
    const x = (rng() - 0.5) * 3000, y = (rng() - 0.5) * 2400;
    let md = Infinity;
    for (let j = 0; j < TRACK.N; j += 4) { const dx = TRACK.pts[j][0] - x, dy = TRACK.pts[j][1] - y; md = Math.min(md, dx * dx + dy * dy); }
    if (md > (TRACK_HALF + 55) ** 2) scenery.push({ x, y, r: 16 + rng() * 26, hue: rng(), tire: rng() < 0.14 });
  }
}

let mode = 'title';            // title | countdown | race | results
let race = createRace(20261223);
race.started = true;           // title screen runs a live AI demo behind the logo
let countT = 0, msg = '', msgT = 0, hintT = 0, camX = 0, camY = 0, shake = 0;
const particles = [];
const keys = {};
let touchMode = false;
const touch = { left: 0, right: 0, gas: 0, brake: 0, drift: 0, boost: 0, item: 0 };

function say(t) { statusEl.textContent = t; }
function banner(t, secs = 2.2) { msg = t; msgT = secs; say(t); }

function startRace() {
  race = createRace((Math.random() * 1e9) | 0);
  mode = 'countdown'; countT = 3.6; particles.length = 0;
  const p = race.karts[0]; camX = p.x; camY = p.y;
  banner('Get ready… drift to charge, burn boost only while drifting!', 3);
  initAudio();
}
function toTitle() {
  race = createRace(20261223); race.started = true; mode = 'title';
}

addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys[e.code] = true; initAudio();
  if (e.repeat) return;
  if (mode === 'title' && (e.code === 'Enter' || e.code === 'Space')) startRace();
  else if (mode === 'results' && (e.code === 'Enter' || e.code === 'KeyR')) startRace();
  else if (e.code === 'KeyR' && mode === 'race') startRace();
  else if (e.code === 'KeyM') muted = !muted;
  else if (e.code === 'Escape') toTitle();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
cv.addEventListener('pointerdown', (e) => {
  initAudio();
  if (e.pointerType === 'touch') touchMode = true;
  if (mode === 'title' || mode === 'results') { startRace(); return; }
  touchHit(e, 1);
});
cv.addEventListener('pointerup', (e) => touchHit(e, 0));
cv.addEventListener('pointercancel', () => { for (const k in touch) touch[k] = 0; });
function touchButtons() {
  const s = Math.min(W, H) * 0.13, y = H - s - 18;
  return [
    ['left', 18, y, s], ['right', 30 + s, y, s],
    ['item', W - 18 - s, y - s - 14, s], ['boost', W - 30 - 2 * s, y - s - 14, s],
    ['drift', W - 42 - 3 * s, y, s], ['brake', W - 30 - 2 * s, y, s], ['gas', W - 18 - s, y, s],
  ];
}
function touchHit(e, v) {
  if (!touchMode && e.pointerType !== 'touch') return;
  for (const [name, x, y, s] of touchButtons())
    if (e.clientX >= x && e.clientX <= x + s && e.clientY >= y && e.clientY <= y + s) touch[name] = v;
}

function playerInput() {
  return {
    steer: ((keys.ArrowRight || keys.KeyD || touch.right) ? 1 : 0) - ((keys.ArrowLeft || keys.KeyA || touch.left) ? 1 : 0),
    throttle: !!(keys.ArrowUp || keys.KeyW || touch.gas),
    brake: !!(keys.ArrowDown || keys.KeyS || touch.brake),
    drift: !!(keys.ShiftLeft || keys.ShiftRight || keys.KeyJ || touch.drift),
    boost: !!(keys.Space || keys.KeyK || touch.boost),
    item: !!(keys.KeyE || keys.KeyL || touch.item),
  };
}

// ---- audio: tiny WebAudio synth, no assets -----------------------------------
let AC = null, engineOsc = null, engineGain = null, muted = false;
function initAudio() {
  if (AC || SHOT) return;
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = AC.createOscillator(); engineOsc.type = 'sawtooth';
    const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700;
    engineGain = AC.createGain(); engineGain.gain.value = 0;
    engineOsc.connect(f).connect(engineGain).connect(AC.destination);
    engineOsc.start();
  } catch { AC = null; }
}
function beep(freq, dur = 0.12, type = 'square', vol = 0.12, slide = 0) {
  if (!AC || muted) return;
  const o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime;
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(AC.destination); o.start(t); o.stop(t + dur);
}
function jingle(win) { [523, 659, 784, win ? 1046 : 392].forEach((f, i) => setTimeout(() => beep(f, 0.22, 'triangle', 0.16), i * 140)); }

// ---- simulation ---------------------------------------------------------------
let last = performance.now(), acc = 0, demoT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!SHOT) {
    acc += dt;
    const step = 1 / 60;
    while (acc >= step) { tick(step); acc -= step; }
  }
  draw();
}
function tick(dt) {
  if (msgT > 0) msgT -= dt;
  if (hintT > 0) hintT -= dt;
  if (mode === 'countdown') {
    const before = Math.ceil(countT);
    countT -= dt;
    if (Math.ceil(countT) !== before && countT > 0.6) beep(440, 0.15);
    if (countT <= 0.6 && !race.started) { race.started = true; banner('GO!', 1.1); beep(880, 0.35, 'square', 0.16); }
    if (countT <= 0) mode = 'race';
    stepRace(race, { steer: 0, throttle: false }, dt);
    return;
  }
  const events = stepRace(race, mode === 'race' ? playerInput() : null, dt);
  if (mode === 'title') { demoT += dt; if (demoT > 75) { toTitle(); demoT = 0; } }
  for (const ev of events) handleEvent(ev);
  spawnParticles(dt);
  const p = race.karts[0];
  if (mode === 'race' && p.finished && msgT <= 0) { mode = 'results'; jingle(standings(race)[0].isPlayer); }
  if (engineOsc && !muted) {
    const racing = mode === 'race' || mode === 'countdown';
    engineOsc.frequency.value = 55 + p.speed * 0.28 + (p.drifting ? 26 : 0);
    engineGain.gain.value = racing ? 0.035 + p.speed / 520 * 0.03 : 0;
  } else if (engineGain) engineGain.gain.value = 0;
}
function handleEvent(ev) {
  const p = race.karts[0];
  if (mode !== 'race') return;
  if (ev.type === 'lap') { banner(ev.final ? 'FINAL LAP!' : `Lap ${ev.lap} / ${LAPS}`); beep(660, 0.15, 'triangle', 0.14); }
  else if (ev.type === 'pickup') beep(990, 0.1, 'sine', 0.14, 500);
  else if (ev.type === 'item') { banner(`Item: ${ev.item.toUpperCase()} — press E`, 1.4); }
  else if (ev.type === 'boost-wasted') { if (hintT <= 0) { banner('Boost only burns SIDEWAYS — hold drift!', 1.6); hintT = 4; } }
  else if (ev.type === 'spin' && ev.kart === 0) { banner(ev.by === 'shell' ? 'Shell hit!' : 'Banana!'); shake = 9; beep(300, 0.4, 'sawtooth', 0.14, -220); }
  else if (ev.type === 'spin') beep(500, 0.12, 'sine', 0.05, -200);
  else if (ev.type === 'star' && ev.kart === 0) { banner('STAR POWER!'); beep(784, 0.3, 'triangle', 0.15, 600); }
  else if (ev.type === 'charge' && ev.kart === 0) banner('Full drift charge! Burn it sideways!');
  else if (ev.type === 'finish' && ev.kart === 0) {
    const pos = standings(race).findIndex((k) => k.isPlayer) + 1;
    banner(`FINISH — P${pos} in ${fmtTime(p.finished)}!`, 3.4);
  }
}
const TIER_COLORS = ['#cfd8dc', '#4fc3f7', '#ffb74d', '#e040fb'];
function spawnParticles(dt) {
  for (const k of race.karts) {
    if (k.drifting && Math.random() < 0.85) {
      const tier = chargeTier(k.charge);
      particles.push({ x: k.x - Math.cos(k.angle) * 16 + (Math.random() - 0.5) * 18,
        y: k.y - Math.sin(k.angle) * 16 + (Math.random() - 0.5) * 18,
        vx: -k.vx * 0.12 + (Math.random() - 0.5) * 40, vy: -k.vy * 0.12 + (Math.random() - 0.5) * 40,
        life: 0.55, max: 0.55, r: 5 + tier * 2.4, color: tier ? TIER_COLORS[tier] : 'rgba(240,240,240,0.75)', smoke: !tier });
    }
    if (k.boosting) particles.push({ x: k.x - Math.cos(k.angle) * 24, y: k.y - Math.sin(k.angle) * 24,
      vx: -Math.cos(k.angle) * 260, vy: -Math.sin(k.angle) * 260, life: 0.3, max: 0.3, r: 11, color: '#ff7043', flame: true });
    if (k.star > 0 && Math.random() < 0.6) particles.push({ x: k.x + (Math.random() - 0.5) * 44, y: k.y + (Math.random() - 0.5) * 44,
      vx: 0, vy: -30, life: 0.5, max: 0.5, r: 5, color: '#fff176', star: true });
  }
  for (let i = particles.length - 1; i >= 0; i--) {
    const q = particles[i]; q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt;
    if (q.life <= 0) particles.splice(i, 1);
  }
  if (particles.length > 700) particles.splice(0, particles.length - 700);
}

// ---- drawing ------------------------------------------------------------------
function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function draw() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const p = race.karts[0];
  const titleView = mode === 'title';
  const zoom = titleView ? Math.min(W / 2900, H / 2100) : clamp(Math.min(W, H) / 780, 0.62, 1.25);
  if (!titleView) {
    const tx = p.x + p.vx * 0.32, ty = p.y + p.vy * 0.32;
    camX += (tx - camX) * 0.09; camY += (ty - camY) * 0.09;
  }
  const cx = titleView ? 0 : camX + (shake ? (Math.random() - 0.5) * shake : 0);
  const cy = titleView ? 0 : camY + (shake ? (Math.random() - 0.5) * shake : 0);
  if (shake > 0) shake *= 0.86;
  // grass with mow stripes
  ctx.fillStyle = '#43a047'; ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(W / 2, H / 2); ctx.scale(zoom, zoom); ctx.translate(-cx, -cy);
  ctx.fillStyle = '#4caf50';
  const x0 = cx - W / zoom / 2 - 160, x1 = cx + W / zoom / 2 + 160;
  for (let x = Math.floor(x0 / 320) * 320; x < x1; x += 320) ctx.fillRect(x, cy - H / zoom / 2 - 160, 160, H / zoom + 320);
  drawTrack(); drawScenery(); drawBoxes(); drawHazards(); drawParticles(); drawKarts();
  ctx.restore();
  if (titleView) drawTitle(); else { drawHUD(p); if (mode === 'countdown') drawCountdown(); if (mode === 'results') drawResults(); }
  if (touchMode && mode === 'race') drawTouch();
}
function trackPath() {
  ctx.beginPath();
  TRACK.pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  ctx.closePath();
}
function drawTrack() {
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  trackPath(); ctx.strokeStyle = '#e8e8e8'; ctx.lineWidth = TRACK_HALF * 2 + 26; ctx.stroke();
  trackPath(); ctx.strokeStyle = '#d32f2f'; ctx.lineWidth = TRACK_HALF * 2 + 26;
  ctx.setLineDash([46, 46]); ctx.stroke(); ctx.setLineDash([]);
  trackPath(); ctx.strokeStyle = '#37474f'; ctx.lineWidth = TRACK_HALF * 2; ctx.stroke();
  trackPath(); ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 5;
  ctx.setLineDash([34, 40]); ctx.stroke(); ctx.setLineDash([]);
  // start/finish checker
  const [sx, sy] = TRACK.pts[0], [nx, ny] = TRACK.nor[0], [tx, ty] = TRACK.tan[0];
  for (let i = -6; i < 6; i++) for (let j = 0; j < 2; j++) {
    ctx.fillStyle = (i + j) % 2 ? '#111' : '#fff';
    const px = sx + nx * i * (TRACK_HALF / 6) + tx * j * 15, py = sy + ny * i * (TRACK_HALF / 6) + ty * j * 15;
    ctx.save(); ctx.translate(px, py); ctx.rotate(Math.atan2(ty, tx)); ctx.fillRect(0, 0, 15, TRACK_HALF / 6); ctx.restore();
  }
}
function drawScenery() {
  for (const s of scenery) {
    if (s.tire) {
      ctx.fillStyle = '#263238'; ctx.beginPath(); ctx.arc(s.x, s.y, 17, 0, 7); ctx.fill();
      ctx.fillStyle = '#eceff1'; ctx.beginPath(); ctx.arc(s.x, s.y, 8, 0, 7); ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.beginPath(); ctx.arc(s.x + 7, s.y + 9, s.r, 0, 7); ctx.fill();
      ctx.fillStyle = s.hue < 0.5 ? '#2e7d32' : '#388e3c';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 7); ctx.fill();
      ctx.fillStyle = s.hue < 0.5 ? '#43a047' : '#66bb6a';
      ctx.beginPath(); ctx.arc(s.x - s.r * 0.28, s.y - s.r * 0.3, s.r * 0.62, 0, 7); ctx.fill();
    }
  }
}
function drawBoxes() {
  const t = performance.now() / 1000;
  for (const b of race.boxes) {
    if (!b.active) continue;
    const bob = Math.sin(t * 3 + b.idx) * 4;
    ctx.save(); ctx.translate(b.x, b.y + bob); ctx.rotate(Math.sin(t * 2 + b.idx) * 0.16);
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; rr(-19, -14, 38, 38, 8); ctx.fill();
    const g = ctx.createLinearGradient(-20, -20, 20, 20);
    g.addColorStop(0, '#ffee58'); g.addColorStop(1, '#fb8c00');
    ctx.fillStyle = g; rr(-20, -20, 40, 40, 9); ctx.fill();
    ctx.strokeStyle = '#fff8e1'; ctx.lineWidth = 3; rr(-20, -20, 40, 40, 9); ctx.stroke();
    ctx.fillStyle = '#4e342e'; ctx.font = 'bold 27px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('?', 0, 2); ctx.restore();
  }
}
function drawHazards() {
  for (const b of race.bananas) {
    ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.age * 0.7);
    ctx.font = '30px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('🍌', 0, 0); ctx.restore();
  }
  for (const s of race.shells) {
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(Math.atan2(s.vy, s.vx));
    ctx.fillStyle = '#43a047'; ctx.beginPath(); ctx.arc(0, 0, 15, 0, 7); ctx.fill();
    ctx.fillStyle = '#c8e6c9'; ctx.beginPath(); ctx.arc(-2, 0, 9, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(11, -5, 3.4, 0, 7); ctx.arc(11, 5, 3.4, 0, 7); ctx.fill();
    ctx.restore();
  }
}
function drawParticles() {
  for (const q of particles) {
    ctx.globalAlpha = clamp(q.life / q.max, 0, 1) * (q.smoke ? 0.5 : 0.95);
    ctx.fillStyle = q.color;
    ctx.beginPath(); ctx.arc(q.x, q.y, q.r * (q.smoke ? 1.7 - q.life / q.max : 1), 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
}
function drawKarts() {
  const order = [...race.karts].sort((a, b) => a.y - b.y);
  for (const k of order) {
    ctx.save(); ctx.translate(k.x, k.y);
    ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.beginPath(); ctx.ellipse(4, 8, 26, 15, 0, 0, 7); ctx.fill();
    ctx.rotate(k.angle);
    // wheels
    ctx.fillStyle = '#212121';
    for (const [wx, wy] of [[13, -17], [13, 17], [-14, -17], [-14, 17]]) { rr(wx - 8, wy - 5, 16, 10, 4); ctx.fill(); }
    // body
    const g = ctx.createLinearGradient(-22, 0, 24, 0);
    g.addColorStop(0, k.color); g.addColorStop(1, '#ffffff');
    ctx.fillStyle = k.star > 0 && (performance.now() / 90 | 0) % 2 ? '#fff176' : g;
    rr(-22, -15, 46, 30, 11); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 2; rr(-22, -15, 46, 30, 11); ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; rr(-13, -10, 20, 20, 7); ctx.fill();      // seat
    ctx.fillStyle = k.color; ctx.beginPath(); ctx.arc(-3, 0, 9.5, 0, 7); ctx.fill(); // helmet
    ctx.fillStyle = '#263238'; rr(1, -7, 7, 14, 3); ctx.fill();                      // visor
    ctx.fillStyle = k.color; rr(-26, -17, 7, 34, 3); ctx.fill();                     // spoiler
    ctx.restore();
    if (k.isPlayer && mode !== 'title') {
      const bob = Math.sin(performance.now() / 220) * 4;
      ctx.fillStyle = '#ffcf3f'; ctx.strokeStyle = '#5d4037'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(k.x, k.y - 42 + bob); ctx.lineTo(k.x - 11, k.y - 60 + bob); ctx.lineTo(k.x + 11, k.y - 60 + bob);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    if (k.spin > 0) { ctx.font = '22px system-ui'; ctx.textAlign = 'center'; ctx.fillText('💫', k.x, k.y - 30); }
  }
}
function panel(x, y, w, h) {
  ctx.fillStyle = 'rgba(13,27,42,0.72)'; rr(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1.5; rr(x, y, w, h, 14); ctx.stroke();
}
function text(t, x, y, size, color = '#fff', align = 'left', weight = 'bold') {
  ctx.font = `${weight} ${size}px system-ui, sans-serif`; ctx.fillStyle = color;
  ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillText(t, x, y);
}
const ITEM_ICON = { banana: '🍌', shell: '🐢', charge: '🔥', star: '⭐' };
function drawHUD(p) {
  const pos = standings(race).findIndex((k) => k.isPlayer) + 1;
  panel(16, 16, 168, 92);
  text(`P${pos}`, 34, 52, 52, pos === 1 ? '#ffcf3f' : '#fff');
  text(`/ 8`, 118, 62, 24, '#b0bec5');
  text(`LAP ${Math.min(p.lap, LAPS)}/${LAPS}`, 34, 92, 21, '#cfd8dc');
  panel(W - 216, 16, 200, 112);
  text(fmtTime(race.time), W - 196, 44, 30);
  text(p.bestLap ? `best ${fmtTime(p.bestLap)}` : 'best --:--.-', W - 196, 80, 19, '#b0bec5');
  text(`${Math.round(p.speed * 0.36)} km/h`, W - 196, 104, 17, '#90caf9');
  // drift charge meter — the twist, front and centre
  const mw = Math.min(430, W * 0.44), mx = W / 2 - mw / 2, my = H - 56;
  panel(mx - 14, my - 34, mw + 28, 76);
  text(p.boosting ? 'BURNING SIDEWAYS!' : p.drifting ? 'DRIFTING — charging…' : 'DRIFT CHARGE', W / 2, my - 16, 17,
    p.boosting ? '#ffab91' : '#cfd8dc', 'center');
  ctx.fillStyle = 'rgba(255,255,255,0.16)'; rr(mx, my, mw, 20, 10); ctx.fill();
  const tier = chargeTier(p.charge);
  ctx.fillStyle = TIER_COLORS[tier];
  if (p.charge > 0.02) { rr(mx, my, mw * clamp(p.charge / 3.4, 0, 1), 20, 10); ctx.fill(); }
  for (const t of [0.7, 1.5, 2.6]) { ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(mx + mw * t / 3.4 - 1.5, my, 3, 20); }
  text('SHIFT drift · SPACE burn (only while drifting) · E item', W / 2, my + 34, 14, '#90a4ae', 'center', 'normal');
  // item slot
  panel(16, H - 112, 92, 92);
  if (p.roulette > 0) text(['🍌', '🐢', '🔥', '⭐'][(performance.now() / 90 | 0) % 4], 62, H - 66, 44, '#fff', 'center');
  else if (p.item) { text(ITEM_ICON[p.item], 62, H - 74, 44, '#fff', 'center'); text('E', 62, H - 34, 16, '#cfd8dc', 'center'); }
  else text('—', 62, H - 66, 34, '#607d8b', 'center');
  drawMinimap();
  if (msgT > 0 && msg) {
    ctx.font = 'bold 40px system-ui'; const w = ctx.measureText(msg).width;
    panel(W / 2 - w / 2 - 26, 26, w + 52, 64);
    text(msg, W / 2, 59, 40, '#fff', 'center');
  }
}
function drawMinimap() {
  const mw = 190, mh = 150, x = W - mw - 16, y = H - mh - 16;
  panel(x, y, mw, mh);
  const sx = (v) => x + mw / 2 + v * 0.062, sy = (v) => y + mh / 2 + v * 0.062;
  ctx.beginPath();
  TRACK.pts.forEach(([px, py], i) => i ? ctx.lineTo(sx(px), sy(py)) : ctx.moveTo(sx(px), sy(py)));
  ctx.closePath(); ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 7; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.strokeStyle = '#37474f'; ctx.lineWidth = 4; ctx.stroke();
  for (const k of race.karts) {
    ctx.fillStyle = k.color; ctx.beginPath(); ctx.arc(sx(k.x), sy(k.y), k.isPlayer ? 6 : 4.4, 0, 7); ctx.fill();
    if (k.isPlayer) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); }
  }
}
function drawCountdown() {
  const n = Math.ceil(countT - 0.6);
  const label = countT > 0.6 ? String(clamp(n, 1, 3)) : 'GO!';
  ctx.font = '900 150px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 14; ctx.strokeStyle = 'rgba(13,27,42,0.85)';
  ctx.strokeText(label, W / 2, H * 0.36);
  ctx.fillStyle = label === 'GO!' ? '#69f0ae' : '#ffcf3f';
  ctx.fillText(label, W / 2, H * 0.36);
}
function drawTitle() {
  ctx.fillStyle = 'rgba(8,20,32,0.45)'; ctx.fillRect(0, 0, W, H);
  const cx = W / 2;
  text('SIDEWAYS', cx, H * 0.24, Math.min(96, W * 0.11), '#ffcf3f', 'center', '900');
  text('IS FASTER', cx, H * 0.24 + Math.min(92, W * 0.105), Math.min(96, W * 0.11), '#fff', 'center', '900');
  text('Drifting charges your boost — and boost only burns while you are still drifting.', cx, H * 0.52, Math.min(25, W * 0.028), '#e3f2fd', 'center');
  text('8 karts · 3 laps · bananas, shells, stars · the pack drifts and burns too', cx, H * 0.52 + 38, Math.min(21, W * 0.024), '#b0bec5', 'center', 'normal');
  const bw = 340, bh = 64, bx = cx - bw / 2, by = H * 0.64;
  ctx.fillStyle = '#ff7043'; rr(bx, by, bw, bh, 16); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; rr(bx, by, bw, bh, 16); ctx.stroke();
  text('▶  START RACE', cx, by + bh / 2 + 1, 30, '#fff', 'center', '900');
  text('Arrows / WASD drive · SHIFT drift · SPACE burn boost sideways · E item · R restart · M mute', cx, by + bh + 42, Math.min(18, W * 0.02), '#cfd8dc', 'center', 'normal');
  text('Touch: on-screen pedals appear when you tap.', cx, by + bh + 70, 16, '#90a4ae', 'center', 'normal');
}
function drawResults() {
  ctx.fillStyle = 'rgba(8,20,32,0.62)'; ctx.fillRect(0, 0, W, H);
  const rows = standings(race), pos = rows.findIndex((k) => k.isPlayer) + 1;
  const pw = Math.min(560, W * 0.92), px = W / 2 - pw / 2, py = H * 0.1;
  panel(px, py, pw, 96 + rows.length * 46 + 84);
  text(pos === 1 ? '🏆 YOU WIN!' : `FINISHED P${pos}`, W / 2, py + 52, 46, pos === 1 ? '#ffcf3f' : '#fff', 'center', '900');
  rows.forEach((k, i) => {
    const y = py + 116 + i * 46;
    if (k.isPlayer) { ctx.fillStyle = 'rgba(255,207,63,0.2)'; rr(px + 18, y - 20, pw - 36, 40, 10); ctx.fill(); }
    ctx.fillStyle = k.color; ctx.beginPath(); ctx.arc(px + 52, y, 13, 0, 7); ctx.fill();
    text(`${i + 1}.`, px + 84, y, 24, '#b0bec5');
    text(k.name, px + 128, y, 25, k.isPlayer ? '#ffcf3f' : '#fff');
    text(k.finished ? fmtTime(k.finished) : `lap ${Math.min(k.lap, LAPS)}`, px + pw - 40, y, 23, '#cfd8dc', 'right');
  });
  const by = py + 116 + rows.length * 46 + 16;
  ctx.fillStyle = '#ff7043'; rr(W / 2 - 170, by, 340, 58, 15); ctx.fill();
  text('↻  RACE AGAIN (R)', W / 2, by + 30, 26, '#fff', 'center', '900');
}
function drawTouch() {
  const labels = { left: '◀', right: '▶', gas: 'GAS', brake: 'BRK', drift: 'DRIFT', boost: 'BURN', item: 'ITEM' };
  for (const [name, x, y, s] of touchButtons()) {
    ctx.fillStyle = touch[name] ? 'rgba(255,112,67,0.75)' : 'rgba(13,27,42,0.55)';
    rr(x, y, s, s, 16); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 2; rr(x, y, s, s, 16); ctx.stroke();
    text(labels[name], x + s / 2, y + s / 2, Math.min(24, s * 0.3), '#fff', 'center', '900');
  }
}

// ---- staged scenes for screenshots (?shot=title|race|drift|finish) ------------
function stage(name) {
  race = createRace(4242); race.started = true;
  const sim = (secs, input = null) => { for (let t = 0; t < secs * 60; t++) stepRace(race, input, 1 / 60); };
  if (name === 'title') { mode = 'title'; sim(26); }
  else if (name === 'race') {
    mode = 'race'; sim(13);
    const p = race.karts[0]; camX = p.x; camY = p.y; banner('DRIFT THE CORNER, BURN IT SIDEWAYS!', 99);
  } else if (name === 'drift') {
    mode = 'race'; sim(14);
    // put the player mid-corner, sideways, purple charge, burning
    const p = race.karts[0];
    const idx = Math.floor(TRACK.N * 0.30);
    const [x, y] = pointAt(idx, 18), t = TRACK.tan[idx];
    p.x = x; p.y = y; p.idx = idx; p.progress = TRACK.N + idx; p.lap = 2;
    p.angle = Math.atan2(t[1], t[0]) + 0.62;
    p.vx = t[0] * 560; p.vy = t[1] * 560;
    p.charge = 3.1; p.drifting = true; p.boosting = true; p.item = 'shell'; p.speed = 560;
    race.bananas.push({ x: x + t[0] * 190, y: y + t[1] * 190, owner: 3, age: 2 });
    for (let i = 0; i < 46; i++) spawnParticles(1 / 60);
    camX = p.x; camY = p.y; banner('BURNING SIDEWAYS!', 99);
  } else if (name === 'finish') {
    mode = 'results'; sim(30);
    const order = [0, 3, 1, 5, 2, 7, 4, 6];
    order.forEach((id, i) => { race.karts[id].finished = 78.4 + i * 1.7; race.karts[id].bestLap = 24.9 + i * 0.4; });
    race.time = 90.2; race.karts[0].lap = 3;
  }
}
if (SHOT) stage(SHOT);
say('SIDEWAYS IS FASTER: drift to charge boost, burn it only while drifting. Press Enter to race.');
requestAnimationFrame(frame);
