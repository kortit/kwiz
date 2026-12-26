/** Dressing up: which animal, its coat and what it wears. */
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { COATS, EXTRAS, KINDS, PATTERNS, random, toggle, type Coat, type Extra, type Kind, type Look, type Pattern } from '../../../packages/rules/look.ts';
import { Animal } from './animal.tsx';

const KIND: Record<Kind, string> = { mouton: 'Mouton', vache: 'Vache', cochon: 'Cochon', poule: 'Poule', cheval: 'Cheval', canard: 'Canard' };
const COAT: Record<Coat, [string, string]> = { creme: ['Crème', '#f1ebdd'], miel: ['Miel', '#d3a35a'], roux: ['Roux', '#8a452a'], brun: ['Brun', '#5a3c2a'], ardoise: ['Ardoise', '#66737a'], noir: ['Noir', '#2a2522'] };
const PATTERN: Record<Pattern, string> = { uni: 'Uni', taches: 'Taches', ceinture: 'Ceinture' };
const EXTRA: Record<Extra, string> = { chapeau: 'Chapeau', lunettes: 'Lunettes', foulard: 'Foulard', cloche: 'Cloche', bottes: 'Bottes' };

export function Maker({ look, set, top, children }: { look: Look; set: (l: Look) => void; top?: ComponentChildren; children: ComponentChildren }) {
  const [muddy, setMuddy] = useState(false);
  return <div id="maker">
    <div class="stage"><Animal look={look} muddy={muddy} big />
      <div class="row"><button type="button" class="quiet" onClick={() => { setMuddy(false); set(random()); }}>Au hasard</button>
        <button type="button" class="quiet" aria-pressed={muddy} onClick={() => setMuddy(!muddy)}>{muddy ? 'Rincer' : 'Voir en cas d\'erreur'}</button></div></div>
    <section class="panel" aria-label="Mon animal">
      <h2>Mon animal</h2>
      {top}
      <div role="group" aria-label="Animal" class="kinds">{KINDS.map(k => <button type="button" aria-pressed={look.kind === k} onClick={() => set({ ...look, kind: k })}><Animal look={{ kind: k, coat: 'creme', pattern: 'uni', extras: [] }} /><span>{KIND[k]}</span></button>)}</div>
      <h3 id="m-coat">Pelage</h3>
      <div role="group" aria-labelledby="m-coat" class="coats">{COATS.map(c => <button type="button" aria-pressed={look.coat === c} aria-label={COAT[c][0]} title={COAT[c][0]} style={{ background: COAT[c][1] }} onClick={() => set({ ...look, coat: c })} />)}</div>
      <h3 id="m-pattern">Motif</h3>
      <div role="group" aria-labelledby="m-pattern" class="threes">{PATTERNS.map(p => <button type="button" aria-pressed={look.pattern === p} onClick={() => set({ ...look, pattern: p })}>{PATTERN[p]}</button>)}</div>
      <h3 id="m-extra">Accessoires</h3>
      <div role="group" aria-labelledby="m-extra" class="threes">{EXTRAS.map(x => <button type="button" aria-pressed={look.extras.includes(x)} onClick={() => set(toggle(look, x))}>{EXTRA[x]}</button>)}</div>
      {children}
    </section></div>;
}
