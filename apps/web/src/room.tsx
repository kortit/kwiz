/** The bar itself: a lamp over each player, their glass on the counter, and what they are doing. No game logic. */
import type { ComponentChildren } from 'preact';
import type { View } from '../../../packages/rules/game.ts';
import { Joker } from './icons.tsx';

type Player = View['players'][number];
const points = (n: number) => `${String(n).replace('-', '−')} point${Math.abs(n) > 1 ? 's' : ''}`;
/** 1 234,5 with spaces that never break. */
export const num = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 3 });
/** Players who share the win are all first. */
export const place = (v: View, p: Player, i: number) => (i && !v.winners.includes(p.id) ? `${i + 1}e` : '1er');

/** Each player keeps the glass they were given when they sat down. */
const glasses = new Map<string, number>();
const glass = (id: string) => { if (!glasses.has(id)) glasses.set(id, glasses.size); return glasses.get(id)! % 4; };

/** A lamp stays on, unless its player is wrong, away, or beaten at the end. In a tie-break, only those who can still win keep theirs. */
export function lit(v: View, p: Player, i: number) {
  if (!p.connected) return false;
  if (v.phase === 'reveal') return p.answer?.verdict === 'ok';
  if (v.tie) return (v.phase === 'closest' ? v.tie.closest : v.tie.pids).includes(p.id);
  if (v.phase === 'final') return i === 0 || v.solo || v.winners.includes(p.id);
  return !p.watching;
}

function says(v: View, p: Player, i: number): { line: ComponentChildren; cls?: string; note?: ComponentChildren } {
  const a = p.answer, total = v.phase === 'lobby' ? null : points(p.score);
  if (v.phase === 'final') return { line: p.late ? '–' : place(v, p, i), cls: 'big', note: total };
  if (!p.connected) return { line: 'absent', cls: 'soft', note: total };
  if (p.watching) return { line: 'regarde', cls: 'soft' };
  switch (v.phase) {
    case 'lobby': return { line: !v.public && p.id === v.hostId ? 'hôte' : '', cls: 'soft' };
    case 'choice': return { line: v.finale ? (p.locked ? 'a voté' : 'vote…') : p.id === v.masterId ? 'choisit…' : '', cls: 'soft', note: total };
    case 'question': return { line: p.locked ? 'prêt' : 'écrit…', cls: p.locked ? '' : 'soft', note: total };
    case 'guess': return { line: p.locked ? 'prêt' : 'réfléchit…', cls: p.locked ? '' : 'soft', note: total };
    case 'closest': return p.guess === null ? { line: 'rien', cls: 'soft' }
      : { line: num(p.guess), cls: v.tie!.closest.includes(p.id) ? 'right' : '', note: p.guess === v.estimate!.answer ? 'pile !' : `à ${num(Math.abs(p.guess - v.estimate!.answer!))}` };
    case 'reveal': return a ? { line: a.text || 'rien', cls: a.verdict === 'ok' ? 'right' : a.text ? 'miss' : 'soft', note: <>{a.gain !== 0 && <b>{a.gain > 0 ? `+${a.gain}, ` : `−${-a.gain}, `}</b>}{total}</> } : { line: '', note: total };
    default: return { line: '', note: total };
  }
}

/** With nobody at the bar yet, three lamps light the menu. */
export function Lamps({ v }: { v: View | null }) {
  const on = v ? v.players.map((p, i) => ({ id: p.id, on: lit(v, p, i) })) : [0, 1, 2].map(i => ({ id: `menu${i}`, on: true }));
  return <div class={`lamps ${v ? '' : 'idle'}`} aria-hidden="true" style={{ '--n': on.length, '--glow': 1 / Math.sqrt(on.length) }}>
    {on.map(l => <div key={l.id} class={`lamp ${l.on ? 'on' : 'off'}`}><i class="cord" /><i class="beam" /><img src="/img/lamp-off.webp" alt="" /><img class="lit" src="/img/lamp-on.webp" alt="" /></div>)}</div>;
}

export function Seats({ v }: { v: View }) {
  return <ul class="seats" aria-label="Joueurs" style={{ '--n': v.players.length }}>{v.players.map((p, i) => {
    const s = says(v, p, i), full = lit(v, p, i), g = `/img/glass${glass(p.id)}`;
    return <li key={p.id} data-player={p.id} class={`seat ${p.id === v.you?.id ? 'me' : ''} ${full ? '' : 'out'}`}>
      <span class="glass" aria-hidden="true"><img src={`${g}-empty.webp`} alt="" /><img class={full ? 'full' : 'full gone'} src={`${g}.webp`} alt="" /></span>
      <span class="plate"><span class="who">{(p.joker || p.answer?.joker) && <Joker />}<span>{p.name}</span></span>
        <span class={`line ${s.cls ?? ''}`} style={{ '--n': typeof s.line === 'string' ? s.line.length : 1 }}>{s.line}</span>
        {s.note && <span class="note">{s.note}</span>}</span></li>;
  })}</ul>;
}
