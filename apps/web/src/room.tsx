/** The meadow: each player's animal, and what they are doing. No game logic. */
import type { ComponentChildren } from 'preact';
import type { View } from '../../../packages/rules/game.ts';
import { Animal } from './animal.tsx';
import { Joker } from './icons.tsx';

type Player = View['players'][number];
const points = (n: number) => `${String(n).replace('-', '−')} point${Math.abs(n) > 1 ? 's' : ''}`;
/** 1 234,5 with spaces that never break. */
export const num = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 3 });
/** Players who share the win are all first. */
export const place = (v: View, p: Player, i: number) => (i && !v.winners.includes(p.id) ? `${i + 1}e` : '1er');

/** Wrong, or no answer: into the mud. */
export const muddy = (p: Player) => !!p.answer && p.answer.verdict !== 'ok';
/** Players who can't act right now stand a little further back: away, watching, or out of the tie-break. */
const aside = (v: View, p: Player) => !p.connected || (v.phase !== 'final' && p.watching) || (!!v.tie && v.phase !== 'final' && !(v.phase === 'closest' ? v.tie.closest : v.tie.pids).includes(p.id));
/** The ones who jump for joy. */
const happy = (v: View, p: Player, i: number) => v.phase === 'reveal' ? p.answer?.verdict === 'ok' : v.phase === 'closest' ? v.tie!.closest.includes(p.id) : v.phase === 'final' && !v.solo && (v.winners.length ? v.winners.includes(p.id) : i === 0);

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

export function Seats({ v }: { v: View }) {
  return <ul class="seats" aria-label="Joueurs" style={{ '--n': v.players.length }}>{v.players.map((p, i) => {
    const s = says(v, p, i);
    return <li key={p.id} data-player={p.id} class={`seat ${p.id === v.you?.id ? 'me' : ''} ${muddy(p) ? 'wrong' : ''} ${aside(v, p) ? 'aside' : ''} ${happy(v, p, i) ? 'happy' : ''}`} style={{ '--i': i }}>
      <Animal look={p.look} muddy={muddy(p)} />
      <span class="plate"><span class="who">{(p.joker || p.answer?.joker) && <Joker />}<span>{p.name}</span></span>
        {s.line !== '' && <span class={`line ${s.cls ?? ''}`} style={{ '--n': typeof s.line === 'string' ? s.line.length : 1 }}>{s.line}</span>}
        {s.note && <span class="note">{s.note}</span>}</span></li>;
  })}</ul>;
}
