/** The bistro itself: layered pictures, camera, steam, light and the customers' faces. No game logic. */
// Camera data mirrors art/bistrot/scene.py. Marks are percentages of the image, from <layout>.json.
const L = {
  land: {w: 2560, h: 1700, lens: 50.5 / 36, py: .5 + .042 * 2560 / 1700, z: 1.78, people: [1.28, 3.5], half: 1.92, layers: ['back', 'people', 'bar', 'fore'],
    flames: [["bar", 24.42, 69.621, 9], ["fore", 6.114, 84.943, 16]],
    marks: {"menu": [23.086, 46.704, 31.263, 37.254, 0], "lamp0": [48.13, 30.037], "lamp1": [72.6, 28.159], "lamp2": [97.071, 30.037], "slate_lea": [55.498, 67.088, 7.226, 6.86, -5], "slate_tom": [72.777, 67.088, 7.226, 6.86, 3], "slate_ines": [90.057, 67.088, 7.226, 6.86, -3], face_lea: [55.547, 51.706, 5.703, 7.647, 0], face_tom: [72.344, 51.706, 5.703, 7.647, 0], face_ines: [89.141, 51.706, 5.703, 7.647, 0], "steam0": [81.805, 71.449], "steam1": [32.507, 71.378]}},
  port: {w: 1170, h: 2532, lens: 10.4 / 2.78, py: .5 + .03 * 390 / 844, z: 2.2, people: [0, .3], half: 1.2, layers: ['back', 'people', 'bar'],
    flames: [['bar', 7.7, 70.5, 26]],
    marks: {menu: [50, 22.75, 76.332, 30.033, 0], lamp0: [2.745, 41.9], lamp1: [97.255, 41.9], slate_lea: [14.81, 68.324, 19.271, 5.614, -5], slate_tom: [50, 68.324, 19.271, 5.614, 3], slate_ines: [85.19, 68.324, 19.271, 5.614, -3], face_lea: [15.897, 55.569, 15.214, 6.24, 0], face_tom: [50.0, 55.569, 15.214, 6.24, 0], face_ines: [84.103, 55.569, 15.214, 6.24, 0], steam0: [58.95, 72.478]}}
};
const DEPTH = {back: 10.4, people: 9.2, bar: 8.2, fore: 3.6}, REST = .22;
const $ = id => document.getElementById(id), root = document.documentElement, stage = $('stage');
const layers = [...document.querySelectorAll('.layer')], words = [...document.querySelectorAll('.word')], faces = [...document.querySelectorAll('.face')];
/** Desktop: the card is a full-height panel on the left. Keep in step with game.css. */
export const wide = matchMedia('(min-width: 1000px) and (min-height: 561px) and (min-aspect-ratio: 5/4)');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let kind, sw, sh, top0, vw, vh, game = false;

const picture = (k, state, l) => { const i = new Image(); i.alt = ''; i.draggable = false; i.className = state; i.src = `/img/${k}-${state}-${l}.webp`; return i; };
async function dress(k) {
  root.classList.remove('ready');
  const c = L[k];
  document.querySelectorAll('.layer img, .glow').forEach(e => e.remove());
  const evening = c.layers.map(l => [l, picture(k, 'soir', l)]);
  await Promise.all(evening.map(([, i]) => i.decode().catch(() => {})));
  if (kind !== k) return;
  wear(k, 'soir', 0);
  const box = l => layers.find(e => e.dataset.l === l);
  evening.forEach(([l, i]) => box(l).prepend(i));
  for (const [n, m] of Object.entries(c.marks)) if (n.startsWith('lamp')) glow(box('people'), m[0], m[1] + (k === 'port' ? 5 : 8), k === 'port' ? 56 : 22, false);
  for (const [l, x, y, s] of c.flames) glow(box(l), x, y, s, true);
  root.classList.add('ready');
  // The afternoon set loads once the evening one is on screen.
  for (const [l, i] of evening) { const d = picture(k, 'jour', l); d.decode().then(() => { if (kind === k) i.after(d); }).catch(() => {}); }
  wear(k, 'jour', 1);
}
// The customers' other expressions: one sheet per light, a column per customer and a row per expression.
// Until a sheet has arrived they simply keep the neutral face that is part of the picture.
const ROWS = ['blink', 'happy', 'sad', 'write'], mood = ['', '', ''], sheets = {};
async function wear(k, state, n) {
  const i = picture(k, state, 'faces'), id = k + state;
  for (const f of faces) f.children[n].style.backgroundImage = 'none';
  delete sheets[state];
  try { await i.decode(); } catch { return; }
  if (kind !== k) return;
  sheets[state] = id;
  faces.forEach(f => { f.children[n].style.backgroundImage = `url("${i.src}")`; });
  mood.forEach((m, j) => show(j, m));
}
function show(i, e) {
  const r = ROWS.indexOf(e);
  faces[i].classList.toggle('on', r >= 0 && !!sheets.soir);
  if (r >= 0) for (const c of faces[i].children) c.style.backgroundPosition = `${i * 50}% ${r * 100 / 3}%`;
}
/** Where a customer's face is on the screen right now. */
export const spot = i => faces[i].getBoundingClientRect();
export function feel(i, e) { if (mood[i] !== e) { mood[i] = e; show(i, e); } }
function blink(i) {
  setTimeout(() => {
    if (!calm.matches && !document.hidden && mood[i] !== 'happy') { show(i, 'blink'); setTimeout(() => show(i, mood[i]), 130); }
    blink(i);
  }, 1800 + Math.random() * 4200);
}
[0, 1, 2].forEach(blink);
function glow(box, x, y, size, flame) {
  const g = document.createElement('div');
  g.className = flame ? 'glow flame' : 'glow';
  g.style.cssText = `left:${x}%;top:${y}%;width:${size}%;aspect-ratio:1`;
  const i = document.createElement('i');
  i.style.animationDelay = `${-Math.random() * 3}s`;
  g.append(i);
  box.append(g);
}

