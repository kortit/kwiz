/** Makes the flat pictures of the bar feel deep: near layers move more than far ones, and dust and steam drift. */
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const eye = { x: 0, y: 0 }, at = { x: 0, y: 0 };
let raf = 0, last = 0;

const puff = document.createElement('canvas');
puff.width = puff.height = 64;
{ const g = puff.getContext('2d')!, f = g.createRadialGradient(32, 32, 0, 32, 32, 32); f.addColorStop(0, 'rgba(255,236,205,1)'); f.addColorStop(1, 'rgba(255,236,205,0)'); g.fillStyle = f; g.fillRect(0, 0, 64, 64); }
const dust = Array.from({ length: 50 }, () => ({ x: Math.random(), y: Math.random(), s: .5 + Math.random(), t: Math.random() * 9 }));

function air(t: number) {
  const c = document.getElementById('air') as HTMLCanvasElement | null, pen = c?.getContext('2d');
  if (!c || !pen) return;
  if (c.width !== innerWidth || c.height !== innerHeight) { c.width = innerWidth; c.height = innerHeight; }
  const { width: W, height: H } = c;
  pen.clearRect(0, 0, W, H);
  for (const d of dust) {
    const x = (d.x + Math.sin(t * .07 + d.t) * .03 + 1) % 1, y = (d.y * .75 + t * .0035 * d.s) % .75, r = 1.7 * d.s;
    pen.globalAlpha = .1 + .3 * Math.max(0, Math.sin(t * .6 + d.t * 3));
    pen.drawImage(puff, x * W - r, y * H - r, r * 2, r * 2);
  }
  const cup = document.querySelector('.cup')?.getBoundingClientRect();
  if (cup?.width) for (let i = 0; i < 9; i++) {
    const a = (t * .14 + i / 9) % 1, r = cup.width * (.05 + a * .15);
    pen.globalAlpha = .2 * Math.sin(Math.PI * a);
    pen.drawImage(puff, cup.left + cup.width * (.5 + Math.sin(t * .9 + i * 1.7 + a * 4) * .07 * a) - r, cup.top + cup.height * (.3 - a * 1.1) - r, r * 2, r * 2.6);
  }
}

function frame(now: number) {
  raf = 0;
  if (document.hidden || calm.matches) return;
  const dt = Math.min(.05, (now - last) / 1000), t = now / 1000, e = 1 - Math.exp(-dt * 3);
  last = now;
  // A slow drift keeps the room alive on phones, where there is no pointer.
  at.x += (eye.x + Math.sin(t * .23) * .3 - at.x) * e;
  at.y += (eye.y + Math.sin(t * .31) * .2 - at.y) * e;
  const u = Math.min(1, .5 + innerWidth / 2400);
  for (const l of document.querySelectorAll<HTMLElement>('[data-depth]')) {
    const d = Number(l.dataset.depth) * u;
    l.style.transform = `translate3d(${(-at.x * d).toFixed(2)}px,${(-at.y * d * .35).toFixed(2)}px,0)`;
  }
  // Lamps hang from the ceiling, so they swing instead of sliding.
  document.querySelectorAll<HTMLElement>('.lamp').forEach((l, i) => { l.style.transform = `rotate(${(at.x * 1.1 + Math.sin(t * .8 + i * 1.9) * .35).toFixed(3)}deg)`; });
  air(t);
  raf = requestAnimationFrame(frame);
}
function wake() {
  if (calm.matches) {
    for (const l of document.querySelectorAll<HTMLElement>('[data-depth], .lamp')) l.style.transform = '';
    const c = document.getElementById('air') as HTMLCanvasElement | null;
    c?.getContext('2d')?.clearRect(0, 0, c.width, c.height);
  } else if (!raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); }
}
export function start() {
  addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { eye.x = e.clientX / innerWidth * 2 - 1; eye.y = e.clientY / innerHeight * 2 - 1; } });
  document.addEventListener('pointerleave', () => { eye.x = eye.y = 0; });
  document.addEventListener('visibilitychange', wake);
  calm.addEventListener('change', wake);
  wake();
}
