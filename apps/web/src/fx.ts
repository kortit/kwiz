/** Big moments: a right answer, a wrong one, a joker landing on the table. Decoration only, the card says it in words. */
export type Moment = 'good' | 'bad' | 'joker';
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const canvas = document.getElementById('fx') as HTMLCanvasElement, flash = document.getElementById('flash')!, card = document.getElementById('card')!;
const pen = canvas.getContext('2d')!;
const COLOURS = { good: ['#2fa36b', '#8fdc9b', '#ffe08a', '#fffaf0', '#e9a23b'], joker: ['#ffe08a', '#f4b63f', '#fffaf0'] };

interface Bit { x: number; y: number; vx: number; vy: number; size: number; turn: number; spin: number; life: number; colour: string; round: boolean }
let bits: Bit[] = [], raf = 0, last = 0;

function frame(now: number) {
  const dt = Math.min(.04, (now - last) / 1000), d = canvas.width / innerWidth;
  last = now;
  pen.setTransform(d, 0, 0, d, 0, 0);
  pen.clearRect(0, 0, innerWidth, innerHeight);
  bits = bits.filter(b => (b.life -= dt) > 0 && b.y < innerHeight + 30);
  for (const b of bits) {
    b.vx *= 1 - 1.6 * dt; b.vy += (900 - b.vy * 1.6) * dt;
    b.x += b.vx * dt; b.y += b.vy * dt; b.turn += b.spin * dt;
    pen.save();
    pen.globalAlpha = Math.min(1, b.life * 2);
    pen.fillStyle = b.colour;
    pen.translate(b.x, b.y);
    pen.rotate(b.turn);
    if (b.round) { pen.beginPath(); pen.arc(0, 0, b.size / 2, 0, 7); pen.fill(); }
    else { pen.scale(1, Math.cos(b.turn * 1.7)); pen.fillRect(-b.size / 2, -b.size * .3, b.size, b.size * .6); }
    pen.restore();
  }
  raf = bits.length ? requestAnimationFrame(frame) : 0;
}

/** `from` is the element the confetti flies out of; `strong` is for a joker that paid off. */
export function play(what: Moment, from: Element | null, strong = false) {
  if (calm.matches) return;
  flash.className = what;
  flash.animate([{ opacity: 0 }, { opacity: 1, offset: .12 }, { opacity: 0 }], { duration: what === 'bad' ? 1100 : 900, easing: 'ease-out' });
  // `translate` adds to the `transform` that places the card, so the two never fight.
  if (what === 'bad') card.animate({ translate: ['0', '-16px', '14px', '-10px', '7px', '-3px', '0'] }, { duration: 520, easing: 'ease-out' });
  if (what === 'joker') card.animate({ translate: ['0', '0 10px', '0 -4px', '0'] }, { duration: 380, delay: 230, easing: 'ease-out' });
  const b = from?.getBoundingClientRect(), n = what === 'bad' ? 0 : (what === 'good' ? 90 : 36) * (strong ? 2 : 1);
  if (!b || !n) return;
  const d = Math.min(2, devicePixelRatio), colours = COLOURS[what === 'good' ? 'good' : 'joker'];
  canvas.width = innerWidth * d; canvas.height = innerHeight * d;
  for (let i = 0; i < n; i++) {
    const a = -Math.PI * (.08 + .84 * Math.random()), v = (what === 'good' ? 500 : 300) + Math.random() * 700;
    bits.push({
      x: b.left + b.width * (.2 + .6 * Math.random()), y: b.top + b.height / 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
      size: 7 + Math.random() * 9, turn: Math.random() * 6, spin: (Math.random() - .5) * 14, life: 1.4 + Math.random() * 1.2,
      colour: colours[i % colours.length], round: what === 'joker' || i % 5 === 0,
    });
  }
  if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
}