export function layout() {
  vw = innerWidth; vh = innerHeight;
  const k = vw / vh < .85 ? 'port' : 'land', c = L[k];
  // Cover the window, but never crop the sides by more than a sliver.
  sw = Math.min(Math.max(vw, vh * c.w / c.h), vw * 1.03);
  sh = sw * c.h / c.w;
  top0 = k === 'land' ? Math.min(0, (vh - sh) * .5) : 0;
  stage.style.cssText = `width:${sw}px;height:${sh}px;left:${(vw - sw) / 2}px;top:${top0}px`;
  for (const l of layers) l.style.transformOrigin = `50% ${c.py * 100}%`;
  for (const e of document.querySelectorAll('.mark, .face')) {
    const [x, y, w, h, d] = c.marks[e.dataset.m];
    e.style.cssText = `left:${x}%;top:${y}%;width:${w}%;height:${h}%;--deg:${d}deg`;
  }
  const a = $('air'); a.width = Math.min(1100, sw); a.height = a.width * c.h / c.w;
  if (k !== kind) { kind = k; dress(k); }
  aim(); wake();
}

// A camera in metres: side step (x) and how far it has walked in (p). "pan" slides the whole picture,
// as a fraction of its height: really lowering the camera would hide the slates behind the bar.
const cam = {x: 0, pan: 0, p: REST}, goal = {x: 0, pan: 0, p: REST}, look = {x: 0, y: 0};
function aim() {
  const c = L[kind];
  if (!game) { goal.x = goal.pan = 0; goal.p = REST; return; }
  const k = sw * c.lens, d = DEPTH.people;
  if (wide.matches) {
    // Same view as the menu, slid sideways so the customers stand in the middle of what the panel leaves free.
    const right = $('card').offsetWidth;
    goal.p = REST; goal.pan = 0;
    goal.x = 1.46 - (right / 2) * (d - goal.p) / k;
    return;
  }
  let p = c.people[1];
  if (kind === 'land') p = Math.min(p, d - 2 * c.half * k / vw);
  goal.p = Math.max(REST, p); goal.x = kind === 'land' ? c.people[0] * Math.min(1, goal.p / c.people[1]) : 0;
  // Never step so far sideways that a layer's edge comes into view.
  for (const l of ['back', 'people', 'bar']) goal.x = Math.min(goal.x, Math.max(0, (sw / 2 * DEPTH[l] - (vw / 2 + 14) * (DEPTH[l] - goal.p)) / k - .05));
  const card = $('card').offsetHeight + (vw > 600 ? 24 : 0);
  // The customers sit in the space above the card, with their slates always clear of it.
  const free = vh - card, y = Math.min(Math.max(vh * .3, free * .56), free - 12 - .47 * k / (d - goal.p));
  goal.pan = (y - (top0 + sh * c.py - (1.6 - c.z) * k / (d - goal.p))) / sh;
  // A tall card pushes the picture up: stop before its lower edge shows. On phones the card itself hides that edge.
  const low = vw > 600 ? vh + 12 : free + 30;
  for (const l of ['back', 'bar']) goal.pan = Math.max(goal.pan, (low - top0 - sh * c.py) / sh - (1 - c.py) * DEPTH[l] / (DEPTH[l] - goal.p));
}
function place() {
  const k = sw * L[kind].lens, sx = game ? .05 : .065;
  for (const l of layers) {
    const d = DEPTH[l.dataset.l], near = d - cam.p;
    if (near < .9) { l.style.opacity = 0; continue; }
    l.style.opacity = l.dataset.l === 'fore' ? Math.min(1, Math.max(0, (near - 1.6) / 1.2)) : 1;
    const x = -(cam.x + look.x * sx) * k / near, y = cam.pan * sh - look.y * sx * .5 * k / near;
    l.style.transform = `translate(${x.toFixed(2)}px,${y.toFixed(2)}px) scale(${(d / near).toFixed(4)})`;
  }
}

// Steam above the cups and dust in the lamplight, drawn on one small canvas.
const air = $('air').getContext('2d'), puff = document.createElement('canvas');
puff.width = puff.height = 64;
{ const g = puff.getContext('2d'), f = g.createRadialGradient(32, 32, 0, 32, 32, 32); f.addColorStop(0, 'rgba(255,240,215,1)'); f.addColorStop(1, 'rgba(255,240,215,0)'); g.fillStyle = f; g.fillRect(0, 0, 64, 64); }
const dust = Array.from({length: 46}, () => ({x: Math.random(), y: Math.random(), s: .5 + Math.random(), t: Math.random() * 9}));
function breathe(t) {
  const {width: W, height: H} = $('air'), c = L[kind], u = kind === 'port' ? W * 2.3 : W;
  air.clearRect(0, 0, W, H);
  for (const n of ['steam0', 'steam1']) {
    const m = c.marks[n]; if (!m) continue;
    for (let i = 0; i < 9; i++) {
      const a = (t * .16 + i / 9) % 1, r = u * (.004 + a * .011);
      air.globalAlpha = .17 * Math.sin(Math.PI * a);
      air.drawImage(puff, W * m[0] / 100 + Math.sin(t * .9 + i * 1.7 + a * 4) * u * .005 * a - r, H * m[1] / 100 - a * u * .055 - r, r * 2, r * 2.6);
    }
  }
  for (const d of dust) {
    const x = (d.x + Math.sin(t * .07 + d.t) * .03 + 1) % 1, y = (d.y * .62 + t * .0035 * d.s) % .62, r = u * .0011 * d.s;
    air.globalAlpha = .12 + .3 * Math.max(0, Math.sin(t * .6 + d.t * 3));
    air.drawImage(puff, x * W - r, y * H - r, r * 2, r * 2);
  }
  air.globalAlpha = 1;
}

const eye = {x: 0, y: 0};
let raf = 0, last = 0, still = 0;
function wake() { still = 0; if (!raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(tick); } }
function tick(now) {
  raf = 0;
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  const off = calm.matches, e = off ? 1 : 1 - Math.exp(-dt * 2.6), f = off ? 1 : 1 - Math.exp(-dt * 4);
  let gap = 0;
  for (const k in cam) { const g = goal[k] - cam[k]; cam[k] += g * e; gap += Math.abs(g); }
  const t = now / 1000;
  const tx = off ? 0 : eye.x + Math.sin(t * .23) * .18, ty = off ? 0 : eye.y + Math.sin(t * .31) * .12;
  look.x += (tx - look.x) * f; look.y += (ty - look.y) * f;
  root.classList.toggle('moving', !off && gap < .02);  // keep zooming text sharp, then hand over to the GPU
  place();
  if (off) { air.clearRect(0, 0, $('air').width, $('air').height); return; }
  breathe(t);
  if (!document.hidden) raf = requestAnimationFrame(tick);
}
addEventListener('pointermove', e => { eye.x = e.clientX / vw * 2 - 1; eye.y = e.clientY / vh * 2 - 1; });
document.addEventListener('pointerleave', () => { eye.x = eye.y = 0; });
document.addEventListener('visibilitychange', wake);
calm.addEventListener('change', wake);
addEventListener('resize', layout);
new ResizeObserver(() => { if (kind) { aim(); wake(); } }).observe($('card'));

/** Walk up to the customers, or back to the menu board. */
export function play(on) {
  if (game === on) return;
  game = on;
  root.classList.toggle('game', on);
  aim(); wake();
}
const slates = ['', '', ''];
/** What a customer's slate says: a small name, and a chalk line that writes itself in. */
export function write(i, who, text, cls = '') {
  const key = `${who}|${text}|${cls}`;
  if (slates[i] === key) return;
  const same = slates[i].split('|')[1] === text;
  slates[i] = key;
  const [name, line] = words[i].children;
  name.textContent = who;
  line.textContent = text;
  // Long answers take two lines; the size follows the longest one.
  const longest = text.length > 14 && text.includes(' ') ? Math.max(Math.ceil(text.length / 2) + 2, ...text.split(' ').map(w => w.length)) : text.length;
  words[i].style.setProperty('--n', String(Math.max(4, longest)));
  words[i].className = `word ${cls}`;
  if (!same) void words[i].offsetWidth;
  if (text) words[i].classList.add('on');
}
export function light(day) { root.classList.toggle('jour', day); }
